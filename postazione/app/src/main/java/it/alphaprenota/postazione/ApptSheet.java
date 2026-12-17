package it.alphaprenota.postazione;

import android.app.Dialog;
import android.content.Intent;
import android.net.Uri;
import android.view.View;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.Spinner;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZonedDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

import static it.alphaprenota.postazione.Ui.*;

/** Scheda appuntamento: stati, spostamento, servizio, aggiuntivi, articoli, prezzo, incasso. */
final class ApptSheet {
    private ApptSheet() {}

    static boolean active(String st) { return !"CANCELLED".equals(st) && !"NO_SHOW".equals(st) && !"COMPLETED".equals(st); }

    static void show(MainActivity m, String id) {
        Engine e = m.engine;
        JSONObject a = e.find("appointments", id);
        if (a == null) return;
        MainActivity.Sheet sh = m.newSheet(null);
        Dialog d = sh.dialog;
        LinearLayout box = sh.box;
        java.time.ZoneId z = e.zone();
        String when = "";
        try {
            ZonedDateTime s = Instant.parse(a.getString("startsAt")).atZone(z), en = Instant.parse(a.getString("endsAt")).atZone(z);
            when = MainActivity.capital(s.format(MainActivity.DAY)) + " · " + s.format(MainActivity.HM) + "–" + en.format(MainActivity.HM);
        } catch (Exception ignored) {}
        String status = a.optString("status");
        boolean edit = e.canEditFor(a.optString("staffId")), cash = e.can("cassa.incassa");
        JSONObject pet = a.isNull("petId") ? null : e.find("pets", a.optString("petId"));
        if (pet != null) {
            // v8: l'animale in primo piano (nome, specie, taglia), il proprietario sotto
            TextView pb = Pets.badge(m, pet, 22);
            box.addView(pb, lp(-2, -2));
            if (!str(pet, "alert").isEmpty()) box.addView(alertBanner(m, pet.optString("alert")));
            box.addView(text(m, Pets.speciesLabel(pet.optString("species")) + (str(pet, "breed").isEmpty() ? "" : " · " + pet.optString("breed")) + " · taglia " + Pets.sizeLabel(pet.optString("size")).toLowerCase(Locale.ITALY), 14, MUTED, false));
        }
        box.addView(text(m, a.optString("customerName", "Cliente"), pet == null ? 22 : 18, TEXT, true));
        LinearLayout badges = hbox(m);
        badges.addView(badge(m, Labels.status(status), Labels.statusColor(status)));
        badges.addView(gap(m, 6));
        badges.addView(badge(m, Labels.paymentStatus(a.optString("paymentStatus")), "PAID".equals(a.optString("paymentStatus")) ? 0xFF2E7D32 : 0xFF9AA0A6));
        if (a.optBoolean("local")) { badges.addView(gap(m, 6)); badges.addView(badge(m, "Da sincronizzare", 0xFFE0A100)); }
        LinearLayout.LayoutParams bp = lp(-2, -2); bp.topMargin = dp(m, 6);
        box.addView(badges, bp);
        JSONObject customer = e.find("customers", a.optString("customerId"));
        if (customer != null && !str(customer, "alert").isEmpty()) box.addView(alertBanner(m, str(customer, "alert")));
        final int payIndex = box.getChildCount(); // "Incassa" subito sotto il nome: visibile senza scorrere anche in orizzontale
        box.addView(m.row("Servizio", a.optString("serviceName")));
        JSONObject staff = e.find("staff", a.optString("staffId"));
        box.addView(m.row("Collaboratore", staff == null ? "" : staff.optString("name")));
        box.addView(m.row("Quando", when));
        box.addView(m.row("Prezzo servizio", Money.fmt(a.optString("price"))));
        if (pet != null && e.can("clienti.view")) { Button card = btn(m, e.label("techCard", "Scheda animale") + " · " + pet.optString("name"), () -> TechCard.show(m, a.optString("customerId"), pet.optString("id"))); card.setTag("pet-techcard"); box.addView(card, lpm(-1, -2, dp(m, 2))); }
        boolean act = active(status);

        JSONArray extras = a.optJSONArray("extras");
        if (extras != null) for (int i = 0; i < extras.length(); i++) {
            JSONObject x = extras.optJSONObject(i);
            String lbl = "+ " + x.optString("serviceName") + (x.optInt("durationMinutes") > 0 ? " · " + x.optInt("durationMinutes") + " min" : " · in parallelo") + " · " + Money.fmt(x.optString("price"));
            box.addView(lineRow(m, lbl, edit && act, () -> m.confirm("Rimuovi aggiuntivo", "Rimuovere " + x.optString("serviceName") + "?", "Rimuovi", () -> {
                try { m.enqueue("appointment.extra.remove", new JSONObject().put("extraId", x.getString("id")), "Aggiuntivo rimosso"); d.dismiss(); show(m, id); } catch (Exception ex) { m.toast(ex.getMessage()); }
            })));
        }
        JSONArray products = a.optJSONArray("products");
        boolean productsEditable = !"CANCELLED".equals(status) && !"NO_SHOW".equals(status);
        if (products != null) for (int i = 0; i < products.length(); i++) {
            JSONObject p = products.optJSONObject(i);
            String lbl = "▪ " + p.optInt("quantity", 1) + " × " + p.optString("description") + " · " + Money.fmt(p.optString("unitPrice"));
            box.addView(lineRow(m, lbl, edit && act, () -> m.confirm("Rimuovi articolo", "Rimuovere " + p.optString("description") + "?" + (p.isNull("productId") ? "" : " La giacenza verrà ricaricata."), "Rimuovi", () -> {
                try { m.enqueue("appointment.product.remove", new JSONObject().put("lineId", p.getString("id")), "Articolo rimosso"); d.dismiss(); show(m, id); } catch (Exception ex) { m.toast(ex.getMessage()); }
            })));
        }
        box.addView(m.row("Totale", Money.fmt(a.optString("total"))));
        box.addView(m.row("Pagato", Money.fmt(a.optString("amountPaid"))));
        // v9: pagamento online (Stripe), già compreso in "Pagato"
        String online = Labels.onlinePayment(a);
        if (online != null) box.addView(m.row("Online", online));
        if (!a.optString("notes").isEmpty()) box.addView(m.row("Note", a.optString("notes")));
        if (!a.optString("source").isEmpty()) box.addView(m.row("Origine", Labels.source(a.optString("source"))));
        reminders(m, box, a);
        // ---- azioni (postazione: niente chiamata; "Incassa" in evidenza, poi stato / modifica / altro)
        boolean booked = "BOOKED".equals(status) || "PENDING".equals(status), confirmed = "CONFIRMED".equals(status), arrived = "ARRIVED".equals(status);
        boolean closed = "CANCELLED".equals(status) || "NO_SHOW".equals(status);
        BigDecimal residual = Money.of(a.optString("total")).subtract(Money.of(a.optString("amountPaid")));
        if (cash && !closed && residual.signum() > 0) {
            Button pay = button(m, "Incassa " + Money.fmt(residual), ACCENT, WHITE);
            pay.setTag("appt-incassa");
            pay.setTextSize(20);
            pay.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
            pay.setMinHeight(dp(m, 64)); pay.setMinimumHeight(dp(m, 64));
            pay.setOnClickListener(v -> { d.dismiss(); m.incassa(a.optString("id")); });
            LinearLayout.LayoutParams pp = lp(-1, -2); pp.setMargins(0, dp(m, 10), 0, dp(m, 4));
            box.addView(pay, payIndex, pp);
        } else if (cash && !closed && e.prepaidToFiscalize(a.optString("id")).signum() > 0 && e.can("cassa.fiscale")) {
            // Interamente prepagato online: scontrino tutto elettronico, nessun incasso da registrare.
            Button receipt = button(m, "Scontrino pagamento online " + Money.fmt(e.prepaidToFiscalize(a.optString("id"))), ACCENT, WHITE);
            receipt.setTag("appt-scontrino-online");
            receipt.setOnClickListener(v -> { d.dismiss(); m.incassa(a.optString("id")); });
            LinearLayout.LayoutParams pp = lp(-1, -2); pp.setMargins(0, dp(m, 10), 0, dp(m, 4));
            box.addView(receipt, payIndex, pp);
        } else if (cash && "PAID".equals(a.optString("paymentStatus"))) {
            TextView paid = text(m, "Pagato per intero", 16, ACCENT, true);
            paid.setPadding(0, dp(m, 10), 0, dp(m, 4));
            box.addView(paid, payIndex);
        }

        List<Button> state = new ArrayList<>();
        if (edit && booked) state.add(tagged(m.action("Conferma", BRAND, () -> { m.setStatus(a, "CONFIRMED"); d.dismiss(); }), "appt-confirm"));
        // v7: servizi con consenso obbligatorio → firma prima di "Arrivato"/"Completato".
        String consentKind = Consents.requiredKind(m.engine, a);
        boolean needConsent = Consents.missing(m.engine, a) && !closed && !"COMPLETED".equals(status);
        if (consentKind != null) box.addView(m.row("Consenso", a.optBoolean("consentSigned") ? "Firmato" : "Da firmare prima del servizio"));
        Runnable sign = () -> { d.dismiss(); Consents.sign(m, a.optString("customerId"), a.optString("id"), consentKind, null); };
        if (edit && needConsent && m.engine.can("clienti.edit")) state.add(tagged(m.action("Fai firmare il consenso", 0xFF6D4C41, sign), "appt-consent"));
        if (edit && (booked || confirmed)) state.add(tagged(m.action("Arrivato", 0xFF1E88E5, () -> { if (needConsent) { m.toast("Prima serve il consenso firmato"); sign.run(); return; } m.setStatus(a, "ARRIVED"); d.dismiss(); }), "appt-arrived"));
        if (edit && (booked || confirmed || arrived)) state.add(tagged(m.action("Completato", 0xFF2E7D32, () -> { if (needConsent) { m.toast("Prima serve il consenso firmato"); sign.run(); return; } m.setStatus(a, "COMPLETED"); d.dismiss(); }), "appt-complete"));
        group(m, box, "Stato", state);

        List<Button> mods = new ArrayList<>();
        if (edit && (booked || confirmed)) mods.add(tagged(btn(m, "Sposta", () -> { d.dismiss(); reschedule(m, id); }), "appt-move"));
        if (edit && act) mods.add(tagged(btn(m, "Cambia servizio", () -> { d.dismiss(); changeService(m, id); }), "appt-service"));
        if (edit && act) mods.add(tagged(btn(m, "+ Aggiuntivo", () -> { d.dismiss(); addExtra(m, id); }), "appt-extra"));
        if (edit && productsEditable && e.inventory().optBoolean("enabled")) mods.add(tagged(btn(m, "+ Articolo", () -> { d.dismiss(); addProduct(m, id); }), "appt-product"));
        if (cash && !closed) mods.add(tagged(btn(m, "Modifica prezzo", () -> { d.dismiss(); editPrice(m, id); }), "appt-price"));
        if ((e.can("cassa.storno") || e.isAdmin()) && Money.of(a.optString("amountPaid")).signum() > 0 && !a.optString("customerId").isEmpty())
            mods.add(tagged(btn(m, "Storna incasso", () -> { d.dismiss(); ReversalScreens.forAppointment(m, id, a.optString("customerId")); }), "appt-reverse"));
        if (edit) mods.add(tagged(btn(m, "+ Nota", () -> { d.dismiss(); addNote(m, id); }), "appt-note"));
        group(m, box, "Modifica", mods);

        List<Button> other = new ArrayList<>();
        if (e.can("clienti.view") && !a.optString("customerId").isEmpty())
            other.add(tagged(btn(m, "Scheda cliente", () -> { d.dismiss(); CustomerScreens.detail(m, a.optString("customerId")); }), "appt-customer"));
        if (cash && !closed && !a.optString("customerId").isEmpty() && LocalApply.fidelityRules(e.snapshot()).length() > 0)
            other.add(tagged(btn(m, "Riscatta premio", () -> { d.dismiss(); CustomerScreens.redeem(m, a.optString("customerId"), id); }), "appt-redeem"));
        group(m, box, "Altro", other);

        List<Button> danger = new ArrayList<>();
        if (edit && (booked || confirmed || arrived)) {
            Button ns = tagged(button(m, "Non presentato", WHITE, DANGER), "appt-noshow");
            ns.setOnClickListener(v -> m.confirm("Non presentato", "Segnare " + a.optString("customerName") + " come non presentato?", "Conferma", () -> { m.setStatus(a, "NO_SHOW"); d.dismiss(); }));
            danger.add(ns);
        }
        if (edit && act) {
            Button cancel = tagged(button(m, "Annulla appuntamento", WHITE, DANGER), "appt-cancel");
            cancel.setOnClickListener(v -> m.confirm("Annulla appuntamento", "Annullare l'appuntamento di " + a.optString("customerName") + "? Lo slot sarà offerto alla lista d'attesa.", "Annulla appuntamento", () -> { m.setStatus(a, "CANCELLED"); d.dismiss(); }));
            danger.add(cancel);
        }
        if (!danger.isEmpty()) { box.addView(gap(m, 8)); group(m, box, null, danger); }
        if (!act && !"COMPLETED".equals(status)) box.addView(text(m, "Appuntamento " + Labels.status(status).toLowerCase(Locale.ITALY) + ": nessuna modifica possibile.", 14, MUTED, false));
        else if (!edit && !cash) box.addView(text(m, "Il tuo operatore non può modificare questo appuntamento.", 14, MUTED, false));
        m.closeButton(sh);
        d.show();
    }

