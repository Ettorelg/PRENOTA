package it.alphaprenota.postazione;

import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static it.alphaprenota.postazione.Ui.*;

/**
 * Chiusura giornaliera (permesso "chiusure"): riepilogo incassi di oggi, esiti degli scontrini e
 * chiusura fiscale Z / lettura X (Axon Dado: comando dall'app; DCR13: Z dal Fiscal Core, registrata qui).
 */
final class ClosingScreen {
    private ClosingScreen() {}

    static Map<String, BigDecimal> byMethod(List<String[]> rows) {
        Map<String, BigDecimal> m = new LinkedHashMap<>();
        for (String code : new String[]{"CASH", "CARD", "TRANSFER", "OTHER"}) m.put(code, BigDecimal.ZERO.setScale(2));
        for (String[] r : rows) { String k = m.containsKey(r[1]) ? r[1] : "OTHER"; m.put(k, m.get(k).add(Money.of(r[0]))); }
        return m;
    }

    /** Cassa del server: incassato (denaro) e consumo buoni separati; server precedenti: solo paymentsByMethod. */
    static void fillServerCash(MainActivity m, LinearLayout out, JSONObject r) {
        JSONObject collected = r.optJSONObject("collected"), vouchers = r.optJSONObject("voucherUsage");
        JSONArray pm = collected != null ? collected.optJSONArray("byMethod") : r.optJSONArray("paymentsByMethod");
        BigDecimal s = BigDecimal.ZERO.setScale(2);
        if (pm != null) for (int i = 0; i < pm.length(); i++) {
            JSONObject x = pm.optJSONObject(i);
            out.addView(m.row(Labels.method(x.optString("method")), Money.fmt(x.optString("amount")) + " · " + x.optInt("count")));
            s = s.add(Money.of(x.optString("amount")));
        }
        out.addView(m.row("Totale incassato", Money.fmt(collected != null ? Money.of(collected.optString("total")) : s)));
        if (collected != null) {
            BigDecimal sales = Money.of(collected.optJSONObject("packageSales") == null ? "0" : collected.optJSONObject("packageSales").optString("amount"))
                    .add(Money.of(collected.optJSONObject("giftCardSales") == null ? "0" : collected.optJSONObject("giftCardSales").optString("amount")))
                    .add(Money.of(collected.optJSONObject("prepaidSales") == null ? "0" : collected.optJSONObject("prepaidSales").optString("amount")));
            if (sales.signum() != 0) out.addView(m.row("di cui vendite pacchetti/gift card", Money.fmt(sales)));
            if (Money.of(collected.optString("reversals", "0")).signum() != 0) out.addView(m.row("di cui storni (sottratti)", "−" + Money.fmt(collected.optString("reversals"))));
        }
        if (vouchers != null) {
            out.addView(m.row("Consumo buoni", Money.fmt(vouchers.optString("total", "0"))));
            JSONArray vm = vouchers.optJSONArray("byMethod");
            if (vm != null) for (int i = 0; i < vm.length(); i++) { JSONObject x = vm.optJSONObject(i); out.addView(m.row("  " + Labels.method(x.optString("method")), Money.fmt(x.optString("amount")) + " · " + x.optInt("count"))); }
        }
    }

    /** Conteggio scontrini del giorno dal registro locale: emessi (vendite), annulli, da verificare, non emessi. */
    static final class Receipts {
        int emitted, voids, review, failed, acconti;
        BigDecimal emittedAmount = BigDecimal.ZERO.setScale(2), voidAmount = BigDecimal.ZERO.setScale(2), accontiAmount = BigDecimal.ZERO.setScale(2);
        BigDecimal net() { return emittedAmount.subtract(voidAmount); }
    }

    static Receipts receipts(List<FiscalJournal.Entry> all, long from, long to) {
        Receipts r = new Receipts();
        for (FiscalJournal.Entry x : all) {
            if (x.createdAt < from || x.createdAt >= to) continue;
            // totale documento = incassato + parte online (elettronico); gli acconti online (v12) sono scontrini del giorno di emissione
            if (x.emitted() && x.isVoid()) { r.voids++; r.voidAmount = r.voidAmount.add(ReceiptsScreen.total(x)); }
            else if (x.emitted()) {
                r.emitted++; r.emittedAmount = r.emittedAmount.add(ReceiptsScreen.total(x));
                if (x.isAcconto()) { r.acconti++; r.accontiAmount = r.accontiAmount.add(ReceiptsScreen.total(x)); }
            }
            else if (FiscalJournal.needsReview(x)) r.review++;
            else r.failed++;
        }
        return r;
    }

