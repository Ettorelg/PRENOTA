package it.alphaprenota.postazione;

import android.content.Intent;
import android.net.Uri;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.Spinner;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;

import static it.alphaprenota.postazione.Ui.*;

/** Scheda cliente (storico completo da GET /clienti/{id}), modifica, unione duplicati, riscatto premi. */
final class CustomerScreens {
    private CustomerScreens() {}

    static void detail(MainActivity m, String customerId) {
        Engine e = m.engine;
        if (!e.can("clienti.view")) { m.toast("Permesso clienti.view mancante"); return; }
        JSONObject c = e.find("customers", customerId);
        MainActivity.Sheet sh = m.newSheet(c == null ? "Cliente" : c.optString("name"));
        LinearLayout box = sh.box;
        if (c != null) {
            if (!str(c, "alert").isEmpty()) box.addView(alertBanner(m, str(c, "alert")));
            String wallet = WalletScreens.summary(e, customerId);
            if (wallet != null) box.addView(m.row("Pacchetti e credito", wallet));
            if (!c.optString("phone").isEmpty()) box.addView(m.row("Telefono", c.optString("phone")));
            if (!c.optString("email").isEmpty()) box.addView(m.row("Email", c.optString("email")));
            box.addView(m.row("Punti", String.valueOf(c.optInt("points"))));
            if (!c.optString("notes").isEmpty()) box.addView(m.row("Note", c.optString("notes")));
            boolean optOut = c.optBoolean("remindersOptOut");
            if (!e.can("clienti.edit")) box.addView(m.row("Promemoria", optOut ? "Disattivati dal cliente" : "Attivi"));
            else {
                android.widget.Switch sw = new android.widget.Switch(m);
                sw.setTag("reminders-optin");
                sw.setText("Ricevi promemoria appuntamenti");
                sw.setTextSize(16);
                sw.setChecked(!optOut);
                sw.setMinHeight(dp(m, 48));
                sw.setOnCheckedChangeListener((v, on) -> {
                    try { m.enqueue("customer.reminders", new JSONObject().put("customerId", customerId).put("optOut", !on), on ? "Promemoria riattivati" : "Promemoria disattivati per il cliente"); }
                    catch (Exception ex) { m.toast(ex.getMessage()); }
                });
                box.addView(sw, lp(-1, -2));
            }
        }
        if (c != null && e.can("agenda.edit")) {
            // azione principale della scheda: prenotare per questo cliente (cliente già scelto nel passo 1)
            Button book = big(m, "+ Prenota per " + firstName(c.optString("name")), BRAND);
            book.setTag("customer-book");
            book.setOnClickListener(v -> { sh.dialog.dismiss(); BookingScreen.show(m, null, null, customerId); });
            box.addView(book, lpm(-1, -2, dp(m, 6)));
        }
        Grid actions = new Grid(m, 140, 6, 4);
        if (c != null && !c.optString("phone").isEmpty()) actions.addView(ApptSheet.btn(m, "📞 Chiama", () -> {
            try { m.startActivity(new Intent(Intent.ACTION_DIAL, Uri.parse("tel:" + c.optString("phone")))); } catch (Exception ex) { m.toast("Nessuna app telefono"); }
        }));
        if (c != null && e.can("clienti.edit")) {
            actions.addView(ApptSheet.btn(m, "Modifica", () -> { sh.dialog.dismiss(); edit(m, customerId); }));
            actions.addView(ApptSheet.btn(m, "Unisci duplicati", () -> merge(m, c, sh)));
        }
        if (c != null && e.apiVersion() >= 6) {
            actions.addView(ApptSheet.btn(m, e.label("techCard", "Scheda tecnica"), () -> TechCard.show(m, customerId)));
            if ((Consents.template(e, "TATTOO") != null || Consents.template(e, "GROOMING") != null) && e.apiVersion() >= 7 && isConsentBusiness(e)) actions.addView(ApptSheet.btn(m, "Consensi", () -> Consents.list(m, customerId)));
            if (e.can("cassa.incassa")) {
                actions.addView(ApptSheet.btn(m, "Vendi pacchetto", () -> WalletScreens.sellPackage(m, customerId)));
                actions.addView(ApptSheet.btn(m, "Prepagata", () -> WalletScreens.sellCard(m, customerId, "PREPAID")));
                actions.addView(ApptSheet.btn(m, "Gift card", () -> WalletScreens.sellCard(m, customerId, "GIFT")));
            }
        }
        if (c != null && e.can("cassa.incassa") && LocalApply.fidelityRules(e.snapshot()).length() > 0) {
            actions.addView(ApptSheet.btn(m, "Riscatta premio", () -> { sh.dialog.dismiss(); redeem(m, customerId, null); }));
        }
        box.addView(actions, lpm(-1, -2, dp(m, 2)));
        if (c != null && Pets.enabled(e)) Pets.section(m, box, customerId);

        m.sectionTitle(box, "Prossimi appuntamenti");
        Instant now = Instant.now();
        List<JSONObject> next = new ArrayList<>();
        for (JSONObject a : e.items("appointments")) {
            if (!customerId.equals(a.optString("customerId")) || "CANCELLED".equals(a.optString("status"))) continue;
            try { if (Instant.parse(a.getString("endsAt")).isAfter(now)) next.add(a); } catch (Exception ignored) {}
        }
        next.sort((x, y) -> x.optString("startsAt").compareTo(y.optString("startsAt")));
        for (JSONObject a : next) {
            TextView t = text(m, m.fmtDayTime(a.optString("startsAt")) + " · " + a.optString("serviceName") + " · " + Labels.status(a.optString("status")), 15, TEXT, false);
            t.setPadding(0, dp(m, 8), 0, dp(m, 8));
            t.setOnClickListener(v -> { sh.dialog.dismiss(); m.appointmentSheet(a.optString("id")); });
            box.addView(t);
        }
        if (next.isEmpty()) box.addView(text(m, "Nessuno", 15, MUTED, false));

        LinearLayout history = vbox(m);
        box.addView(history);
        history.addView(text(m, "Caricamento storico dal server…", 14, MUTED, false));
        e.read("/api/postazioni/clienti/" + Engine.q(customerId), (r, err) -> {
            history.removeAllViews();
            if (err != null) { history.addView(text(m, "Storico non disponibile: " + MainActivity.friendly(err), 14, MUTED, false)); return; }
            fillHistory(m, history, r);
        });
        m.closeButton(sh);
        sh.dialog.show();
    }

