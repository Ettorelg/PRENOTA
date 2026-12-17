package it.alphaprenota.postazione;

import android.content.Context;
import android.print.PrintAttributes;
import android.print.PrintManager;
import android.text.InputType;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.Spinner;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

import static it.alphaprenota.postazione.Ui.*;

/** Scheda tecnica del cliente: voci datate per tipo (storico), aggiunta/modifica/eliminazione, stampa o PDF. Dati da GET /clienti/{id} (v6). */
final class TechCard {
    private TechCard() {}

    static final String[] DEFAULT_TYPES = {"Allergie e sensibilità", "Colore", "Mantenimento", "Prodotti utilizzati", "Struttura/stato capello", "Tecnica eseguita"};

    static void show(MainActivity m, String customerId) { show(m, customerId, null); }

    /** v8: con petId la scheda è dell'animale (categorie toelettatura/pensione): solo le sue voci, salvate col suo id. */
    static void show(MainActivity m, String customerId, String petId) {
        Engine e = m.engine;
        JSONObject c = e.find("customers", customerId);
        JSONObject pet = petId == null ? null : e.find("pets", petId);
        MainActivity.Sheet sh = m.newSheet(e.label("techCard", "Scheda tecnica") + " · " + (pet != null ? Pets.label(pet) + " (" + (c == null ? "" : c.optString("name")) + ")" : c == null ? "Cliente" : c.optString("name")));
        LinearLayout body = vbox(m);
        sh.box.addView(body);
        body.addView(text(m, "Caricamento dal server…", 14, MUTED, false));
        m.closeButton(sh);
        sh.dialog.show();
        e.read("/api/postazioni/clienti/" + Engine.q(customerId), (r, err) -> {
            body.removeAllViews();
            if (err != null) { body.addView(text(m, "Scheda non disponibile: " + MainActivity.friendly(err), 14, MUTED, false)); return; }
            if (petId != null) r = onlyPet(r, petId);
            fill(m, sh, body, customerId, r, petId);
        });
    }

    static List<String> types(JSONObject r, JSONObject snapshot) {
        Set<String> out = new LinkedHashSet<>();
        JSONArray t = r == null ? null : r.optJSONArray("techTypes");
        if (t == null && snapshot != null) t = snapshot.optJSONArray("techTypes");
        if (t != null) for (int i = 0; i < t.length(); i++) out.add(t.optString(i));
        if (out.isEmpty()) for (String d : DEFAULT_TYPES) out.add(d);
        JSONArray en = r == null ? null : r.optJSONArray("techEntries");
        if (en != null) for (int i = 0; i < en.length(); i++) out.add(en.optJSONObject(i).optString("type"));
        return new ArrayList<>(out);
    }

    static List<JSONObject> entries(JSONObject r, String type) {
        List<JSONObject> out = new ArrayList<>();
        JSONArray en = r.optJSONArray("techEntries");
        if (en != null) for (int i = 0; i < en.length(); i++) { JSONObject x = en.optJSONObject(i); if (type.equals(x.optString("type"))) out.add(x); }
        out.sort((a, b) -> b.optString("date").compareTo(a.optString("date")));
        return out;
    }

    static String day(String iso) { String[] p = iso.split("-"); return p.length == 3 ? p[2] + "/" + p[1] + "/" + p[0] : iso; }

    static JSONObject onlyPet(JSONObject r, String petId) {
        try {
            JSONArray en = r.optJSONArray("techEntries"), out = new JSONArray();
            if (en != null) for (int i = 0; i < en.length(); i++) { JSONObject x = en.optJSONObject(i); if (x != null && petId.equals(str(x, "petId"))) out.put(x); }
            return new JSONObject(r.toString()).put("techEntries", out);
        } catch (Exception ex) { return r; }
    }

    static void fill(MainActivity m, MainActivity.Sheet sh, LinearLayout body, String customerId, JSONObject r) { fill(m, sh, body, customerId, r, null); }