    static TextView badge(MainActivity m, String s, int color) {
        TextView st = text(m, s, 13, WHITE, true);
        st.setBackground(round(color, dp(m, 12), 0, 0));
        st.setPadding(dp(m, 10), dp(m, 4), dp(m, 10), dp(m, 4));
        return st;
    }

    static final int ACCENT = 0xFF2E7D32;

    static Button tagged(Button b, String tag) { b.setTag(tag); return b; }

    /** Gruppo di pulsanti con titolo, in griglia (2 colonne su telefono, 3 su tablet). */
    static void group(MainActivity m, LinearLayout box, String title, List<Button> buttons) {
        if (buttons.isEmpty()) return;
        if (title != null) {
            TextView t = text(m, title.toUpperCase(Locale.ITALY), 12, MUTED, true);
            t.setPadding(dp(m, 3), dp(m, 12), 0, 0);
            box.addView(t);
        }
        Grid g = new Grid(m, tablet(m) ? 160 : 130, 6, tablet(m) ? 3 : 2);
        for (Button b : buttons) { b.setSingleLine(false); b.setMaxLines(2); g.addView(b); }
        LinearLayout.LayoutParams p = lp(-1, -2); p.topMargin = dp(m, 4);
        box.addView(g, p);
    }

    static Button btn(MainActivity m, String label, Runnable r) { Button b = secondary(m, label); b.setOnClickListener(v -> r.run()); return b; }