    static String firstName(String name) { String n = name.trim(); int i = n.indexOf(' '); return i > 0 ? n.substring(0, i) : n.isEmpty() ? "il cliente" : n; }

    static void fillHistory(MainActivity m, LinearLayout box, JSONObject r) {
        JSONObject s = r.optJSONObject("summary"), f = r.optJSONObject("fidelity"), cu = r.optJSONObject("customer");
        m.sectionTitle(box, "Riepilogo");
        if (s != null) {
            box.addView(m.row("Appuntamenti", s.optInt("appointments") + " (completati " + s.optInt("completed") + ", non presentato " + s.optInt("noShow") + ", annullati " + s.optInt("cancelled") + ")"));
            box.addView(m.row("Speso", Money.fmt(s.optString("spent"))));
            box.addView(m.row("Pagato", Money.fmt(s.optString("paid"))));
            box.addView(m.row("Da saldare", Money.fmt(s.optString("outstanding"))));
            if (!s.isNull("lastVisit") && !s.optString("lastVisit").isEmpty()) box.addView(m.row("Ultima visita", m.fmtDayTime(s.optString("lastVisit")) + " · " + s.optString("lastService")));
        }
        if (f != null) {
            box.addView(m.row("Fidelity", f.optInt("points") + " punti" + (f.isNull("cardNumber") ? "" : " · tessera " + f.optString("cardNumber"))
                    + (f.isNull("pointsExpiresAt") ? "" : " · scadenza " + m.fmtDayTime(f.optString("pointsExpiresAt")))));
        }
        if (cu != null) box.addView(m.row("Account online", cu.optBoolean("hasAccount") ? "Sì" : "No"));
        JSONObject w = r.optJSONObject("wallet");
        if (w != null) {
            m.sectionTitle(box, "Pacchetti, prepagate e gift card");
            JSONArray pk = w.optJSONArray("packages"), gc = w.optJSONArray("giftCards");
            int count = 0;
            for (int i = 0; pk != null && i < pk.length(); i++, count++) {
                JSONObject p = pk.optJSONObject(i);
                box.addView(text(m, p.optString("name") + " · " + (p.optInt("sessionsTotal") - p.optInt("sessionsUsed")) + "/" + p.optInt("sessionsTotal") + " sedute residue · scade il " + TechCard.day(p.optString("expiresAt").length() >= 10 ? p.optString("expiresAt").substring(0, 10) : p.optString("expiresAt")), 14, TEXT, false));
            }
            for (int i = 0; gc != null && i < gc.length(); i++, count++) {
                JSONObject g = gc.optJSONObject(i);
                box.addView(text(m, ("PREPAID".equals(g.optString("kind")) ? "Prepagata " : "Gift card ") + g.optString("code") + " · saldo " + Money.fmt(g.optString("balance")) + " di " + Money.fmt(g.optString("initialAmount")) + (g.optBoolean("active") ? "" : " · disattivata"), 14, TEXT, false));
            }
            if (count == 0) box.addView(text(m, "Nessuno.", 14, MUTED, false));
        }
        m.sectionTitle(box, "Storico appuntamenti");
        JSONArray ap = r.optJSONArray("appointments");
        int n = ap == null ? 0 : Math.min(ap.length(), 50);
        for (int i = 0; i < n; i++) {
            JSONObject a = ap.optJSONObject(i);
            box.addView(text(m, m.fmtDayTime(a.optString("startsAt")) + " · " + a.optString("serviceName") + " · " + a.optString("staffName") + " · "
                    + Labels.status(a.optString("status")) + " · " + Money.fmt(a.optString("total")) + " (" + Labels.paymentStatus(a.optString("paymentStatus")) + ")", 14, TEXT, false));
        }
        if (n == 0) box.addView(text(m, "Nessun appuntamento.", 14, MUTED, false));
        m.sectionTitle(box, "Pagamenti");
        JSONArray pa = r.optJSONArray("payments");
        int np = pa == null ? 0 : Math.min(pa.length(), 50);
        for (int i = 0; i < np; i++) {
            JSONObject p = pa.optJSONObject(i);
            box.addView(text(m, ReversalScreens.describe(m, p), 14, TEXT, false));
            if ((m.engine.can("cassa.storno") || m.engine.isAdmin()) && ReversalScreens.reversible(p)) {
                android.widget.Button b = secondary(m, "Storna " + Money.fmt(p.optString("amount")));
                b.setTag("reverse-" + p.optString("id"));
                b.setOnClickListener(v -> ReversalScreens.reverse(m, p, null));
                box.addView(b, lpm(-1, -2, dp(m, 2)));
            }
        }
        if (np == 0) box.addView(text(m, "Nessun pagamento.", 14, MUTED, false));
        m.sectionTitle(box, "Premi riscattati");
        JSONArray rd = r.optJSONArray("redemptions");
        int nr = rd == null ? 0 : rd.length();
        for (int i = 0; i < nr; i++) {
            JSONObject x = rd.optJSONObject(i);
            box.addView(text(m, m.fmtDayTime(x.optString("createdAt")) + " · " + Labels.reward(x.optString("rewardType"), x.optString("rewardValue")) + " · " + x.optInt("pointsSpent") + " pt" + (x.optBoolean("reversed") ? " · stornato" : ""), 14, TEXT, false));
        }
        if (nr == 0) box.addView(text(m, "Nessun premio.", 14, MUTED, false));
    }

