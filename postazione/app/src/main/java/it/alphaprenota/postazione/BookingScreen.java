package it.alphaprenota.postazione;

import android.app.Dialog;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

import static it.alphaprenota.postazione.Ui.*;

/**
 * Nuova prenotazione al banco (0.13.0): 1 Cliente (ricerca mentre scrivi, clienti di oggi/recenti, nuovo cliente in linea con
 * solo nome e telefono) → 2 Servizi (tessere grandi per categoria, totale e durata in tempo reale) → 3 Quando (giorno rapido,
 * collaboratore o "Primo libero", griglia degli orari liberi). Riepilogo e "Salva appuntamento" sempre visibili in fondo.
 * Operazioni inviate invariate: pet.save (se nuovo animale) + appointment.create con extras[].
 */
final class BookingScreen {
    private BookingScreen() {}

    static final String ANY = "*";
    static final DateTimeFormatter CHIP = DateTimeFormatter.ofPattern("EEE d MMM", Locale.ITALY);

    static void show(MainActivity m, String staffId, LocalTime time) { show(m, staffId, time, null); }

    /** {@code customerId} (facoltativo): cliente già scelto, es. da "Prenota" nella scheda cliente. */
    static void show(MainActivity m, String staffId, LocalTime time, String customerId) {
        Engine engine = m.engine;
        List<JSONObject> staff = engine.editableStaff(), services = engine.activeServices();
        if (staff.isEmpty() || services.isEmpty()) { m.alert("Dati mancanti", "Servono almeno un collaboratore e un servizio attivi (configurali in dashboard)."); return; }
        boolean wide = tablet(m);
        Dialog d = m.sheet(wide ? 900 : 640);
        LinearLayout box = vbox(m);
        box.setPadding(dp(m, 16), dp(m, 14), dp(m, 16), dp(m, 8));
        box.addView(text(m, "Nuova prenotazione", 22, TEXT, true));
        TextView progress = text(m, "", 15, MUTED, true);
        progress.setTag("booking-progress");
        progress.setPadding(0, dp(m, 4), 0, 0);
        box.addView(progress);

        // ---- stato
        final LocalDate[] date = {m.day != null ? m.day : LocalDate.now(engine.zone())};
        final String[] who = {staffId != null && find(staff, staffId) != null ? staffId : ANY};
        final int[] at = {time == null ? -1 : time.getHour() * 60 + time.getMinute()};
        final String[] atStaff = {staffId};
        final JSONObject[] chosen = {null};
        List<JSONObject> picked = new ArrayList<>();
        Runnable[] refresh = {null};
        final Pets.Picker petPicker = Pets.enabled(engine) && !Pets.boarding(engine) ? Pets.picker(m) : null;

        // ================= 1 Cliente
        box.addView(step(m, 1, "Cliente"));
        EditText search = input(m, "Cerca cliente (nome o telefono)", InputType.TYPE_CLASS_TEXT);
        search.setTag("booking-search");
        box.addView(search, lp(-1, -2));
        LinearLayout results = vbox(m);
        box.addView(results);
        LinearLayout chosenRow = hbox(m);
        chosenRow.setTag("booking-chosen");
        chosenRow.setBackground(round(0xFFE8F5E9, dp(m, 10), 0, 0));
        chosenRow.setPadding(dp(m, 14), dp(m, 6), dp(m, 6), dp(m, 6));
        TextView chosenLabel = text(m, "", 18, OK, true);
        chosenRow.addView(chosenLabel, weight(1));
        Button change = secondary(m, "Cambia");
        change.setMinHeight(dp(m, 44)); change.setMinimumHeight(dp(m, 44));
        chosenRow.addView(change);
        chosenRow.setVisibility(View.GONE);
        box.addView(chosenRow, lpm(-1, -2, 0));
        LinearLayout alertBox = vbox(m);
        box.addView(alertBox);
        CheckBox isNew = new CheckBox(m);
        isNew.setText("Nuovo cliente"); isNew.setTag("booking-new-customer"); isNew.setTextSize(17); isNew.setMinHeight(dp(m, 52));
        box.addView(isNew);
        LinearLayout newBox = wide ? hbox(m) : vbox(m);
        EditText nName = input(m, "Nome e cognome", InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_WORDS);
        EditText nPhone = input(m, "Telefono", InputType.TYPE_CLASS_PHONE);
        nName.setTag("booking-new-name"); nPhone.setTag("booking-new-phone");
        if (wide) { newBox.addView(nName, weight(3)); newBox.addView(gap(m, 8)); newBox.addView(nPhone, weight(2)); }
        else { newBox.addView(nName, lpm(-1, -2, dp(m, 2))); newBox.addView(nPhone, lpm(-1, -2, dp(m, 2))); }
        newBox.setVisibility(View.GONE);
        box.addView(newBox, lp(-1, -2));
        if (petPicker != null) box.addView(petPicker.view);

        @SuppressWarnings("unchecked") final java.util.function.Consumer<JSONObject>[] choose = new java.util.function.Consumer[1];
        choose[0] = c -> {
            chosen[0] = c;
            chosenLabel.setText("✓ " + c.optString("name") + (Ui.str(c, "phone").isEmpty() ? "" : "  · " + c.optString("phone")));
            chosenRow.setVisibility(View.VISIBLE);
            search.setVisibility(View.GONE); isNew.setVisibility(View.GONE);
            results.removeAllViews();
            m.showCustomerAlert(alertBox, c);
            if (petPicker != null) Pets.setOwner(m, petPicker, c.optString("id"));
            if (refresh[0] != null) refresh[0].run();
        };
        Runnable showSuggestions = () -> {
            results.removeAllViews();
            if (chosen[0] != null || isNew.isChecked()) return;
            String q = search.getText().toString();
            List<JSONObject> list = q.trim().length() >= 2 ? m.searchCustomers(q, 6) : suggested(engine, 6);
            if (list.isEmpty() && q.trim().length() >= 2) {
                Button add = secondary(m, "+ Nuovo cliente «" + q.trim() + "»");
                add.setTag("booking-add-typed");
                add.setOnClickListener(v -> {
                    String typed = q.trim();
                    if (typed.replaceAll("[^0-9+ ]", "").length() == typed.length()) nPhone.setText(typed); else nName.setText(typed);
                    isNew.setChecked(true);
                });
                results.addView(add, lpm(-1, -2, dp(m, 2)));
                return;
            }
            if (q.trim().length() < 2 && !list.isEmpty()) {
                TextView h = text(m, "Oggi e recenti", 13, MUTED, true);
                h.setPadding(0, dp(m, 6), 0, 0);
                results.addView(h);
            }
            Grid g = new Grid(m, 220, 6, 3);
            for (JSONObject c : list) {
                Button r = button(m, c.optString("name") + (Ui.str(c, "phone").isEmpty() ? "" : "  " + c.optString("phone")), WHITE, TEXT);
                r.setAllCaps(false); r.setTextSize(16); r.setGravity(Gravity.CENTER_VERTICAL | Gravity.START);
                r.setSingleLine(true); r.setEllipsize(android.text.TextUtils.TruncateAt.END);
                r.setPadding(dp(m, 14), 0, dp(m, 8), 0);
                r.setMinHeight(dp(m, 52)); r.setMinimumHeight(dp(m, 52));
                r.setOnClickListener(v -> choose[0].accept(c));
                g.addView(r);
            }
            results.addView(g, lpm(-1, -2, 0));
        };
        change.setOnClickListener(v -> {
            chosen[0] = null; chosenRow.setVisibility(View.GONE); alertBox.removeAllViews();
            search.setVisibility(View.VISIBLE); isNew.setVisibility(View.VISIBLE); search.setText("");
            if (petPicker != null) Pets.setOwner(m, petPicker, null);
            showSuggestions.run();
            if (refresh[0] != null) refresh[0].run();
        });
        isNew.setOnCheckedChangeListener((b, c) -> {
            newBox.setVisibility(c ? View.VISIBLE : View.GONE);
            search.setVisibility(c ? View.GONE : View.VISIBLE);
            if (c) { chosen[0] = null; chosenRow.setVisibility(View.GONE); alertBox.removeAllViews(); if (petPicker != null) Pets.setOwner(m, petPicker, null); }
            showSuggestions.run();
            if (refresh[0] != null) refresh[0].run();
        });
        search.addTextChangedListener(MainActivity.watcher(q -> showSuggestions.run()));

        // ================= 2 Servizi
        box.addView(step(m, 2, "Servizi"));
        TextView totalLabel = text(m, "Nessun servizio scelto", 17, BRAND, true);
        totalLabel.setTag("services-total");
        Map<String, List<JSONObject>> byCategory = new LinkedHashMap<>();
        for (JSONObject sv : services) {
            String cat = sv.isNull("category") || sv.optString("category").isEmpty() ? "Altri servizi" : sv.optString("category");
            if (!byCategory.containsKey(cat)) byCategory.put(cat, new ArrayList<>());
            byCategory.get(cat).add(sv);
        }
        for (Map.Entry<String, List<JSONObject>> cat : byCategory.entrySet()) {
            if (byCategory.size() > 1 || !"Altri servizi".equals(cat.getKey())) {
                TextView h = text(m, cat.getKey().toUpperCase(Locale.ITALY), 13, MUTED, true);
                h.setPadding(0, dp(m, 8), 0, dp(m, 4));
                box.addView(h);
            }
            Grid g = new Grid(m, wide ? 190 : 150, 8, 4);
            for (JSONObject sv : cat.getValue()) {
                CheckBox tile = tile(m, sv.optString("name"), petPicker != null && Pets.hasSizes(engine, sv.optString("id")) ? Pets.range(engine, sv) : sv.optInt("durationMinutes") + " min · " + Money.fmt(sv.optString("price")));
                tile.setTag("svc-" + sv.optString("id"));
                tile.setOnCheckedChangeListener((b, on) -> {
                    paintTile(m, tile, on);
                    if (on) { if (!picked.contains(sv)) picked.add(sv); } else picked.remove(sv);
                    if (refresh[0] != null) refresh[0].run();
                });
                g.addView(tile);
            }
            box.addView(g, lp(-1, -2));
        }
        LinearLayout.LayoutParams tl = lp(-1, -2); tl.topMargin = dp(m, 8);
        box.addView(totalLabel, tl);

        // ================= 3 Quando e con chi
        box.addView(step(m, 3, "Quando e con chi"));
        Grid days = new Grid(m, 96, 8, 4);
        LocalDate today = LocalDate.now(engine.zone());
        Button dToday = choiceButton(m, "Oggi"), dTomorrow = choiceButton(m, "Domani"), dOther = choiceButton(m, "Altro giorno…");
        dToday.setTag("day-today"); dTomorrow.setTag("day-tomorrow"); dOther.setTag("day-other");
        days.addView(dToday); days.addView(dTomorrow); days.addView(dOther);
        box.addView(days, lp(-1, -2));
        TextView dayLabel = text(m, "", 16, TEXT, true);
        dayLabel.setPadding(0, dp(m, 6), 0, 0);
        box.addView(dayLabel);
        TextView staffHead = m.label("Con chi");
        box.addView(staffHead);
        Grid staffGrid = new Grid(m, wide ? 130 : 100, 8, 5);
        List<Button> staffButtons = new ArrayList<>();
        List<String> staffIds = new ArrayList<>();
        staffIds.add(ANY);
        for (JSONObject s : staff) staffIds.add(s.optString("id"));
        for (String id : staffIds) {
            Button b = choiceButton(m, ANY.equals(id) ? "Primo libero" : find(staff, id).optString("name"));
            b.setTag("staff-" + (ANY.equals(id) ? "any" : id));
            staffButtons.add(b);
            staffGrid.addView(b);
        }
        box.addView(staffGrid, lp(-1, -2));
        TextView slotHead = m.label("Orari liberi");
        box.addView(slotHead);
        Grid slotGrid = new Grid(m, wide ? 92 : 72, 6, 8);
        slotGrid.setTag("booking-slots");
        box.addView(slotGrid, lp(-1, -2));
        TextView noSlots = text(m, "", 15, MUTED, false);
        box.addView(noSlots);
        Button otherTime = secondary(m, "Altro orario (fuori turno / walk-in)…");
        otherTime.setTag("booking-other-time");
        box.addView(otherTime, lpm(-1, -2, dp(m, 2)));

        box.addView(m.label("Note"));
        EditText notes = input(m, "Note (facoltative)", InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_SENTENCES);
        box.addView(notes, lpm(-1, -2, dp(m, 2)));
        TextView err = text(m, "", 15, DANGER, true);
        box.addView(err);

        // ---- riepilogo + pulsanti fissi in fondo
        LinearLayout footer = vbox(m);
        footer.setBackgroundColor(WHITE);
        footer.setPadding(dp(m, 16), dp(m, 6), dp(m, 16), dp(m, 12));
        TextView summary = text(m, "", 15, TEXT, false);
        summary.setTag("booking-summary");
        summary.setMaxLines(3);
        footer.addView(summary);
        LinearLayout buttons = hbox(m);
        Button cancel = secondary(m, "Annulla"), save = big(m, "Salva appuntamento", BRAND);
        save.setTag("booking-save");
        if (!wide) { save.setSingleLine(true); save.setTextSize(17); save.setPadding(dp(m, 4), 0, dp(m, 4), 0); }
        cancel.setMinHeight(dp(m, 64)); cancel.setMinimumHeight(dp(m, 64));
        buttons.addView(cancel, weight(1)); buttons.addView(gap(m, 8)); buttons.addView(save, weight(2));
        LinearLayout.LayoutParams bl = lp(-1, -2); bl.topMargin = dp(m, 6);
        footer.addView(buttons, bl);

        // ---- calcoli
        java.util.function.IntSupplier totalMinutes = () -> {
            int minutes = 0; String size = petPicker == null ? null : petPicker.size();
            for (int i = 0; i < picked.size(); i++) {
                JSONObject orig = picked.get(i), sv = Pets.sized(engine, orig, size);
                if (i == 0 || orig.optBoolean("addsDuration", true)) minutes += sv.optInt("durationMinutes", 30);
            }
            return minutes;
        };
        Runnable renderSlots = () -> {
            slotGrid.removeAllViews();
            int minutes = Math.max(15, totalMinutes.getAsInt() == 0 ? 30 : totalMinutes.getAsInt());
            List<JSONObject> appts = engine.appointmentsOn(date[0]);
            List<JSONObject> wh = engine.items("workingHours"), ab = engine.items("absences");
            long now = date[0].equals(LocalDate.now(engine.zone())) ? System.currentTimeMillis() : 0;
            List<Slots.Free> free = new ArrayList<>();
            if (ANY.equals(who[0])) {
                List<String> able = new ArrayList<>();
                String main = picked.isEmpty() ? null : picked.get(0).optString("id");
                for (JSONObject s : staff) if (main == null || engine.staffDoes(s.optString("id"), main)) able.add(s.optString("id"));
                if (able.isEmpty()) for (JSONObject s : staff) able.add(s.optString("id"));
                free = Slots.firstFree(able, wh, ab, appts, date[0], engine.zone(), minutes, now);
            } else for (int mm : Slots.free(wh, ab, appts, who[0], date[0], engine.zone(), minutes, now)) free.add(new Slots.Free(who[0], mm));
            boolean chosenListed = false;
            for (Slots.Free f : free) {
                JSONObject s = find(staff, f.staffId);
                String label = Slots.hm(f.minute) + (ANY.equals(who[0]) && s != null ? "\n" + s.optString("name") : "");
                Button b = choiceButton(m, label);
                b.setTextSize(17);
                b.setTag("slot-" + Slots.hm(f.minute));
                boolean sel = f.minute == at[0] && (ANY.equals(who[0]) || who[0].equals(atStaff[0]));
                if (sel) { chosenListed = true; atStaff[0] = f.staffId; }
                choice(m, b, sel);
                b.setOnClickListener(v -> { at[0] = f.minute; atStaff[0] = f.staffId; err.setText(""); refresh[0].run(); });
                slotGrid.addView(b);
            }
            if (at[0] >= 0 && !chosenListed) {
                // orario scelto a mano (o da agenda) fuori dalla griglia: resta valido, mostrato come scelta a parte
                Button b = choiceButton(m, Slots.hm(at[0]) + " ✎");
                b.setTag("slot-" + Slots.hm(at[0]));
                choice(m, b, true);
                slotGrid.addView(b, 0);
                if (ANY.equals(who[0]) && atStaff[0] == null) atStaff[0] = staff.get(0).optString("id");
            }
            noSlots.setText(free.isEmpty() ? "Nessun orario libero in questo giorno per " + minutes + " min: scegli un altro giorno, un altro collaboratore o «Altro orario»." : "");
            noSlots.setVisibility(free.isEmpty() ? View.VISIBLE : View.GONE);
        };
        refresh[0] = () -> {
            int minutes = totalMinutes.getAsInt(); BigDecimal price = BigDecimal.ZERO; StringBuilder names = new StringBuilder();
            String size = petPicker == null ? null : petPicker.size();
            for (int i = 0; i < picked.size(); i++) {
                JSONObject orig = picked.get(i), sv = Pets.sized(engine, orig, size);
                price = price.add(Money.of(sv.optString("price")));
                names.append(i == 0 ? "" : " + ").append(orig.optString("name"));
            }
            totalLabel.setText(picked.isEmpty() ? "Nessun servizio scelto" : "Totale " + minutes + " min · " + Money.fmt(Money.str(price)) + (size == null ? "" : " · taglia " + Pets.sizeLabel(size).toLowerCase(Locale.ITALY)) + "\n" + names);
            choice(m, dToday, date[0].equals(today));
            choice(m, dTomorrow, date[0].equals(today.plusDays(1)));
            boolean other = !date[0].equals(today) && !date[0].equals(today.plusDays(1));
            choice(m, dOther, other);
            dOther.setText(other ? MainActivity.capital(date[0].format(CHIP)) : "Altro giorno…");
            dayLabel.setText(MainActivity.capital(date[0].format(MainActivity.DAY)));
            for (int i = 0; i < staffIds.size(); i++) choice(m, staffButtons.get(i), staffIds.get(i).equals(who[0]));
            renderSlots.run();
            boolean customer = chosen[0] != null || isNew.isChecked(), when = at[0] >= 0;
            progress.setText((customer ? "✓ " : "1 ") + "Cliente   ›   " + (picked.isEmpty() ? "2 " : "✓ ") + "Servizi   ›   " + (when ? "✓ " : "3 ") + "Quando");
            String cname = chosen[0] != null ? chosen[0].optString("name") : isNew.isChecked() ? (nName.getText().toString().trim().isEmpty() ? "Nuovo cliente" : nName.getText().toString().trim()) : "Cliente da scegliere";
            JSONObject st = atStaff[0] == null ? null : find(staff, atStaff[0]);
            summary.setText(cname + "  ·  " + (picked.isEmpty() ? "servizi da scegliere" : names + " (" + minutes + " min · " + Money.fmt(Money.str(price)) + ")")
                    + "\n" + (when ? MainActivity.capital(date[0].format(CHIP)) + " alle " + Slots.hm(at[0]) + (st == null ? "" : " con " + st.optString("name")) : "Orario da scegliere"));
        };
        if (petPicker != null) petPicker.onChange = () -> { try { refresh[0].run(); } catch (Exception ignored) {} };
        nName.addTextChangedListener(MainActivity.watcher(q -> refresh[0].run()));
        dToday.setOnClickListener(v -> { date[0] = today; at[0] = -1; refresh[0].run(); });
        dTomorrow.setOnClickListener(v -> { date[0] = today.plusDays(1); at[0] = -1; refresh[0].run(); });
        dOther.setOnClickListener(v -> m.pickDate(date[0], picked2 -> { date[0] = picked2; at[0] = -1; refresh[0].run(); }));
        for (int i = 0; i < staffIds.size(); i++) {
            final String id = staffIds.get(i);
            staffButtons.get(i).setOnClickListener(v -> { who[0] = id; if (!ANY.equals(id)) atStaff[0] = id; else atStaff[0] = null; at[0] = -1; refresh[0].run(); });
        }
        otherTime.setOnClickListener(v -> {
            int start = at[0] >= 0 ? at[0] : LocalTime.now(engine.zone()).getHour() * 60 + 60;
            m.track(new android.app.TimePickerDialog(m, (tp, h, mi) -> {
                at[0] = h * 60 + (mi / 5) * 5;
                atStaff[0] = ANY.equals(who[0]) ? staff.get(0).optString("id") : who[0];
                refresh[0].run();
            }, Math.min(23, start / 60), start % 60, true)).show();
        });
        showSuggestions.run();
        refresh[0].run();
        JSONObject preset = customerId == null ? null : engine.find("customers", customerId);
        if (preset != null) choose[0].accept(preset);

        cancel.setOnClickListener(v -> d.dismiss());
        save.setOnClickListener(v -> {
            try {
                if (picked.isEmpty()) { err.setText("Scegli almeno un servizio"); return; }
                if (at[0] < 0) { err.setText("Scegli l'orario"); return; }
                String sid = atStaff[0] != null ? atStaff[0] : ANY.equals(who[0]) ? staff.get(0).optString("id") : who[0];
                JSONObject st = find(staff, sid);
                JSONObject svc = picked.get(0);
                Instant start = date[0].atTime(at[0] / 60, at[0] % 60).atZone(engine.zone()).toInstant();
                String petSize = petPicker == null ? null : petPicker.size();
                if (petPicker != null && Pets.requirePet(engine) && petPicker.selectedPetId() == null && !petPicker.isNew()) { err.setText("Scegli l'animale"); return; }
                int minutes = Pets.sized(engine, svc, petSize).optInt("durationMinutes", svc.optInt("durationMinutes", 30));
                JSONArray extras = new JSONArray();
                for (JSONObject x : picked.subList(1, picked.size())) {
                    if (!engine.staffDoes(st.getString("id"), x.getString("id"))) { err.setText(x.optString("name") + " non è abilitato per " + st.optString("name")); return; }
                    int xm = x.optBoolean("addsDuration", true) ? x.optInt("durationMinutes", 0) : 0;
                    minutes += xm;
                    extras.put(new JSONObject().put("extraId", Crypto.uuid()).put("serviceId", x.getString("id")).put("durationMinutes", xm).put("price", Money.str(Money.of(x.optString("price")))));
                }
                Instant end = start.plusSeconds(minutes * 60L);
                JSONObject data = new JSONObject().put("appointmentId", Crypto.uuid()).put("staffId", st.getString("id")).put("serviceId", svc.getString("id")).put("startsAt", start.toString());
                if (extras.length() > 0) data.put("extras", extras);
                JSONObject newPet = null;
                if (isNew.isChecked()) {
                    if (nName.getText().toString().trim().length() < 2 || nPhone.getText().toString().trim().isEmpty()) { err.setText("Nome e telefono obbligatori per il nuovo cliente"); return; }
                    JSONObject c = new JSONObject().put("name", nName.getText().toString().trim()).put("phone", nPhone.getText().toString().trim());
                    if (petPicker != null && petPicker.isNew()) {
                        // Nuovo proprietario + nuovo animale: il proprietario nasce con l'animale (pet.save), poi l'appuntamento lo usa per id.
                        newPet = Pets.newPetData(m, petPicker, null, c.put("id", Crypto.uuid()));
                        data.put("customerId", c.getString("id"));
                    } else data.put("customer", c);
                } else if (chosen[0] != null) {
                    data.put("customerId", chosen[0].getString("id"));
                    if (petPicker != null) newPet = Pets.newPetData(m, petPicker, chosen[0].getString("id"), null);
                } else { err.setText("Scegli un cliente o inserisci un nuovo cliente"); return; }
                if (newPet != null) data.put("petId", newPet.getString("petId"));
                else if (petPicker != null && petPicker.selectedPetId() != null) data.put("petId", petPicker.selectedPetId());
                if (petPicker != null && Pets.requirePet(engine) && !data.has("petId")) { err.setText("Scegli l'animale"); return; }
                final JSONObject petToSave = newPet;
                if (!notes.getText().toString().trim().isEmpty()) data.put("notes", notes.getText().toString().trim());
                Overlap.Slot clash = Overlap.find(MainActivity.slotsOf(engine.appointmentsOn(date[0])), st.getString("id"), start.toEpochMilli(), end.toEpochMilli(), null);
                Runnable commit = () -> { if (petToSave != null) engine.enqueue("pet.save", petToSave); engine.enqueue("appointment.create", data); d.dismiss(); m.toast("Appuntamento salvato"); };
                if (clash != null) {
                    JSONObject other = engine.find("appointments", clash.id);
                    m.confirm("Sovrapposizione", st.optString("name") + " ha già un appuntamento in quell'orario" + (other == null ? "" : " (" + other.optString("customerName") + ")") + ". Salvare comunque?", "Salva comunque", commit);
                } else commit.run();
            } catch (Exception e) { err.setText(e.getMessage()); }
        });

        ScrollView sv = new ScrollView(m);
        sv.addView(box);
        LinearLayout frame = vbox(m);
        frame.setBackground(round(WHITE, dp(m, 12), dp(m, 1), LINE));
        frame.addView(sv, new LinearLayout.LayoutParams(-1, -2, 1f));
        View line = new View(m); line.setBackgroundColor(LINE);
        frame.addView(line, lp(-1, dp(m, 1)));
        frame.addView(footer, lp(-1, -2));
        d.setContentView(frame);
        d.show();
    }

