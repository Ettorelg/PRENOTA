package it.alphaprenota.postazione;

import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.RadioButton;
import android.widget.RadioGroup;
import android.widget.Spinner;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;

import static it.alphaprenota.postazione.Ui.*;

/**
 * Pacchetti a sedute, prepagate e gift card (API v6). Le operazioni che toccano saldi e sedute vanno inviate online
 * (submit): una carta può essere usata da più postazioni e il server è l'unica verità sul saldo.
 *
 * Fiscale: pacchetto = buono monouso → scontrino alla vendita (se attivo in dashboard), nessuno all'uso della seduta.
 * Gift card/prepagata = buono multiuso → nessuno scontrino alla vendita; lo scontrino va emesso quando il buono viene speso.
 */
final class WalletScreens {
    private WalletScreens() {}

    static final String[] SALE_METHODS = {"CASH", "CARD", "TRANSFER", "OTHER"};

    static JSONObject wallet(Engine e) { JSONObject s = e.snapshot(); return s == null ? null : s.optJSONObject("wallet"); }

    static List<JSONObject> arr(JSONObject w, String key) {
        List<JSONObject> out = new ArrayList<>();
        JSONArray a = w == null ? null : w.optJSONArray(key);
        if (a != null) for (int i = 0; i < a.length(); i++) out.add(a.optJSONObject(i));
        return out;
    }

    static boolean valid(JSONObject p) {
        try { return p.optInt("sessionsUsed") < p.optInt("sessionsTotal") && Instant.parse(p.getString("expiresAt")).isAfter(Instant.now()); } catch (Exception ex) { return false; }
    }

    /** Pacchetti validi del cliente per un servizio, quello che scade prima per primo (stessa regola del server). */
    static List<JSONObject> packagesFor(Engine e, String customerId, String serviceId) {
        List<JSONObject> out = new ArrayList<>();
        for (JSONObject p : arr(wallet(e), "packages"))
            if (customerId.equals(p.optString("customerId")) && (serviceId == null || serviceId.equals(p.optString("serviceId"))) && valid(p)) out.add(p);
        out.sort((a, b) -> a.optString("expiresAt").compareTo(b.optString("expiresAt")));
        return out;
    }

    static List<JSONObject> cardsOf(Engine e, String customerId) {
        List<JSONObject> out = new ArrayList<>();
        for (JSONObject g : arr(wallet(e), "giftCards")) if (customerId.equals(str(g, "customerId"))) out.add(g);
        return out;
    }

    /** Riga riassuntiva per la scheda cliente (dati sincronizzati). */
    static String summary(Engine e, String customerId) {
        int sessions = 0; BigDecimal credit = BigDecimal.ZERO;
        for (JSONObject p : packagesFor(e, customerId, null)) sessions += p.optInt("sessionsTotal") - p.optInt("sessionsUsed");
        for (JSONObject g : cardsOf(e, customerId)) credit = credit.add(Money.of(g.optString("balance")));
        if (sessions == 0 && credit.signum() == 0) return null;
        return sessions + " sedute residue · credito " + Money.fmt(Money.str(credit));
    }

    static RadioGroup methods(MainActivity m, LinearLayout box) {
        box.addView(m.label("Pagamento"));
        RadioGroup g = new RadioGroup(m);
        g.setOrientation(LinearLayout.HORIZONTAL);
        for (int i = 0; i < SALE_METHODS.length; i++) {
            RadioButton r = new RadioButton(m); r.setText(Labels.method(SALE_METHODS[i])); r.setTextSize(16); r.setId(2000 + i);
            r.setPadding(0, dp(m, 10), dp(m, 14), dp(m, 10));
            g.addView(r);
        }
        g.check(2000);
        android.widget.HorizontalScrollView hs = new android.widget.HorizontalScrollView(m);
        hs.addView(g);
        box.addView(hs);
        return g;
    }

    static String method(RadioGroup g) { return SALE_METHODS[Math.max(0, g.getCheckedRadioButtonId() - 2000)]; }