    static void edit(MainActivity m, String customerId) {
        Engine e = m.engine;
        JSONObject c = e.find("customers", customerId);
        if (c == null) return;
        MainActivity.Sheet sh = m.newSheet("Modifica cliente");
        EditText name = m.field(sh.box, "Nome e cognome", c.optString("name"), MainActivity.T_TEXT | android.text.InputType.TYPE_TEXT_FLAG_CAP_WORDS);
        EditText phone = m.field(sh.box, "Telefono", c.optString("phone"), android.text.InputType.TYPE_CLASS_PHONE);
        EditText email = m.field(sh.box, "Email", c.optString("email"), android.text.InputType.TYPE_CLASS_TEXT | android.text.InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS);
        EditText notes = m.field(sh.box, "Note", c.optString("notes"), MainActivity.T_TEXT);
        EditText alert = m.engine.apiVersion() >= 6 ? m.field(sh.box, "Avviso importante (es. allergie) – mostrato in evidenza", str(c, "alert"), MainActivity.T_TEXT) : null;
        if (alert != null) alert.setTag("customer-alert-input");
        Button save = primary(m, "Salva");
        save.setOnClickListener(v -> {
            try {
                String n = name.getText().toString().trim();
                if (n.isEmpty()) { m.toast("Il nome è obbligatorio"); return; }
                JSONObject data = new JSONObject().put("customerId", customerId).put("name", n);
                // solo i campi cambiati; vuoto = svuota
                putChanged(data, "phone", c.optString("phone"), phone.getText().toString().trim());
                putChanged(data, "email", c.optString("email"), email.getText().toString().trim());
                putChanged(data, "notes", c.optString("notes"), notes.getText().toString().trim());
                if (alert != null) putChanged(data, "alert", str(c, "alert"), alert.getText().toString().trim());
                if (m.enqueue("customer.update", data, "Cliente aggiornato")) { sh.dialog.dismiss(); detail(m, customerId); }
            } catch (Exception ex) { m.toast(ex.getMessage()); }
        });
        sh.box.addView(save, lpm(-1, -2, dp(m, 4)));
        m.closeButton(sh);
        sh.dialog.show();
    }

