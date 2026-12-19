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

    /** Testo del badge "Acconti da scontrinare" / "Annulli da fare" (null = niente da fare). */
    static String fiscalBadge(Engine e) {
        int acc = e.accontiToFiscalize().size(), voids = e.onlineVoidTasks().size();
        if (acc == 0 && voids == 0) return null;
        StringBuilder sb = new StringBuilder("⚠ ");
        if (acc > 0) sb.append(acc).append(acc == 1 ? " acconto online da scontrinare" : " acconti online da scontrinare");
        if (voids > 0) sb.append(acc > 0 ? " · " : "").append(voids).append(voids == 1 ? " annullo da fare" : " annulli da fare");
        return sb.toString();
    }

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
            appts.sort((x, y) -> x.optString("startsAt").compareTo(y.optString("startsAt")));
            List<JSONObject> upcoming = upcoming(e, appts);
            // 1) chi arriva adesso, con le azioni a un tocco
            if (!upcoming.isEmpty()) box.addView(nextCard(m, upcoming.get(0)), lpm(-1, -2, dp(m, 3)));
            else {
                TextView empty = text(m, appts.isEmpty() ? "Nessun appuntamento oggi." : "Nessun altro cliente in arrivo oggi.", 18, MUTED, false);
                empty.setTag("home-empty");
                card(m, empty);
                empty.setGravity(android.view.Gravity.CENTER);
                empty.setPadding(dp(m, 16), dp(m, 24), dp(m, 16), dp(m, 24));
                box.addView(empty, lpm(-1, -2, dp(m, 3)));
            }
            // 2) azioni più usate, grandi
            boolean wide = tablet(m) || m.getResources().getConfiguration().screenWidthDp >= 600;
            Grid quick = new Grid(m, wide ? 200 : 140, 8, 4);
            if (e.can("agenda.edit") && !e.editableStaff().isEmpty()) {
                Button add = big(m, "+ Nuova prenotazione", BRAND);
                add.setTag("home-new");
                add.setSingleLine(true); add.setPadding(dp(m, 8), 0, dp(m, 8), 0);
                add.setOnClickListener(v -> { m.day = d; m.newAppointment(null, null); });
                if (wide) quick.addView(add);
                else box.addView(add, lpm(-1, -2, dp(m, 3)));
            }
            Button agenda = quickButton(m, "Agenda", () -> { m.day = d; m.go("agenda"); });
            quick.addView(agenda);
            if (e.can("clienti.view")) quick.addView(quickButton(m, "Cerca cliente", () -> m.go("clienti")));
            if (QuickSale.available(e) && e.inventory().optBoolean("enabled")) { Button sale = quickButton(m, "Vendi prodotti", () -> QuickSale.start(m)); sale.setTag("home-sale"); quick.addView(sale); }
            int req = e.list("rescheduleRequests").length(), wait = e.list("waitlist").length();
            if (req > 0 || wait > 0) {
                Button b = quickButton(m, "Richieste " + req + (wide ? " · " : "\n") + "Attesa " + wait, () -> m.go("richieste"));
                if (!wide) { b.setSingleLine(false); b.setMaxLines(2); b.setTextSize(16); }
                b.setTextColor(0xFFB34700);
                b.setBackground(round(0xFFFFF3E0, dp(m, 10), dp(m, 1), 0xFFFFCC80));
                b.setTag("home-requests");
                quick.addView(b);
            }
            box.addView(quick, lpm(-1, -2, dp(m, 3)));
            // v12: acconti online da scontrinare / annulli da fare (badge visibile, apre Scontrini)
            String fiscalBadge = fiscalBadge(e);
            if (fiscalBadge != null && ReceiptsScreen.visible(e)) {
                Button fb = button(m, fiscalBadge, 0xFFFFF3E0, 0xFFE65100);
                fb.setTag("home-acconti");
                fb.setOnClickListener(v -> m.go("scontrini"));
                box.addView(fb, lpm(-1, -2, dp(m, 3)));
            }
            // 3) la giornata in cifre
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
            // 4) gli altri arrivi
            if (upcoming.size() > 1) {
                m.sectionTitle(box, "Dopo");
                for (JSONObject a : upcoming.subList(1, Math.min(upcoming.size(), 12))) box.addView(row(m, a), lpm(-1, -2, dp(m, 3)));
            }
            Grid counts = new Grid(m, 150, 6, 3);
            if (e.can("clienti.view")) tile(m, counts, e.label("customers", "Clienti"), String.valueOf(e.list("customers").length()));
            tile(m, counts, "Collaboratori attivi", String.valueOf(e.activeStaff().size()));
            tile(m, counts, "Servizi attivi", String.valueOf(e.activeServices().size()));
            box.addView(counts, lpm(-1, -2, dp(m, 3)));
            shareSection(m, box);
        };
        m.refreshTab.run();
    }

    /** Appuntamenti ancora da servire oggi (prenotati, confermati, arrivati), già ordinati per ora. */
    static List<JSONObject> upcoming(Engine e, List<JSONObject> sorted) {
        List<JSONObject> out = new java.util.ArrayList<>();
        Instant now = Instant.now().minusSeconds(15 * 60);
        String own = e.restrictedStaffId();
        for (JSONObject a : sorted) {
            String st = a.optString("status");
            if (own != null && !own.equals(a.optString("staffId"))) continue;
            if (!("BOOKED".equals(st) || "CONFIRMED".equals(st) || "ARRIVED".equals(st) || "PENDING".equals(st))) continue;
            try { if (Instant.parse(a.getString("endsAt")).isBefore(now)) continue; } catch (Exception ex) { continue; }
            out.add(a);
        }
        return out;
    }

    static TextView statusBadge(MainActivity m, String st) {
        TextView badge = text(m, Labels.status(st), 14, WHITE, true);
        badge.setBackground(round(Labels.statusColor(st), dp(m, 14), 0, 0));
        badge.setPadding(dp(m, 12), dp(m, 5), dp(m, 12), dp(m, 5));
        return badge;
    }

    /** "Prossimo cliente": ora grande, nome, servizio, e le due azioni del momento (Arrivato, Incassa). */
    static LinearLayout nextCard(MainActivity m, JSONObject a) {
        Engine e = m.engine;
        String st = a.optString("status"), id = a.optString("id");
        LinearLayout c = vbox(m);
        c.setTag("home-next");
        c.setBackground(round(WHITE, dp(m, 14), dp(m, 2), BRAND));
        c.setPadding(dp(m, 18), dp(m, 14), dp(m, 18), dp(m, 16));
        LinearLayout head = hbox(m);
        TextView kicker = text(m, "ARRIVATO".equals(st) ? "IN SALONE ORA" : "PROSSIMO CLIENTE", 13, BRAND, true);
        kicker.setLetterSpacing(0.08f);
        head.addView(kicker, weight(1));
        head.addView(statusBadge(m, st));
        c.addView(head);
        LinearLayout main = hbox(m);
        TextView time = text(m, m.fmtTime(a.optString("startsAt")), 34, BRAND, true);
        time.setSingleLine(true);
        main.addView(time);
        LinearLayout info = vbox(m);
        info.setPadding(dp(m, 16), 0, 0, 0);
        TextView name = text(m, a.optString("customerName", "Cliente"), 24, TEXT, true);
        name.setSingleLine(true); name.setEllipsize(android.text.TextUtils.TruncateAt.END);
        info.addView(name);
        JSONObject staff = e.find("staff", a.optString("staffId"));
        TextView sub = text(m, a.optString("serviceName") + (staff == null ? "" : " · " + staff.optString("name")) + inMinutes(m, a), 16, MUTED, false);
        sub.setMaxLines(2); sub.setEllipsize(android.text.TextUtils.TruncateAt.END);
        info.addView(sub);
        main.addView(info, weight(1));
        c.addView(main, lpm(-1, -2, 0));
        JSONObject customer = e.find("customers", a.optString("customerId"));
        if (customer != null && !str(customer, "alert").isEmpty()) c.addView(alertBanner(m, str(customer, "alert")));
        String online = Labels.onlinePayment(a);
        if (online != null) { TextView o = text(m, online, 15, OK, true); o.setPadding(0, dp(m, 6), 0, 0); c.addView(o); }
        Grid actions = new Grid(m, 130, 10, 3);
        boolean edit = e.canEditFor(a.optString("staffId"));
        if (edit && !"ARRIVED".equals(st)) {
            Button arrived = big(m, "Arrivato", INFO);
            arrived.setTag("home-arrived");
            arrived.setOnClickListener(v -> {
                // consenso da firmare: si passa dalla scheda, che lo chiede prima dello stato
                if (Consents.missing(e, a)) { m.appointmentSheet(id); return; }
                m.setStatus(a, "ARRIVED");
            });
            actions.addView(arrived);
        }
        BigDecimal residual = Money.of(a.optString("total")).subtract(Money.of(a.optString("amountPaid")));
        boolean toFiscalize = e.prepaidToFiscalize(id).signum() > 0 && e.can("cassa.fiscale");
        if (e.can("cassa.incassa") && (residual.signum() > 0 || toFiscalize)) {
            boolean narrow = m.getResources().getConfiguration().screenWidthDp < 600;
            Button pay = big(m, residual.signum() > 0 ? "Incassa" + (narrow ? "\n" : " ") + Money.fmt(residual) : "Scontrino", OK);
            pay.setTag("home-pay");
            if (narrow) pay.setMaxLines(2); else pay.setSingleLine(true);
            pay.setOnClickListener(v -> m.incassa(id));
            actions.addView(pay);
        }
        if (m.getResources().getConfiguration().screenWidthDp < 600) for (int i = 0; i < actions.getChildCount(); i++) ((Button) actions.getChildAt(i)).setTextSize(17);
        Button open = secondary(m, "Dettagli");
        open.setTag("home-open");
        open.setMinHeight(dp(m, 64)); open.setMinimumHeight(dp(m, 64));
        open.setOnClickListener(v -> m.appointmentSheet(id));
        actions.addView(open);
        LinearLayout.LayoutParams ap = lp(-1, -2); ap.topMargin = dp(m, 14);
        c.addView(actions, ap);
        return c;
    }

    static String inMinutes(MainActivity m, JSONObject a) {
        try {
            long min = java.time.Duration.between(Instant.now(), Instant.parse(a.getString("startsAt"))).toMinutes();
            if (min > 0 && min < 180) return " · tra " + min + " min";
        } catch (Exception ignored) {}
        return "";
    }

    static Button quickButton(MainActivity m, String label, Runnable r) {
        Button b = secondary(m, label);
        b.setTextSize(18); b.setSingleLine(true);
        b.setMinHeight(dp(m, 64)); b.setMinimumHeight(dp(m, 64));
        b.setPadding(dp(m, 8), 0, dp(m, 8), 0);
        b.setOnClickListener(v -> r.run());
        return b;
    }

    static LinearLayout row(MainActivity m, JSONObject a) {
        LinearLayout r = hbox(m);
        card(m, r);
        r.setMinimumHeight(dp(m, 64));
        TextView time = text(m, m.fmtTime(a.optString("startsAt")), 20, BRAND, true);
        r.addView(time, lp(dp(m, 72), -2));
        LinearLayout info = vbox(m);
        JSONObject staff = m.engine.find("staff", a.optString("staffId"));
        TextView n = text(m, a.optString("customerName", "Cliente"), 17, TEXT, true);
        n.setSingleLine(true); n.setEllipsize(android.text.TextUtils.TruncateAt.END);
        info.addView(n);
        TextView s = text(m, a.optString("serviceName") + (staff == null ? "" : " · " + staff.optString("name")), 14, MUTED, false);
        s.setSingleLine(true); s.setEllipsize(android.text.TextUtils.TruncateAt.END);
        info.addView(s);
        r.addView(info, weight(1));
        r.addView(statusBadge(m, a.optString("status")));
        r.setOnClickListener(v -> m.appointmentSheet(a.optString("id")));
        return r;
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
