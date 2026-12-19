package it.alphaprenota.postazione;

import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.Spinner;

import org.json.JSONObject;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;

import static it.alphaprenota.postazione.Ui.*;

/** Richieste di spostamento dei clienti, lista d'attesa, sessioni di servizi a capienza (serie). */
final class RequestsScreen {
    private RequestsScreen() {}

    /** Finestra (da Oggi/Agenda). */
    static void show(MainActivity m) {
        MainActivity.Sheet sh = m.newSheet("Richieste e lista d'attesa");
        fill(m, sh.box, () -> { sh.dialog.dismiss(); show(m); }, () -> sh.dialog.dismiss());
        m.closeButton(sh);
        sh.dialog.show();
    }

    /** Sezione del menu "Richieste": stessa vista, aggiornata ad ogni sincronizzazione. */
    static void page(MainActivity m) {
        LinearLayout box = m.scrollPage();
        m.refreshTab = () -> {
            box.removeAllViews();
            box.addView(text(m, "Richieste e lista d'attesa", 20, TEXT, true), lpm(-1, -2, dp(m, 4)));
            fill(m, box, () -> m.refreshTab.run(), () -> {});
        };
        m.refreshTab.run();
    }

    static void fill(MainActivity m, LinearLayout box, Runnable reopen, Runnable close) {
        Engine e = m.engine;
        boolean edit = e.can("agenda.edit");

        List<JSONObject> reqs = e.items("rescheduleRequests");
        // prima le richieste dei clienti (da decidere qui), poi le proposte dello staff (attesa del cliente); per scadenza
        reqs.sort((x, y) -> {
            boolean cx = "CUSTOMER".equals(x.optString("proposerType")), cy = "CUSTOMER".equals(y.optString("proposerType"));
            return cx != cy ? (cx ? -1 : 1) : x.optString("expiresAt").compareTo(y.optString("expiresAt"));
        });
        int toDecide = 0; for (JSONObject r : reqs) if ("CUSTOMER".equals(r.optString("proposerType"))) toDecide++;
        List<JSONObject> wl = e.items("waitlist");
        Grid tiles = new Grid(m, 150, 10, 3);
        HomeScreen.tile(m, tiles, "Da approvare", String.valueOf(toDecide));
        HomeScreen.tile(m, tiles, "Attesa cliente", String.valueOf(reqs.size() - toDecide));
        HomeScreen.tile(m, tiles, "Lista d'attesa", String.valueOf(wl.size()));
        box.addView(tiles, lp(-1, -2));

        m.sectionTitle(box, "Richieste di spostamento");
        if (reqs.isEmpty()) box.addView(text(m, "Nessuna richiesta in attesa.", 15, MUTED, false));
        for (JSONObject r : reqs) {
            LinearLayout c = vbox(m);
            card(m, c);
            c.setTag("request:" + r.optString("id"));
            if ("CUSTOMER".equals(r.optString("proposerType"))) c.setBackground(round(WHITE, dp(m, 12), dp(m, 2), 0xFFE65100));
            JSONObject a = e.find("appointments", r.optString("appointmentId"));
            JSONObject staff = e.find("staff", r.optString("proposedStaffId"));
            c.addView(text(m, a == null ? "Appuntamento" : a.optString("customerName") + " · " + a.optString("serviceName"), 16, TEXT, true));
            if (a != null) c.addView(text(m, "Attuale: " + m.fmtDayTime(a.optString("startsAt")), 14, MUTED, false));
            c.addView(text(m, "→ " + m.fmtDayTime(r.optString("proposedStartsAt")) + (staff == null ? "" : " · " + staff.optString("name")), 18, BRAND, true));
            boolean customer = "CUSTOMER".equals(r.optString("proposerType"));
            c.addView(text(m, (customer ? "Richiesta del cliente" : "Proposta dello staff (in attesa del cliente)") + " · scade " + m.fmtDayTime(r.optString("expiresAt")), 13, MUTED, false));
            if (edit && customer && a != null && e.canEditFor(a.optString("staffId"))) {
                LinearLayout bs = hbox(m);
                Button ok = button(m, "Approva spostamento", OK, WHITE), no = secondary(m, "Rifiuta");
                ok.setTag("request-approve"); no.setTag("request-reject");
                ok.setOnClickListener(v -> { if (send(m, "reschedule.approve", r.optString("id"), "Spostamento approvato")) { reopen.run(); } });
                no.setOnClickListener(v -> m.confirm("Rifiuta richiesta", "Rifiutare lo spostamento proposto dal cliente?", "Rifiuta", () -> { if (send(m, "reschedule.reject", r.optString("id"), "Richiesta rifiutata")) { reopen.run(); } }));
                bs.addView(ok, weight(2)); bs.addView(gap(m, 8)); bs.addView(no, weight(1));
                c.addView(bs, lpm(-1, -2, dp(m, 2)));
            }
            box.addView(c, lpm(-1, -2, dp(m, 3)));
        }

        m.sectionTitle(box, "Lista d'attesa");
        if (wl.isEmpty()) box.addView(text(m, "Nessun cliente in lista d'attesa.", 15, MUTED, false));
        for (JSONObject w : wl) {
            LinearLayout c = hbox(m);
            card(m, c);
            LinearLayout info = vbox(m);
            JSONObject svc = e.find("services", w.optString("serviceId"));
            JSONObject staff = e.find("staff", w.optString("staffId"));
            info.addView(text(m, w.optString("customerName") + " · " + (svc == null ? "" : svc.optString("name")), 16, TEXT, true));
            String when = !w.optString("startsAt").isEmpty() && !w.isNull("startsAt") ? m.fmtDayTime(w.optString("startsAt")) : day(w.optString("requestedDay"));
            info.addView(text(m, when + (w.optBoolean("anyStaff") ? " · qualsiasi collaboratore" : staff == null ? "" : " · " + staff.optString("name"))
                    + " · " + ("OFFERED".equals(w.optString("status")) ? "offerta inviata" : "in attesa") + (w.optString("phone").isEmpty() ? "" : " · " + w.optString("phone")), 14, MUTED, false));
            c.addView(info, weight(1));
            if (edit) {
                // prenota direttamente dalla lista d'attesa (cliente già scelto se registrato)
                Button book = button(m, "Prenota", OK, WHITE);
                book.setTag("waitlist-book");
                String cid = w.isNull("customerId") ? null : w.optString("customerId");
                book.setOnClickListener(v -> { close.run(); BookingScreen.show(m, w.optBoolean("anyStaff") || w.isNull("staffId") ? null : w.optString("staffId"), null, cid); });
                c.addView(book);
                c.addView(gap(m, 6));
                Button rm = secondary(m, "Rimuovi");
                rm.setOnClickListener(v -> m.confirm("Lista d'attesa", "Rimuovere " + w.optString("customerName") + " dalla lista d'attesa?", "Rimuovi", () -> {
                    try { m.enqueue("waitlist.remove", new JSONObject().put("entryId", w.getString("id")), "Rimosso dalla lista d'attesa"); reopen.run(); } catch (Exception ex) { m.toast(ex.getMessage()); }
                }));
                c.addView(rm);
            }
            box.addView(c, lpm(-1, -2, dp(m, 3)));
        }

        m.sectionTitle(box, "Sessioni (servizi a capienza)");
        List<JSONObject> occ = e.items("serviceOccurrences");
        occ.sort((x, y) -> x.optString("startsAt").compareTo(y.optString("startsAt")));
        // solo le prossime 30 (le passate non servono alla reception)
        String nowIso = java.time.Instant.now().toString();
        occ.removeIf(o -> o.optString("endsAt").compareTo(nowIso) < 0);
        if (occ.size() > 30) occ = new ArrayList<>(occ.subList(0, 30));
        if (occ.isEmpty()) box.addView(text(m, "Nessuna sessione programmata.", 15, MUTED, false));
        for (JSONObject o : occ) {
            LinearLayout c = hbox(m);
            card(m, c);
            JSONObject svc = e.find("services", o.optString("serviceId"));
            JSONObject staff = e.find("staff", o.optString("staffId"));
            c.addView(text(m, m.fmtDayTime(o.optString("startsAt")) + " · " + (svc == null ? "" : svc.optString("name")) + (staff == null ? "" : " · " + staff.optString("name")) + " · " + o.optInt("capacity") + " posti", 15, TEXT, false), weight(1));
            if (edit) {
                Button rm = secondary(m, "Annulla");
                rm.setOnClickListener(v -> m.confirm("Annulla sessione", "Annullare questa sessione? Il server la rifiuta se ci sono iscritti.", "Annulla sessione", () -> {
                    try { m.enqueue("appointment.series.cancel", new JSONObject().put("occurrenceId", o.getString("id")), "Sessione annullata"); reopen.run(); } catch (Exception ex) { m.toast(ex.getMessage()); }
                }));
                c.addView(rm);
            }
            box.addView(c, lpm(-1, -2, dp(m, 3)));
        }
        if (edit) {
            Button ns = primary(m, "+ Nuova serie di sessioni");
            ns.setOnClickListener(v -> { close.run(); newSeries(m); });
            box.addView(ns, lpm(-1, -2, dp(m, 4)));
        }
    }

