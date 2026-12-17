package it.alphaprenota.postazione;

import android.widget.Button;
import android.widget.LinearLayout;

import org.json.JSONArray;
import org.json.JSONObject;

import java.time.LocalDate;

import static it.alphaprenota.postazione.Ui.*;

/** Report (report.view): cifre calcolate dal server con GET /report, periodo a scelta. */
final class ReportScreen {
    private ReportScreen() {}

    static LocalDate from, to;

    static void show(MainActivity m) {
        Engine e = m.engine;
        LocalDate today = LocalDate.now(e.zone());
        if (from == null) { from = today.withDayOfMonth(1); to = today; }
        LinearLayout box = m.scrollPage();
        Grid periods = new Grid(m, 104, 4, 5);
        Button bToday = secondary(m, "Oggi"), bWeek = secondary(m, "7 giorni"), bMonth = secondary(m, "Mese"), bFrom = secondary(m, ""), bTo = secondary(m, "");
        for (Button b : new Button[]{bToday, bWeek, bMonth, bFrom, bTo}) { b.setSingleLine(true); b.setTextSize(14); b.setPadding(dp(m, 6), 0, dp(m, 6), 0); b.setMinHeight(dp(m, 44)); b.setMinimumHeight(dp(m, 44)); periods.addView(b); }
        box.addView(periods, lpm(-1, -2, dp(m, 4)));
        LinearLayout out = vbox(m);
        box.addView(out);
        Runnable load = () -> {
            bFrom.setText("Dal " + from.format(java.time.format.DateTimeFormatter.ofPattern("dd/MM/yy"))); bTo.setText("Al " + to.format(java.time.format.DateTimeFormatter.ofPattern("dd/MM/yy")));
            out.removeAllViews();
            out.addView(text(m, "Caricamento…", 15, MUTED, false));
            e.read("/api/postazioni/report?from=" + from + "&to=" + to, (r, err) -> {
                out.removeAllViews();
                if (err != null) { out.addView(text(m, "Report non disponibile: " + MainActivity.friendly(err), 15, DANGER, false)); return; }
                fill(m, out, r);
            });
        };
        bToday.setOnClickListener(v -> { from = today; to = today; load.run(); });
        bWeek.setOnClickListener(v -> { from = today.minusDays(6); to = today; load.run(); });
        bMonth.setOnClickListener(v -> { from = today.withDayOfMonth(1); to = today; load.run(); });
        bFrom.setOnClickListener(v -> m.pickDate(from, d -> { from = d; if (to.isBefore(d)) to = d; load.run(); }));
        bTo.setOnClickListener(v -> m.pickDate(to, d -> { to = d; if (from.isAfter(d)) from = d; load.run(); }));
        load.run();
    }

    static void fill(MainActivity m, LinearLayout out, JSONObject r) {
        Grid tiles = new Grid(m, 150, 6, 4);
        HomeScreen.tile(m, tiles, "Ricavi", Money.fmt(r.optString("revenue")));
        HomeScreen.tile(m, tiles, "Periodo prec.", Money.fmt(r.optString("previousRevenue")) + (r.isNull("growthPercent") ? "" : " (" + (r.optInt("growthPercent") >= 0 ? "+" : "") + r.optInt("growthPercent") + "%)"));
        HomeScreen.tile(m, tiles, "Scontrino medio", Money.fmt(r.optString("averageTicket")));
        HomeScreen.tile(m, tiles, "Completati", r.optInt("completed") + "/" + r.optInt("appointments") + " (" + r.optInt("completionRatePercent") + "%)");
        out.addView(tiles, lpm(-1, -2, dp(m, 3)));
        JSONObject o = r.optJSONObject("outcomes"), c = r.optJSONObject("customers");
        if (o != null) out.addView(m.row("Esiti", "passati " + o.optInt("past") + " · completati " + o.optInt("completed") + " · annullati " + o.optInt("cancelled") + " · non presentati " + o.optInt("noShow") + " · persi " + o.optInt("lostPercent") + "%"));
        if (c != null) out.addView(m.row("Clienti", "serviti " + c.optInt("served") + " · ricorrenti " + c.optInt("recurring") + " · una visita " + c.optInt("singleVisit") + " · servizi/cliente " + c.optDouble("servicesPerCustomer")));
        m.sectionTitle(out, "Incassi per metodo (data di pagamento)");
        JSONArray pm = r.optJSONArray("paymentsByMethod");
        if (pm == null || pm.length() == 0) out.addView(text(m, "Nessun incasso.", 14, MUTED, false));
        else for (int i = 0; i < pm.length(); i++) { JSONObject x = pm.optJSONObject(i); out.addView(m.row(Labels.method(x.optString("method")), Money.fmt(x.optString("amount")) + " · " + x.optInt("count") + " pagamenti")); }
        table(m, out, "Per collaboratore", r.optJSONArray("byStaff"), "name");
        table(m, out, "Per servizio", r.optJSONArray("byService"), "name");
        table(m, out, "Per categoria", r.optJSONArray("byCategory"), "name");
        table(m, out, "Per mese", r.optJSONArray("byMonth"), "key");
        m.sectionTitle(out, "Per giorno della settimana e fascia");
        StringBuilder sb = new StringBuilder();
        JSONArray wd = r.optJSONArray("byWeekday");
        if (wd != null) for (int i = 0; i < wd.length(); i++) sb.append(wd.optJSONObject(i).optString("day")).append(" ").append(wd.optJSONObject(i).optInt("count")).append("   ");
        JSONArray tb = r.optJSONArray("byTimeBand");
        if (tb != null) { sb.append("\n"); for (int i = 0; i < tb.length(); i++) sb.append(tb.optJSONObject(i).optString("band")).append(" ").append(tb.optJSONObject(i).optInt("count")).append("   "); }
        out.addView(text(m, sb.toString(), 14, TEXT, false));
        out.addView(text(m, "Ricavi su appuntamenti completati al prezzo del servizio (come Statistiche online).", 12, MUTED, false));
    }

    static void table(MainActivity m, LinearLayout out, String title, JSONArray rows, String key) {
        if (rows == null || rows.length() == 0) return;
        m.sectionTitle(out, title);
        for (int i = 0; i < rows.length(); i++) {
            JSONObject x = rows.optJSONObject(i);
            out.addView(m.row(x.optString(key), Money.fmt(x.optString("amount")) + (x.has("count") ? " · " + x.optInt("count") : "")));
        }
    }
}
