package it.alphaprenota.postazione;

import android.widget.Button;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.Spinner;

import org.json.JSONArray;
import org.json.JSONObject;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.Arrays;
import java.util.List;

import static it.alphaprenota.postazione.Ui.*;

/** Fidelity (solo amministratori): assegnazione punti, premi, promozioni a tempo e invio a tutti i clienti. */
final class FidelityScreen {
    private FidelityScreen() {}

    static final String[] MODES = {"BY_SPEND", "PER_SERVICE", "PER_APPOINTMENT"};
    static final String[] MODE_LABELS = {"In base alla spesa", "Per ogni servizio effettuato", "Per ogni prenotazione completata"};
    static final String[] TYPES = {"DISCOUNT_EUR", "DISCOUNT_PERCENT", "FREE_SERVICE"};
    static final String[] TYPE_LABELS = {"Sconto in euro", "Sconto percentuale", "Servizio omaggio"};

    static void show(MainActivity m) {
        Engine e = m.engine;
        LinearLayout box = m.scrollPage();
        m.refreshTab = () -> {
            if (box.findFocus() instanceof EditText) return;
            box.removeAllViews();
            JSONObject f = e.fidelity();
            box.addView(text(m, "Fidelity e promozioni", 20, TEXT, true), lpm(-1, -2, dp(m, 4)));
            settings(m, box, f.optJSONObject("settings"));
            rules(m, box, f.optJSONArray("rules"));
            promotions(m, box, f.optJSONArray("promotions"), f.optJSONArray("broadcasts"));
        };
        m.refreshTab.run();
    }

    static String serviceName(Engine e, String id) { JSONObject s = e.find("services", id); return s == null ? "Servizio" : s.optString("name"); }

    // ------------------------------------------------------------ assegnazione punti
    static void settings(MainActivity m, LinearLayout box, JSONObject s) {
        m.sectionTitle(box, "Assegnazione punti");
        LinearLayout c = vbox(m);
        card(m, c);
        String mode = s == null ? "BY_SPEND" : s.optString("awardMode", "BY_SPEND");
        Spinner sp = m.spinner(Arrays.asList(MODE_LABELS));
        sp.setSelection(Math.max(0, Arrays.asList(MODES).indexOf(mode)));
        c.addView(m.label("Modalità di assegnazione")); c.addView(sp, lp(-1, dp(m, 52)));
        EditText spend = m.field(c, "Ogni € spesi (solo modalità spesa)", s == null ? "10" : MainActivity.moneyInput(new BigDecimal(s.optInt("spendCents", 1000)).movePointLeft(2).toPlainString()), MainActivity.T_MONEY);
        EditText points = m.field(c, "Punti assegnati", String.valueOf(s == null ? 1 : s.optInt("pointsAward", 1)), MainActivity.T_INT);
        EditText months = m.field(c, "Validità punti (mesi, 1-60)", String.valueOf(s == null ? 12 : s.optInt("pointsValidityMonths", 12)), MainActivity.T_INT);
        CheckBox stack = new CheckBox(m); stack.setText("Consenti più premi nella stessa prenotazione"); stack.setTextSize(16);
        stack.setChecked(s != null && s.optBoolean("allowRewardStacking"));
        c.addView(stack);
        Button save = primary(m, "Salva impostazioni");
        save.setTag("fidelity-save");
        save.setOnClickListener(v -> {
            try {
                BigDecimal eur = MainActivity.parseMoney(spend.getText().toString());
                int p = Integer.parseInt(points.getText().toString().trim()), mo = Integer.parseInt(months.getText().toString().trim());
                if (eur == null || eur.compareTo(BigDecimal.ONE) < 0 || p < 1 || mo < 1 || mo > 60) { m.toast("Controlla importo (≥ 1 €), punti (≥ 1) e validità (1-60 mesi)"); return; }
                JSONObject d = new JSONObject().put("awardMode", MODES[sp.getSelectedItemPosition()]).put("spendEuros", Money.str(eur)).put("pointsAward", p)
                        .put("pointsValidityMonths", mo).put("allowRewardStacking", stack.isChecked());
                if (m.enqueue("fidelity.settings", d, "Impostazioni Fidelity salvate")) { box.clearFocus(); m.refreshTab.run(); }
            } catch (Exception ex) { m.toast("Valori non validi"); }
        });
        c.addView(save, lpm(-1, -2, dp(m, 4)));
        box.addView(c, lpm(-1, -2, dp(m, 3)));
    }