    /** Clienti con appuntamento oggi (prima i più vicini all'ora attuale), poi quelli degli appuntamenti più recenti. */
    static List<JSONObject> suggested(Engine e, int limit) {
        List<JSONObject> appts = e.items("appointments");
        long now = System.currentTimeMillis();
        LocalDate today = LocalDate.now(e.zone());
        appts.sort((a, b) -> {
            boolean ta = isOn(e, a, today), tb = isOn(e, b, today);
            if (ta != tb) return ta ? -1 : 1;
            return Long.compare(Math.abs(millis(a) - now), Math.abs(millis(b) - now));
        });
        List<JSONObject> out = new ArrayList<>();
        java.util.Set<String> seen = new java.util.HashSet<>();
        for (JSONObject a : appts) {
            String id = a.optString("customerId");
            if (id.isEmpty() || !seen.add(id)) continue;
            JSONObject c = e.find("customers", id);
            if (c != null) out.add(c);
            if (out.size() >= limit) break;
        }
        return out;
    }

    static boolean isOn(Engine e, JSONObject a, LocalDate day) { try { return Instant.parse(a.getString("startsAt")).atZone(e.zone()).toLocalDate().equals(day); } catch (Exception x) { return false; } }
    static long millis(JSONObject a) { try { return Instant.parse(a.getString("startsAt")).toEpochMilli(); } catch (Exception x) { return 0; } }

