package it.alphasystemsrl.prenota.clienti;

import android.os.Build;
import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

import it.alphasystemsrl.prenota.clienti.update.AppUpdateUi;

/** App Alpha Prenota per i clienti: guscio nativo che carica /clienti (saloni, prenotazioni, wallet, profilo). */
public class MainActivity extends BridgeActivity {
    /** Manifest pubblico degli aggiornamenti dell'app Clienti (APK firmato servito dal sito). */
    static final String UPDATE_MANIFEST_URL = "https://prenota.alphasystemsrl.it/api/app-updates/clienti";
    private AppUpdateUi updater;
    private long lastCheck;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(ClientAppPlugin.class);
        super.onCreate(savedInstanceState);
    }

    @Override
    public void onResume() {
        super.onResume();
        // Installata da Google Play: gli aggiornamenti arrivano dallo Store, niente updater interno.
        if (DeepLinks.installedFromPlayStore(this)) return;
        if (updater == null) updater = new AppUpdateUi(this, UPDATE_MANIFEST_URL, null);
        long now = System.currentTimeMillis();
        if (now - lastCheck > 4 * 3600_000L && !"robolectric".equals(Build.FINGERPRINT)) {
            lastCheck = now;
            updater.check(false);
        }
    }
}
