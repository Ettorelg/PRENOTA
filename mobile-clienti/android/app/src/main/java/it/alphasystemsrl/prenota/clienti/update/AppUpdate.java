package it.alphasystemsrl.prenota.clienti.update;

import android.annotation.SuppressLint;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.os.Build;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Set;
import java.util.TreeSet;

/**
 * Aggiornamento in-app per APK distribuiti fuori dal Play Store (stessa classe in Postazione e Staff: tenerle allineate, verificato da src/lib/android-updater-sync.test.ts).
 * Flusso: manifest JSON dal server → download in cache con hash SHA-256 → verifica che il certificato
 * di firma dell'APK sia identico a quello dell'app installata → installazione con PackageInstaller.
 * Android chiede comunque conferma all'utente (salvo app installer-of-record su Android 12+).
 */
public final class AppUpdate {
    private AppUpdate() {}

    public static final class Manifest {
        public String packageName, versionName, apkUrl, sha256, notes;
        public int versionCode, minSupportedVersionCode;
        public long size;
    }

    public interface Progress { void update(long done, long total); }

    // ------------------------------------------------------------ logica pura (testata in JVM)

    /** Analizza il manifest; apkUrl relativo viene risolto rispetto all'URL del manifest. */
    public static Manifest parse(String json, String manifestUrl) throws Exception {
        JSONObject o = new JSONObject(json);
        Manifest m = new Manifest();
        m.packageName = o.optString("packageName", "");
        m.versionCode = o.getInt("versionCode");
        m.versionName = o.getString("versionName");
        String url = o.getString("apkUrl");
        m.apkUrl = manifestUrl == null ? url : new URL(new URL(manifestUrl), url).toString();
        m.sha256 = o.getString("sha256").toLowerCase(java.util.Locale.ROOT);
        if (!m.sha256.matches("[0-9a-f]{64}")) throw new Exception("sha256 non valido nel manifest");
        m.size = o.optLong("size", -1);
        m.notes = o.optString("notes", "");
        m.minSupportedVersionCode = o.optInt("minSupportedVersionCode", 0);
        if (!isAllowedUrl(m.apkUrl)) throw new Exception("URL APK non valido: solo https");
        return m;
    }

    /** Solo https; http ammesso unicamente verso localhost/emulatore (test e sviluppo). */
    public static boolean isAllowedUrl(String url) {
        try {
            URL u = new URL(url);
            if ("https".equals(u.getProtocol())) return true;
            if (!"http".equals(u.getProtocol())) return false;
            String h = u.getHost();
            return "localhost".equals(h) || "127.0.0.1".equals(h) || "10.0.2.2".equals(h);
        } catch (Exception e) { return false; }
    }

    public static boolean isNewer(Manifest m, long installedVersionCode) { return m != null && m.versionCode > installedVersionCode; }

    /** Versione installata non più supportata dal server: l'aggiornamento non è rimandabile. */
    public static boolean isRequired(Manifest m, long installedVersionCode) { return m != null && installedVersionCode < m.minSupportedVersionCode; }

    public static String hex(byte[] b) {
        StringBuilder s = new StringBuilder(b.length * 2);
        for (byte x : b) s.append(String.format("%02x", x & 0xff));
        return s.toString();
    }

    public static String sha256(File f) throws Exception {
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        try (InputStream in = new FileInputStream(f)) {
            byte[] buf = new byte[65536];
            int n;
            while ((n = in.read(buf)) > 0) md.update(buf, 0, n);
        }
        return hex(md.digest());
    }

    /** Impronte SHA-256 dei certificati di firma. */
    public static Set<String> certDigests(byte[][] certs) throws Exception {
        Set<String> out = new TreeSet<>();
        if (certs == null) return out;
        for (byte[] c : certs) out.add(hex(MessageDigest.getInstance("SHA-256").digest(c)));
        return out;
    }

    /** Firma accettata solo se l'insieme dei certificati è identico e non vuoto. */
    public static boolean sameSigners(Set<String> installed, Set<String> apk) {
        return installed != null && apk != null && !installed.isEmpty() && installed.equals(apk);
    }