    static void putChanged(JSONObject d, String k, String before, String after) throws Exception {
        if (after.equals(before)) return;
        d.put(k, after.isEmpty() ? JSONObject.NULL : after);
    }

    static void merge(MainActivity m, JSONObject c, MainActivity.Sheet parent) {
        if (c.optString("email").isEmpty() && c.optString("phone").isEmpty()) { m.alert("Unisci duplicati", "Serve un'email o un telefono per trovare i duplicati."); return; }
        m.confirm("Unisci duplicati", "Unire in " + c.optString("name") + " tutti i clienti con la stessa email o lo stesso telefono? Appuntamenti, premi e punti verranno spostati. Operazione non reversibile.", "Unisci", () ->
                m.engine.submit("customer.merge", json("customerId", c.optString("id")), (r, err) -> {
                    if (err != null) {
                        // offline: accodiamo, sarà eseguita alla prossima connessione
                        try { m.engine.enqueue("customer.merge", json("customerId", c.optString("id"))); m.toast("Offline: unione accodata"); } catch (Exception ex) { m.toast(ex.getMessage()); }
                        return;
                    }
                    if (!r.optBoolean("ok")) { m.alert("Unione non eseguita", r.optString("error")); return; }
                    JSONArray merged = r.optJSONObject("result") == null ? null : r.optJSONObject("result").optJSONArray("merged");
                    m.alert("Unione completata", merged == null || merged.length() == 0 ? "Nessun duplicato trovato." : "Uniti " + merged.length() + " clienti duplicati.");
                    parent.dialog.dismiss();
                    m.engine.syncAsync(null);
                }));
    }

    static JSONObject json(String k, String v) { try { return new JSONObject().put(k, v); } catch (Exception e) { throw new RuntimeException(e); } }

    /** Riscatto premio Fidelity: scelta regola dalle regole sincronizzate. */
    static void redeem(MainActivity m, String customerId, String appointmentId) {
        Engine e = m.engine;
        JSONObject c = e.find("customers", customerId);
        JSONArray rules = LocalApply.fidelityRules(e.snapshot());
        if (c == null || rules.length() == 0) { m.alert("Fidelity", "Nessuna regola premio configurata."); return; }
        MainActivity.Sheet sh = m.newSheet("Riscatta premio · " + c.optString("name"));
        sh.box.addView(text(m, "Punti disponibili: " + c.optInt("points"), 17, BRAND, true));
        List<JSONObject> rl = new ArrayList<>();
        List<String> labels = new ArrayList<>();
        for (int i = 0; i < rules.length(); i++) {
            JSONObject r = rules.optJSONObject(i);
            rl.add(r);
            JSONObject svc = r.isNull("serviceId") ? null : e.find("services", r.optString("serviceId"));
            labels.add(r.optInt("points") + " pt · " + Labels.reward(r.optString("type"), r.optString("value")) + (svc == null ? "" : " · " + svc.optString("name")));
        }
        Spinner sp = m.spinner(labels);
        sh.box.addView(m.label("Premio"));
        sh.box.addView(sp, lp(-1, dp(m, 52)));
        if (appointmentId != null) sh.box.addView(text(m, "Collegato all'appuntamento: se viene annullato il premio è stornato. Applica lo sconto con \"Modifica prezzo\".", 13, MUTED, false));
        Button ok = primary(m, "Riscatta");
        ok.setOnClickListener(v -> {
            JSONObject r = rl.get(sp.getSelectedItemPosition());
            if (r.optInt("points") > c.optInt("points")) { m.toast("Punti insufficienti"); return; }
            try {
                JSONObject data = new JSONObject().put("customerId", customerId).put("ruleId", r.getString("id"));
                if (appointmentId != null) data.put("appointmentId", appointmentId);
                if (m.enqueue("fidelity.redeem", data, "Premio riscattato")) sh.dialog.dismiss();
            } catch (Exception ex) { m.toast(ex.getMessage()); }
        });
        sh.box.addView(ok, lpm(-1, -2, dp(m, 4)));
        m.closeButton(sh);
        sh.dialog.show();
    }

    /** Consensi visibili per tatuatori/piercing o se almeno un servizio li richiede. */
    static boolean isConsentBusiness(Engine e) {
        JSONObject s = e.snapshot();
        JSONObject cat = s == null ? null : s.optJSONObject("category");
        if (cat != null && ("TATTOO".equals(cat.optString("key")) || "GROOMING".equals(cat.optString("key")) || "PET_BOARDING".equals(cat.optString("key")))) return true;
        for (JSONObject x : e.items("services")) if (x.optBoolean("requiresConsent")) return true;
        return false;
    }
}