    static View lineRow(MainActivity m, String label, boolean removable, Runnable remove) {
        LinearLayout r = hbox(m);
        r.setPadding(dp(m, 8), dp(m, 2), 0, dp(m, 2));
        r.addView(text(m, label, 15, TEXT, false), weight(1));
        if (removable) {
            TextView x = text(m, "Rimuovi", 14, DANGER, true);
            x.setPadding(dp(m, 12), dp(m, 10), dp(m, 4), dp(m, 10));
            x.setOnClickListener(v -> remove.run());
            r.addView(x);
        }
        return r;
    }

    static List<String> quarterSlots() {
        List<String> slots = new ArrayList<>();
        for (int mm = 6 * 60; mm < 23 * 60; mm += 15) slots.add(String.format(Locale.ROOT, "%02d:%02d", mm / 60, mm % 60));
        return slots;
    }

    // ------------------------------------------------------------------ spostamento
    static void reschedule(MainActivity m, String id) {
        Engine e = m.engine;
        JSONObject a = e.find("appointments", id);
        if (a == null) return;
        MainActivity.Sheet sh = m.newSheet("Sposta · " + a.optString("customerName"));
        LinearLayout box = sh.box;
        ZonedDateTime start;
        try { start = Instant.parse(a.getString("startsAt")).atZone(e.zone()); } catch (Exception ex) { return; }
        final LocalDate[] date = {start.toLocalDate()};
        Button dateBtn = secondary(m, "");
        Runnable showDate = () -> dateBtn.setText("Data: " + MainActivity.capital(date[0].format(MainActivity.DAY)));
        showDate.run();
        box.addView(m.label("Giorno"));
        box.addView(dateBtn, lp(-1, -2));
        List<JSONObject> staff = new ArrayList<>();
        for (JSONObject s : e.activeStaff()) if (e.staffDoes(s.optString("id"), a.optString("serviceId")) || s.optString("id").equals(a.optString("staffId"))) staff.add(s);
        Spinner staffSp = m.spinner(MainActivity.names(staff));
        for (int i = 0; i < staff.size(); i++) if (staff.get(i).optString("id").equals(a.optString("staffId"))) staffSp.setSelection(i);
        box.addView(m.label("Collaboratore"));
        box.addView(staffSp, lp(-1, dp(m, 52)));
        List<String> slots = quarterSlots();
        Spinner timeSp = m.spinner(slots);
        String cur = start.format(MainActivity.HM);
        if (slots.contains(cur)) timeSp.setSelection(slots.indexOf(cur));
        box.addView(m.label("Ora"));
        box.addView(timeSp, lp(-1, dp(m, 52)));
        final String[] exactStart = {null}; // startsAt scelto da "orari liberi" (minuti non multipli di 15)
        Button free = secondary(m, "Mostra orari liberi");
        LinearLayout freeBox = vbox(m);
        box.addView(free, lpm(-1, -2, dp(m, 4)));
        box.addView(freeBox);
        int minutes = LocalApply.duration(a);
        free.setOnClickListener(v -> {
            freeBox.removeAllViews();
            freeBox.addView(text(m, "Caricamento…", 14, MUTED, false));
            String sid = staff.isEmpty() ? "" : staff.get(staffSp.getSelectedItemPosition()).optString("id");
            e.read("/api/postazioni/disponibilita?serviceId=" + Engine.q(a.optString("serviceId")) + "&date=" + date[0] + "&durationMinutes=" + Math.max(5, Math.min(480, minutes))
                    + (sid.isEmpty() ? "" : "&staffId=" + Engine.q(sid)), (r, err) -> {
                freeBox.removeAllViews();
                if (err != null) { freeBox.addView(text(m, MainActivity.friendly(err), 14, DANGER, false)); return; }
                JSONArray ss = r.optJSONArray("slots");
                if (ss == null || ss.length() == 0) { freeBox.addView(text(m, "Nessun orario libero in questo giorno.", 14, MUTED, false)); return; }
                android.widget.GridLayout g = new android.widget.GridLayout(m);
                g.setColumnCount(tablet(m) ? 6 : 4);
                for (int i = 0; i < ss.length(); i++) {
                    JSONObject slot = ss.optJSONObject(i);
                    Button b = secondary(m, slot.optString("label") + (sid.isEmpty() ? "\n" + slot.optString("staffName") : ""));
                    b.setTextSize(14);
                    b.setOnClickListener(x -> {
                        exactStart[0] = slot.optString("startsAt");
                        for (int k = 0; k < staff.size(); k++) if (staff.get(k).optString("id").equals(slot.optString("staffId"))) staffSp.setSelection(k);
                        if (slots.contains(slot.optString("label"))) timeSp.setSelection(slots.indexOf(slot.optString("label")));
                        m.toast("Scelto " + slot.optString("label") + " · " + slot.optString("staffName"));
                    });
                    android.widget.GridLayout.LayoutParams p = new android.widget.GridLayout.LayoutParams();
                    p.setMargins(dp(m, 3), dp(m, 3), dp(m, 3), dp(m, 3));
                    g.addView(b, p);
                }
                freeBox.addView(g);
            });
        });
        dateBtn.setOnClickListener(v -> m.pickDate(date[0], nd -> { date[0] = nd; exactStart[0] = null; showDate.run(); freeBox.removeAllViews(); }));
        TextView err = text(m, "", 15, DANGER, false);
        box.addView(err);
        Button save = primary(m, "Sposta appuntamento");
        save.setOnClickListener(v -> {
            try {
                JSONObject st = staff.get(staffSp.getSelectedItemPosition());
                String chosen = slots.get(timeSp.getSelectedItemPosition());
                Instant ns = date[0].atTime(LocalTime.parse(chosen)).atZone(e.zone()).toInstant();
                if (exactStart[0] != null && Instant.parse(exactStart[0]).atZone(e.zone()).format(MainActivity.HM).equals(chosen)) ns = Instant.parse(exactStart[0]);
                if (ns.isBefore(Instant.now())) { err.setText("Non si può spostare nel passato"); return; }
                JSONObject data = new JSONObject().put("appointmentId", id).put("startsAt", ns.toString()).put("staffId", st.getString("id"));
                if (a.has("version") && !a.optBoolean("local")) data.put("expectedVersion", a.optInt("version"));
                Instant fns = ns;
                Overlap.Slot clash = Overlap.find(MainActivity.slotsOf(e.appointmentsOn(date[0])), st.getString("id"), ns.toEpochMilli(), ns.plusSeconds(minutes * 60L).toEpochMilli(), id);
                Runnable commit = () -> { if (m.enqueue("appointment.reschedule", data, "Appuntamento spostato")) { sh.dialog.dismiss(); m.day = fns.atZone(e.zone()).toLocalDate(); if (m.refreshTab != null) m.refreshTab.run(); } };
                if (clash != null) m.confirm("Sovrapposizione", "C'è già un appuntamento in quell'orario: il server rifiuterà lo spostamento. Inviare comunque?", "Invia", commit);
                else commit.run();
            } catch (Exception ex) { err.setText(ex.getMessage()); }
        });
        box.addView(save, lpm(-1, -2, dp(m, 4)));
        // proposta al cliente (come "Sposta" della dashboard): l'appuntamento resta invariato finché il cliente non accetta via email
        Button propose = secondary(m, "Proponi al cliente (email)");
        propose.setOnClickListener(v -> {
            try {
                JSONObject st = staff.get(staffSp.getSelectedItemPosition());
                String chosen = slots.get(timeSp.getSelectedItemPosition());
                Instant ns = date[0].atTime(LocalTime.parse(chosen)).atZone(e.zone()).toInstant();
                if (exactStart[0] != null && Instant.parse(exactStart[0]).atZone(e.zone()).format(MainActivity.HM).equals(chosen)) ns = Instant.parse(exactStart[0]);
                if (ns.isBefore(Instant.now())) { err.setText("Non si può proporre un orario nel passato"); return; }
                JSONObject data = new JSONObject().put("appointmentId", id).put("startsAt", ns.toString()).put("staffId", st.getString("id"));
                propose.setEnabled(false);
                e.submit("appointment.reschedule.propose", data, (r, ex) -> {
                    propose.setEnabled(true);
                    if (ex != null) { err.setText(MainActivity.friendly(ex)); return; }
                    if (!r.optBoolean("ok")) { err.setText(r.optString("error")); return; }
                    sh.dialog.dismiss();
                    m.alert("Proposta inviata", "Il cliente riceverà un'email per accettare il nuovo orario. Fino ad allora l'appuntamento resta invariato.");
                    e.syncAsync(null);
                });
            } catch (Exception ex) { err.setText(ex.getMessage()); }
        });
        box.addView(propose, lpm(-1, -2, dp(m, 4)));
        m.closeButton(sh);
        sh.dialog.show();
    }