    /** Avvisi prima della chiusura (stile AlphaMenu: cosa manca o è incerto, in chiaro). Lista vuota = tutto pronto. */
    static List<String> warnings(int queued, int pendingCash, Receipts rc, FiscalClosing.Entry closingToVerify) { return warnings(queued, pendingCash, rc, closingToVerify, 0, 0); }

    static List<String> warnings(int queued, int pendingCash, Receipts rc, FiscalClosing.Entry closingToVerify, int accontiPending, int voidTasks) {
        List<String> w = new java.util.ArrayList<>();
        if (accontiPending > 0) w.add(accontiPending + (accontiPending == 1 ? " acconto online da scontrinare" : " acconti online da scontrinare") + ": emettili prima della Z (vanno nel giorno del pagamento o alla prima occasione).");
        if (voidTasks > 0) w.add(voidTasks + (voidTasks == 1 ? " annullo" : " annulli") + " di scontrino acconto da fare (pagamenti online rimborsati).");
        if (closingToVerify != null) w.add("Chiusura " + closingToVerify.kind + " precedente con esito incerto: verificala prima di procedere.");
        if (rc.review > 0) w.add(rc.review + " scontrin" + (rc.review == 1 ? "o" : "i") + " con esito da verificare sul registratore.");
        if (queued > 0) w.add(queued + " operazion" + (queued == 1 ? "e" : "i") + " ancora in coda (postazione offline?): il totale del server non le include.");
        if (pendingCash > 0) w.add(pendingCash + " incass" + (pendingCash == 1 ? "o" : "i") + " in attesa di conferma del server.");
        if (rc.failed > 0) w.add(rc.failed + " scontrin" + (rc.failed == 1 ? "o" : "i") + " non emess" + (rc.failed == 1 ? "o" : "i") + ": controlla in Scontrini se va emesso di nuovo.");
        return w;
    }

