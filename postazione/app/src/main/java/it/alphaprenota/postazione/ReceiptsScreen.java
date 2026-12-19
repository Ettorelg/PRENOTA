package it.alphaprenota.postazione;

import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;

import static it.alphaprenota.postazione.Ui.*;

/**
 * Scontrini e vendite di oggi (v11), sul modello dello storico ricevute di AlphaMenu (receipt_history.py / ReceiptHistory.java):
 * sola lettura dei fatti (vendita, incasso, documento fiscale, annullo restano fatti separati) con le sole azioni consentite:
 * storno della vendita al banco, annullo dello scontrino sul registratore (Axon Dado), nuova emissione di uno scontrino non emesso.
 * Ristampa: non disponibile (il protocollo Axon portato non ha la ristampa della copia; si fa dal registratore).
 */
final class ReceiptsScreen {
    private ReceiptsScreen() {}

    static boolean visible(Engine e) { return e.can("cassa.incassa") || e.can("cassa.fiscale") || e.isAdmin(); }

    static boolean canVoidSale(Engine e) { return e.apiVersion() >= 11 && (e.can("cassa.storno") || e.isAdmin()); }

    static boolean voided(JSONObject sale) { return sale != null && !sale.isNull("voidedAt") && !sale.optString("voidedAt").isEmpty(); }

    /** Vendite al banco del giorno (istantanea v11, più recenti prima). */
    static List<JSONObject> salesOf(Engine e, LocalDate day) {
        List<JSONObject> out = new ArrayList<>();
        for (JSONObject s : e.items("counterSales")) {
            try { if (Instant.parse(s.getString("createdAt")).atZone(e.zone()).toLocalDate().equals(day)) out.add(s); } catch (Exception ignored) {}
        }
        return out;
    }

    /** Righe dello storico: {millis, sale | null, entry | null}. Gli scontrini delle vendite stanno nella riga della vendita. */
    static List<Object[]> rows(Engine e, LocalDate day) {
        List<Object[]> out = new ArrayList<>();
        long from = day.atStartOfDay(e.zone()).toInstant().toEpochMilli(), to = day.plusDays(1).atStartOfDay(e.zone()).toInstant().toEpochMilli();
        java.util.Set<String> saleIds = new java.util.HashSet<>();
        for (JSONObject s : salesOf(e, day)) {
            saleIds.add(s.optString("id"));
            long t; try { t = Instant.parse(s.getString("createdAt")).toEpochMilli(); } catch (Exception x) { t = 0; }
            out.add(new Object[]{t, s, null});
        }
        for (FiscalJournal.Entry x : e.db.all()) {
            if (x.createdAt < from || x.createdAt >= to) continue;
            if (x.saleId != null && saleIds.contains(x.saleId)) continue;
            out.add(new Object[]{x.createdAt, null, x});
        }
        out.sort((a, b) -> Long.compare((Long) b[0], (Long) a[0]));
        return out;
    }

    static void show(MainActivity m) {
        Engine e = m.engine;
        LinearLayout box = m.scrollPage();
        LocalDate day = LocalDate.now(e.zone());
        m.sectionTitle(box, "Scontrini e vendite di oggi");
        List<Object[]> rows = rows(e, day);
        // riepilogo in alto: quanti, quanto, cosa va verificato
        int receipts = 0, voids = 0, review = 0; BigDecimal emitted = BigDecimal.ZERO.setScale(2);
        for (FiscalJournal.Entry x : e.db.all()) {
            if (!Instant.ofEpochMilli(x.createdAt).atZone(e.zone()).toLocalDate().equals(day)) continue;
            if (FiscalJournal.needsReview(x)) review++;
            else if (x.emitted() && x.isVoid()) voids++;
            else if (x.emitted()) { receipts++; emitted = emitted.add(Money.of(x.amount)); }
        }
        Grid tiles = new Grid(m, 150, 10, 4);
        HomeScreen.tile(m, tiles, "Scontrini", String.valueOf(receipts));
        HomeScreen.tile(m, tiles, "Totale emesso", Money.fmt(emitted));
        HomeScreen.tile(m, tiles, "Annulli", String.valueOf(voids));
        HomeScreen.tile(m, tiles, "Da verificare", String.valueOf(review));
        box.addView(tiles, lp(-1, -2));
        if (review > 0) {
            Button go = button(m, "⚠ " + review + " esit" + (review == 1 ? "o" : "i") + " da verificare sul registratore", 0xFFFFF3E0, 0xFFE65100);
            go.setTag("receipts-review");
            go.setOnClickListener(v -> m.go("fiscale"));
            box.addView(go, lpm(-1, -2, dp(m, 6)));
        }
        if (e.apiVersion() > 0 && e.apiVersion() < 11) box.addView(text(m, "Server non aggiornato: storno delle vendite al banco non disponibile.", 14, MUTED, false));
        if (rows.isEmpty()) box.addView(text(m, "Nessuno scontrino o vendita al banco oggi.", 16, MUTED, false));
        for (Object[] r : rows) box.addView(r[1] != null ? saleCard(m, (JSONObject) r[1]) : entryCard(m, (FiscalJournal.Entry) r[2]), lpm(-1, -2, dp(m, 4)));
        m.refreshTab = () -> m.go("scontrini");
    }