    static void fill(MainActivity m, MainActivity.Sheet sh, LinearLayout body, String customerId, JSONObject r, String petId) {
        boolean edit = m.engine.can("clienti.edit");
        List<String> types = types(r, m.engine.snapshot());
        LinearLayout tools = hbox(m);
        Button print = secondary(m, "Stampa / PDF");
        print.setTag("tech-print");
        print.setOnClickListener(v -> print(m, r, types));
        tools.addView(print, weight(1));
        if (edit) {
            tools.addView(gap(m, 8));
            Button add = primary(m, "+ Nuova voce");
            add.setTag("tech-add");
            add.setOnClickListener(v -> editor(m, sh, customerId, petId, types, null, null));
            tools.addView(add, weight(1));
        }
        body.addView(tools, lpm(-1, -2, dp(m, 2)));
        for (String type : types) {
            TextView h = m.sectionTitle(body, type);
            h.setTextSize(17);
            List<JSONObject> list = entries(r, type);
            if (list.isEmpty()) body.addView(text(m, "Nessuna voce", 14, MUTED, false));
            for (JSONObject x : list) {
                LinearLayout row = vbox(m);
                row.setPadding(dp(m, 10), dp(m, 8), dp(m, 10), dp(m, 8));
                row.setBackground(round(WHITE, dp(m, 8), dp(m, 1), LINE));
                row.addView(text(m, day(x.optString("date")) + (str(x, "author").isEmpty() ? "" : "  ·  " + str(x, "author")), 13, MUTED, false));
                row.addView(text(m, x.optString("text"), 16, TEXT, false));
                if (edit) row.setOnClickListener(v -> editor(m, sh, customerId, petId, types, type, x));
                LinearLayout.LayoutParams p = lp(-1, -2); p.bottomMargin = dp(m, 6);
                body.addView(row, p);
            }
            if (edit) {
                TextView add = text(m, "+ Aggiungi " + type.toLowerCase(java.util.Locale.ITALY), 15, BRAND, true);
                add.setPadding(0, dp(m, 6), 0, dp(m, 10));
                add.setMinHeight(dp(m, 44));
                add.setOnClickListener(v -> editor(m, sh, customerId, petId, types, type, null));
                body.addView(add);
            }
        }
    }

    static void editor(MainActivity m, MainActivity.Sheet parent, String customerId, String petId, List<String> types, String type, JSONObject entry) {
        MainActivity.Sheet sh = m.newSheet(entry == null ? "Nuova voce" : "Modifica voce");
        Spinner sp = m.spinner(types);
        int sel = types.indexOf(entry != null ? entry.optString("type") : type);
        if (sel >= 0) sp.setSelection(sel);
        sh.box.addView(m.label("Tipo"));
        sh.box.addView(sp, lp(-1, dp(m, 52)));
        final LocalDate[] date = {entry == null ? LocalDate.now(m.engine.zone()) : LocalDate.parse(entry.optString("date"))};
        sh.box.addView(m.label("Data"));
        Button dateBtn = secondary(m, day(date[0].toString()));
        dateBtn.setOnClickListener(v -> m.pickDate(date[0], d -> { date[0] = d; dateBtn.setText(day(d.toString())); }));
        sh.box.addView(dateBtn, lp(-1, -2));
        EditText txt = m.field(sh.box, "Descrizione", entry == null ? "" : entry.optString("text"), MainActivity.T_TEXT | InputType.TYPE_TEXT_FLAG_MULTI_LINE);
        txt.setMinLines(3);
        txt.setTag("tech-text");
        TextView err = text(m, "", 15, DANGER, false);
        sh.box.addView(err);
        LinearLayout buttons = hbox(m);
        if (entry != null) {
            Button del = secondary(m, "Elimina");
            del.setTextColor(DANGER);
            del.setOnClickListener(v -> m.confirm("Elimina voce", "Eliminare questa voce della scheda tecnica?", "Elimina", () ->
                    send(m, "customer.tech.delete", CustomerScreens.json("entryId", entry.optString("id")), sh, parent, customerId, petId, err)));
            buttons.addView(del, weight(1));
            buttons.addView(gap(m, 8));
        }
        Button save = primary(m, "Salva");
        save.setOnClickListener(v -> {
            String t = txt.getText().toString().trim();
            if (t.isEmpty()) { err.setText("Scrivi la descrizione"); return; }
            try {
                JSONObject d = new JSONObject().put("customerId", customerId).put("type", types.get(sp.getSelectedItemPosition())).put("date", date[0].toString()).put("text", t)
                        .put("entryId", entry == null ? Crypto.uuid() : entry.optString("id"));
                if (petId != null) d.put("petId", petId);
                send(m, "customer.tech.save", d, sh, parent, customerId, petId, err);
            } catch (Exception ex) { err.setText(ex.getMessage()); }
        });
        buttons.addView(save, weight(2));
        sh.box.addView(buttons, lpm(-1, -2, dp(m, 4)));
        m.closeButton(sh);
        sh.dialog.show();
    }