    /**
     * Motivo per rimandare l'installazione (null = si può installare). Un'operazione fiscale in corso
     * (scontrino o chiusura appena avviati) non deve mai essere interrotta dal riavvio dell'app.
     */
    public static String deferReason(boolean fiscalOperationRunning, long lastFiscalStartMs, long nowMs) {
        if (fiscalOperationRunning) return "Operazione fiscale in corso: l'aggiornamento verrà installato al termine.";
        if (lastFiscalStartMs > 0 && nowMs - lastFiscalStartMs < 120_000L) return "Operazione fiscale appena avviata: riprova tra qualche minuto.";
        return null;
    }

    // ------------------------------------------------------------ rete

    public static Manifest fetch(String manifestUrl) throws Exception {
        if (!isAllowedUrl(manifestUrl)) throw new Exception("URL aggiornamenti non valido: solo https");
        HttpURLConnection c = (HttpURLConnection) new URL(manifestUrl).openConnection();
        c.setConnectTimeout(10_000); c.setReadTimeout(15_000);
        c.setRequestProperty("Accept", "application/json");
        c.setUseCaches(false);
        try {
            int code = c.getResponseCode();
            if (code == 404) return null; // nessuna versione pubblicata
            if (code != 200) throw new Exception("Server aggiornamenti: HTTP " + code);
            try (InputStream in = c.getInputStream()) {
                ByteArrayOutputStream b = new ByteArrayOutputStream();
                byte[] buf = new byte[8192]; int n;
                while ((n = in.read(buf)) > 0) { b.write(buf, 0, n); if (b.size() > 65536) throw new Exception("Manifest troppo grande"); }
                return parse(b.toString("UTF-8"), manifestUrl);
            }
        } finally { c.disconnect(); }
    }

    /** Scarica l'APK in cache e ne verifica dimensione e SHA-256; il file è cancellato se non valido. */
    public static File download(File dir, Manifest m, Progress p) throws Exception {
        dir.mkdirs();
        File[] old = dir.listFiles();
        if (old != null) for (File f : old) if (f.getName().endsWith(".apk") || f.getName().endsWith(".part")) f.delete();
        File part = new File(dir, "update-" + m.versionCode + ".part"), apk = new File(dir, "update-" + m.versionCode + ".apk");
        HttpURLConnection c = (HttpURLConnection) new URL(m.apkUrl).openConnection();
        c.setConnectTimeout(15_000); c.setReadTimeout(30_000);
        try {
            if (c.getResponseCode() != 200) throw new Exception("Download non riuscito: HTTP " + c.getResponseCode());
            long total = m.size > 0 ? m.size : c.getContentLength();
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            long done = 0;
            try (InputStream in = c.getInputStream(); OutputStream out = new FileOutputStream(part)) {
                byte[] buf = new byte[65536]; int n;
                while ((n = in.read(buf)) > 0) {
                    out.write(buf, 0, n); md.update(buf, 0, n); done += n;
                    if (m.size > 0 && done > m.size) throw new Exception("File più grande del previsto");
                    if (p != null) p.update(done, total);
                }
            }
            if (m.size > 0 && done != m.size) throw new Exception("Download incompleto");
            if (!hex(md.digest()).equals(m.sha256)) throw new Exception("Verifica SHA-256 fallita: file scartato");
            if (!part.renameTo(apk)) throw new Exception("Impossibile salvare l'aggiornamento");
            return apk;
        } catch (Exception e) {
            part.delete();
            throw e;
        } finally { c.disconnect(); }
    }

    // ------------------------------------------------------------ Android

