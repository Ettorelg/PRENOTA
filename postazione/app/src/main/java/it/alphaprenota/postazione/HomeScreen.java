package it.alphaprenota.postazione;

import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONObject;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;

import static it.alphaprenota.postazione.Ui.*;

/** Home "Oggi": riepilogo della giornata (come la dashboard /app). */
final class HomeScreen {
    private HomeScreen() {}

    /** Cifre della giornata calcolate dalla cache locale (logica pura per i test). */
    static final class Today {
        int appointments, arrived, completed, cancelled;
        BigDecimal toCollect = BigDecimal.ZERO.setScale(2), collected = BigDecimal.ZERO.setScale(2);
    }

    static Today today(List<JSONObject> appts) {
        Today t = new Today();
        for (JSONObject a : appts) {
            String st = a.optString("status");
            if ("CANCELLED".equals(st) || "NO_SHOW".equals(st)) { t.cancelled++; continue; }
            t.appointments++;
            if ("ARRIVED".equals(st)) t.arrived++;
            if ("COMPLETED".equals(st)) t.completed++;
            BigDecimal paid = Money.of(a.optString("amountPaid"));
            t.collected = t.collected.add(paid);
            BigDecimal residual = Money.of(a.optString("total")).subtract(paid);
            if (residual.signum() > 0 && !"NOT_DUE".equals(a.optString("paymentStatus"))) t.toCollect = t.toCollect.add(residual);
        }
        return t;
    }

    /** Incassato oggi dal server (pagamenti con data odierna, anche di appuntamenti di altri giorni). */
    static volatile String serverCollected, serverCollectedDay;

    static void show(MainActivity m) {
        Engine e = m.engine;
        LinearLayout box = m.scrollPage();
        String todayIso = LocalDate.now(e.zone()).toString();
        e.read("/api/postazioni/report?from=" + todayIso + "&to=" + todayIso, (r, err) -> {
            if (r == null) return;
            BigDecimal sum = BigDecimal.ZERO;
            org.json.JSONObject collected = r.optJSONObject("collected");
            org.json.JSONArray pm = r.optJSONArray("paymentsByMethod");
            if (collected != null) sum = Money.of(collected.optString("total", "0"));
            else if (pm != null) for (int i = 0; i < pm.length(); i++) sum = sum.add(Money.of(pm.optJSONObject(i).optString("amount")));
            serverCollected = Money.str(sum); serverCollectedDay = todayIso;
            if (m.refreshTab != null && "home".equals(m.tab)) m.refreshTab.run();
        });
        m.refreshTab = () -> {
            box.removeAllViews();
            LocalDate d = LocalDate.now(e.zone());
            m.sectionTitle(box, "Oggi · " + MainActivity.capital(d.format(MainActivity.DAY)));
            List<JSONObject> appts = e.appointmentsOn(d);
            Today t = today(appts);
            Grid tiles = new Grid(m, 150, 6, 4);
            tile(m, tiles, "Appuntamenti", String.valueOf(t.appointments));
            tile(m, tiles, "Arrivati", String.valueOf(t.arrived));
            tile(m, tiles, "Da incassare", Money.fmt(t.toCollect));
            BigDecimal collected = t.collected;
            // il dato del server include gli incassi registrati oggi; quelli locali ancora in coda si sommano solo se maggiori
            if (d.toString().equals(serverCollectedDay) && serverCollected != null && e.pendingOps() == 0) collected = Money.of(serverCollected);
            tile(m, tiles, "Incassato oggi", Money.fmt(collected));
            box.addView(tiles, lpm(-1, -2, dp(m, 3)));
            int req = e.list("rescheduleRequests").length(), wait = e.list("waitlist").length();
            if (req > 0 || wait > 0) {
                Button b = button(m, "Richieste di spostamento: " + req + " · Lista d'attesa: " + wait, 0xFFFFF3E0, 0xFFE65100);
                b.setOnClickListener(v -> m.go("richieste"));
                box.addView(b, lpm(-1, -2, dp(m, 4)));
            }
            m.sectionTitle(box, "Prossimi arrivi");
            appts.sort((x, y) -> x.optString("startsAt").compareTo(y.optString("startsAt")));
            Instant now = Instant.now().minusSeconds(15 * 60);
            int n = 0;
            String own = e.restrictedStaffId();
            for (JSONObject a : appts) {
                String st = a.optString("status");
                if (own != null && !own.equals(a.optString("staffId"))) continue;
                if (!("BOOKED".equals(st) || "CONFIRMED".equals(st) || "ARRIVED".equals(st))) continue;
                try { if (Instant.parse(a.getString("endsAt")).isBefore(now)) continue; } catch (Exception ex) { continue; }
                if (++n > 12) break;
                LinearLayout r = hbox(m);
                card(m, r);
                TextView time = text(m, m.fmtTime(a.optString("startsAt")), 20, BRAND, true);
                r.addView(time, lp(dp(m, 72), -2));
                LinearLayout info = vbox(m);
                JSONObject staff = e.find("staff", a.optString("staffId"));
                info.addView(text(m, a.optString("customerName", "Cliente"), 17, TEXT, true));
                info.addView(text(m, a.optString("serviceName") + (staff == null ? "" : " · " + staff.optString("name")), 14, MUTED, false));
                r.addView(info, weight(1));
                TextView badge = text(m, Labels.status(st), 13, WHITE, true);
                badge.setBackground(round(Labels.statusColor(st), dp(m, 12), 0, 0));
                badge.setPadding(dp(m, 10), dp(m, 4), dp(m, 10), dp(m, 4));
                r.addView(badge);
                r.setOnClickListener(v -> m.appointmentSheet(a.optString("id")));
                box.addView(r, lpm(-1, -2, dp(m, 3)));
            }
            if (n == 0) box.addView(text(m, "Nessun altro arrivo previsto oggi.", 16, MUTED, false));
            LinearLayout quick = hbox(m);
            if (e.can("agenda.edit") && !e.editableStaff().isEmpty()) {
                Button add = primary(m, "+ Appuntamento");
                add.setSingleLine(true); add.setPadding(dp(m, 8), 0, dp(m, 8), 0);
                add.setOnClickListener(v -> { m.day = d; m.newAppointment(null, null); });
                quick.addView(add, weight(1));
                quick.addView(gap(m, 8));
            }
            Button agenda = secondary(m, "Apri agenda");
            agenda.setOnClickListener(v -> { m.day = d; m.go("agenda"); });
            quick.addView(agenda, weight(1));
            box.addView(quick, lpm(-1, -2, dp(m, 8)));
            Grid counts = new Grid(m, 150, 6, 3);
            if (e.can("clienti.view")) tile(m, counts, e.label("customers", "Clienti"), String.valueOf(e.list("customers").length()));
            tile(m, counts, "Collaboratori attivi", String.valueOf(e.activeStaff().size()));
            tile(m, counts, "Servizi attivi", String.valueOf(e.activeServices().size()));
            box.addView(counts, lpm(-1, -2, dp(m, 3)));
            shareSection(m, box);
        };
        m.refreshTab.run();
    }