    /** "Consenti fuori turno": come un walk-in, salta turno e assenze (mai le sovrapposizioni). */
    static android.widget.CheckBox overrideBox(MainActivity m, LinearLayout box, String tag) {
        android.widget.CheckBox cb = new android.widget.CheckBox(m);
        cb.setText("Consenti fuori turno / durante un'assenza (cliente già presente)");
        cb.setTextSize(15);
        cb.setTag(tag);
        box.addView(cb);
        return cb;
    }

    // ------------------------------------------------------------------ servizio
    static void changeService(MainActivity m, String id) {
        Engine e = m.engine;
        JSONObject a = e.find("appointments", id);
        if (a == null) return;
        List<JSONObject> services = e.activeServices();
        MainActivity.Sheet sh = m.newSheet("Cambia servizio");
        Spinner sp = m.spinner(MainActivity.serviceLabels(services));
        for (int i = 0; i < services.size(); i++) if (services.get(i).optString("id").equals(a.optString("serviceId"))) sp.setSelection(i);
        sh.box.addView(m.label("Servizio"));
        sh.box.addView(sp, lp(-1, dp(m, 52)));
        EditText dur = m.field(sh.box, "Durata in minuti (vuoto = durata del servizio)", "", MainActivity.T_INT);
        sh.box.addView(text(m, "Il prezzo viene ricalcolato dal server (anche prezzo ripetizione). Se la durata aumenta, il server controlla turno, assenze e sovrapposizioni.", 13, MUTED, false));
        android.widget.CheckBox force = overrideBox(m, sh.box, "service-force");
        Button save = primary(m, "Salva");
        save.setOnClickListener(v -> {
            try {
                JSONObject data = new JSONObject().put("appointmentId", id).put("serviceId", services.get(sp.getSelectedItemPosition()).getString("id"));
                String ds = dur.getText().toString().trim();
                if (!ds.isEmpty()) { int n = Integer.parseInt(ds); if (n < 5 || n > 480) { m.toast("Durata 5–480 minuti"); return; } data.put("durationMinutes", n); }
                if (force.isChecked()) data.put("force", true);
                if (m.enqueue("appointment.service", data, "Servizio cambiato")) sh.dialog.dismiss();
            } catch (Exception ex) { m.toast(ex.getMessage()); }
        });
        sh.box.addView(save, lpm(-1, -2, dp(m, 4)));
        m.closeButton(sh);
        sh.dialog.show();
    }

