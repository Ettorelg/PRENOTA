package it.alphaprenota.postazione;

import android.content.Context;
import android.print.PrintAttributes;
import android.print.PrintManager;
import android.util.Base64;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.Switch;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;

import static it.alphaprenota.postazione.Ui.*;

/** Consenso informato (v7): firma del cliente sul tablet, elenco e stampa/PDF dei consensi firmati. */
final class Consents {
    private Consents() {}
    static WebView lastPrintView;

    static JSONObject template(Engine e, String kind) {
        JSONObject s = e.snapshot();
        JSONArray t = s == null ? null : s.optJSONArray("consentTemplates");
        if (t == null) return null;
        for (int i = 0; i < t.length(); i++) { JSONObject x = t.optJSONObject(i); if (x != null && kind.equals(x.optString("kind"))) return x; }
        return null;
    }

    /** Tipo di consenso richiesto dal servizio dell'appuntamento (null se non richiesto). */
    static String requiredKind(Engine e, JSONObject appt) {
        if (appt == null || e.apiVersion() < 7) return null;
        JSONObject svc = e.find("services", appt.optString("serviceId"));
        if (svc == null || !svc.optBoolean("requiresConsent")) return null;
        String k = Ui.str(svc, "consentKind");
        return k.isEmpty() ? "TATTOO" : k;
    }

    /** Serve la firma prima di iniziare il servizio. */
    static boolean missing(Engine e, JSONObject appt) { return requiredKind(e, appt) != null && !appt.optBoolean("consentSigned"); }

    static void sign(MainActivity m, String customerId, String appointmentId, String kind, Runnable done) {
        Engine e = m.engine;
        JSONObject t = template(e, kind);
        if (t == null) { m.alert("Consenso", "Modello di consenso non disponibile: sincronizza la postazione."); return; }
        JSONObject c = e.find("customers", customerId);
        MainActivity.Sheet sh = m.newSheet(t.optString("title"));
        sh.box.setTag("consent-sheet");
        sh.box.addView(text(m, (c == null ? "" : c.optString("name") + " · ") + "modello versione " + t.optInt("version"), 14, MUTED, false));
        for (String p : t.optString("body").split("\n\n")) { TextView tv = text(m, p.trim(), 15, TEXT, false); tv.setPadding(0, dp(m, 6), 0, 0); sh.box.addView(tv); }
        JSONArray qs = t.optJSONArray("questions");
        List<Switch> answers = new ArrayList<>();
        if (qs != null && qs.length() > 0) {
            m.sectionTitle(sh.box, "Stato di salute");
            sh.box.addView(text(m, "Attiva l'interruttore per rispondere Sì.", 14, MUTED, false));
            for (int i = 0; i < qs.length(); i++) {
                Switch sw = new Switch(m);
                sw.setText(qs.optString(i));
                sw.setTextSize(15);
                sw.setMinHeight(dp(m, 48));
                sw.setTag("consent-q-" + i);
                sh.box.addView(sw, lp(-1, -2));
                answers.add(sw);
            }
        }
        m.sectionTitle(sh.box, "Firma");
        EditText signer = m.field(sh.box, "Nome e cognome di chi firma", c == null ? "" : c.optString("name"), MainActivity.T_TEXT);
        signer.setTag("consent-signer");
        CheckBox minor = new CheckBox(m);
        minor.setText("Cliente minorenne: firma il genitore o tutore");
        minor.setTextSize(15);
        minor.setMinHeight(dp(m, 48));
        minor.setTag("consent-minor");
        sh.box.addView(minor);
        LinearLayout guardianBox = vbox(m);
        EditText guardian = m.field(guardianBox, "Nome del genitore o tutore", "", MainActivity.T_TEXT);
        guardian.setTag("consent-guardian");
        guardianBox.setVisibility(android.view.View.GONE);
        sh.box.addView(guardianBox, lp(-1, -2));
        minor.setOnCheckedChangeListener((v, on) -> guardianBox.setVisibility(on ? android.view.View.VISIBLE : android.view.View.GONE));
        SignaturePad pad = new SignaturePad(m);
        pad.setTag("consent-pad");
        sh.box.addView(text(m, "Firma qui sotto con il dito o la penna", 14, MUTED, false));
        sh.box.addView(pad, lp(-1, dp(m, tablet(m) ? 240 : 180)));
        TextView privacy = text(m, t.optString("privacyNotice"), 12, MUTED, false);
        privacy.setPadding(0, dp(m, 8), 0, 0);
        sh.box.addView(privacy);
        TextView err = text(m, "", 15, DANGER, false);
        err.setTag("consent-error");
        sh.box.addView(err);
        LinearLayout buttons = hbox(m);
        Button clear = secondary(m, "Cancella firma");
        clear.setTag("consent-clear");
        clear.setOnClickListener(v -> pad.clear());
        buttons.addView(clear, weight(1));
        buttons.addView(gap(m, 8));
        Button save = primary(m, "Firma e salva");
        save.setTag("consent-save");
        buttons.addView(save, weight(1));
        sh.box.addView(buttons, lpm(-1, -2, dp(m, 8)));
        save.setOnClickListener(v -> {
            String name = signer.getText().toString().trim();
            if (name.length() < 2) { err.setText("Inserisci il nome di chi firma."); return; }
            if (minor.isChecked() && guardian.getText().toString().trim().length() < 2) { err.setText("Inserisci il nome del genitore o tutore."); return; }
            if (pad.isEmpty()) { err.setText("Manca la firma."); return; }
            try {
                JSONArray ans = new JSONArray();
                for (int i = 0; i < answers.size(); i++) ans.put(new JSONObject().put("question", qs.optString(i)).put("answer", answers.get(i).isChecked()));
                JSONObject d = new JSONObject().put("recordId", Crypto.uuid()).put("customerId", customerId)
                    .put("templateId", t.optString("id")).put("templateVersion", t.optInt("version")).put("answers", ans)
                    .put("signerName", name).put("minor", minor.isChecked()).put("signedAt", Instant.now().toString())
                    .put("signaturePng", Base64.encodeToString(pad.toPng(), Base64.NO_WRAP));
                if (appointmentId != null) d.put("appointmentId", appointmentId);
                if (minor.isChecked()) d.put("guardianName", guardian.getText().toString().trim());
                e.enqueue("consent.sign", d);
                m.toast("Consenso firmato");
                sh.dialog.dismiss();
                if (done != null) done.run();
            } catch (Exception ex) { err.setText(ex.getMessage()); }
        });
        m.closeButton(sh);
        sh.dialog.show();
    }