    static TextView chip(MainActivity m, String s, int fg, int bg) {
        TextView t = text(m, s, 14, fg, true);
        t.setBackground(round(bg, dp(m, 8), 0, 0));
        t.setPadding(dp(m, 10), dp(m, 4), dp(m, 10), dp(m, 4));
        return t;
    }

    static String receiptLine(FiscalJournal.Entry x) {
        if (x == null) return "Senza scontrino";
        return (x.isVoid() ? "Annullo " : "Scontrino ") + Labels.fiscalState(x.state).toLowerCase(java.util.Locale.ITALY) + (x.documentNumber == null ? "" : " · n. " + x.documentNumber);
    }

    static LinearLayout saleCard(MainActivity m, JSONObject s) {
        Engine e = m.engine;
        LinearLayout c = vbox(m);
        card(m, c);
        c.setTag("sale-row:" + s.optString("id"));
        boolean isVoided = voided(s), pending = s.optBoolean("local");
        LinearLayout head = hbox(m);
        head.setGravity(android.view.Gravity.CENTER_VERTICAL);
        head.addView(text(m, m.fmtTime(s.optString("createdAt")) + " · Vendita al banco", 18, isVoided ? MUTED : TEXT, true), weight(1));
        head.addView(text(m, (isVoided ? "−" : "") + Money.fmt(s.optString("total")), 20, isVoided ? DANGER : TEXT, true));
        c.addView(head);
        StringBuilder what = new StringBuilder();
        JSONArray lines = s.optJSONArray("lines");
        for (int i = 0; lines != null && i < lines.length() && i < 4; i++) {
            JSONObject l = lines.optJSONObject(i);
            if (what.length() > 0) what.append(", ");
            what.append(l.optInt("quantity", 1)).append("× ").append(l.optString("description", QuickSale.lineName(e, l)));
        }
        if (lines != null && lines.length() > 4) what.append(" e altri ").append(lines.length() - 4);
        String customer = s.isNull("customerName") ? "" : s.optString("customerName");
        c.addView(text(m, Labels.method(s.optString("method")) + (customer.isEmpty() ? "" : " · " + customer) + (what.length() == 0 ? "" : " · " + what), 15, MUTED, false));
        FiscalJournal.Entry receipt = FiscalJournal.ofSale(e.db, s.optString("id"));
        FiscalJournal.Entry voidDoc = receipt == null ? null : FiscalJournal.voidOf(e.db, receipt.id);
        LinearLayout chips = hbox(m);
        if (pending) { chips.addView(chip(m, "In attesa del server", 0xFFE65100, 0xFFFFF3E0)); chips.addView(gap(m, 6)); }
        if (isVoided) { chips.addView(chip(m, "Stornata" + (s.isNull("voidReason") ? "" : ": " + s.optString("voidReason")), DANGER, 0xFFFDECEA)); chips.addView(gap(m, 6)); }
        chips.addView(chip(m, receiptLine(receipt), receipt != null && receipt.emitted() ? OK : MUTED, BG));
        if (voidDoc != null) { chips.addView(gap(m, 6)); chips.addView(chip(m, receiptLine(voidDoc), voidDoc.emitted() ? OK : 0xFFE65100, BG)); }
        LinearLayout.LayoutParams cp = lp(-1, -2); cp.topMargin = dp(m, 6);
        c.addView(chips, cp);
        Grid actions = new Grid(m, 200, 8, 3);
        if (!isVoided && !pending && canVoidSale(e)) {
            Button b = button(m, "Storna vendita", WHITE, DANGER);
            b.setTag("sale-void:" + s.optString("id"));
            b.setOnClickListener(v -> voidSale(m, s, receipt));
            actions.addView(b);
        }
        if (isVoided && receipt != null && voidDoc == null && FiscalJournal.voidBlocker(e.db, receipt, e.fiscalModel()) == null && e.can("cassa.fiscale")) {
            Button b = button(m, "Annullo sul registratore", WHITE, DANGER);
            b.setTag("receipt-void:" + receipt.id);
            b.setOnClickListener(v -> askFiscalVoid(m, receipt));
            actions.addView(b);
        }
        if (!isVoided && receipt == null && e.can("cassa.fiscale") && e.fiscalUnavailableReason() == null && ("CASH".equals(s.optString("method")) || "CARD".equals(s.optString("method")))) {
            Button b = secondary(m, "Emetti scontrino");
            b.setTag("sale-emit:" + s.optString("id"));
            b.setOnClickListener(v -> m.confirm("Scontrino della vendita", "Emettere lo scontrino di " + Money.fmt(s.optString("total")) + " (" + Labels.method(s.optString("method")) + ")?", "Emetti",
                    () -> m.emitReceipt(null, s.optString("id"), "Vendita prodotti", Money.of(s.optString("total")), BigDecimal.ZERO, s.optString("method"))));
            actions.addView(b);
        }
        if (actions.getChildCount() > 0) { LinearLayout.LayoutParams ap = lp(-1, -2); ap.topMargin = dp(m, 8); c.addView(actions, ap); }
        return c;
    }