    // ------------------------------------------------------------ premi
    static void rules(MainActivity m, LinearLayout box, JSONArray rules) {
        Engine e = m.engine;
        LinearLayout head = hbox(m);
        head.addView(text(m, "Premi (obiettivi a punti)", 20, TEXT, true), weight(1));
        Button add = secondary(m, "+ Premio");
        add.setOnClickListener(v -> newRule(m));
        head.addView(add);
        box.addView(head, lpm(-1, -2, dp(m, 4)));
        if (rules == null || rules.length() == 0) box.addView(text(m, "Nessun premio configurato.", 15, MUTED, false));
        else for (int i = 0; i < rules.length(); i++) {
            JSONObject r = rules.optJSONObject(i);
            LinearLayout row = hbox(m);
            card(m, row);
            String reward = "FREE_SERVICE".equals(r.optString("type")) ? "Omaggio: " + serviceName(e, r.optString("serviceId")) : Labels.reward(r.optString("type"), r.optString("value"));
            row.addView(text(m, r.optInt("points") + " punti → " + reward, 16, TEXT, true), weight(1));
            Button del = secondary(m, "Elimina");
            del.setOnClickListener(v -> m.confirm("Elimina premio", "Eliminare il premio da " + r.optInt("points") + " punti?", "Elimina", () -> {
                try { if (m.enqueue("fidelity.rule.delete", new JSONObject().put("ruleId", r.getString("id")), "Premio eliminato")) m.refreshTab.run(); } catch (Exception ex) { m.toast(ex.getMessage()); }
            }));
            row.addView(del);
            box.addView(row, lpm(-1, -2, dp(m, 3)));
        }
    }

    static void newRule(MainActivity m) {
        Engine e = m.engine;
        List<JSONObject> services = e.activeServices();
        MainActivity.Sheet sh = m.newSheet("Nuovo premio");
        EditText points = m.field(sh.box, "Punti necessari", "", MainActivity.T_INT);
        Spinner type = m.spinner(Arrays.asList(TYPE_LABELS));
        sh.box.addView(m.label("Premio")); sh.box.addView(type, lp(-1, dp(m, 52)));
        EditText value = m.field(sh.box, "Valore (€ o %; ignorato per l'omaggio)", "", MainActivity.T_MONEY);
        Spinner svc = m.spinner(MainActivity.names(services));
        sh.box.addView(m.label("Servizio omaggio")); sh.box.addView(svc, lp(-1, dp(m, 52)));
        Button save = primary(m, "Crea premio");
        save.setOnClickListener(v -> {
            try {
                int p = Integer.parseInt(points.getText().toString().trim());
                String t = TYPES[type.getSelectedItemPosition()];
                BigDecimal val = "FREE_SERVICE".equals(t) ? BigDecimal.ZERO : MainActivity.parseMoney(value.getText().toString());
                if (p < 1 || val == null || val.signum() < 0 || ("DISCOUNT_PERCENT".equals(t) && val.compareTo(new BigDecimal(100)) > 0)) { m.toast("Controlla punti e valore"); return; }
                JSONObject d = new JSONObject().put("ruleId", Crypto.uuid()).put("points", p).put("type", t).put("value", Money.str(val));
                if ("FREE_SERVICE".equals(t)) {
                    if (services.isEmpty()) { m.toast("Nessun servizio attivo"); return; }
                    d.put("serviceId", services.get(svc.getSelectedItemPosition()).getString("id"));
                }
                if (m.enqueue("fidelity.rule.create", d, "Premio creato")) { sh.dialog.dismiss(); m.refreshTab.run(); }
            } catch (Exception ex) { m.toast("Valori non validi"); }
        });
        sh.box.addView(save, lpm(-1, -2, dp(m, 4)));
        m.closeButton(sh);
        sh.dialog.show();
    }

    // ------------------------------------------------------------ promozioni
    static void promotions(MainActivity m, LinearLayout box, JSONArray promos, JSONArray broadcasts) {
        Engine e = m.engine;
        LinearLayout head = hbox(m);
        head.addView(text(m, "Promozioni a tempo", 20, TEXT, true), weight(1));
        Button add = secondary(m, "+ Promozione");
        add.setOnClickListener(v -> newPromotion(m));
        head.addView(add);
        box.addView(head, lpm(-1, -2, dp(m, 4)));
        if (promos == null || promos.length() == 0) box.addView(text(m, "Nessuna promozione attiva o futura.", 15, MUTED, false));
        else for (int i = 0; i < promos.length(); i++) {
            JSONObject p = promos.optJSONObject(i);
            LinearLayout c = vbox(m);
            card(m, c);
            c.addView(text(m, p.optInt("discountPercent") + "% su " + serviceName(e, p.optString("serviceId")), 17, TEXT, true));
            c.addView(text(m, "Dal " + m.fmtDayTime(p.optString("startsAt")) + " al " + m.fmtDayTime(p.optString("endsAt")), 14, MUTED, false));
            String last = lastBroadcast(broadcasts, p.optString("id"));
            if (last != null) c.addView(text(m, last, 13, BRAND, false));
            LinearLayout bs = hbox(m);
            Button send = primary(m, "Invia a tutti i clienti");
            send.setOnClickListener(v -> m.confirm("Invia promozione", "Inviare la promozione via email (e WhatsApp, se attivo) a tutti i clienti con email?", "Invia", () -> sendPromotion(m, p.optString("id"), send)));
            Button del = secondary(m, "Elimina");
            del.setOnClickListener(v -> m.confirm("Elimina promozione", "Eliminare la promozione?", "Elimina", () -> {
                try { if (m.enqueue("promotion.delete", new JSONObject().put("promotionId", p.getString("id")), "Promozione eliminata")) m.refreshTab.run(); } catch (Exception ex) { m.toast(ex.getMessage()); }
            }));
            bs.addView(send, weight(1)); bs.addView(gap(m, 8)); bs.addView(del);
            c.addView(bs, lpm(-1, -2, dp(m, 2)));
            box.addView(c, lpm(-1, -2, dp(m, 3)));
        }
    }