    // ------------------------------------------------------------------ aggiuntivi
    static void addExtra(MainActivity m, String id) {
        Engine e = m.engine;
        JSONObject a = e.find("appointments", id);
        if (a == null) return;
        List<JSONObject> all = e.compatibleExtras(a.optString("serviceId")), services = new ArrayList<>();
        for (JSONObject s : all) if (e.staffDoes(a.optString("staffId"), s.optString("id"))) services.add(s);
        if (services.isEmpty()) { m.alert("Servizio aggiuntivo", "Nessun servizio aggiuntivo compatibile e abilitato per questo collaboratore."); return; }
        MainActivity.Sheet sh = m.newSheet("Servizio aggiuntivo");
        Spinner sp = m.spinner(MainActivity.serviceLabels(services));
        sh.box.addView(m.label("Servizio"));
        sh.box.addView(sp, lp(-1, dp(m, 52)));
        EditText dur = m.field(sh.box, "Minuti aggiunti (0 = in parallelo)", "", MainActivity.T_INT);
        EditText price = m.field(sh.box, "Prezzo (€)", "", MainActivity.T_MONEY);
        sp.setOnItemSelectedListener(new android.widget.AdapterView.OnItemSelectedListener() {
            public void onItemSelected(android.widget.AdapterView<?> p, View v, int pos, long l) {
                JSONObject s = services.get(pos);
                dur.setText(String.valueOf(s.optBoolean("addsDuration", true) ? s.optInt("durationMinutes") : 0));
                price.setText(MainActivity.moneyInput(s.optString("price")));
            }
            public void onNothingSelected(android.widget.AdapterView<?> p) {}
        });
        JSONObject s0 = services.get(0);
        dur.setText(String.valueOf(s0.optBoolean("addsDuration", true) ? s0.optInt("durationMinutes") : 0));
        price.setText(MainActivity.moneyInput(s0.optString("price")));
        android.widget.CheckBox force = overrideBox(m, sh.box, "extra-force");
        Button save = primary(m, "Aggiungi");
        save.setOnClickListener(v -> {
            try {
                int n = Integer.parseInt(dur.getText().toString().trim());
                BigDecimal p = MainActivity.parseMoney(price.getText().toString());
                if (n < 0 || n > 480 || p == null || p.signum() < 0) { m.toast("Valori non validi"); return; }
                JSONObject data = new JSONObject().put("appointmentId", id).put("extraId", Crypto.uuid())
                        .put("serviceId", services.get(sp.getSelectedItemPosition()).getString("id")).put("durationMinutes", n).put("price", Money.str(p));
                if (force.isChecked()) data.put("force", true);
                if (m.enqueue("appointment.extra.add", data, "Aggiuntivo inserito")) { sh.dialog.dismiss(); show(m, id); }
            } catch (Exception ex) { m.toast("Valori non validi"); }
        });
        sh.box.addView(save, lpm(-1, -2, dp(m, 4)));
        m.closeButton(sh);
        sh.dialog.show();
    }