    static LinearLayout entryCard(MainActivity m, FiscalJournal.Entry x) {
        Engine e = m.engine;
        LinearLayout c = vbox(m);
        card(m, c);
        c.setTag("receipt-row:" + x.id);
        boolean review = FiscalJournal.needsReview(x);
        if (review) c.setBackground(round(0xFFFFF3E0, dp(m, 12), dp(m, 2), 0xFFE65100));
        JSONObject a = x.appointmentId == null ? null : e.find("appointments", x.appointmentId);
        String title = x.isVoid() ? "Annullo scontrino" : a != null ? a.optString("customerName") + " · " + a.optString("serviceName") : "Scontrino";
        LinearLayout head = hbox(m);
        head.addView(text(m, m.fmtTime(Instant.ofEpochMilli(x.createdAt).toString()) + " · " + title, 18, TEXT, true), weight(1));
        head.addView(text(m, (x.isVoid() ? "−" : "") + Money.fmt(x.amount), 20, x.isVoid() ? DANGER : TEXT, true));
        c.addView(head);
        c.addView(text(m, receiptLine(x) + (x.method == null ? "" : " · " + Labels.method(x.method)), 15, review ? 0xFFE65100 : MUTED, review));
        if (review) {
            Button go = button(m, "Verifica in Fiscale", 0xFFFFF3E0, 0xFFE65100);
            go.setOnClickListener(v -> m.go("fiscale"));
            c.addView(go, lpm(-1, -2, dp(m, 4)));
        } else if (!x.isVoid() && x.emitted() && FiscalJournal.voidOf(e.db, x.id) == null && e.can("cassa.fiscale") && (e.can("cassa.storno") || e.isAdmin())) {
            String blocker = FiscalJournal.voidBlocker(e.db, x, e.fiscalModel());
            if (blocker == null) {
                Button b = button(m, "Annullo sul registratore", WHITE, DANGER);
                b.setTag("receipt-void:" + x.id);
                b.setOnClickListener(v -> m.confirm("Annullare lo scontrino n. " + x.documentNumber + "?",
                        "Il registratore emette il documento di annullo dello scontrino originale.\n\nL'incasso NON viene stornato: se va restituito, usa anche \"Storna incasso\" dalla scheda appuntamento.", "Emetti annullo",
                        () -> runFiscalVoid(m, x)));
                c.addView(b, lpm(-1, -2, dp(m, 4)));
            }
        }
        return c;
    }

