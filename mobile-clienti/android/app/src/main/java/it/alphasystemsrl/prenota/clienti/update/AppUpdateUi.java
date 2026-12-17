package it.alphasystemsrl.prenota.clienti.update;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.SharedPreferences;
import android.os.Handler;
import android.os.Looper;
import android.widget.ProgressBar;
import android.widget.Toast;

import java.io.File;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Dialoghi nativi dell'aggiornamento in-app (stessa classe in Postazione e Staff: tenerle allineate). */
public final class AppUpdateUi {
    /** Ritorna un motivo per rimandare l'installazione, o null. */
    public interface Gate { String busyReason(); }

    private final Activity activity;
    private final String manifestUrl;
    private final Gate gate;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private final SharedPreferences prefs;
    private boolean busy;
    private AlertDialog shown;
    private AppUpdate.Manifest pendingInstall;
    private File pendingFile;

    public AppUpdateUi(Activity activity, String manifestUrl, Gate gate) {
        this.activity = activity; this.manifestUrl = manifestUrl; this.gate = gate;
        this.prefs = activity.getSharedPreferences("app_update", Activity.MODE_PRIVATE);
    }

    public String manifestUrl() { return manifestUrl; }

    /**
     * Controlla il manifest. In modalità automatica non disturba se la stessa versione è stata
     * rimandata ("Più tardi") meno di 4 ore fa, salvo aggiornamento obbligatorio.
     */
    public void check(final boolean manual) {
        if (busy) { if (manual) toast("Controllo aggiornamenti già in corso"); return; }
        if (shown != null && shown.isShowing()) return;
        busy = true;
        io.execute(() -> {
            AppUpdate.Manifest m = null; Exception err = null;
            try { m = AppUpdate.fetch(manifestUrl); } catch (Exception e) { err = e; }
            final AppUpdate.Manifest fm = m; final Exception fe = err;
            main.post(() -> {
                busy = false;
                if (activity.isFinishing()) return;
                long installed = AppUpdate.installedVersionCode(activity);
                if (fe != null) { if (manual) toast("Controllo aggiornamenti non riuscito: " + fe.getMessage()); return; }
                if (!AppUpdate.isNewer(fm, installed)) { if (manual) toast("L'app è aggiornata"); return; }
                boolean required = AppUpdate.isRequired(fm, installed);
                long snoozed = prefs.getLong("snooze_" + fm.versionCode, 0);
                if (!manual && !required && System.currentTimeMillis() - snoozed < 4 * 3600_000L) return;
                offer(fm, required);
            });
        });
    }

    /** Se un'installazione era stata rimandata per un'operazione fiscale, riprova ora. */
    public void resumeDeferred() {
        if (pendingInstall != null && pendingFile != null && pendingFile.exists()) installNow(pendingInstall, pendingFile);
    }

    void offer(AppUpdate.Manifest m, boolean required) {
        String msg = "Versione " + m.versionName + " pronta da installare."
                + (m.notes == null || m.notes.isEmpty() ? "" : "\n\nNovità:\n" + m.notes)
                + (m.size > 0 ? "\n\nDimensione: " + (m.size / 1048576) + "," + ((m.size % 1048576) * 10 / 1048576) + " MB" : "")
                + "\n\nAndroid chiederà di confermare l'installazione. I dati dell'app restano invariati.";
        AlertDialog.Builder b = new AlertDialog.Builder(activity)
                .setTitle(required ? "Aggiornamento obbligatorio" : "Aggiornamento disponibile " + m.versionName)
                .setMessage(msg)
                .setCancelable(!required)
                .setPositiveButton("Aggiorna ora", (d, w) -> start(m));
        if (!required) b.setNegativeButton("Più tardi", (d, w) -> prefs.edit().putLong("snooze_" + m.versionCode, System.currentTimeMillis()).apply());
        shown = b.show();
    }

    void start(AppUpdate.Manifest m) {
        String reason = gate == null ? null : gate.busyReason();
        if (reason != null) { new AlertDialog.Builder(activity).setTitle("Aggiornamento rimandato").setMessage(reason).setPositiveButton("OK", null).show(); return; }
        if (!AppUpdate.canInstall(activity)) {
            shown = new AlertDialog.Builder(activity).setTitle("Permesso richiesto")
                    .setMessage("Per installare gli aggiornamenti consenti a questa app di \"installare app sconosciute\". Dopo averlo attivato torna qui e tocca di nuovo \"Aggiorna ora\".")
                    .setNegativeButton("Annulla", null)
                    .setPositiveButton("Apri impostazioni", (d, w) -> {
                        try { activity.startActivity(AppUpdate.unknownSourcesSettings(activity)); } catch (Exception e) { toast("Apri Impostazioni › App › Installa app sconosciute"); }
                    }).show();
            return;
        }
        final ProgressBar bar = new ProgressBar(activity, null, android.R.attr.progressBarStyleHorizontal);
        bar.setMax(1000);
        int pad = (int) (20 * activity.getResources().getDisplayMetrics().density);
        bar.setPadding(pad, pad, pad, pad);
        final AlertDialog progress = new AlertDialog.Builder(activity).setTitle("Download aggiornamento " + m.versionName).setView(bar).setCancelable(false).show();
        shown = progress;
        io.execute(() -> {
            File apk = null; Exception err = null;
            try {
                apk = AppUpdate.download(new File(activity.getCacheDir(), "updates"), m, (done, total) -> {
                    if (total > 0) main.post(() -> bar.setProgress((int) (done * 1000 / total)));
                });
                AppUpdate.verifyApk(activity, apk, m);
            } catch (Exception e) { err = e; if (apk != null) apk.delete(); }
            final File fa = apk; final Exception fe = err;
            main.post(() -> {
                try { progress.dismiss(); } catch (Exception ignored) {}
                if (fe != null) { new AlertDialog.Builder(activity).setTitle("Aggiornamento non riuscito").setMessage(fe.getMessage()).setPositiveButton("OK", null).show(); return; }
                installNow(m, fa);
            });
        });
    }

    void installNow(AppUpdate.Manifest m, File apk) {
        String reason = gate == null ? null : gate.busyReason();
        if (reason != null) { pendingInstall = m; pendingFile = apk; toast(reason); return; }
        pendingInstall = null; pendingFile = null;
        io.execute(() -> {
            try { AppUpdate.install(activity, apk); }
            catch (Exception e) { main.post(() -> toast("Installazione non avviata: " + e.getMessage())); }
        });
    }

    void toast(String s) { Toast.makeText(activity, s, Toast.LENGTH_LONG).show(); }
}
