package io.github.reloadui_manji.mihomopanel;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.security.cert.Certificate;
import java.security.cert.CertificateException;
import java.security.cert.X509Certificate;
import java.util.Iterator;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import javax.net.ssl.HostnameVerifier;
import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLContext;
import javax.net.ssl.TrustManager;
import javax.net.ssl.TrustManagerFactory;
import javax.net.ssl.X509TrustManager;
import okhttp3.Call;
import okhttp3.Callback;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;
import okhttp3.ResponseBody;
import okhttp3.WebSocket;
import okhttp3.WebSocketListener;

/**
 * Talks to mihomo's external controller from native code, so the app is not
 * bound by the WebView's rules: plain http works next to the https page, and a
 * certificate the system does not trust is accepted only when its SHA-256
 * fingerprint matches the one the user confirmed for that backend.
 *
 * When a certificate is rejected, the call fails with code UNTRUSTED_CERT and
 * data { fingerprint, changed }, where changed means a different fingerprint
 * had been confirmed before.
 */
@CapacitorPlugin(name = "MihomoNet")
public class MihomoNetPlugin extends Plugin {

    private static final String UNTRUSTED = "UNTRUSTED_CERT";

    private final OkHttpClient base = new OkHttpClient.Builder()
        .connectTimeout(10, TimeUnit.SECONDS)
        .readTimeout(60, TimeUnit.SECONDS)
        .writeTimeout(30, TimeUnit.SECONDS)
        .build();

    private final Map<String, WebSocket> sockets = new ConcurrentHashMap<>();
    private X509TrustManager systemTrust;

    // ---- TLS ----------------------------------------------------------------

