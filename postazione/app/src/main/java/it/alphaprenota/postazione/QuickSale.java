package it.alphaprenota.postazione;

import android.app.Dialog;
import android.view.View;
import android.widget.Button;
import android.widget.CheckBox;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;

import static it.alphaprenota.postazione.Ui.*;

/**
 * Vendita al banco senza appuntamento (apiVersion 10, operazione "sale.quick", permesso cassa.incassa):
 * scelta prodotti (scanner, consigliati/frequenti, quantità) → conto con metodo e scontrino → incasso.
 * Offline-first come "payment.record": la giacenza scende subito in locale, il server ricontrolla (giacenza insufficiente = rifiuto).
 * Lo scontrino è a riga singola "Vendita prodotti" sul reparto IVA configurato, come gli scontrini degli appuntamenti.
 */
final class QuickSale {
    private QuickSale() {}

    static boolean available(Engine e) { return e.apiVersion() >= 10 && e.can("cassa.incassa"); }

    static void start(MainActivity m) {
        if (!available(m.engine)) { m.alert("Non disponibile", "La vendita al banco richiede il permesso cassa.incassa e un server aggiornato."); return; }
        ProductPicker.open(m, "Vendita al banco", null, "Al conto", lines -> checkout(m, lines));
    }

    static BigDecimal lineTotal(Engine e, JSONObject l) {
        BigDecimal unit;
        if (l.has("productId")) { JSONObject p = ProductPicker.find(e.inventoryItems("products"), l.optString("productId")); unit = p == null ? BigDecimal.ZERO : Money.of(p.optString("salePrice")); }
        else unit = Money.of(l.optString("unitPrice"));
        return unit.multiply(BigDecimal.valueOf(l.optInt("quantity", 1))).setScale(2, java.math.RoundingMode.HALF_UP);
    }

    static String lineName(Engine e, JSONObject l) {
        if (!l.has("productId")) return l.optString("description");
        JSONObject p = ProductPicker.find(e.inventoryItems("products"), l.optString("productId"));
        return p == null ? "Articolo" : p.optString("name");
    }