    public static long installedVersionCode(Context ctx) {
        try {
            PackageInfo pi = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0);
            return Build.VERSION.SDK_INT >= 28 ? pi.getLongVersionCode() : pi.versionCode;
        } catch (Exception e) { return 0; }
    }

    @SuppressWarnings("deprecation")
    @SuppressLint("PackageManagerGetSignatures")
    static byte[][] signers(PackageInfo pi) {
        if (pi == null) return null;
        Signature[] s;
        if (Build.VERSION.SDK_INT >= 28) {
            if (pi.signingInfo == null) return null;
            s = pi.signingInfo.hasMultipleSigners() ? pi.signingInfo.getApkContentsSigners() : pi.signingInfo.getSigningCertificateHistory();
        } else s = pi.signatures;
        if (s == null) return null;
        byte[][] out = new byte[s.length][];
        for (int i = 0; i < s.length; i++) out[i] = s[i].toByteArray();
        return out;
    }

    @SuppressWarnings("deprecation")
    static int signFlags() { return Build.VERSION.SDK_INT >= 28 ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES; }

    /** Verifica package, versione e certificato di firma dell'APK scaricato rispetto all'app installata. */
    @SuppressWarnings("deprecation")
    public static void verifyApk(Context ctx, File apk, Manifest m) throws Exception {
        PackageManager pm = ctx.getPackageManager();
        PackageInfo archive = pm.getPackageArchiveInfo(apk.getAbsolutePath(), signFlags());
        if (archive == null) throw new Exception("APK non leggibile");
        if (!ctx.getPackageName().equals(archive.packageName)) throw new Exception("APK di un'altra app: " + archive.packageName);
        long vc = Build.VERSION.SDK_INT >= 28 ? archive.getLongVersionCode() : archive.versionCode;
        if (vc != m.versionCode) throw new Exception("Versione dell'APK diversa dal manifest");
        if (vc <= installedVersionCode(ctx)) throw new Exception("L'APK non è più recente della versione installata");
        if (Build.VERSION.SDK_INT < 28) { archive.applicationInfo.sourceDir = apk.getAbsolutePath(); archive.applicationInfo.publicSourceDir = apk.getAbsolutePath(); }
        PackageInfo installed = pm.getPackageInfo(ctx.getPackageName(), signFlags());
        if (!sameSigners(certDigests(signers(installed)), certDigests(signers(archive))))
            throw new Exception("Firma dell'APK diversa da quella dell'app installata: aggiornamento rifiutato");
    }

    /** Android 8+: serve il permesso "Installa app sconosciute" per questa app. */
    public static boolean canInstall(Context ctx) {
        return Build.VERSION.SDK_INT < 26 || ctx.getPackageManager().canRequestPackageInstalls();
    }

    public static Intent unknownSourcesSettings(Context ctx) {
        return new Intent(android.provider.Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, android.net.Uri.parse("package:" + ctx.getPackageName()));
    }

    /** Avvia la sessione PackageInstaller; l'esito arriva a {@link Receiver}. */
    public static void install(Context ctx, File apk) throws Exception {
        PackageInstaller installer = ctx.getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        params.setAppPackageName(ctx.getPackageName());
        params.setSize(apk.length());
        if (Build.VERSION.SDK_INT >= 31) params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
        int id = installer.createSession(params);
        PackageInstaller.Session s = installer.openSession(id);
        try {
            try (InputStream in = new FileInputStream(apk); OutputStream out = s.openWrite("base.apk", 0, apk.length())) {
                byte[] buf = new byte[65536]; int n;
                while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                s.fsync(out);
            }
            Intent i = new Intent(ctx, Receiver.class).setPackage(ctx.getPackageName());
            int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
            s.commit(PendingIntent.getBroadcast(ctx, id, i, flags).getIntentSender());
        } catch (Exception e) {
            s.abandon();
            throw e;
        } finally { s.close(); }
    }

    /** Ultimo errore d'installazione riportato dal sistema (letto dalla UI). */
    public static volatile String lastInstallError;

    public static final class Receiver extends BroadcastReceiver {
        @Override public void onReceive(Context ctx, Intent intent) {
            int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
            if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
                Intent confirm = intent.getParcelableExtra(Intent.EXTRA_INTENT);
                if (confirm != null) { confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK); ctx.startActivity(confirm); }
            } else if (status != PackageInstaller.STATUS_SUCCESS) {
                lastInstallError = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE);
                android.widget.Toast.makeText(ctx, "Aggiornamento non installato" + (lastInstallError == null ? "" : ": " + lastInstallError), android.widget.Toast.LENGTH_LONG).show();
            }
        }
    }
}