    // ------------------------------------------------------------------ articoli
    static void addProduct(MainActivity m, String id) {
        Engine e = m.engine;
        List<JSONObject> products = e.inventoryItems("products");
        MainActivity.Sheet sh = m.newSheet("Aggiungi articolo");
        List<String> labels = new ArrayList<>();
        labels.add("Riga libera (senza magazzino)");
        for (JSONObject p : products) labels.add(p.optString("name") + " · " + Money.fmt(p.optString("salePrice")) + " · giac. " + p.optInt("stock"));
        Spinner sp = m.spinner(labels);
        sh.box.addView(m.label("Articolo"));
        sh.box.addView(sp, lp(-1, dp(m, 52)));
        EditText qty = m.field(sh.box, "Quantità", "1", MainActivity.T_INT);
        LinearLayout free = vbox(m);
        EditText desc = m.field(free, "Descrizione", "", MainActivity.T_TEXT);
        EditText price = m.field(free, "Prezzo unitario (€)", "", MainActivity.T_MONEY);
        sh.box.addView(free);
        sp.setOnItemSelectedListener(new android.widget.AdapterView.OnItemSelectedListener() {
            public void onItemSelected(android.widget.AdapterView<?> p, View v, int pos, long l) { free.setVisibility(pos == 0 ? View.VISIBLE : View.GONE); }
            public void onNothingSelected(android.widget.AdapterView<?> p) {}
        });
        android.widget.CheckBox force = overrideBox(m, sh.box, "extra-force");
        Button save = primary(m, "Aggiungi");
        save.setOnClickListener(v -> {
            try {
                int q = Integer.parseInt(qty.getText().toString().trim());
                if (q <= 0) { m.toast("Quantità non valida"); return; }
                JSONObject data = new JSONObject().put("appointmentId", id).put("lineId", Crypto.uuid()).put("quantity", q);
                int pos = sp.getSelectedItemPosition();
                if (pos == 0) {
                    BigDecimal p = MainActivity.parseMoney(price.getText().toString());
                    if (desc.getText().toString().trim().isEmpty() || p == null || p.signum() < 0) { m.toast("Descrizione e prezzo obbligatori"); return; }
                    data.put("description", desc.getText().toString().trim()).put("unitPrice", Money.str(p));
                } else {
                    JSONObject p = products.get(pos - 1);
                    if (p.optInt("stock") < q) { m.toast("Giacenza insufficiente (" + p.optInt("stock") + ")"); return; }
                    data.put("productId", p.getString("id"));
                }
                if (m.enqueue("appointment.product.add", data, "Articolo aggiunto")) { sh.dialog.dismiss(); show(m, id); }
            } catch (Exception ex) { m.toast("Valori non validi"); }
        });
        sh.box.addView(save, lpm(-1, -2, dp(m, 4)));
        m.closeButton(sh);
        sh.dialog.show();
    }