    /** Conto della vendita: righe (− / ✕), "+ Altri prodotti", metodo, scontrino, "Incassa X €" sempre visibile. */
    static void checkout(MainActivity m, List<JSONObject> start) {
        Engine e = m.engine;
        List<JSONObject> lines = new ArrayList<>(start);
        Dialog d = m.sheet();
        LinearLayout box = vbox(m);
        box.setPadding(dp(m, 16), dp(m, 14), dp(m, 16), dp(m, 8));
        box.addView(text(m, "Vendita al banco", 22, TEXT, true));
        LinearLayout list = vbox(m);
        list.setTag("sale-lines");
        box.addView(list, lp(-1, -2));
        Button more = secondary(m, "+ Altri prodotti");
        more.setTag("sale-more");
        box.addView(more, lpm(-1, -2, dp(m, 2)));
        LinearLayout sum = vbox(m);
        sum.setBackground(round(BRAND_SOFT, dp(m, 12), 0, 0));
        sum.setPadding(dp(m, 16), dp(m, 12), dp(m, 16), dp(m, 12));
        LinearLayout.LayoutParams slp = lp(-1, -2); slp.topMargin = dp(m, 10);
        box.addView(sum, slp);
        // v11: cliente facoltativo (storico, punti Fidelity se il programma è "a spesa")
        final JSONObject[] customer = {null};
        LinearLayout who = hbox(m);
        who.setGravity(android.view.Gravity.CENTER_VERTICAL);
        who.setPadding(dp(m, 12), dp(m, 4), dp(m, 4), dp(m, 4));
        who.setBackground(round(WHITE, dp(m, 10), dp(m, 1), LINE));
        TextView whoText = text(m, "", 16, TEXT, false);
        whoText.setTag("sale-customer-name");
        Button whoBtn = secondary(m, "Cliente…");
        whoBtn.setTag("sale-customer");
        who.addView(whoText, weight(1));
        who.addView(whoBtn);
        LinearLayout.LayoutParams wlp = lp(-1, -2); wlp.topMargin = dp(m, 10);
        box.addView(who, wlp);
        box.addView(m.label("Come paga"));
        String[] codes = {"CASH", "CARD", "TRANSFER", "OTHER"};
        final int[] sel = {0};
        Grid methods = new Grid(m, 120, 8, 4);
        Button[] mb = new Button[codes.length];
        CheckBox fiscal = new CheckBox(m);
        fiscal.setTextSize(16);
        fiscal.setMinHeight(dp(m, 48));
        fiscal.setTag("sale-fiscal");
        String unavailable = e.fiscalUnavailableReason();
        boolean fiscalAllowed = e.can("cassa.fiscale") && unavailable == null;
        fiscal.setText(fiscalAllowed ? "Emetti scontrino (" + e.fiscalModel().replace("AXON_", "Axon ") + ")" : "Scontrino non disponibile: " + (unavailable != null ? unavailable : "permesso cassa.fiscale mancante"));
        fiscal.setChecked(fiscalAllowed);
        fiscal.setEnabled(fiscalAllowed);
        for (int i = 0; i < codes.length; i++) {
            final int idx = i;
            mb[i] = button(m, Labels.method(codes[i]), WHITE, TEXT);
            mb[i].setTextSize(18); mb[i].setSingleLine(true); mb[i].setGravity(android.view.Gravity.CENTER); mb[i].setPadding(dp(m, 6), 0, dp(m, 6), 0);
            mb[i].setMinHeight(dp(m, 60)); mb[i].setMinimumHeight(dp(m, 60));
            mb[i].setTag("sale-method-" + codes[i]);
            mb[i].setOnClickListener(v -> {
                sel[0] = idx;
                for (int k = 0; k < mb.length; k++) choice(m, mb[k], k == idx);
                boolean ok2 = fiscalAllowed && (idx == 0 || idx == 1); fiscal.setEnabled(ok2); fiscal.setChecked(ok2);
            });
            choice(m, mb[i], i == 0);
            methods.addView(mb[i]);
        }
        box.addView(methods, lp(-1, -2));
        box.addView(fiscal);
        TextView err = text(m, "", 15, DANGER, false);
        box.addView(err);

        LinearLayout buttons = hbox(m);
        Button cancel = secondary(m, "Annulla"), ok = big(m, "Incassa", OK);
        ok.setTag("sale-confirm");
        ok.setSingleLine(true);
        cancel.setMinHeight(dp(m, 64)); cancel.setMinimumHeight(dp(m, 64));
        buttons.addView(cancel, weight(1)); buttons.addView(gap(m, 10)); buttons.addView(ok, weight(2));
        buttons.setPadding(dp(m, 16), dp(m, 8), dp(m, 16), dp(m, 12));
        buttons.setBackgroundColor(WHITE);

        Runnable[] render = {null};
        final BigDecimal[] total = {BigDecimal.ZERO};
        render[0] = () -> {
            list.removeAllViews();
            total[0] = BigDecimal.ZERO.setScale(2);
            for (JSONObject l : new ArrayList<>(lines)) {
                BigDecimal t = lineTotal(e, l);
                total[0] = total[0].add(t);
                LinearLayout r = hbox(m);
                r.setPadding(dp(m, 12), dp(m, 2), 0, dp(m, 2));
                r.setBackground(round(WHITE, dp(m, 10), dp(m, 1), LINE));
                r.addView(text(m, l.optInt("quantity", 1) + " × " + lineName(e, l), 17, TEXT, false), weight(1));
                r.addView(text(m, Money.fmt(Money.str(t)), 17, TEXT, true));
                r.addView(gap(m, 8));
                Button x = secondary(m, "✕");
                x.setOnClickListener(v -> { lines.remove(l); render[0].run(); });
                r.addView(x, lp(dp(m, 56), dp(m, 48)));
                list.addView(r, lpm(-1, -2, dp(m, 2)));
            }
            if (lines.isEmpty()) list.addView(text(m, "Nessun prodotto: aggiungine almeno uno.", 15, MUTED, false));
            sum.removeAllViews();
            LinearLayout due = m.sumRow("Totale", Money.fmt(Money.str(total[0])), 26, TEXT);
            due.setTag("sale-total");
            sum.addView(due);
            ok.setText(total[0].signum() > 0 ? "Incassa " + Money.fmt(Money.str(total[0])) : "Incassa");
            ok.setEnabled(total[0].signum() > 0);
            if (customer[0] == null) { whoText.setText("Cliente: nessuno (facoltativo)"); whoText.setTextColor(MUTED); whoBtn.setText("Scegli cliente"); }
            else {
                int pts = salePoints(e, total[0]);
                whoText.setText(customer[0].optString("name") + (pts > 0 ? "  ·  +" + pts + " punti" : "")); whoText.setTextColor(TEXT); whoBtn.setText("Cambia");
            }
        };
        whoBtn.setOnClickListener(v -> pickCustomer(m, c -> { customer[0] = c; render[0].run(); }));
        more.setOnClickListener(v -> ProductPicker.open(m, "Altri prodotti", null, "Aggiungi", added -> { merge(lines, added); render[0].run(); }));
        cancel.setOnClickListener(v -> d.dismiss());
        ok.setOnClickListener(v -> {
            if (!ok.isEnabled()) return; // doppio tocco: una sola vendita
            if (lines.isEmpty() || total[0].signum() <= 0) { err.setText("Aggiungi almeno un prodotto"); return; }
            String method = codes[sel[0]];
            String saleId = Crypto.uuid();
            boolean emit = fiscal.isChecked() && fiscal.isEnabled();
            BigDecimal amount = total[0];
            try {
                // giacenza ricontrollata sulla cache (stessa regola del server: mai sotto zero)
                for (JSONObject l : lines) if (l.has("productId")) {
                    JSONObject p = ProductPicker.find(e.inventoryItems("products"), l.getString("productId"));
                    if (p == null || p.optInt("stock") < l.optInt("quantity")) { err.setText(lineName(e, l) + ": giacenza insufficiente"); return; }
                }
                JSONArray arr = new JSONArray();
                // prezzo unitario bloccato su quello mostrato (e battuto sullo scontrino): il server registra lo stesso totale
                for (JSONObject l : lines) {
                    JSONObject c = new JSONObject(l.toString()).put("lineId", Crypto.uuid());
                    if (l.has("productId")) c.put("unitPrice", Money.str(lineTotal(e, new JSONObject().put("productId", l.getString("productId")).put("quantity", 1))));
                    arr.put(c);
                }
                JSONObject data = new JSONObject().put("saleId", saleId).put("method", method).put("lines", arr).put("total", Money.str(amount));
                if (customer[0] != null) data.put("customerId", customer[0].getString("id"));
                e.enqueue("sale.quick", data);
            } catch (Exception ex) { err.setText(ex.getMessage()); return; }
            ok.setEnabled(false);
            d.dismiss();
            if (emit) m.emitReceipt(null, saleId, "Vendita prodotti", amount, BigDecimal.ZERO, method);
            else m.toast("Vendita registrata: " + Money.fmt(Money.str(amount)));
            if (m.refreshTab != null) m.refreshTab.run();
        });
        render[0].run();

        ScrollView sv = new ScrollView(m);
        sv.addView(box);
        LinearLayout frame = vbox(m);
        frame.setBackground(round(WHITE, dp(m, 12), dp(m, 1), LINE));
        frame.addView(sv, new LinearLayout.LayoutParams(-1, -2, 1f));
        View line = new View(m); line.setBackgroundColor(LINE);
        frame.addView(line, lp(-1, dp(m, 1)));
        frame.addView(buttons, lp(-1, -2));
        d.setContentView(frame);
        d.show();
    }

