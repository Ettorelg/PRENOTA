package it.alphaprenota.postazione;

import android.widget.Button;
import android.widget.LinearLayout;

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
 * Chiusura giornaliera (permesso "chiusure"): riepilogo incassi di oggi per metodo (questa postazione e,
 * online, tutto il salone) ed esiti degli scontrini. Nessun comando fiscale di chiusura Z dall'app:
 * la chiusura Z si esegue sul registratore; per DCR13 si legge solo il contatore Z.
 */
final class ClosingScreen {
    private ClosingScreen() {}

    static Map<String, BigDecimal> byMethod(List<String[]> rows) {
        Map<String, BigDecimal> m = new LinkedHashMap<>();
        for (String code : new String[]{"CASH", "CARD", "TRANSFER", "OTHER"}) m.put(code, BigDecimal.ZERO.setScale(2));
        for (String[] r : rows) { String k = m.containsKey(r[1]) ? r[1] : "OTHER"; m.put(k, m.get(k).add(Money.of(r[0]))); }
        return m;
    }

    static void show(MainActivity m) {
        Engine e = m.engine;
        LinearLayout box = m.scrollPage();
        LocalDate d = LocalDate.now(e.zone());
        long from = d.atStartOfDay(e.zone()).toInstant().toEpochMilli(), to = d.plusDays(1).atStartOfDay(e.zone()).toInstant().toEpochMilli();
        m.sectionTitle(box, "Chiusura giornaliera · " + MainActivity.capital(d.format(MainActivity.DAY)));

        LinearLayout local = vbox(m);
        card(m, local);
        local.addView(text(m, "Incassi registrati da questa postazione", 17, TEXT, true));
        List<String[]> rows = e.db.payments(from, to);
        BigDecimal tot = BigDecimal.ZERO.setScale(2);
        for (Map.Entry<String, BigDecimal> x : byMethod(rows).entrySet()) { local.addView(m.row(Labels.method(x.getKey()), Money.fmt(x.getValue()))); tot = tot.add(x.getValue()); }
        local.addView(m.row("Totale", Money.fmt(tot) + " · " + rows.size() + " incassi"));
        box.addView(local, lpm(-1, -2, dp(m, 4)));

        LinearLayout server = vbox(m);
        card(m, server);
        server.addView(text(m, "Tutto il salone (dal server)", 17, TEXT, true));
        server.addView(text(m, "Caricamento…", 14, MUTED, false));
        box.addView(server, lpm(-1, -2, dp(m, 4)));
        e.read("/api/postazioni/report?from=" + d + "&to=" + d, (r, err) -> {
            server.removeViews(1, server.getChildCount() - 1);
            if (err != null) { server.addView(text(m, "Non disponibile offline: " + MainActivity.friendly(err), 14, MUTED, false)); return; }
            JSONArray pm = r.optJSONArray("paymentsByMethod");
            BigDecimal s = BigDecimal.ZERO.setScale(2);
            if (pm != null) for (int i = 0; i < pm.length(); i++) {
                JSONObject x = pm.optJSONObject(i);
                server.addView(m.row(Labels.method(x.optString("method")), Money.fmt(x.optString("amount")) + " · " + x.optInt("count")));
                s = s.add(Money.of(x.optString("amount")));
            }
            server.addView(m.row("Totale", Money.fmt(s)));
            if (e.pendingOps() > 0) server.addView(text(m, e.pendingOps() + " operazioni ancora in coda: il totale del server potrebbe non includerle.", 13, 0xFFE65100, false));
        });

        LinearLayout fiscal = vbox(m);
        card(m, fiscal);
        fiscal.addView(text(m, "Scontrini di oggi (registro di questa postazione)", 17, TEXT, true));
        int emitted = 0, review = 0, failed = 0;
        BigDecimal emittedAmount = BigDecimal.ZERO.setScale(2);
        for (FiscalJournal.Entry x : e.db.all()) {
            if (x.createdAt < from || x.createdAt >= to) continue;
            if (FiscalJournal.EMITTED.equals(x.state) || FiscalJournal.VERIFIED_EMITTED.equals(x.state)) { emitted++; emittedAmount = emittedAmount.add(Money.of(x.amount)); }
            else if (FiscalJournal.needsReview(x)) review++;
            else failed++;
        }
        fiscal.addView(m.row("Emessi", emitted + " · " + Money.fmt(emittedAmount)));
        fiscal.addView(m.row("Da verificare", String.valueOf(review)));
        fiscal.addView(m.row("Non emessi", String.valueOf(failed)));
        if (review > 0) {
            Button go = button(m, "Verifica esiti incerti in Fiscale", 0xFFFFF3E0, 0xFFE65100);
            go.setOnClickListener(v -> m.go("fiscale"));
            fiscal.addView(go, lpm(-1, -2, dp(m, 2)));
        }
        if ("AXON_DCR13".equals(e.fiscalModel())) {
            Button z = secondary(m, "Leggi contatore chiusure Z (DCR13)");
            z.setOnClickListener(v -> e.readZCounter((n, err) -> m.alert("Contatore Z", err != null ? err.getMessage() : "Chiusure Z completate: " + n + "\nLa prossima chiusura sarà la n. " + (n + 1) + ".")));
            fiscal.addView(z, lpm(-1, -2, dp(m, 2)));
        }
        fiscal.addView(text(m, "La chiusura fiscale Z va eseguita sul registratore telematico (dal menu del registratore o della DCR13): l'app non invia comandi di chiusura.", 13, MUTED, false));
        box.addView(fiscal, lpm(-1, -2, dp(m, 4)));

        m.sectionTitle(box, "Dettaglio incassi di questa postazione");
        for (String[] r : rows) {
            JSONObject a = e.find("appointments", r[4]);
            box.addView(text(m, m.fmtTime(Instant.ofEpochMilli(Long.parseLong(r[3])).toString()) + " · " + Money.fmt(r[0]) + " · " + Labels.method(r[1]) + " · " + r[2]
                    + (a == null ? "" : " · " + a.optString("customerName")), 14, TEXT, false));
        }
        if (rows.isEmpty()) box.addView(text(m, "Nessun incasso registrato oggi da questa postazione.", 14, MUTED, false));
    }
}