    // ------------------------------------------------------------------ vendita pacchetto
    static void sellPackage(MainActivity m, String customerId) {
        Engine e = m.engine;
        JSONObject c = e.find("customers", customerId);
        List<JSONObject> templates = new ArrayList<>();
        for (JSONObject t : arr(wallet(e), "packageTemplates")) if (t.optBoolean("active")) templates.add(t);
        if (templates.isEmpty()) { m.alert("Pacchetti", "Nessun pacchetto configurato. Il titolare li crea in dashboard › Pacchetti e gift card."); return; }
        MainActivity.Sheet sh = m.newSheet("Vendi pacchetto · " + (c == null ? "" : c.optString("name")));
        List<String> labels = new ArrayList<>();
        for (JSONObject t : templates) {
            JSONObject svc = e.find("services", t.optString("serviceId"));
            labels.add(t.optString("name") + " · " + t.optInt("sessions") + " sedute" + (svc == null ? "" : " di " + svc.optString("name")) + " · " + Money.fmt(t.optString("price")));
        }
        Spinner sp = m.spinner(labels);
        sh.box.addView(m.label("Pacchetto"));
        sh.box.addView(sp, lp(-1, dp(m, 52)));
        RadioGroup g = methods(m, sh.box);
        JSONObject w = wallet(e);
        boolean receipt = w == null || w.optJSONObject("settings") == null || w.optJSONObject("settings").optBoolean("packageReceiptAtSale", true);
        sh.box.addView(text(m, receipt ? "Scontrino alla vendita (buono monouso): con contanti o carta viene emesso subito; all'uso delle sedute non si emette scontrino."
                : "Scontrino alla vendita disattivato in dashboard.", 13, MUTED, false));
        TextView err = text(m, "", 15, DANGER, false);
        sh.box.addView(err);
        Button ok = primary(m, "Vendi e incassa");
        ok.setOnClickListener(v -> {
            JSONObject t = templates.get(sp.getSelectedItemPosition());
            String method = method(g);
            try {
                JSONObject d = new JSONObject().put("packageId", Crypto.uuid()).put("customerId", customerId).put("templateId", t.getString("id")).put("method", method);
                ok.setEnabled(false);
                e.submit("package.sell", d, (r, ex) -> {
                    ok.setEnabled(true);
                    if (ex != null) { err.setText(MainActivity.friendly(ex)); return; }
                    if (!r.optBoolean("ok")) { err.setText(r.optString("error")); return; }
                    sh.dialog.dismiss();
                    e.syncAsync(null);
                    JSONObject res = r.optJSONObject("result");
                    BigDecimal price = Money.of(res == null ? t.optString("price") : res.optString("price"));
                    boolean emit = res != null && res.optBoolean("receiptAtSale") && ("CASH".equals(method) || "CARD".equals(method)) && price.signum() > 0
                            && e.can("cassa.fiscale") && e.fiscalUnavailableReason() == null;
                    if (emit) m.emitReceipt(null, "Pacchetto " + t.optString("name"), price, method);
                    else m.toast("Pacchetto venduto: " + t.optString("name"));
                });
            } catch (Exception ex) { err.setText(ex.getMessage()); }
        });
        sh.box.addView(ok, lpm(-1, -2, dp(m, 4)));
        m.closeButton(sh);
        sh.dialog.show();
    }

