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
import java.security.MessageDigest;
import java.security.cert.Certificate;
import java.security.cert.CertificateException;
import java.security.cert.X509Certificate;
import java.util.Collections;
import java.util.HashMap;
import java.util.Iterator;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.TimeUnit;
import javax.net.ssl.HostnameVerifier;
import javax.net.ssl.SSLContext;
import javax.net.ssl.TrustManager;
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

    private final Map<String, WebSocket> sockets = Collections.synchronizedMap(new HashMap<>());
    private final Map<String, OkHttpClient> tlsClients = new HashMap<>();

    // ---- TLS ----------------------------------------------------------------

    OkHttpClient clientFor(Request request, String pin) throws Exception {
        OkHttpClient client = request.isHttps() ? tlsClient(pin == null ? "" : pin.toUpperCase(Locale.ROOT)) : base;
        String path = request.url().encodedPath();
        if (request.method().equals("POST") && (path.endsWith("/upgrade") || path.endsWith("/configs/geo"))) {
            return client.newBuilder().readTimeout(300, TimeUnit.SECONDS).build();
        }
        return client;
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

    static final class RejectedCertificate extends IOException {
        final String fingerprint;

        RejectedCertificate(String fingerprint, IOException cause) {
            super(cause);
            this.fingerprint = fingerprint;
        }
    }

    private synchronized OkHttpClient tlsClient(String expected) throws Exception {
        OkHttpClient cached = tlsClients.get(expected);
        if (cached != null) return cached;
        final X509TrustManager system = base.x509TrustManager();
        // OkHttp performs the handshake inside the interceptor on the call's thread.
        final ThreadLocal<String> rejected = new ThreadLocal<>();
        X509TrustManager trust = new X509TrustManager() {
            @Override
            public void checkClientTrusted(X509Certificate[] chain, String authType) throws CertificateException {
                system.checkClientTrusted(chain, authType);
            }

            @Override
            public void checkServerTrusted(X509Certificate[] chain, String authType) throws CertificateException {
                if (chain.length == 0) throw new CertificateException("缺少服务器证书");
                if (!expected.isEmpty()) {
                    String actual = fingerprint(chain[0]);
                    if (expected.equals(actual)) return;
                    rejected.set(actual);
                    throw new CertificateException("证书指纹已更改");
                }
                try {
                    system.checkServerTrusted(chain, authType);
                } catch (CertificateException error) {
                    rejected.set(fingerprint(chain[0]));
                    throw error;
                }
            }

            @Override
            public X509Certificate[] getAcceptedIssuers() {
                return system.getAcceptedIssuers();
            }
        };
        HostnameVerifier verifier = (host, session) -> {
            if (expected.isEmpty() && base.hostnameVerifier().verify(host, session)) return true;
            try {
                String actual = fingerprint(session.getPeerCertificates()[0]);
                if (!expected.isEmpty() && expected.equals(actual)) return true;
                rejected.set(actual);
            } catch (Exception ignored) {
                // Fall through to a rejection without a fingerprint.
            }
            return false;
        };
        SSLContext context = SSLContext.getInstance("TLS");
        context.init(null, new TrustManager[] { trust }, null);
        OkHttpClient client = base.newBuilder()
            .sslSocketFactory(context.getSocketFactory(), trust)
            .hostnameVerifier(verifier)
            .addInterceptor(chain -> {
                try {
                    return chain.proceed(chain.request());
                } catch (IOException error) {
                    String actual = rejected.get();
                    if (actual != null && !actual.isEmpty()) throw new RejectedCertificate(actual, error);
                    throw error;
                } finally {
                    rejected.remove();
                }
            })
            .build();
        tlsClients.put(expected, client);
        return client;
    }

    private static JSObject certData(Throwable error, String pin) {
        if (!(error instanceof RejectedCertificate rejection)) return null;
        JSObject data = new JSObject();
        data.put("fingerprint", rejection.fingerprint);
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
        OkHttpClient client;
        Request request;
        try {
            Request.Builder builder = new Request.Builder().url(url).tag(call.getString("id"));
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
            client = clientFor(request, pin);
        } catch (Exception e) {
            call.reject(e.getMessage() == null ? "请求无效" : e.getMessage());
            return;
        }

        client.newCall(request).enqueue(new Callback() {
            @Override
            public void onFailure(Call c, IOException error) {
                JSObject data = certData(error, pin);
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

    @PluginMethod
    public void cancel(PluginCall call) {
        String id = call.getString("id");
        if (id != null) {
            for (Call c : base.dispatcher().queuedCalls()) if (id.equals(c.request().tag())) c.cancel();
            for (Call c : base.dispatcher().runningCalls()) if (id.equals(c.request().tag())) c.cancel();
        }
        call.resolve();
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
        Request request;
        OkHttpClient client;
        try {
            request = new Request.Builder().url(url).build();
            client = clientFor(request, pin).newBuilder().pingInterval(30, TimeUnit.SECONDS).build();
        } catch (Exception e) {
            call.reject(e.getMessage() == null ? "连接失败" : e.getMessage());
            return;
        }
        WebSocketListener listener = new WebSocketListener() {
            @Override
            public void onOpen(WebSocket webSocket, Response response) {
                if (sockets.get(id) == webSocket) emit(id, "open", null, null);
            }

            @Override
            public void onMessage(WebSocket webSocket, String text) {
                if (sockets.get(id) == webSocket) emit(id, "message", text, null);
            }

            @Override
            public void onClosing(WebSocket webSocket, int code, String reason) {
                webSocket.close(1000, null);
            }

            @Override
            public void onClosed(WebSocket webSocket, int code, String reason) {
                if (sockets.remove(id, webSocket)) emit(id, "close", null, null);
            }

            @Override
            public void onFailure(WebSocket webSocket, Throwable error, Response response) {
                if (sockets.remove(id, webSocket)) emit(id, "close", null, certData(error, pin));
            }
        };
        synchronized (sockets) {
            if (!hasListeners("ws")) {
                call.reject("页面已关闭");
                return;
            }
            WebSocket old = sockets.put(id, client.newWebSocket(request, listener));
            if (old != null) old.cancel();
        }
        call.resolve();
    }

    @PluginMethod
    public void wsClose(PluginCall call) {
        String id = call.getString("id");
        WebSocket socket = id == null ? null : sockets.remove(id);
        if (socket != null) socket.cancel();
        call.resolve();
    }

    // Capacitor clears listeners on WebView reload, even if the Activity survives.
    @Override
    public void removeAllListeners() {
        synchronized (sockets) {
            super.removeAllListeners();
            for (WebSocket socket : sockets.values()) socket.cancel();
            sockets.clear();
        }
    }

    @Override
    protected void handleOnDestroy() {
        removeAllListeners();
        base.dispatcher().cancelAll();
        base.connectionPool().evictAll();
        super.handleOnDestroy();
    }

    // ---- Saving a file (backend export) ---------------------------------------

    @PluginMethod
    public void saveText(PluginCall call) {
        String text = call.getString("text");
        if (text == null) {
            call.reject("没有内容");
            return;
        }
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType(call.getString("mimeType", "application/json"));
        intent.putExtra(Intent.EXTRA_TITLE, call.getString("filename", "export.json"));
        startActivityForResult(call, intent, "saveTextResult");
    }

    @ActivityCallback
    private void saveTextResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        String text = call.getString("text");
        Intent data = result.getData();
        Uri uri = data == null ? null : data.getData();
        JSObject out = new JSObject();
        if (result.getResultCode() != Activity.RESULT_OK || uri == null) {
            out.put("saved", false);
            call.resolve(out);
            return;
        }
        if (text == null) {
            call.reject("导出内容已丢失，请重新导出");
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
