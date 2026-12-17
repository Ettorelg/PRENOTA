package it.alphasystemsrl.prenota.clienti.update;

import org.junit.Test;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Set;


import static org.junit.Assert.*;

/** Aggiornamento in-app: manifest, confronto versioni, hash, firma, rinvio durante operazioni fiscali. */
public class AppUpdateTest {
    static final String SHA = rep("ab", 32);
    static String rep(String s, int n) { StringBuilder b = new StringBuilder(); for (int i = 0; i < n; i++) b.append(s); return b.toString(); }

    static String manifest(String apkUrl, String sha, int vc, int min) {
        return "{\"packageName\":\"it.alphasystemsrl.prenota.postazione\",\"versionCode\":" + vc + ",\"versionName\":\"0.6.0\",\"apkUrl\":\"" + apkUrl
                + "\",\"sha256\":\"" + sha + "\",\"size\":10,\"notes\":\"Novità\",\"minSupportedVersionCode\":" + min + "}";
    }

    @Test public void parsesManifestAndResolvesRelativeUrl() throws Exception {
        AppUpdate.Manifest m = AppUpdate.parse(manifest("/api/app-updates/postazione/a.apk", SHA.toUpperCase(), 8, 0), "https://prenota.alphasystemsrl.it/api/app-updates/postazione");
        assertEquals("https://prenota.alphasystemsrl.it/api/app-updates/postazione/a.apk", m.apkUrl);
        assertEquals(8, m.versionCode);
        assertEquals("0.6.0", m.versionName);
        assertEquals(SHA, m.sha256);
        assertEquals("Novità", m.notes);
        assertEquals(10, m.size);
    }

    @Test(expected = Exception.class) public void rejectsBadHash() throws Exception {
        AppUpdate.parse(manifest("/a.apk", "123", 8, 0), "https://x/m");
    }

    @Test(expected = Exception.class) public void rejectsNonHttpUrl() throws Exception {
        AppUpdate.parse(manifest("file:///sdcard/a.apk", SHA, 8, 0), null);
    }

    @Test public void comparesVersions() throws Exception {
        AppUpdate.Manifest m = AppUpdate.parse(manifest("/a.apk", SHA, 8, 6), "https://x/m");
        assertTrue(AppUpdate.isNewer(m, 7));
        assertFalse(AppUpdate.isNewer(m, 8));
        assertFalse(AppUpdate.isNewer(m, 9));
        assertFalse(AppUpdate.isNewer(null, 1));
        assertTrue(AppUpdate.isRequired(m, 5));
        assertFalse(AppUpdate.isRequired(m, 6));
    }

    @Test public void signerComparison() throws Exception {
        Set<String> a = AppUpdate.certDigests(new byte[][]{"cert-A".getBytes()});
        Set<String> a2 = AppUpdate.certDigests(new byte[][]{"cert-A".getBytes()});
        Set<String> b = AppUpdate.certDigests(new byte[][]{"cert-B".getBytes()});
        assertTrue(AppUpdate.sameSigners(a, a2));
        assertFalse(AppUpdate.sameSigners(a, b));
        assertFalse(AppUpdate.sameSigners(AppUpdate.certDigests(null), AppUpdate.certDigests(null)));
        assertFalse(AppUpdate.sameSigners(a, AppUpdate.certDigests(new byte[][]{"cert-A".getBytes(), "cert-B".getBytes()})));
    }

    @Test public void defersDuringFiscalOperations() {
        long now = 10_000_000L;
        assertNotNull(AppUpdate.deferReason(true, 0, now));
        assertNotNull(AppUpdate.deferReason(false, now - 60_000, now));
        assertNull(AppUpdate.deferReason(false, now - 180_000, now));
        assertNull(AppUpdate.deferReason(false, 0, now));
    }

    @Test public void sha256OfFile() throws Exception {
        File f = File.createTempFile("apk", ".bin");
        try (OutputStream o = new FileOutputStream(f)) { o.write("abc".getBytes()); }
        assertEquals("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad", AppUpdate.sha256(f));
        f.delete();
    }

    @Test public void downloadVerifiesHashAndSize() throws Exception {
        byte[] body = "PK-fake-apk-0123456789".getBytes(StandardCharsets.UTF_8);
        String sha = AppUpdate.hex(MessageDigest.getInstance("SHA-256").digest(body));
        java.net.ServerSocket srv = new java.net.ServerSocket(0, 50, java.net.InetAddress.getByName("127.0.0.1"));
        Thread t = new Thread(() -> {
            while (!srv.isClosed()) {
                try (java.net.Socket so = srv.accept()) {
                    java.io.BufferedReader r = new java.io.BufferedReader(new java.io.InputStreamReader(so.getInputStream(), StandardCharsets.UTF_8));
                    String line = r.readLine(); String l;
                    while ((l = r.readLine()) != null && !l.isEmpty()) { }
                    String path = line.split(" ")[1];
                    byte[] out = path.equals("/m")
                            ? ("{\"versionCode\":8,\"versionName\":\"0.6.0\",\"apkUrl\":\"/a.apk\",\"sha256\":\"" + sha + "\",\"size\":" + body.length + "}").getBytes(StandardCharsets.UTF_8)
                            : body;
                    OutputStream o = so.getOutputStream();
                    o.write(("HTTP/1.1 200 OK\r\nContent-Length: " + out.length + "\r\nConnection: close\r\n\r\n").getBytes(StandardCharsets.UTF_8));
                    o.write(out); o.flush();
                } catch (Exception ignored) { }
            }
        });
        t.setDaemon(true); t.start();
        File dir = new File(System.getProperty("java.io.tmpdir"), "upd-" + System.nanoTime());
        try {
            String base = "http://127.0.0.1:" + srv.getLocalPort();
            AppUpdate.Manifest m = AppUpdate.fetch(base + "/m");
            assertEquals(base + "/a.apk", m.apkUrl);
            long[] last = new long[1];
            File apk = AppUpdate.download(dir, m, (d, tot) -> last[0] = d);
            assertEquals(body.length, last[0]);
            assertEquals(sha, AppUpdate.sha256(apk));
            m.sha256 = rep("00", 32);
            try { AppUpdate.download(dir, m, null); fail("hash errato accettato"); } catch (Exception e) { assertTrue(e.getMessage().contains("SHA-256")); }
            File[] left = dir.listFiles();
            assertEquals(0, left == null ? 0 : left.length); // file non valido cancellato
        } finally { srv.close(); }
    }
}