    /** Consensi firmati del cliente (dal server) con apertura per stampa/PDF. */
    static void list(MainActivity m, String customerId) {
        Engine e = m.engine;
        JSONObject c = e.find("customers", customerId);
        MainActivity.Sheet sh = m.newSheet("Consensi · " + (c == null ? "Cliente" : c.optString("name")));
        LinearLayout body = vbox(m);
        sh.box.addView(body);
        body.addView(text(m, "Caricamento dal server…", 14, MUTED, false));
        if (e.can("clienti.edit") && (template(e, "TATTOO") != null || template(e, "GROOMING") != null)) {
            Grid g = new Grid(m, 140, 6, 4);
            // v8: consenso toelettatura; per le categorie animali si mostra solo quello
            String[] kinds = Pets.enabled(e) ? new String[]{"GROOMING"} : new String[]{"TATTOO", "PIERCING"};
            for (String k : kinds) if (template(e, k) != null)
                g.addView(ApptSheet.btn(m, "Firma " + ("TATTOO".equals(k) ? "tatuaggio" : "PIERCING".equals(k) ? "piercing" : "toelettatura"), () -> { sh.dialog.dismiss(); sign(m, customerId, null, k, null); }));
            sh.box.addView(g, lpm(-1, -2, dp(m, 4)));
        }
        m.closeButton(sh);
        sh.dialog.show();
        e.read("/api/postazioni/clienti/" + Engine.q(customerId), (r, err) -> {
            body.removeAllViews();
            if (err != null) { body.addView(text(m, "Consensi non disponibili: " + MainActivity.friendly(err), 14, MUTED, false)); return; }
            JSONArray list = r.optJSONArray("consents");
            if (list == null || list.length() == 0) { body.addView(text(m, "Nessun consenso firmato.", 14, MUTED, false)); return; }
            for (int i = 0; i < list.length(); i++) {
                JSONObject x = list.optJSONObject(i);
                String when = x.optString("signedAt");
                try { when = java.time.format.DateTimeFormatter.ofPattern("dd/MM/yyyy HH:mm").format(Instant.parse(when).atZone(e.zone())); } catch (Exception ignored) {}
                Button b = secondary(m, x.optString("title") + " · " + when);
                b.setTag("consent-open-" + i);
                b.setOnClickListener(v -> open(m, x.optString("id")));
                body.addView(b, lpm(-1, -2, dp(m, 3)));
            }
        });
    }

    static void open(MainActivity m, String id) {
        m.engine.read("/api/postazioni/consensi/" + Engine.q(id), (r, err) -> {
            if (err != null) { m.toast("Consenso non disponibile: " + MainActivity.friendly(err)); return; }
            WebView w = new WebView(m);
            lastPrintView = w;
            w.setWebViewClient(new WebViewClient() {
                @Override public void onPageFinished(WebView view, String url) {
                    try {
                        PrintManager pm = (PrintManager) m.getSystemService(Context.PRINT_SERVICE);
                        pm.print("Consenso", view.createPrintDocumentAdapter("Consenso"), new PrintAttributes.Builder().setMediaSize(PrintAttributes.MediaSize.ISO_A4).build());
                    } catch (Exception ex) { m.toast("Stampa non disponibile: " + ex.getMessage()); }
                }
            });
            w.loadDataWithBaseURL("https://localhost/", r.optString("html"), "text/html", "UTF-8", null);
        });
    }
}
