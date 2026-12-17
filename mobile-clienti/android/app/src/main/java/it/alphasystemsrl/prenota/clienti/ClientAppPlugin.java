package it.alphasystemsrl.prenota.clienti;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Informazioni sull'app nativa per la parte web: senza Firebase configurato le push native vanno nascoste. */
@CapacitorPlugin(name = "ClientApp")
public class ClientAppPlugin extends Plugin {
    @PluginMethod
    public void info(PluginCall call) {
        JSObject result = new JSObject();
        result.put("fcm", fcmConfigured());
        result.put("versionName", BuildConfig.VERSION_NAME);
        result.put("versionCode", BuildConfig.VERSION_CODE);
        call.resolve(result);
    }

    private boolean fcmConfigured() {
        // Il plugin google-services genera la risorsa "google_app_id" solo se il client Firebase esiste.
        return getContext().getResources().getIdentifier("google_app_id", "string", getContext().getPackageName()) != 0;
    }
}