    /** Punti Fidelity stimati sulla vendita: solo programma "a spesa" (BY_SPEND), come il server. */
    static int salePoints(Engine e, BigDecimal total) {
        JSONObject f = e.fidelity().optJSONObject("settings");
        if (f == null || !"BY_SPEND".equals(f.optString("awardMode")) || f.optInt("spendCents") <= 0 || total.signum() <= 0) return 0;
        return (int) (total.movePointRight(2).longValue() / f.optInt("spendCents")) * f.optInt("pointsAward");
    }

    /** Clienti che corrispondono alla ricerca (nome, telefono, email); senza testo: quelli di oggi e recenti. */
    static List<JSONObject> searchCustomers(Engine e, String q, int limit) {
        String t = q == null ? "" : q.trim().toLowerCase(java.util.Locale.ITALY);
        if (t.isEmpty()) return BookingScreen.suggested(e, limit);
        String digits = t.replaceAll("[^0-9]", "");
        List<JSONObject> out = new ArrayList<>();
        for (JSONObject c : e.items("customers")) {
            boolean hit = c.optString("name").toLowerCase(java.util.Locale.ITALY).contains(t) || c.optString("email").toLowerCase(java.util.Locale.ITALY).contains(t)
                    || (digits.length() >= 3 && c.optString("phone").replaceAll("[^0-9]", "").contains(digits));
            if (hit) out.add(c);
            if (out.size() >= limit) break;
        }
        return out;
    }