    private synchronized X509TrustManager systemTrust() throws Exception {
        if (systemTrust == null) {
            TrustManagerFactory factory = TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm());
            factory.init((KeyStore) null);
            for (TrustManager manager : factory.getTrustManagers()) {
                if (manager instanceof X509TrustManager) {
                    systemTrust = (X509TrustManager) manager;
                    break;
                }
            }
            if (systemTrust == null) throw new IllegalStateException("No system trust manager");
        }
        return systemTrust;
    }

    static String fingerprint(Certificate certificate) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(certificate.getEncoded());
            StringBuilder out = new StringBuilder();
            for (int i = 0; i < digest.length; i++) {
                if (i > 0) out.append(':');
                out.append(String.format(Locale.ROOT, "%02X", digest[i]));
            }
            return out.toString();
        } catch (Exception e) {
            return "";
        }
    }

    /** Remembers the fingerprint of a certificate that was refused on this client. */
    private static final class Rejection {
        final AtomicReference<String> fingerprint = new AtomicReference<>();
    }

    private OkHttpClient clientFor(String pin, Rejection rejection) throws Exception {
        final X509TrustManager system = systemTrust();
        final String expected = pin == null || pin.isEmpty() ? null : pin.toUpperCase(Locale.ROOT);
        X509TrustManager trust = new X509TrustManager() {
            @Override
            public void checkClientTrusted(X509Certificate[] chain, String authType) throws CertificateException {
                system.checkClientTrusted(chain, authType);
            }

            @Override
            public void checkServerTrusted(X509Certificate[] chain, String authType) throws CertificateException {
                try {
                    system.checkServerTrusted(chain, authType);
                } catch (CertificateException error) {
                    String actual = chain.length > 0 ? fingerprint(chain[0]) : "";
                    if (expected != null && expected.equals(actual)) return;
                    rejection.fingerprint.set(actual);
                    throw error;
                }
            }

            @Override
            public X509Certificate[] getAcceptedIssuers() {
                return system.getAcceptedIssuers();
            }
        };
        final HostnameVerifier standard = HttpsURLConnection.getDefaultHostnameVerifier();
        HostnameVerifier verifier = (host, session) -> {
            if (standard.verify(host, session)) return true;
            String actual = "";
            try {
                actual = fingerprint(session.getPeerCertificates()[0]);
            } catch (Exception ignored) {
                // Fall through to a rejection without a fingerprint.
            }
            if (expected != null && expected.equals(actual)) return true;
            rejection.fingerprint.set(actual);
            return false;
        };
        SSLContext context = SSLContext.getInstance("TLS");
        context.init(null, new TrustManager[] { trust }, null);
        return base.newBuilder().sslSocketFactory(context.getSocketFactory(), trust).hostnameVerifier(verifier).build();
    }

    private static JSObject certData(Rejection rejection, String pin) {
        String actual = rejection.fingerprint.get();
        if (actual == null || actual.isEmpty()) return null;
        JSObject data = new JSObject();
        data.put("fingerprint", actual);
        data.put("changed", pin != null && !pin.isEmpty());
        return data;
    }

    // ---- HTTP ---------------------------------------------------------------

    @PluginMethod
    public void request(final PluginCall call) {
        final String url = call.getString("url");
        final String method = call.getString("method", "GET").toUpperCase(Locale.ROOT);
        final String body = call.getString("body");
        final String pin = call.getString("fingerprint");
        if (url == null) {
            call.reject("缺少地址");
            return;
        }
        final Rejection rejection = new Rejection();
        OkHttpClient client;
        Request request;
        try {
            client = clientFor(pin, rejection);
            Request.Builder builder = new Request.Builder().url(url);
            String contentType = null;
            JSObject headers = call.getObject("headers", new JSObject());
            Iterator<String> keys = headers.keys();
            while (keys.hasNext()) {
                String key = keys.next();
                String value = headers.getString(key);
                if (value == null) continue;
                if (key.equalsIgnoreCase("Content-Type")) contentType = value;
                builder.header(key, value);
            }
            RequestBody requestBody = null;
            MediaType mediaType = contentType == null ? null : MediaType.parse(contentType);
            if (body != null) requestBody = RequestBody.create(body.getBytes(StandardCharsets.UTF_8), mediaType);
            else if (method.equals("POST") || method.equals("PUT") || method.equals("PATCH")) {
                requestBody = RequestBody.create(new byte[0], mediaType);
            }
            builder.method(method, requestBody);
            request = builder.build();
        } catch (Exception e) {
            call.reject(e.getMessage() == null ? "请求无效" : e.getMessage());
            return;
        }

        client.newCall(request).enqueue(new Callback() {
            @Override
            public void onFailure(Call c, IOException error) {
                JSObject data = certData(rejection, pin);
                if (data != null) call.reject("证书不受信任", UNTRUSTED, error, data);
                else call.reject(error.getMessage() == null ? "网络错误" : error.getMessage(), "NETWORK", error);
            }

            @Override
            public void onResponse(Call c, Response response) {
                try (Response r = response) {
                    ResponseBody responseBody = r.body();
                    JSObject result = new JSObject();
                    result.put("status", r.code());
                    result.put("body", responseBody == null ? "" : responseBody.string());
                    call.resolve(result);
                } catch (IOException error) {
                    call.reject(error.getMessage() == null ? "读取响应失败" : error.getMessage(), "NETWORK", error);
                }
            }
        });
    }

    // ---- WebSocket ----------------------------------------------------------

    private void emit(String id, String type, String text, JSObject extra) {
        JSObject event = extra == null ? new JSObject() : extra;
        event.put("id", id);
        event.put("type", type);
        if (text != null) event.put("data", text);
        notifyListeners("ws", event);
    }

    @PluginMethod
    public void wsOpen(final PluginCall call) {
        final String id = call.getString("id");
        final String url = call.getString("url");
        final String pin = call.getString("fingerprint");
        if (id == null || url == null) {
            call.reject("缺少参数");
            return;
        }
        final Rejection rejection = new Rejection();
        OkHttpClient client;
        try {
            client = clientFor(pin, rejection);
        } catch (Exception e) {
            call.reject(e.getMessage() == null ? "连接失败" : e.getMessage());
            return;
        }
        WebSocket socket = client.newWebSocket(new Request.Builder().url(url).build(), new WebSocketListener() {
            @Override
            public void onOpen(WebSocket webSocket, Response response) {
                emit(id, "open", null, null);
            }

            @Override
            public void onMessage(WebSocket webSocket, String text) {
                emit(id, "message", text, null);
            }

            @Override
            public void onClosing(WebSocket webSocket, int code, String reason) {
                webSocket.close(1000, null);
            }

            @Override
            public void onClosed(WebSocket webSocket, int code, String reason) {
                if (sockets.remove(id) != null) emit(id, "close", null, null);
            }

            @Override
            public void onFailure(WebSocket webSocket, Throwable error, Response response) {
                if (sockets.remove(id) != null) emit(id, "close", null, certData(rejection, pin));
            }
        });
        sockets.put(id, socket);
        call.resolve();
    }

    @PluginMethod
    public void wsClose(PluginCall call) {
        String id = call.getString("id");
        WebSocket socket = id == null ? null : sockets.remove(id);
        if (socket != null) socket.cancel();
        call.resolve();
    }

    // ---- Saving a file (backend export) ---------------------------------------

    private String pendingText;

    @PluginMethod
    public void saveText(PluginCall call) {
        String text = call.getString("text");
        if (text == null) {
            call.reject("没有内容");
            return;
        }
        pendingText = text;
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType(call.getString("mimeType", "application/json"));
        intent.putExtra(Intent.EXTRA_TITLE, call.getString("filename", "export.json"));
        startActivityForResult(call, intent, "saveTextResult");
    }

    @ActivityCallback
    private void saveTextResult(PluginCall call, ActivityResult result) {
        String text = pendingText;
        pendingText = null;
        if (call == null) return;
        Intent data = result.getData();
        Uri uri = data == null ? null : data.getData();
        JSObject out = new JSObject();
        if (result.getResultCode() != Activity.RESULT_OK || uri == null || text == null) {
            out.put("saved", false);
            call.resolve(out);
            return;
        }
        try (OutputStream stream = getContext().getContentResolver().openOutputStream(uri, "wt")) {
            if (stream == null) throw new IOException("无法写入文件");
            stream.write(text.getBytes(StandardCharsets.UTF_8));
            out.put("saved", true);
            call.resolve(out);
        } catch (IOException error) {
            call.reject(error.getMessage() == null ? "保存失败" : error.getMessage());
        }
    }
}
