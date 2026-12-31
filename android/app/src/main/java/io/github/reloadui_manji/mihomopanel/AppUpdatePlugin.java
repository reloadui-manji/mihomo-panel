package io.github.reloadui_manji.mihomopanel;

import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.activity.result.ActivityResult;
import androidx.core.content.FileProvider;
import androidx.core.content.pm.PackageInfoCompat;
import androidx.lifecycle.Lifecycle;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okio.ByteString;
import org.json.JSONObject;

@CapacitorPlugin(name = "AppUpdate")
public class AppUpdatePlugin extends Plugin {
    // The WebView and the connected mihomo server cannot choose the download source.
    private static final String BASE = "https://reloadui-manji.github.io/mihomo-panel/";
    private static final int SIGNING_FLAGS = Build.VERSION.SDK_INT >= 28
        ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES;
    private final OkHttpClient client = new OkHttpClient.Builder()
        .followRedirects(false)
        .callTimeout(3, TimeUnit.MINUTES)
        .build();
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private volatile Update available;
    private Runnable pendingInstall;

    record Update(int code, String name, String sha256) {
        Update {
            if (code <= 0 || !name.matches("[0-9]+(\\.[0-9]+){1,3}") || !sha256.matches("[0-9a-f]{64}")) {
                throw new IllegalArgumentException("应用版本信息无效");
            }
        }
    }

    private Response get(String file) throws IOException {
        Request request = new Request.Builder().url(BASE + file).header("Cache-Control", "no-cache").build();
        Response response = client.newCall(request).execute();
        if (response.code() != 200 || response.body() == null) {
            response.close();
            throw new IOException("无法获取应用更新，请稍后重试");
        }
        return response;
    }

    private PackageInfo installed() throws PackageManager.NameNotFoundException {
        return getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), SIGNING_FLAGS);
    }

    @PluginMethod
    public void check(PluginCall call) {
        worker.execute(() -> {
            available = null;
            try (Response response = get("app-update.json")) {
                if (response.body().source().request(4097)) throw new IOException("应用版本信息过长");
                JSONObject data = new JSONObject(response.body().string());
                Update update = new Update(data.getInt("versionCode"), data.getString("versionName"), data.getString("sha256"));
                PackageInfo current = installed();
                JSObject result = new JSObject();
                result.put("current", current.versionName);
                if (update.code() > PackageInfoCompat.getLongVersionCode(current)) {
                    available = update;
                    result.put("latest", update.name());
                    result.put("needsPermission", !getContext().getPackageManager().canRequestPackageInstalls());
                }
                call.resolve(result);
            } catch (Exception e) {
                call.reject("检查应用更新失败，请检查网络后重试", e);
            }
        });
    }

    @PluginMethod
    public void install(PluginCall call) {
        if (available == null) {
            call.reject("请重新检查应用更新");
            return;
        }
        if (getContext().getPackageManager().canRequestPackageInstalls()) {
            download(call);
            return;
        }
        Intent settings = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
            Uri.parse("package:" + getContext().getPackageName()));
        getActivity().runOnUiThread(() -> {
            try {
                startActivityForResult(call, settings, "permissionResult");
            } catch (RuntimeException e) {
                call.reject("请在系统设置中允许本应用安装未知应用后重试", e);
            }
        });
    }

    @ActivityCallback
    private void permissionResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (!getContext().getPackageManager().canRequestPackageInstalls()) {
            call.reject("未允许安装应用，已取消更新");
            return;
        }
        download(call);
    }

    static void copyVerified(InputStream input, OutputStream output, String expected) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        byte[] bytes = new byte[32768];
        int total = 0;
        int n;
        while ((n = input.read(bytes)) != -1) {
            total += n;
            if (total > 64 * 1024 * 1024) throw new IOException("安装包过大");
            digest.update(bytes, 0, n);
            output.write(bytes, 0, n);
        }
        if (total == 0 || !ByteString.of(digest.digest()).hex().equals(expected)) {
            throw new IOException("安装包校验失败，请重新检查更新");
        }
    }

    private static Signature[] signers(PackageInfo info) {
        if (Build.VERSION.SDK_INT < 28) return info.signatures;
        return info.signingInfo == null ? null : info.signingInfo.getApkContentsSigners();
    }

    private void verifyPackage(File apk, Update update) throws Exception {
        PackageInfo current = installed();
        PackageInfo next = getContext().getPackageManager().getPackageArchiveInfo(apk.getPath(), SIGNING_FLAGS);
        if (next == null || !current.packageName.equals(next.packageName)
            || PackageInfoCompat.getLongVersionCode(next) != update.code()
            || update.code() <= PackageInfoCompat.getLongVersionCode(current)
            || !update.name().equals(next.versionName)) {
            throw new IOException("安装包与应用或版本不匹配");
        }
        Signature[] trusted = signers(current);
        if (trusted == null || trusted.length == 0 || !Arrays.equals(trusted, signers(next))) {
            throw new IOException("安装包签名与当前应用不一致，已停止更新");
        }
    }

    private void download(PluginCall call) {
        Update update = available;
        available = null;
        if (update == null) {
            call.reject("请重新检查应用更新");
            return;
        }
        worker.execute(() -> {
            File apk = new File(getContext().getCacheDir(), "mihomo-panel.apk");
            try {
                try (Response response = get("mihomo-panel.apk?v=" + update.code());
                     FileOutputStream out = new FileOutputStream(apk)) {
                    copyVerified(response.body().byteStream(), out, update.sha256());
                }
                verifyPackage(apk, update);
                getActivity().runOnUiThread(() -> {
                    if (getActivity().getLifecycle().getCurrentState() == Lifecycle.State.RESUMED) {
                        openInstaller(call, apk);
                    } else {
                        pendingInstall = () -> openInstaller(call, apk);
                    }
                });
            } catch (Exception e) {
                apk.delete();
                call.reject("更新应用失败，" + e.getMessage(), e);
            }
        });
    }

    private void openInstaller(PluginCall call, File apk) {
        try {
            Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", apk);
            Intent intent = new Intent(Intent.ACTION_VIEW)
                .setDataAndType(uri, "application/vnd.android.package-archive")
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            getActivity().startActivity(intent);
            call.resolve();
        } catch (RuntimeException e) {
            call.reject("无法打开系统安装程序", e);
        }
    }

    @Override
    protected void handleOnResume() {
        if (pendingInstall != null) {
            pendingInstall.run();
            pendingInstall = null;
        }
    }

    @Override
    protected void handleOnDestroy() {
        pendingInstall = null;
        client.dispatcher().cancelAll();
        worker.shutdownNow();
    }
}