    // ------------------------------------------------------------------ prezzo
    static void editPrice(MainActivity m, String id) {
        Engine e = m.engine;
        JSONObject a = e.find("appointments", id);
        if (a == null) return;
        MainActivity.Sheet sh = m.newSheet("Prezzo servizio · " + a.optString("serviceName"));
        EditText price = m.field(sh.box, "Prezzo (€) — aggiuntivi e articoli esclusi", MainActivity.moneyInput(a.optString("price")), MainActivity.T_MONEY);
        price.setTextSize(24);
        Button save = primary(m, "Salva prezzo");
        save.setOnClickListener(v -> {
            BigDecimal p = MainActivity.parseMoney(price.getText().toString());
            if (p == null || p.signum() < 0) { m.toast("Prezzo non valido"); return; }
            try {
                JSONObject data = new JSONObject().put("appointmentId", id).put("price", Money.str(p));
                if (a.has("version") && !a.optBoolean("local")) data.put("expectedVersion", a.optInt("version"));
                if (m.enqueue("appointment.price", data, "Prezzo aggiornato")) { sh.dialog.dismiss(); show(m, id); }
            } catch (Exception ex) { m.toast(ex.getMessage()); }
        });
        sh.box.addView(save, lpm(-1, -2, dp(m, 4)));
        m.closeButton(sh);
        sh.dialog.show();
    }