    static boolean send(MainActivity m, String type, String requestId, String done) {
        try { return m.enqueue(type, new JSONObject().put("requestId", requestId), done); } catch (Exception e) { m.toast(e.getMessage()); return false; }
    }

    static void newSeries(MainActivity m) {
        Engine e = m.engine;
        List<JSONObject> services = e.activeServices(), staff = e.activeStaff();
        if (services.isEmpty() || staff.isEmpty()) return;
        MainActivity.Sheet sh = m.newSheet("Nuova serie (corsi / servizi a capienza)");
        LinearLayout box = sh.box;
        Spinner svcSp = m.spinner(MainActivity.serviceLabels(services)), staffSp = m.spinner(MainActivity.names(staff));
        box.addView(m.label("Servizio")); box.addView(svcSp, lp(-1, dp(m, 52)));
        box.addView(m.label("Collaboratore")); box.addView(staffSp, lp(-1, dp(m, 52)));
        final LocalDate[] date = {m.day == null ? LocalDate.now(e.zone()) : m.day};
        Button dateBtn = secondary(m, "Data: " + date[0]);
        dateBtn.setOnClickListener(v -> m.pickDate(date[0], d -> { date[0] = d; dateBtn.setText("Data: " + d); }));
        box.addView(m.label("Prima sessione")); box.addView(dateBtn, lp(-1, -2));
        List<String> slots = ApptSheet.quarterSlots();
        Spinner timeSp = m.spinner(slots);
        timeSp.setSelection(slots.indexOf("10:00"));
        box.addView(m.label("Ora")); box.addView(timeSp, lp(-1, dp(m, 52)));
        EditText cap = m.field(box, "Capienza (1-500)", "10", MainActivity.T_INT);
        String[] freqs = {"ONCE", "DAILY", "WEEKLY"};
        List<String> fl = new ArrayList<>(); fl.add("Una volta"); fl.add("Ogni giorno"); fl.add("Ogni settimana");
        Spinner freqSp = m.spinner(fl);
        freqSp.setSelection(2);
        box.addView(m.label("Frequenza")); box.addView(freqSp, lp(-1, dp(m, 52)));
        EditText occ = m.field(box, "Numero di sessioni (1-104)", "8", MainActivity.T_INT);
        EditText interval = m.field(box, "Intervallo (ogni N giorni/settimane, 1-12)", "1", MainActivity.T_INT);
        Button save = primary(m, "Crea serie");
        save.setOnClickListener(v -> {
            try {
                int c = Integer.parseInt(cap.getText().toString().trim()), n = Integer.parseInt(occ.getText().toString().trim()), iv = Integer.parseInt(interval.getText().toString().trim());
                if (c < 1 || c > 500 || n < 1 || n > 104 || iv < 1 || iv > 12) { m.toast("Valori non validi"); return; }
                JSONObject data = new JSONObject().put("serviceId", services.get(svcSp.getSelectedItemPosition()).getString("id"))
                        .put("staffId", staff.get(staffSp.getSelectedItemPosition()).getString("id"))
                        .put("startsAt", date[0] + "T" + slots.get(timeSp.getSelectedItemPosition()))
                        .put("capacity", c).put("frequency", freqs[freqSp.getSelectedItemPosition()]).put("occurrences", n).put("interval", iv);
                if (m.enqueue("appointment.series.create", data, "Serie inviata: le sessioni compariranno dopo la sincronizzazione")) sh.dialog.dismiss();
            } catch (Exception ex) { m.toast("Valori non validi"); }
        });
        box.addView(save, lpm(-1, -2, dp(m, 4)));
        m.closeButton(sh);
        sh.dialog.show();
    }

    static String day(String iso) {
        try { return LocalDate.parse(iso).format(java.time.format.DateTimeFormatter.ofPattern("EEE d MMM", java.util.Locale.ITALY)); } catch (Exception e) { return iso == null ? "" : iso; }
    }
}