    static void show(MainActivity m) {
        Engine e = m.engine;
        LinearLayout box = m.scrollPage();
        LocalDate d = LocalDate.now(e.zone());
        long from = d.atStartOfDay(e.zone()).toInstant().toEpochMilli(), to = d.plusDays(1).atStartOfDay(e.zone()).toInstant().toEpochMilli();
        m.sectionTitle(box, "Chiusura giornaliera · " + MainActivity.capital(d.format(MainActivity.DAY)));

        // ---- 1. riepilogo per metodo (questa postazione), numeri grandi
        List<String[]> rows = e.db.payments(from, to);
        CashLog.Summary sum = CashLog.summarize(rows);
        LinearLayout local = vbox(m);
        card(m, local);
        local.setTag("closing-summary");
        LinearLayout head = hbox(m);
        head.setGravity(android.view.Gravity.CENTER_VERTICAL);
        head.addView(text(m, "Incassato da questa postazione", 17, TEXT, true), weight(1));
        TextView tot = text(m, Money.fmt(sum.collectedTotal), 30, OK, true);
        tot.setTag("closing-total");
        head.addView(tot);
        local.addView(head);
        Grid methods = new Grid(m, 150, 10, 4);
        for (Map.Entry<String, BigDecimal> x : sum.collected.entrySet()) HomeScreen.tile(m, methods, Labels.method(x.getKey()), Money.fmt(x.getValue()));
        LinearLayout.LayoutParams mp = lp(-1, -2); mp.topMargin = dp(m, 6);
        local.addView(methods, mp);
        local.addView(m.row("Movimenti", String.valueOf(sum.collectedCount)));
        if (sum.sales.signum() != 0) local.addView(m.row("di cui vendite (banco, pacchetti, gift card)", Money.fmt(sum.sales)));
        if (sum.reversals.signum() != 0) local.addView(m.row("di cui storni (sottratti)", "−" + Money.fmt(sum.reversals)));
        if (!sum.vouchers.isEmpty()) {
            local.addView(text(m, "Consumo buoni (già incassati alla vendita, non è incasso)", 15, TEXT, true));
            for (Map.Entry<String, BigDecimal> x : sum.vouchers.entrySet()) local.addView(m.row(Labels.method(x.getKey()), Money.fmt(x.getValue())));
        }
        box.addView(local, lpm(-1, -2, dp(m, 4)));

        // ---- 2. avvisi prima della Z
        Receipts rc = receipts(e.db.all(), from, to);
        List<String> warn = warnings(e.pendingOps(), e.db.pendingPayments(), rc, FiscalClosing.blocking(e.db), e.accontiToFiscalize().size(), e.onlineVoidTasks().size());
        LinearLayout alerts = vbox(m);
        alerts.setTag("closing-warnings");
        alerts.setPadding(dp(m, 16), dp(m, 12), dp(m, 16), dp(m, 12));
        if (warn.isEmpty()) {
            alerts.setBackground(round(0xFFE8F5E9, dp(m, 12), 0, 0));
            alerts.addView(text(m, "✓ Tutto pronto per la chiusura: nessuna operazione in coda o scontrino da verificare.", 16, OK, true));
        } else {
            alerts.setBackground(round(0xFFFFF3E0, dp(m, 12), dp(m, 2), 0xFFE65100));
            alerts.addView(text(m, "Prima della chiusura", 17, 0xFFE65100, true));
            for (String w : warn) alerts.addView(text(m, "⚠ " + w, 15, TEXT, false));
            LinearLayout bs = hbox(m);
            if (rc.review > 0) { Button go = secondary(m, "Verifica scontrini"); go.setOnClickListener(v -> m.go("fiscale")); bs.addView(go, weight(1)); bs.addView(gap(m, 8)); }
            Button list = secondary(m, "Scontrini di oggi"); list.setOnClickListener(v -> m.go("scontrini")); bs.addView(list, weight(1));
            LinearLayout.LayoutParams bp = lp(-1, -2); bp.topMargin = dp(m, 6);
            alerts.addView(bs, bp);
        }
        box.addView(alerts, lpm(-1, -2, dp(m, 4)));

        // ---- 3. scontrini del registro locale
        LinearLayout fiscal = vbox(m);
        card(m, fiscal);
        fiscal.addView(text(m, "Scontrini di oggi (registro di questa postazione)", 17, TEXT, true));
        fiscal.addView(m.row("Emessi", rc.emitted + " · " + Money.fmt(rc.emittedAmount)));
        if (rc.acconti > 0) fiscal.addView(m.row("di cui acconti online (pagamento elettronico)", rc.acconti + " · " + Money.fmt(rc.accontiAmount)));
        if (rc.voids > 0) fiscal.addView(m.row("Annulli", rc.voids + " · −" + Money.fmt(rc.voidAmount)));
        if (rc.voids > 0) fiscal.addView(m.row("Netto scontrini", Money.fmt(rc.net())));
        fiscal.addView(m.row("Da verificare", String.valueOf(rc.review)));
        fiscal.addView(m.row("Non emessi", String.valueOf(rc.failed)));
        box.addView(fiscal, lpm(-1, -2, dp(m, 4)));
        box.addView(zCard(m, rc.emitted, rc.net(), rc.review), lpm(-1, -2, dp(m, 4)));

        // ---- 4. tutto il salone (server)
        LinearLayout server = vbox(m);
        card(m, server);
        server.addView(text(m, "Tutto il salone (dal server)", 17, TEXT, true));
        server.addView(text(m, "Caricamento…", 14, MUTED, false));
        box.addView(server, lpm(-1, -2, dp(m, 4)));
        e.read("/api/postazioni/report?from=" + d + "&to=" + d, (r, err) -> {
            server.removeViews(1, server.getChildCount() - 1);
            if (err != null) { server.addView(text(m, "Non disponibile: " + MainActivity.friendly(err), 14, MUTED, false)); return; }
            fillServerCash(m, server, r);
            if (e.pendingOps() > 0) server.addView(text(m, e.pendingOps() + " operazioni ancora in coda: il totale del server potrebbe non includerle.", 13, 0xFFE65100, false));
        });

        m.sectionTitle(box, "Dettaglio incassi di questa postazione");
        for (String[] r : rows) {
            JSONObject a = e.find("appointments", r[4]);
            String kind = r.length > 5 && r[5] != null && !CashLog.INCASSO.equals(r[5]) ? " · " + kindLabel(r[5]) : "";
            box.addView(text(m, m.fmtTime(Instant.ofEpochMilli(Long.parseLong(r[3])).toString()) + " · " + Money.fmt(r[0]) + " · " + Labels.method(r[1]) + kind + " · " + r[2]
                    + (a == null ? "" : " · " + a.optString("customerName")), 14, TEXT, false));
        }
        if (rows.isEmpty()) box.addView(text(m, "Nessun incasso registrato oggi da questa postazione.", 14, MUTED, false));
    }

    static String kindLabel(String kind) {
        switch (kind) { case CashLog.VENDITA: return "vendita"; case CashLog.STORNO: return "storno"; case CashLog.BUONO: return "consumo buono"; default: return "incasso"; }
    }