    /** Stato dei promemoria inviati al cliente (da sync: appointments[].reminders). */
    static void reminders(MainActivity m, LinearLayout box, JSONObject a) {
        JSONArray r = a.optJSONArray("reminders");
        JSONObject cfg = m.engine.snapshot() == null ? null : m.engine.snapshot().optJSONObject("reminders");
        boolean on = cfg != null && cfg.optJSONObject("settings") != null && cfg.optJSONObject("settings").optBoolean("enabled");
        JSONObject c = m.engine.find("customers", a.optString("customerId"));
        boolean optOut = c != null && c.optBoolean("remindersOptOut");
        if ((r == null || r.length() == 0) && !on) return;
        StringBuilder sb = new StringBuilder();
        if (r != null) for (int i = 0; i < r.length(); i++) {
            JSONObject x = r.optJSONObject(i);
            if (sb.length() > 0) sb.append("\n");
            sb.append(Labels.channel(x.optString("channel"))).append("SHORT".equals(x.optString("kind")) ? " (breve)" : "").append(": ")
              .append(Labels.reminderStatus(x.optString("status")));
            String at = x.optString("at");
            if (!at.isEmpty() && !x.isNull("at")) sb.append(" · ").append(m.fmtDayTime(at));
            if (!x.isNull("detail") && !x.optString("detail").isEmpty() && !"SENT".equals(x.optString("status"))) sb.append(" · ").append(x.optString("detail"));
        }
        if (sb.length() == 0) sb.append(optOut ? "Disattivati dal cliente" : "Non ancora inviati");
        else if (optOut) sb.append("\nIl cliente ha disattivato i promemoria");
        box.addView(m.row("Promemoria", sb.toString()));
    }

    static void addNote(MainActivity m, String id) {
        MainActivity.Sheet sh = m.newSheet("Aggiungi nota");
        sh.box.addView(text(m, "La nota viene aggiunta in coda a quelle esistenti (max 500 caratteri).", 14, MUTED, false));
        android.widget.EditText note = m.field(sh.box, "Nota", "", MainActivity.T_TEXT | android.text.InputType.TYPE_TEXT_FLAG_MULTI_LINE);
        note.setMinLines(2);
        note.setFilters(new android.text.InputFilter[]{new android.text.InputFilter.LengthFilter(500)});
        Button save = primary(m, "Salva nota");
        save.setOnClickListener(v -> {
            String t = note.getText().toString().trim();
            if (t.isEmpty()) { note.setError("Scrivi la nota"); return; }
            try { if (m.enqueue("appointment.note", new JSONObject().put("appointmentId", id).put("note", t), "Nota salvata")) { sh.dialog.dismiss(); show(m, id); } }
            catch (Exception ex) { m.toast(ex.getMessage()); }
        });
        sh.box.addView(save, lpm(-1, -2, dp(m, 8)));
        m.closeButton(sh);
        sh.dialog.show();
    }
}
