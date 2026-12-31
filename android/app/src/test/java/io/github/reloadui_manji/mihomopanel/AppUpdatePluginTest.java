package io.github.reloadui_manji.mihomopanel;

import static org.junit.Assert.*;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.security.MessageDigest;
import java.util.HexFormat;
import org.junit.Test;

public class AppUpdatePluginTest {
    @Test
    public void rejectsInvalidVersionAndChecksum() {
        String hash = "a".repeat(64);
        assertThrows(IllegalArgumentException.class, () -> new AppUpdatePlugin.Update(0, "0.1.0", hash));
        assertThrows(IllegalArgumentException.class, () -> new AppUpdatePlugin.Update(21, "1.0\nfoo", hash));
        assertThrows(IllegalArgumentException.class, () -> new AppUpdatePlugin.Update(21, "0.1.0.21", "abc"));
    }

    @Test
    public void verifiesTheWholeDownloadAndRejectsTruncatedOrEmptyPackages() throws Exception {
        byte[] apk = new byte[65537];
        apk[apk.length - 1] = 1;
        String hash = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(apk));
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        AppUpdatePlugin.copyVerified(new ByteArrayInputStream(apk), output, hash);
        assertArrayEquals(apk, output.toByteArray());
        for (int length : new int[] { 0, apk.length - 1 }) {
            assertThrows(IOException.class, () ->
                AppUpdatePlugin.copyVerified(new ByteArrayInputStream(apk, 0, length), output, hash));
        }
    }
}
