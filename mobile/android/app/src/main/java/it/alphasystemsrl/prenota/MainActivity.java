package it.alphasystemsrl.prenota;

import android.os.Build;

import com.getcapacitor.BridgeActivity;

import it.alphasystemsrl.prenota.update.AppUpdateUi;

public class MainActivity extends BridgeActivity {
    /** Manifest pubblico degli aggiornamenti dell'app Staff (APK firmato servito dal sito). */
    static final String UPDATE_MANIFEST_URL = "https://prenota.alphasystemsrl.it/api/app-updates/staff";
    private AppUpdateUi updater;
    private long lastCheck;

    @Override
    public void onResume() {
        super.onResume();
        if (updater == null) updater = new AppUpdateUi(this, UPDATE_MANIFEST_URL, null);
        // all'avvio e al rientro, al massimo una volta ogni 4 ore (il dialogo "Più tardi" ha lo stesso intervallo)
        long now = System.currentTimeMillis();
        if (now - lastCheck > 4 * 3600_000L && !"robolectric".equals(Build.FINGERPRINT)) {
            lastCheck = now;
            updater.check(false);
        }
    }
}