    // ------------------------------------------------------------------ vendita gift card / prepagata
    static void sellCard(MainActivity m, String customerId, String kind) {
        Engine e = m.engine;
        JSONObject c = customerId == null ? null : e.find("customers", customerId);
        boolean gift = "GIFT".equals(kind);
        MainActivity.Sheet sh = m.newSheet((gift ? "Vendi gift card" : "Ricarica prepagata") + (c == null ? "" : " · " + c.optString("name")));
        EditText amount = m.field(sh.box, "Importo (€)", "50,00", MainActivity.T_MONEY);
        amount.setTag("card-amount");
        EditText beneficiary = gift ? m.field(sh.box, "Intestata a (facoltativo)", "", MainActivity.T_TEXT | android.text.InputType.TYPE_TEXT_FLAG_CAP_WORDS) : null;
        EditText code = m.field(sh.box, "Codice (vuoto = generato)", "", android.text.InputType.TYPE_CLASS_TEXT | android.text.InputType.TYPE_TEXT_FLAG_CAP_CHARACTERS);
        EditText days = m.field(sh.box, "Validità (giorni, vuoto = senza scadenza)", "365", MainActivity.T_INT);
        RadioGroup g = methods(m, sh.box);
        sh.box.addView(text(m, "Buono multiuso: alla vendita NON si emette scontrino (si rilascia il codice); lo scontrino si emette quando il buono viene speso per un servizio.", 13, MUTED, false));
        TextView err = text(m, "", 15, DANGER, false);
        sh.box.addView(err);
        Button ok = primary(m, gift ? "Vendi gift card" : "Vendi prepagata");
        ok.setOnClickListener(v -> {
            BigDecimal value = MainActivity.parseMoney(amount.getText().toString());
            if (value == null || value.signum() <= 0) { err.setText("Importo non valido"); return; }
            try {
                JSONObject d = new JSONObject().put("cardId", Crypto.uuid()).put("kind", kind).put("amount", Money.str(value)).put("method", method(g));
                if (customerId != null) d.put("customerId", customerId);
                if (beneficiary != null && !beneficiary.getText().toString().trim().isEmpty()) d.put("beneficiary", beneficiary.getText().toString().trim());
                if (!code.getText().toString().trim().isEmpty()) d.put("code", code.getText().toString().trim());
                if (!days.getText().toString().trim().isEmpty()) d.put("validityDays", Integer.parseInt(days.getText().toString().trim()));
                ok.setEnabled(false);
                e.submit("giftcard.sell", d, (r, ex) -> {
                    ok.setEnabled(true);
                    if (ex != null) { err.setText(MainActivity.friendly(ex)); return; }
                    if (!r.optBoolean("ok")) { err.setText(r.optString("error")); return; }
                    sh.dialog.dismiss();
                    e.syncAsync(null);
                    JSONObject res = r.optJSONObject("result");
                    m.alert(gift ? "Gift card venduta" : "Prepagata venduta", "Codice: " + (res == null ? "" : res.optString("code")) + "\nSaldo: " + Money.fmt(Money.str(value))
                            + "\n\nDocumento non fiscale: consegna il codice al cliente. Lo scontrino si emette all'utilizzo.");
                });
            } catch (Exception ex) { err.setText(ex.getMessage()); }
        });
        sh.box.addView(ok, lpm(-1, -2, dp(m, 4)));
        m.closeButton(sh);
        sh.dialog.show();
    }

    // ------------------------------------------------------------------ in cassa
    /** Riga di pulsanti aggiuntivi nella finestra Incassa: seduta pacchetto e buono/prepagata. */
    static void cashOptions(MainActivity m, LinearLayout box, JSONObject a, android.app.Dialog parent) {
        Engine e = m.engine;
        String customerId = a.optString("customerId");
        List<JSONObject> pk = packagesFor(e, customerId, a.optString("serviceId"));
        boolean wide = m.getResources().getConfiguration().screenWidthDp >= 600;
        LinearLayout row = wide ? hbox(m) : vbox(m);
        if (!pk.isEmpty()) {
            JSONObject p = pk.get(0);
            Button b = secondary(m, "Seduta pacchetto · " + (p.optInt("sessionsTotal") - p.optInt("sessionsUsed")) + " residue");
            b.setTag("pay-package");
            b.setOnClickListener(v -> consumePackage(m, a, p, parent));
            row.addView(b, weight(1));
        }
        Button vb = secondary(m, "Gift card / prepagata");
        vb.setTag("pay-voucher");
        vb.setOnClickListener(v -> payVoucher(m, a, parent));
        if (row.getChildCount() > 0) row.addView(gap(m, 8));
        row.addView(vb, wide ? weight(1) : lp(-1, -2));
        if (!wide && row.getChildCount() > 1) row.getChildAt(0).setLayoutParams(lp(-1, -2));
        box.addView(m.label("Altri pagamenti"));
        box.addView(row, lpm(-1, -2, dp(m, 2)));
    }