    static JSONObject find(List<JSONObject> list, String id) { for (JSONObject o : list) if (o.optString("id").equals(id)) return o; return null; }

    static Button choiceButton(MainActivity m, String label) {
        Button b = button(m, label, WHITE, TEXT);
        b.setAllCaps(false); b.setTextSize(16);
        b.setPadding(dp(m, 6), dp(m, 4), dp(m, 6), dp(m, 4));
        b.setMinHeight(dp(m, 52)); b.setMinimumHeight(dp(m, 52));
        choice(m, b, false);
        return b;
    }

    /** Tessera servizio: CheckBox senza quadratino, pieno col colore del marchio quando scelto (la spunta è nel testo). */
    static CheckBox tile(MainActivity m, String name, String detail) {
        CheckBox t = new CheckBox(m);
        t.setButtonDrawable(null);
        t.setGravity(Gravity.CENTER_VERTICAL | Gravity.START);
        t.setPadding(dp(m, 14), dp(m, 10), dp(m, 10), dp(m, 10));
        t.setMinHeight(dp(m, 72));
        t.setTag(R_NAME, name);
        t.setTag(R_DETAIL, detail);
        paintTile(m, t, false);
        return t;
    }

    static final int R_NAME = 0x7f0b0101, R_DETAIL = 0x7f0b0102;

    static void paintTile(MainActivity m, CheckBox t, boolean on) {
        String name = String.valueOf(t.getTag(R_NAME)), detail = String.valueOf(t.getTag(R_DETAIL));
        android.text.SpannableStringBuilder s = new android.text.SpannableStringBuilder();
        s.append(on ? "✓ " + name : name);
        s.setSpan(new android.text.style.StyleSpan(android.graphics.Typeface.BOLD), 0, s.length(), 0);
        s.setSpan(new android.text.style.AbsoluteSizeSpan(17, true), 0, s.length(), 0);
        int from = s.length();
        s.append("\n").append(detail);
        s.setSpan(new android.text.style.AbsoluteSizeSpan(14, true), from, s.length(), 0);
        t.setText(s);
        t.setTextColor(on ? WHITE : TEXT);
        t.setBackground(round(on ? BRAND : WHITE, dp(m, 12), dp(m, on ? 0 : 1), LINE));
    }
}