    static String summary(int receipts, BigDecimal amount, int uncertainReceipts) {
        String t = "Totale scontrini di oggi (al netto degli annulli): " + Money.fmt(amount) + "\nNumero scontrini: " + receipts;
        if (uncertainReceipts > 0) t += "\n\nATTENZIONE: " + uncertainReceipts + " scontrin" + (uncertainReceipts == 1 ? "o" : "i")
                + " con esito incerto. Ti consigliamo di verificarl" + (uncertainReceipts == 1 ? "o" : "i") + " in Fiscale prima della chiusura: dopo la Z non potranno più essere inclusi in questa giornata.";
        return t;
    }

    static LinearLayout zCard(MainActivity m, int receipts, BigDecimal amount, int uncertainReceipts) {
        Engine e = m.engine;
        LinearLayout z = vbox(m);
        card(m, z);
        z.addView(text(m, "Chiusura fiscale giornaliera", 17, TEXT, true));
        String day = e.today();
        String model = e.fiscalModel();
        String reason = e.fiscalUnavailableReason();
        FiscalClosing.Entry pending = FiscalClosing.blocking(e.db);
        if (pending != null) {
            z.addView(text(m, "Chiusura " + pending.kind + " delle " + m.fmtTime(Instant.ofEpochMilli(pending.createdAt).toString()) + " con esito INCERTO: non viene reinviata. "
                    + "Verifica sul registratore se è stata stampata." + (pending.detail == null ? "" : "\n" + pending.detail), 14, 0xFFE65100, false));
            Button v = button(m, "Verifica chiusura", 0xFFFFF3E0, 0xFFE65100);
            v.setOnClickListener(x -> verify(m, pending));
            z.addView(v, lpm(-1, -2, dp(m, 2)));
        }
        FiscalClosing.Entry local = FiscalClosing.doneZ(e.db, day);
        FiscalClosing.Entry doneToday = local != null ? local : serverZ(e, day);
        if (doneToday != null) z.addView(text(m, "Chiusura Z già eseguita oggi" + (doneToday.zNumber > 0 ? " (n. " + doneToday.zNumber + ")" : "") + ".", 14, 0xFF2E7D32, true));
        if (reason != null) {
            z.addView(text(m, reason, 14, MUTED, false));
        } else if ("AXON_DCR13".equals(model)) {
            z.addView(text(m, "DCR13: esegui la chiusura Z dal programma Fiscal Core del dispositivo, poi registrala qui (l'app legge il contatore Z, non invia il comando).", 13, MUTED, false));
            Button c = secondary(m, "Leggi contatore chiusure Z");
            c.setOnClickListener(v -> e.readZCounter((n, err) -> m.alert("Contatore Z", err != null ? err.getMessage() : "Chiusure Z completate: " + n + "\nLa prossima chiusura sarà la n. " + (n + 1) + ".")));
            z.addView(c, lpm(-1, -2, dp(m, 2)));
            Button r = button(m, "Registra chiusura Z eseguita", 0xFFB92630, WHITE);
            r.setOnClickListener(v -> m.confirm("Registra chiusura Z", summary(receipts, amount, uncertainReceipts) + "\n\nHai già eseguito la Z dal Fiscal Core?", "Registra",
                    () -> e.registerDcr13Closing(Money.str(amount), receipts, (x, err) -> { if (err != null) m.alert("Chiusura non registrata", err.getMessage()); else { m.alert("Chiusura registrata", "Chiusura Z n. " + x.zNumber + " registrata."); m.go("chiusura"); } })));
            z.addView(r, lpm(-1, -2, dp(m, 2)));
        } else {
            Button x = secondary(m, "Lettura giornaliera X");
            x.setOnClickListener(v -> m.confirm("Lettura giornaliera X", "Stampa il riepilogo X (non fiscale, non azzera la giornata).", "Stampa",
                    () -> e.runClosing(FiscalClosing.X, false, Money.str(amount), receipts, (r, err) -> outcome(m, r, err))));
            z.addView(x, lpm(-1, -2, dp(m, 2)));
            Button go = button(m, "CHIUSURA FISCALE Z", 0xFFB92630, WHITE);
            go.setEnabled(pending == null);
            go.setOnClickListener(v -> {
                String msg = summary(receipts, amount, uncertainReceipts) + "\n\nLa chiusura Z azzera la giornata fiscale e invia i corrispettivi. Non è annullabile.";
                Runnable send = () -> e.runClosing(FiscalClosing.Z, doneToday != null, Money.str(amount), receipts, (r, err) -> outcome(m, r, err));
                m.confirm("Eseguire la chiusura fiscale Z?", msg, "Esegui chiusura Z", doneToday == null ? send
                        : () -> m.confirm("Seconda chiusura Z oggi", "Una chiusura Z risulta già eseguita oggi" + (doneToday.zNumber > 0 ? " (n. " + doneToday.zNumber + ")" : "") + ". Eseguirne un'altra?", "Sì, esegui un'altra Z", send));
            });
            go.setTag("closing-z");
            go.setTextSize(20); go.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
            z.addView(go, lpm(-1, dp(m, 72), dp(m, 6)));
        }
        java.util.List<FiscalClosing.Entry> list = FiscalClosing.of(e.db, day);
        for (FiscalClosing.Entry c : list) z.addView(text(m, m.fmtTime(Instant.ofEpochMilli(c.createdAt).toString()) + " · " + (FiscalClosing.Z.equals(c.kind) ? "Chiusura Z" : "Lettura X")
                + (c.zNumber > 0 ? " n. " + c.zNumber : "") + " · " + stateLabel(c.state) + (c.operator == null || c.operator.isEmpty() ? "" : " · " + c.operator), 13, TEXT, false));
        return z;
    }