    static void consumePackage(MainActivity m, JSONObject a, JSONObject p, android.app.Dialog parent) {
        m.confirm("Seduta da pacchetto", "Scalare 1 seduta da \"" + p.optString("name") + "\" (" + p.optInt("sessionsUsed") + "/" + p.optInt("sessionsTotal") + " usate)?\n\nCopre il servizio principale (" + Money.fmt(a.optString("price"))
                + "); eventuali aggiuntivi e articoli restano da incassare. Nessuno scontrino: il pacchetto è stato documentato alla vendita.", "Usa seduta", () -> {
            try {
                m.engine.submit("package.consume", new JSONObject().put("appointmentId", a.getString("id")).put("packageId", p.getString("id")), (r, ex) -> {
                    if (ex != null) { m.alert("Seduta non registrata", MainActivity.friendly(ex)); return; }
                    if (!r.optBoolean("ok")) { m.alert("Seduta non registrata", r.optString("error")); return; }
                    parent.dismiss();
                    m.engine.syncAsync(null);
                    JSONObject res = r.optJSONObject("result");
                    m.toast("Seduta " + (res == null ? "" : res.optInt("sessionsUsed") + "/" + res.optInt("sessionsTotal")) + " registrata");
                });
            } catch (Exception ex) { m.toast(ex.getMessage()); }
        });
    }

    /** Regola: con buono/prepagata si paga solo l'intero conto, senza acconti precedenti e senza dividere. */
    static String voucherBlock(JSONObject a) {
        if (Money.of(a.optString("amountPaid")).signum() > 0) return "Il conto ha già un acconto o un pagamento parziale: con gift card o prepagata si può pagare solo l'intero conto, senza acconti né divisione.";
        return null;
    }

    static void payVoucher(MainActivity m, JSONObject a, android.app.Dialog parent) {
        Engine e = m.engine;
        String block = voucherBlock(a);
        if (block != null) { m.alert("Gift card / prepagata", block); return; }
        BigDecimal total = Money.of(a.optString("total"));
        MainActivity.Sheet sh = m.newSheet("Paga con gift card / prepagata");
        sh.box.addView(text(m, "Totale conto: " + Money.fmt(Money.str(total)), 18, BRAND, true));
        sh.box.addView(text(m, "Si paga l'intero conto con la carta: niente conto diviso e niente acconto. Il saldo restante resta sulla carta.", 13, MUTED, false));
        EditText code = m.field(sh.box, "Codice carta", "", android.text.InputType.TYPE_CLASS_TEXT | android.text.InputType.TYPE_TEXT_FLAG_CAP_CHARACTERS);
        code.setTag("voucher-code");
        for (JSONObject g : cardsOf(e, a.optString("customerId"))) {
            TextView t = text(m, (("PREPAID".equals(g.optString("kind"))) ? "Prepagata " : "Gift card ") + g.optString("code") + " · saldo " + Money.fmt(g.optString("balance")), 15, BRAND, true);
            t.setPadding(0, dp(m, 8), 0, dp(m, 8));
            t.setMinHeight(dp(m, 44));
            t.setOnClickListener(v -> code.setText(g.optString("code")));
            sh.box.addView(t);
        }
        TextView err = text(m, "", 15, DANGER, false);
        sh.box.addView(err);
        Button ok = primary(m, "Paga " + Money.fmt(Money.str(total)));
        ok.setOnClickListener(v -> {
            if (code.getText().toString().trim().isEmpty()) { err.setText("Inserisci il codice"); return; }
            try {
                ok.setEnabled(false);
                e.submit("giftcard.pay", new JSONObject().put("appointmentId", a.getString("id")).put("code", code.getText().toString().trim()).put("amount", Money.str(total)), (r, ex) -> {
                    ok.setEnabled(true);
                    if (ex != null) { err.setText(MainActivity.friendly(ex)); return; }
                    if (!r.optBoolean("ok")) { err.setText(r.optString("error")); return; }
                    sh.dialog.dismiss(); parent.dismiss();
                    e.syncAsync(null);
                    JSONObject res = r.optJSONObject("result");
                    m.alert("Pagato con carta", "Saldo residuo carta: " + Money.fmt(res == null ? "0" : res.optString("balance"))
                            + "\n\nScontrino: il buono multiuso si documenta ora, all'utilizzo. L'app non lo emette in automatico con pagamento \"buono\": emettilo dal registratore con il pagamento previsto per i buoni (non riscosso/buono) per " + Money.fmt(Money.str(total)) + ".");
                });
            } catch (Exception ex) { err.setText(ex.getMessage()); }
        });
        sh.box.addView(ok, lpm(-1, -2, dp(m, 4)));
        m.closeButton(sh);
        sh.dialog.show();
    }
}