    /** Invio diretto (serve la connessione: la scheda tecnica vive sul server), poi ricarica. */
    static void send(MainActivity m, String type, JSONObject d, MainActivity.Sheet sh, MainActivity.Sheet parent, String customerId, String petId, TextView err) {
        m.engine.submit(type, d, (r, ex) -> {
            if (ex != null) { err.setText(MainActivity.friendly(ex)); return; }
            if (!r.optBoolean("ok")) { err.setText(r.optString("error")); return; }
            sh.dialog.dismiss();
            parent.dialog.dismiss();
            m.toast("Scheda tecnica aggiornata");
            show(m, customerId, petId);
        });
    }

    static String html(String business, String customer, List<String> types, JSONObject r) {
        StringBuilder b = new StringBuilder("<!doctype html><html lang=\"it\"><head><meta charset=\"utf-8\"><style>body{font-family:sans-serif;margin:24px;color:#222}h1{font-size:20px;margin:0}h2{font-size:15px;border-bottom:1px solid #999;margin:18px 0 6px}table{width:100%;border-collapse:collapse}td{padding:4px;vertical-align:top;border-bottom:1px solid #eee;font-size:13px}td.d{width:90px;white-space:nowrap}.m{color:#777;font-size:13px}</style></head><body>");
        b.append("<h1>Scheda tecnica · ").append(esc(customer)).append("</h1><p class=\"m\">").append(esc(business)).append("</p>");
        for (String t : types) {
            b.append("<h2>").append(esc(t)).append("</h2>");
            List<JSONObject> list = entries(r, t);
            if (list.isEmpty()) { b.append("<p class=\"m\">Nessuna voce.</p>"); continue; }
            b.append("<table>");
            for (JSONObject x : list) b.append("<tr><td class=\"d\">").append(day(x.optString("date"))).append("</td><td>").append(esc(x.optString("text")).replace("\n", "<br>")).append("</td></tr>");
            b.append("</table>");
        }
        return b.append("</body></html>").toString();
    }

    static String esc(String s) { return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace("\"", "&quot;"); }

    static WebView lastPrintView; // riferimento vivo fino alla fine della stampa

    static void print(MainActivity m, JSONObject r, List<String> types) {
        JSONObject cu = r.optJSONObject("customer");
        String name = cu == null ? "Cliente" : cu.optString("name");
        WebView w = new WebView(m);
        lastPrintView = w;
        w.setWebViewClient(new WebViewClient() {
            @Override public void onPageFinished(WebView view, String url) {
                try {
                    PrintManager pm = (PrintManager) m.getSystemService(Context.PRINT_SERVICE);
                    pm.print("Scheda tecnica " + name, view.createPrintDocumentAdapter("Scheda tecnica " + name), new PrintAttributes.Builder().setMediaSize(PrintAttributes.MediaSize.ISO_A4).build());
                } catch (Exception ex) { m.toast("Stampa non disponibile: " + ex.getMessage()); }
            }
        });
        w.loadDataWithBaseURL(null, html(m.engine.businessName(), name, types, r), "text/html", "UTF-8", null);
    }
}
