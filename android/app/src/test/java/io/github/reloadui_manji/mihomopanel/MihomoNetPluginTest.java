package io.github.reloadui_manji.mihomopanel;

import static org.junit.Assert.*;

import java.security.MessageDigest;
import java.security.cert.CertificateException;
import java.security.cert.X509Certificate;
import java.util.HexFormat;
import java.util.Locale;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import org.junit.Test;

public class MihomoNetPluginTest {
    private final MihomoNetPlugin plugin = new MihomoNetPlugin();
    private final Request https = new Request.Builder().url("https://localhost/version").build();

    @Test
    public void confirmedFingerprintOnlyAcceptsTheSameCertificate() throws Exception {
        X509Certificate[] roots = plugin.clientFor(https, null).x509TrustManager().getAcceptedIssuers();
        String expected = HexFormat.ofDelimiter(":").withUpperCase().formatHex(
            MessageDigest.getInstance("SHA-256").digest(roots[0].getEncoded())
        );
        assertEquals(expected, MihomoNetPlugin.fingerprint(roots[0]));
        OkHttpClient pinned = plugin.clientFor(https, expected.toLowerCase(Locale.ROOT));
        assertSame(pinned, plugin.clientFor(https, expected));
        assertNotSame(pinned, plugin.clientFor(https, null));
        pinned.x509TrustManager().checkServerTrusted(new X509Certificate[] { roots[0] }, "RSA");
        assertThrows(CertificateException.class, () ->
            pinned.x509TrustManager().checkServerTrusted(new X509Certificate[] { roots[1] }, "RSA")
        );
    }

    @Test
    public void reusesClientsAndExtendsOnlyUpdateTimeouts() throws Exception {
        Request http = new Request.Builder().url("http://localhost/version").build();
        assertSame(plugin.clientFor(http, null), plugin.clientFor(http, "AA:BB"));
        OkHttpClient normal = plugin.clientFor(https, null);
        assertSame(normal, plugin.clientFor(new Request.Builder().url("wss://localhost/logs").build(), ""));
        assertEquals(60_000, normal.readTimeoutMillis());
        for (String path : new String[] { "/upgrade", "/configs/geo" }) {
            Request update = new Request.Builder().url("https://localhost" + path)
                .post(RequestBody.create(new byte[0], null)).build();
            OkHttpClient slow = plugin.clientFor(update, null);
            assertSame(normal.sslSocketFactory(), slow.sslSocketFactory());
            assertSame(normal.connectionPool(), slow.connectionPool());
            assertEquals(300_000, slow.readTimeoutMillis());
        }
    }
}