    static String lastBroadcast(JSONArray broadcasts, String promotionId) {
        if (broadcasts == null) return null;
        for (int i = 0; i < broadcasts.length(); i++) {
            JSONObject b = broadcasts.optJSONObject(i);
            if (!promotionId.equals(b.optString("promotionId"))) continue;
            String st = b.optString("status");
            String what = "SENDING".equals(st) ? "invio in corso" : "SENT".equals(st) ? "inviata" : "PARTIAL".equals(st) ? "inviata in parte" : "invio non riuscito";
            return "Ultimo invio: " + what + " · " + b.optInt("sent") + "/" + b.optInt("recipients") + " destinatari" + (b.optInt("failed") > 0 ? " · " + b.optInt("failed") + " non recapitati" : "");
        }
        return null;
    }

    static void sendPromotion(MainActivity m, String promotionId, Button button) {
        button.setEnabled(false);
        try {
            m.engine.submit("promotion.send", new JSONObject().put("promotionId", promotionId), (r, err) -> {
                button.setEnabled(true);
                if (err != null) { m.alert("Invio non eseguito", MainActivity.friendly(err)); return; }
                if (!r.optBoolean("ok")) { m.alert("Invio non eseguito", r.optString("error")); return; }
                JSONObject res = r.optJSONObject("result");
                m.alert("Invio avviato", "Promozione in invio a " + (res == null ? 0 : res.optInt("recipients")) + " clienti. L'esito compare qui alla prossima sincronizzazione.");
                m.engine.syncAsync(null);
            });
        } catch (Exception ex) { button.setEnabled(true); m.toast(ex.getMessage()); }
    }

    static void newPromotion(MainActivity m) {
        Engine e = m.engine;
        List<JSONObject> services = e.activeServices();
        if (services.isEmpty()) { m.alert("Promozione", "Nessun servizio attivo."); return; }
        MainActivity.Sheet sh = m.newSheet("Nuova promozione");
        Spinner svc = m.spinner(MainActivity.names(services));
        sh.box.addView(m.label("Servizio")); sh.box.addView(svc, lp(-1, dp(m, 52)));
        EditText pct = m.field(sh.box, "Sconto % (1-100)", "", MainActivity.T_INT);
        LocalDate today = LocalDate.now(e.zone());
        final LocalDate[] from = {today}, to = {today.plusDays(7)};
        Button fromBtn = secondary(m, ""), toBtn = secondary(m, "");
        Runnable labels = () -> { fromBtn.setText("Dal " + MainActivity.capital(from[0].format(MainActivity.DAY)) + " (00:00)"); toBtn.setText("Al " + MainActivity.capital(to[0].format(MainActivity.DAY)) + " (23:59)"); };
        labels.run();
        fromBtn.setOnClickListener(v -> m.pickDate(from[0], d -> { from[0] = d; labels.run(); }));
        toBtn.setOnClickListener(v -> m.pickDate(to[0], d -> { to[0] = d; labels.run(); }));
        sh.box.addView(m.label("Periodo")); sh.box.addView(fromBtn, lpm(-1, -2, dp(m, 2))); sh.box.addView(toBtn, lpm(-1, -2, dp(m, 2)));
        Button save = primary(m, "Crea promozione");
        save.setOnClickListener(v -> {
            try {
                int p = Integer.parseInt(pct.getText().toString().trim());
                Instant start = from[0].atStartOfDay(e.zone()).toInstant(), end = to[0].atTime(LocalTime.of(23, 59)).atZone(e.zone()).toInstant();
                if (p < 1 || p > 100) { m.toast("Sconto tra 1 e 100%"); return; }
                if (!end.isAfter(start)) { m.toast("La fine deve essere successiva all'inizio"); return; }
                JSONObject d = new JSONObject().put("promotionId", Crypto.uuid()).put("serviceId", services.get(svc.getSelectedItemPosition()).getString("id"))
                        .put("discountPercent", p).put("startsAt", start.toString()).put("endsAt", end.toString());
                if (m.enqueue("promotion.create", d, "Promozione creata")) { sh.dialog.dismiss(); m.refreshTab.run(); }
            } catch (Exception ex) { m.toast("Valori non validi"); }
        });
        sh.box.addView(save, lpm(-1, -2, dp(m, 4)));
        m.closeButton(sh);
        sh.dialog.show();
    }
}