    /** Z di oggi registrata da un'altra postazione (sync fiscal.closings). */
    static FiscalClosing.Entry serverZ(Engine e, String day) {
        JSONObject f = e.fiscalConfig();
        JSONArray a = f == null ? null : f.optJSONArray("closings");
        if (a != null) for (int i = 0; i < a.length(); i++) {
            JSONObject c = a.optJSONObject(i);
            if (c != null && day.equals(c.optString("closingDate")) && "DONE".equals(c.optString("outcome"))) {
                FiscalClosing.Entry x = new FiscalClosing.Entry(); x.kind = FiscalClosing.Z; x.state = FiscalClosing.DONE; x.zNumber = c.optInt("zNumber"); return x;
            }
        }
        return null;
    }

    static String stateLabel(String s) {
        switch (s) {
            case FiscalClosing.DONE: return "eseguita";
            case FiscalClosing.VERIFIED_DONE: return "eseguita (verificata)";
            case FiscalClosing.VERIFIED_NOT_DONE: return "non eseguita (verificata)";
            case FiscalClosing.NOT_SENT: return "non inviata";
            default: return "esito incerto";
        }
    }

    static void outcome(MainActivity m, FiscalClosing.Entry r, Exception err) {
        if (err != null) { m.alert("Nessun comando inviato", err.getMessage()); return; }
        String what = FiscalClosing.Z.equals(r.kind) ? "Chiusura Z" : "Lettura X";
        if (r.done()) m.alert(what + " eseguita", what + " confermata dal registratore" + (r.zNumber > 0 ? " (periodo Z " + r.zNumber + ")" : "") + ".");
        else if (FiscalClosing.NOT_SENT.equals(r.state)) m.alert(what + " non inviata", r.detail + "\nNessun comando inviato: puoi riprovare.");
        else m.alert(what + ": esito incerto", "Il comando potrebbe essere stato eseguito. NON ripeterlo: usa \"Verifica chiusura\" e controlla sul registratore.\n" + r.detail);
        m.go("chiusura");
    }

    static void verify(MainActivity m, FiscalClosing.Entry c) {
        m.engine.readClosingState((state, err) -> {
            LinearLayout f = vbox(m);
            f.addView(text(m, (err != null ? "Registratore non leggibile: " + err.getMessage() : state)
                    + "\n\nControlla anche lo scontrino di chiusura stampato. Indica l'esito:", 14, TEXT, false));
            android.widget.EditText num = input(m, "Numero chiusura Z (se noto)", android.text.InputType.TYPE_CLASS_NUMBER);
            if (FiscalClosing.Z.equals(c.kind)) f.addView(num);
            Engine.Callback<Void> done = (v, e2) -> { if (e2 != null) m.alert("Errore", e2.getMessage()); else m.go("chiusura"); };
            m.track(new android.app.AlertDialog.Builder(m).setTitle("Verifica " + (FiscalClosing.Z.equals(c.kind) ? "chiusura Z" : "lettura X")).setView(f)
                    .setNeutralButton("Indietro", null)
                    .setNegativeButton("Non eseguita", (d, w) -> m.engine.reviewClosing(c.id, false, 0, done))
                    .setPositiveButton("Eseguita", (d, w) -> { int n = 0; try { n = Integer.parseInt(num.getText().toString().trim()); } catch (Exception ignored) {} m.engine.reviewClosing(c.id, true, n, done); })
                    .show());
        });
    }
}