    /** Motivo + conferma → sale.void online (mai in coda: serve l'esito del server). Poi il documento fiscale. */
    static void voidSale(MainActivity m, JSONObject sale, FiscalJournal.Entry receipt) {
        Engine e = m.engine;
        MainActivity.Sheet sh = m.newSheet("Storno vendita " + Money.fmt(sale.optString("total")));
        sh.box.addView(text(m, "La vendita resta nello storico come stornata, gli articoli tornano in magazzino e l'importo esce dagli incassi di oggi. "
                + "Restituisci " + Money.fmt(sale.optString("total")) + " (" + Labels.method(sale.optString("method")) + ") al cliente.", 15, TEXT, false));
        String fiscalNote = receipt == null ? "Nessuno scontrino emesso per questa vendita." : FiscalJournal.voidBlocker(e.db, receipt, e.fiscalModel()) == null
                ? "Dopo lo storno potrai emettere l'annullo dello scontrino n. " + receipt.documentNumber + " sul registratore."
                : "Scontrino n. " + receipt.documentNumber + ": l'annullo va fatto dal registratore (" + FiscalJournal.voidBlocker(e.db, receipt, e.fiscalModel()) + ").";
        TextView fn = text(m, fiscalNote, 14, MUTED, false);
        fn.setPadding(0, dp(m, 6), 0, 0);
        sh.box.addView(fn);
        EditText reason = m.field(sh.box, "Motivo dello storno (obbligatorio)", "", MainActivity.T_TEXT);
        reason.setTag("sale-void-reason");
        TextView err = text(m, "", 15, DANGER, false);
        sh.box.addView(err);
        Button ok = big(m, "Conferma storno", DANGER);
        ok.setTag("sale-void-confirm");
        ok.setOnClickListener(v -> {
            String why = reason.getText().toString().trim();
            if (why.length() < 3) { err.setText("Indica il motivo (almeno 3 caratteri)"); return; }
            if (!ok.isEnabled()) return;
            ok.setEnabled(false);
            try {
                e.submit("sale.void", new JSONObject().put("saleId", sale.getString("id")).put("reason", why), (r, ex) -> {
                    ok.setEnabled(true);
                    if (ex != null) { err.setText("Serve la connessione al server: " + MainActivity.friendly(ex)); return; }
                    if (!r.optBoolean("ok")) { err.setText(r.optString("error")); return; }
                    sh.dialog.dismiss();
                    String msg = outcome(r.optJSONObject("result"));
                    if (receipt != null && FiscalJournal.voidBlocker(e.db, receipt, e.fiscalModel()) == null && e.can("cassa.fiscale"))
                        m.confirm("Storno registrato", msg + "\n\nEmettere ora l'annullo dello scontrino n. " + receipt.documentNumber + " sul registratore?", "Emetti annullo", () -> runFiscalVoid(m, receipt));
                    else m.alert("Storno registrato", msg + (receipt != null ? "\n\nSCONTRINO N. " + receipt.documentNumber + (receipt.docDate == null ? "" : " del " + receipt.docDate)
                            + ": esegui l'annullo dal registratore telematico." : ""));
                    m.go("scontrini");
                });
            } catch (Exception ex) { ok.setEnabled(true); err.setText(ex.getMessage()); }
        });
        sh.box.addView(ok, lpm(-1, -2, dp(m, 6)));
        m.closeButton(sh);
        sh.dialog.show();
    }

    /** Testo di esito dello storno (logica pura per i test). */
    static String outcome(JSONObject r) {
        if (r == null) return "Vendita stornata.";
        StringBuilder sb = new StringBuilder("Restituisci al cliente ").append(Money.fmt(r.optString("refundToCustomer", "0"))).append(" (").append(Labels.method(r.optString("method"))).append(").");
        if (r.optInt("restocked") > 0) sb.append("\nArticoli tornati in magazzino: ").append(r.optInt("restocked")).append(".");
        if (r.optInt("pointsRemoved") > 0) sb.append("\nPunti Fidelity tolti: ").append(r.optInt("pointsRemoved")).append(".");
        return sb.toString();
    }

    static void askFiscalVoid(MainActivity m, FiscalJournal.Entry receipt) {
        m.confirm("Annullo scontrino n. " + receipt.documentNumber, "Il registratore emette il documento di annullo dello scontrino originale (" + Money.fmt(receipt.amount) + "). Non si ripete in caso di dubbio.", "Emetti annullo", () -> runFiscalVoid(m, receipt));
    }

    @SuppressWarnings("deprecation")
    static void runFiscalVoid(MainActivity m, FiscalJournal.Entry receipt) {
        android.app.ProgressDialog p = new android.app.ProgressDialog(m);
        p.setMessage("Annullo in corso… non spegnere il registratore");
        p.setCancelable(false);
        m.track(p).show();
        m.engine.voidReceipt(receipt.id, (x, error) -> {
            p.dismiss();
            if (error != null) { m.alert("Annullo non inviato", error.getMessage() + "\n\nNessun comando è stato inviato al registratore."); return; }
            switch (x.state) {
                case FiscalJournal.EMITTED: m.alert("Annullo emesso", "Documento di annullo n. " + x.documentNumber + " dello scontrino n. " + receipt.documentNumber + "."); break;
                case FiscalJournal.NOT_SENT: m.alert("Annullo non inviato", x.detail + "\n\nNessun comando inviato: puoi riprovare o fare l'annullo dal registratore."); break;
                default: m.alert("ESITO INCERTO", "L'annullo potrebbe essere stato emesso.\n\n" + x.detail + "\n\nNON RIPETERE: controlla il registratore e indica l'esito in Fiscale › Registro.");
            }
            m.go("scontrini");
        });
    }
}