    /** Link e QR della pagina di prenotazione (come "Condividi la pagina di prenotazione" della dashboard). */
    static void shareSection(MainActivity m, LinearLayout box) {
        String url = m.engine.bookingUrl();
        if (url == null) return;
        m.sectionTitle(box, "Prenotazioni online");
        LinearLayout c = tablet(m) ? hbox(m) : vbox(m);
        card(m, c);
        LinearLayout info = vbox(m);
        info.addView(text(m, "Condividi il link o fai inquadrare il QR ai clienti per prenotare online.", 14, MUTED, false));
        TextView link = text(m, url, 17, BRAND, true);
        link.setTag("booking-url");
        link.setTextIsSelectable(true);
        info.addView(link, lpm(-1, -2, dp(m, 4)));
        LinearLayout bs = hbox(m);
        Button share = primary(m, "Condividi"), copy = secondary(m, "Copia");
        share.setOnClickListener(v -> {
            android.content.Intent i = new android.content.Intent(android.content.Intent.ACTION_SEND).setType("text/plain")
                    .putExtra(android.content.Intent.EXTRA_SUBJECT, "Prenota online · " + m.engine.businessName()).putExtra(android.content.Intent.EXTRA_TEXT, url);
            try { m.startActivity(android.content.Intent.createChooser(i, "Condividi link prenotazioni")); } catch (Exception ex) { m.toast("Nessuna app per condividere"); }
        });
        copy.setOnClickListener(v -> {
            android.content.ClipboardManager cm = (android.content.ClipboardManager) m.getSystemService(android.content.Context.CLIPBOARD_SERVICE);
            if (cm != null) { cm.setPrimaryClip(android.content.ClipData.newPlainText("Link prenotazioni", url)); m.toast("Link copiato"); }
        });
        bs.addView(share, weight(1)); bs.addView(gap(m, 8)); bs.addView(copy, weight(1));
        info.addView(bs, lp(-1, -2));
        c.addView(info, tablet(m) ? weight(1) : lp(-1, -2));
        try {
            android.widget.ImageView qr = new android.widget.ImageView(m);
            qr.setTag("booking-qr");
            int size = dp(m, 180);
            qr.setImageBitmap(BookingQr.bitmap(url, size));
            qr.setContentDescription("QR code prenotazioni");
            LinearLayout.LayoutParams qp = lp(size, size); qp.setMargins(dp(m, 12), dp(m, 8), 0, 0);
            c.addView(qr, qp);
        } catch (Exception ignored) {}
        box.addView(c, lpm(-1, -2, dp(m, 3)));
    }

    static void tile(MainActivity m, android.view.ViewGroup row, String label, String value) {
        LinearLayout t = vbox(m);
        card(m, t);
        t.setPadding(dp(m, 12), dp(m, 10), dp(m, 12), dp(m, 10));
        TextView l = text(m, label, 13, MUTED, false);
        l.setMaxLines(2);
        l.setEllipsize(android.text.TextUtils.TruncateAt.END);
        t.addView(l);
        TextView v = text(m, value, 22, TEXT, true);
        v.setMaxLines(2);
        t.addView(v);
        if (row instanceof Grid) row.addView(t);
        else {
            LinearLayout.LayoutParams p = weight(1);
            p.setMargins(dp(m, 3), dp(m, 3), dp(m, 3), dp(m, 3));
            row.addView(t, p);
        }
    }
}
