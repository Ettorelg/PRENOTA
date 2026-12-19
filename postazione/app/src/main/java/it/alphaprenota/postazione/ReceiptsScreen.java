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
        long from = day.atStartOfDay(e.zone()).toInstant().toEpochMilli(), to = day.plusDays(1).atStartOfDay(e.zone()).toInstant().toEpochMilli();
        ClosingScreen.Receipts rc = ClosingScreen.receipts(e.db.all(), from, to); // stessi conti della chiusura
        int review = rc.review;
        Grid tiles = new Grid(m, 150, 10, 4);
        HomeScreen.tile(m, tiles, "Scontrini", String.valueOf(rc.emitted));
        HomeScreen.tile(m, tiles, "Totale emesso", Money.fmt(rc.emittedAmount));
        HomeScreen.tile(m, tiles, "Annulli", String.valueOf(rc.voids));
        if (rc.voids > 0) {
            HomeScreen.tile(m, tiles, "Annullato", "−" + Money.fmt(rc.voidAmount));
            HomeScreen.tile(m, tiles, "Netto", Money.fmt(rc.net()));
        }
        HomeScreen.tile(m, tiles, "Da verificare", String.valueOf(review));
        box.addView(tiles, lp(-1, -2));
        if (review > 0) {
            Button go = button(m, "⚠ " + review + " esit" + (review == 1 ? "o" : "i") + " da verificare sul registratore", 0xFFFFF3E0, 0xFFE65100);
            go.setTag("receipts-review");
            go.setOnClickListener(v -> m.go("fiscale"));
            box.addView(go, lpm(-1, -2, dp(m, 6)));
        }
        accontiSection(m, box);
        voidTasksSection(m, box);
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

    /** Metodo mostrato sulla riga; l'annullo eredita quello dell'originale (es. acconto online = pagamento elettronico). */
    static String methodLabel(Engine e, FiscalJournal.Entry x) {
        FiscalJournal.Entry src = x.isVoid() && x.originalId != null && e.db.entry(x.originalId) != null ? e.db.entry(x.originalId) : x;
        return src.isAcconto() ? " · pagamento elettronico (online)" : src.method == null ? "" : " · " + Labels.method(src.method);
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
        String title = x.isVoid() ? "Annullo scontrino" : x.isAcconto() ? "Acconto online" + (a != null ? " · " + a.optString("customerName") : "") : a != null ? a.optString("customerName") + " · " + a.optString("serviceName") : "Scontrino";
        LinearLayout head = hbox(m);
        head.addView(text(m, m.fmtTime(Instant.ofEpochMilli(x.createdAt).toString()) + " · " + title, 18, TEXT, true), weight(1));
        head.addView(text(m, (x.isVoid() ? "−" : "") + Money.fmt(total(x)), 20, x.isVoid() ? DANGER : TEXT, true));
        c.addView(head);
        c.addView(text(m, receiptLine(x) + methodLabel(e, x), 15, review ? 0xFFE65100 : MUTED, review));
        if ((FiscalJournal.NOT_SENT.equals(x.state) || FiscalJournal.UNCERTAIN.equals(x.state)) && x.detail != null && !x.detail.trim().isEmpty()) {
            TextView why = text(m, "Motivo: " + Engine.shortReason(x.detail), 14, review ? 0xFFE65100 : MUTED, false);
            why.setTag("receipt-reason:" + x.id);
            c.addView(why);
        }
        if (review) {
            Button go = button(m, "Verifica in Fiscale", 0xFFFFF3E0, 0xFFE65100);
            go.setOnClickListener(v -> m.go("fiscale"));
            c.addView(go, lpm(-1, -2, dp(m, 4)));
        } else if (!x.isVoid() && !x.isAcconto() && x.emitted() && FiscalJournal.voidOf(e.db, x.id) == null && e.can("cassa.fiscale") && (e.can("cassa.storno") || e.isAdmin())) {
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

    /** Totale del documento: incassato + parte online (elettronico). */
    static BigDecimal total(FiscalJournal.Entry x) { return Money.of(x.amount).add(x.prepaid == null ? BigDecimal.ZERO : Money.of(x.prepaid)); }

    static String dayOf(Engine e, String iso) {
        try { return Instant.parse(iso).atZone(e.zone()).toLocalDate().format(java.time.format.DateTimeFormatter.ofPattern("dd/MM/yyyy")); } catch (Exception x) { return ""; }
    }

    /**
     * (v12) Acconti da scontrinare: pagamenti online confermati non ancora documentati. Di norma vengono emessi da soli dopo la
     * sincronizzazione; qui si vedono quelli in attesa (registratore spento, operatore senza permesso, in carico altrove) con "Emetti ora".
     */
    static void accontiSection(MainActivity m, LinearLayout box) {
        Engine e = m.engine;
        List<JSONObject> list = e.accontiToFiscalize();
        if (list.isEmpty()) return;
        LinearLayout c = vbox(m);
        c.setTag("acconti-section");
        c.setPadding(dp(m, 16), dp(m, 12), dp(m, 16), dp(m, 12));
        c.setBackground(round(0xFFFFF3E0, dp(m, 12), dp(m, 2), 0xFFE65100));
        LinearLayout head = hbox(m);
        head.setGravity(android.view.Gravity.CENTER_VERTICAL);
        head.addView(text(m, "Acconti da scontrinare · " + list.size(), 18, 0xFFE65100, true), weight(1));
        boolean canEmit = e.can("cassa.fiscale");
        String unavailable = e.fiscalUnavailableReason();
        if (canEmit && unavailable == null && list.size() > 1) {
            Button all = button(m, "Emetti tutti", ApptSheet.ACCENT, WHITE);
            all.setTag("acconti-emit-all");
            all.setOnClickListener(v -> { e.autoFiscalizeAcconti(); m.toast("Emissione acconti avviata"); m.go("scontrini"); });
            head.addView(all);
        }
        c.addView(head);
        c.addView(text(m, "Pagamenti online: lo scontrino (pagamento elettronico) si emette alla prima occasione dopo il pagamento, anche se l'appuntamento è futuro, annullato con acconto trattenuto o il cliente non si è presentato.", 14, TEXT, false));
        if (!canEmit) c.addView(text(m, "Serve un operatore con permesso Scontrini (cassa.fiscale) per emetterli.", 14, MUTED, false));
        else if (unavailable != null) c.addView(text(m, unavailable + ": verranno emessi quando il registratore è disponibile.", 14, MUTED, false));
        for (JSONObject x : list) {
            LinearLayout row = vbox(m);
            card(m, row);
            row.setTag("acconto-row:" + x.optString("appointmentId"));
            LinearLayout top = hbox(m);
            top.setGravity(android.view.Gravity.CENTER_VERTICAL);
            String who = x.isNull("customerName") ? "" : x.optString("customerName");
            top.addView(text(m, (who.isEmpty() ? "" : who + " · ") + x.optString("description"), 16, TEXT, true), weight(1));
            top.addView(text(m, Money.fmt(x.optString("amount")), 18, TEXT, true));
            row.addView(top);
            String paidAt = x.isNull("paidAt") ? "" : dayOf(e, x.optString("paidAt"));
            String status = x.optString("appointmentStatus");
            row.addView(text(m, (paidAt.isEmpty() ? "" : "Pagato il " + paidAt + " · ") + "Appuntamento " + Labels.status(status).toLowerCase(java.util.Locale.ITALY), 14, MUTED, false));
            String lastErr = e.lastAccontoError(x.optString("appointmentId"));
            if (lastErr != null && !lastErr.isEmpty()) {
                TextView why = text(m, "Ultimo tentativo non riuscito: " + lastErr, 14, 0xFFE65100, false);
                why.setTag("acconto-reason:" + x.optString("appointmentId"));
                row.addView(why);
            }
            if (e.claimedElsewhere(x)) {
                row.addView(text(m, "In emissione su " + (x.isNull("claimedByName") ? "un'altra postazione" : x.optString("claimedByName")) + ".", 14, 0xFFE65100, true));
                if (e.isAdmin()) {
                    Button rel = secondary(m, "Rilascia (solo se NON emesso)");
                    rel.setTag("acconto-release:" + x.optString("appointmentId"));
                    rel.setOnClickListener(v -> m.confirm("Rilasciare l'acconto?", "Verifica PRIMA sul registratore di quella postazione che lo scontrino dell'acconto non sia stato emesso: altrimenti verrebbe emesso due volte.", "Rilascia", () -> {
                        try { e.submit("online.fiscal.release", new JSONObject().put("appointmentId", x.optString("appointmentId")), (r, ex) -> {
                            if (ex != null || !r.optBoolean("ok")) m.alert("Rilascio non riuscito", ex != null ? MainActivity.friendly(ex) : r.optString("error"));
                            else e.syncAsync((v2, ex2) -> m.go("scontrini"));
                        }); } catch (Exception ignored) {}
                    }));
                    row.addView(rel, lpm(-1, -2, dp(m, 4)));
                }
            } else if (canEmit && unavailable == null) {
                Button now = button(m, "Emetti ora", ApptSheet.ACCENT, WHITE);
                now.setTag("acconto-emit:" + x.optString("appointmentId"));
                now.setOnClickListener(v -> emitAcconto(m, x));
                row.addView(now, lpm(-1, -2, dp(m, 4)));
            }
            c.addView(row, lpm(-1, -2, dp(m, 4)));
        }
        box.addView(c, lpm(-1, -2, dp(m, 6)));
    }

    @SuppressWarnings("deprecation")
    static void emitAcconto(MainActivity m, JSONObject x) {
        android.app.ProgressDialog p = new android.app.ProgressDialog(m);
        p.setMessage("Scontrino acconto in corso… non spegnere il registratore");
        p.setCancelable(false);
        m.track(p).show();
        m.engine.emitAcconto(x, (r, error) -> {
            p.dismiss();
            if (error != null) { m.alert("Scontrino acconto non emesso", error.getMessage()); m.go("scontrini"); return; }
            switch (r.state) {
                case FiscalJournal.EMITTED: m.toast("Scontrino acconto n. " + r.documentNumber + " emesso"); break;
                case FiscalJournal.NOT_SENT: m.alert("Scontrino acconto non inviato", r.detail + "\n\nNessun comando inviato: verrà riproposto."); break;
                default: m.alert("ESITO INCERTO", "Lo scontrino dell'acconto potrebbe essere stato emesso.\n\n" + r.detail + "\n\nNON RIPETERE: controlla il registratore e indica l'esito in Registratore.");
            }
            m.go("scontrini");
        });
    }

    /**
     * (v12) Annulli da fare: scontrino acconto già emesso e pagamento poi rimborsato. Il rimborso Stripe è già avvenuto (non aspetta
     * l'annullo). Axon Dado con riferimento noto: "Emetti annullo"; altrimenti istruzioni e "Annullo fatto sul registratore".
     */
    static void voidTasksSection(MainActivity m, LinearLayout box) {
        Engine e = m.engine;
        List<JSONObject> tasks = e.onlineVoidTasks();
        if (tasks.isEmpty()) return;
        LinearLayout c = vbox(m);
        c.setTag("void-tasks-section");
        c.setPadding(dp(m, 16), dp(m, 12), dp(m, 16), dp(m, 12));
        c.setBackground(round(0xFFFDECEA, dp(m, 12), dp(m, 2), DANGER));
        c.addView(text(m, "Annulli da fare · " + tasks.size(), 18, DANGER, true));
        c.addView(text(m, "Acconti online rimborsati dopo l'emissione dello scontrino: va emesso l'annullo sul registratore. Se resta un importo trattenuto, dopo l'annullo viene riemesso lo scontrino per quell'importo.", 14, TEXT, false));
        boolean allowed = e.can("cassa.fiscale");
        for (JSONObject t : tasks) {
            LinearLayout row = vbox(m);
            card(m, row);
            String id = t.optString("appointmentId");
            row.setTag("void-task:" + id);
            String doc = t.isNull("document") ? null : t.optString("document");
            String date = t.isNull("documentDate") ? "" : t.optString("documentDate");
            LinearLayout top = hbox(m);
            top.addView(text(m, (t.isNull("customerName") ? "" : t.optString("customerName") + " · ") + "Scontrino acconto " + (doc == null ? "(numero non noto)" : "n. " + doc), 16, TEXT, true), weight(1));
            top.addView(text(m, Money.fmt(t.optString("amount")), 18, DANGER, true));
            row.addView(top);
            BigDecimal retained = Money.of(t.optString("retained", "0"));
            row.addView(text(m, (date.isEmpty() ? "" : "Emesso il " + date + " · ") + (retained.signum() > 0 ? "trattenuto " + Money.fmt(retained) + " (da riemettere dopo l'annullo)" : "rimborsato per intero"), 14, MUTED, false));
            FiscalJournal.Entry original = doc == null ? null : e.accontoReceipt(id, doc);
            String blocker = original == null ? "Scontrino emesso da un'altra postazione o numero non noto" : FiscalJournal.voidBlocker(e.db, original, e.fiscalModel());
            if (!allowed) { row.addView(text(m, "Serve il permesso Scontrini (cassa.fiscale).", 14, MUTED, false)); }
            else if (blocker == null && (e.can("cassa.storno") || e.isAdmin())) {
                Button b = button(m, "Emetti annullo sul registratore", WHITE, DANGER);
                b.setTag("void-task-auto:" + id);
                b.setOnClickListener(v -> askFiscalVoid(m, original));
                row.addView(b, lpm(-1, -2, dp(m, 4)));
            } else {
                row.addView(text(m, "Come fare: sul registratore esegui l'ANNULLO del documento " + (doc == null ? "dell'acconto" : "n. " + doc) + (date.isEmpty() ? "" : " del " + date)
                        + " (" + Money.fmt(t.optString("amount")) + "), poi tocca \"Annullo fatto\"." + (blocker == null ? "" : " (" + blocker + ")"), 14, TEXT, false));
                Button done = secondary(m, "Annullo fatto sul registratore");
                done.setTag("void-task-done:" + id);
                done.setOnClickListener(v -> m.confirm("Annullo eseguito?", "Confermi di aver emesso sul registratore l'annullo dello scontrino " + (doc == null ? "dell'acconto" : "n. " + doc) + "?", "Sì, fatto",
                        () -> e.markOnlineVoidDone(id, null, (r, ex) -> {
                            if (ex != null || !r.optBoolean("ok")) { m.alert("Non registrato", ex != null ? "Serve la connessione al server: " + MainActivity.friendly(ex) : r.optString("error")); return; }
                            e.syncAsync((v2, ex2) -> m.go("scontrini"));
                        })));
                row.addView(done, lpm(-1, -2, dp(m, 4)));
            }
            c.addView(row, lpm(-1, -2, dp(m, 4)));
        }
        box.addView(c, lpm(-1, -2, dp(m, 6)));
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
        m.confirm("Annullo scontrino n. " + receipt.documentNumber, "Il registratore emette il documento di annullo dello scontrino originale (" + Money.fmt(total(receipt)) + "). Non si ripete in caso di dubbio.", "Emetti annullo", () -> runFiscalVoid(m, receipt));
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