    interface Picked { void on(JSONObject customer); }

    /** Selettore cliente (cerca mentre scrivi; "Nessun cliente" toglie la scelta). */
    static void pickCustomer(MainActivity m, Picked cb) {
        Engine e = m.engine;
        MainActivity.Sheet sh = m.newSheet("Cliente della vendita");
        android.widget.EditText q = m.field(sh.box, "Cerca nome, telefono o email", "", MainActivity.T_TEXT);
        q.setTag("sale-customer-search");
        LinearLayout list = vbox(m);
        sh.box.addView(list);
        Runnable[] fill = {null};
        fill[0] = () -> {
            list.removeAllViews();
            Button none = secondary(m, "Nessun cliente");
            none.setOnClickListener(v -> { sh.dialog.dismiss(); cb.on(null); });
            list.addView(none, lpm(-1, -2, dp(m, 2)));
            List<JSONObject> found = searchCustomers(e, q.getText().toString(), 30);
            if (found.isEmpty()) list.addView(text(m, "Nessun cliente trovato. I nuovi clienti si creano da Clienti o dalla prenotazione.", 14, MUTED, false));
            for (JSONObject c : found) {
                Button b = secondary(m, c.optString("name") + (c.optString("phone").isEmpty() || c.isNull("phone") ? "" : "  ·  " + c.optString("phone")) + (c.optInt("points") > 0 ? "  ·  " + c.optInt("points") + " pt" : ""));
                b.setGravity(android.view.Gravity.CENTER_VERTICAL | android.view.Gravity.START);
                b.setTag("sale-customer-pick:" + c.optString("id"));
                b.setOnClickListener(v -> { sh.dialog.dismiss(); cb.on(c); });
                list.addView(b, lpm(-1, -2, dp(m, 2)));
            }
        };
        q.addTextChangedListener(new android.text.TextWatcher() {
            public void beforeTextChanged(CharSequence s, int a, int b, int c) {}
            public void onTextChanged(CharSequence s, int a, int b, int c) {}
            public void afterTextChanged(android.text.Editable s) { fill[0].run(); }
        });
        fill[0].run();
        m.closeButton(sh);
        sh.dialog.show();
    }

    /** Somma le quantità degli stessi articoli; le righe libere si aggiungono. */
    static void merge(List<JSONObject> lines, List<JSONObject> added) {
        for (JSONObject a : added) {
            JSONObject same = null;
            if (a.has("productId")) for (JSONObject l : lines) if (a.optString("productId").equals(l.optString("productId"))) same = l;
            try { if (same != null) same.put("quantity", same.optInt("quantity") + a.optInt("quantity")); else lines.add(a); } catch (Exception ignored) {}
        }
    }
}
