package it.alphaprenota.postazione;

import android.widget.Button;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.Spinner;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

import static it.alphaprenota.postazione.Ui.*;

/** Staff: assenze (con avviso conflitti), e per gli amministratori anagrafica, servizi abilitati, orari. */
final class StaffScreen {
    private StaffScreen() {}

    static void show(MainActivity m) {
        Engine e = m.engine;
        LinearLayout box = m.scrollPage();
        m.refreshTab = () -> {
            if (box.findFocus() instanceof EditText) return;
            box.removeAllViews();
            LinearLayout head = hbox(m);
            TextView title = text(m, "Staff", 20, TEXT, true);
            head.addView(title, weight(1));
            if (e.isAdmin()) {
                Button add = primary(m, "+ Collaboratore");
                add.setOnClickListener(v -> editStaff(m, null));
                head.addView(add);
            }
            box.addView(head, lpm(-1, -2, dp(m, 4)));
            Instant now = Instant.now();
            List<JSONObject> staffList = m.agendaStaff();
            String own = e.linkedStaffId();
            for (JSONObject s : staffList) {
                LinearLayout c = vbox(m);
                card(m, c);
                if (s.optString("id").equals(own)) c.addView(text(m, "Le mie assenze e i miei orari", 13, BRAND, true));
                c.addView(text(m, s.optString("name") + (s.optString("title").isEmpty() || s.isNull("title") ? "" : " · " + s.optString("title")), 18, TEXT, true));
                c.addView(text(m, hoursSummary(e, s.optString("id")), 14, MUTED, false));
                List<JSONObject> abs = new ArrayList<>();
                for (JSONObject a : e.items("absences")) {
                    try { if (s.optString("id").equals(a.optString("staffId")) && Instant.parse(a.getString("endsAt")).isAfter(now)) abs.add(a); } catch (Exception ignored) {}
                }
                abs.sort((x, y) -> x.optString("startsAt").compareTo(y.optString("startsAt")));
                for (JSONObject a : abs) c.addView(text(m, "Assenza: " + m.fmtDayTime(a.optString("startsAt")) + " → " + m.fmtDayTime(a.optString("endsAt"))
                        + (a.optString("reason").isEmpty() || a.isNull("reason") ? "" : " · " + a.optString("reason")) + (a.optBoolean("local") ? " (da sincronizzare)" : ""), 14, 0xFFE65100, false));
                LinearLayout bs = hbox(m);
                if (e.canEditFor(s.optString("id"))) bs.addView(ApptSheet.btn(m, "+ Assenza", () -> addAbsence(m, s)), weight(1));
                if (e.isAdmin()) {
                    bs.addView(gap(m, 6)); bs.addView(ApptSheet.btn(m, "Modifica", () -> editStaff(m, s)), weight(1));
                    bs.addView(gap(m, 6)); bs.addView(ApptSheet.btn(m, "Servizi", () -> services(m, s)), weight(1));
                    bs.addView(gap(m, 6)); bs.addView(ApptSheet.btn(m, "Orari", () -> hours(m, s)), weight(1));
                }
                c.addView(bs, lpm(-1, -2, dp(m, 2)));
                box.addView(c, lpm(-1, -2, dp(m, 3)));
            }
            if (e.activeStaff().isEmpty()) box.addView(text(m, "Nessun collaboratore attivo.", 16, MUTED, false));
            if (e.isAdmin()) box.addView(text(m, "Gli inviti via email allo staff si inviano dalla dashboard online.", 13, MUTED, false));
        };
        m.refreshTab.run();
    }

    static String hoursSummary(Engine e, String staffId) {
        StringBuilder sb = new StringBuilder();
        for (int wd : new int[]{1, 2, 3, 4, 5, 6, 0}) {
            List<JSONObject> sh = shifts(e, staffId, wd);
            if (sh.isEmpty()) continue;
            if (sb.length() > 0) sb.append(" · ");
            sb.append(Labels.WEEKDAYS[wd], 0, 3).append(" ");
            for (int i = 0; i < sh.size(); i++) { if (i > 0) sb.append(", "); sb.append(hm(sh.get(i).optInt("startMinutes"))).append("–").append(hm(sh.get(i).optInt("endMinutes"))); }
        }
        return sb.length() == 0 ? "Nessun orario di lavoro" : sb.toString();
    }

    static List<JSONObject> shifts(Engine e, String staffId, int weekday) {
        List<JSONObject> out = new ArrayList<>();
        for (JSONObject w : e.items("workingHours")) if (staffId.equals(w.optString("staffId")) && w.optInt("weekday") == weekday) out.add(w);
        out.sort((a, b) -> a.optInt("startMinutes") - b.optInt("startMinutes"));
        return out;
    }

    static String hm(int minutes) { return String.format(Locale.ROOT, "%02d:%02d", minutes / 60, minutes % 60); }

    // ------------------------------------------------------------------ assenze
    static void addAbsence(MainActivity m, JSONObject staff) {
        Engine e = m.engine;
        MainActivity.Sheet sh = m.newSheet("Assenza · " + staff.optString("name"));
        LinearLayout box = sh.box;
        final LocalDate[] from = {LocalDate.now(e.zone())}, to = {LocalDate.now(e.zone())};
        Button fromBtn = secondary(m, "Dal " + from[0]), toBtn = secondary(m, "Al " + to[0]);
        fromBtn.setOnClickListener(v -> m.pickDate(from[0], d -> { from[0] = d; fromBtn.setText("Dal " + d); if (to[0].isBefore(d)) { to[0] = d; toBtn.setText("Al " + d); } }));
        toBtn.setOnClickListener(v -> m.pickDate(to[0], d -> { to[0] = d; toBtn.setText("Al " + d); }));
        CheckBox allDay = new CheckBox(m); allDay.setText("Giornata intera"); allDay.setChecked(true); allDay.setTextSize(16);
        List<String> slots = ApptSheet.quarterSlots();
        Spinner fromT = m.spinner(slots), toT = m.spinner(slots);
        fromT.setSelection(slots.indexOf("09:00")); toT.setSelection(slots.indexOf("13:00"));
        LinearLayout times = hbox(m);
        times.addView(fromT, new LinearLayout.LayoutParams(0, dp(m, 52), 1)); times.addView(gap(m, 8)); times.addView(toT, new LinearLayout.LayoutParams(0, dp(m, 52), 1));
        times.setVisibility(android.view.View.GONE);
        allDay.setOnCheckedChangeListener((b, c) -> times.setVisibility(c ? android.view.View.GONE : android.view.View.VISIBLE));
        box.addView(fromBtn, lpm(-1, -2, dp(m, 2))); box.addView(toBtn, lpm(-1, -2, dp(m, 2)));
        box.addView(allDay); box.addView(times, lp(-1, -2));
        EditText reason = m.field(box, "Motivo (facoltativo)", "", MainActivity.T_TEXT);
        TextView err = text(m, "", 15, DANGER, false);
        box.addView(err);
        Button save = primary(m, "Registra assenza");
        save.setOnClickListener(v -> {
            try {
                Instant s, en;
                if (allDay.isChecked()) { s = from[0].atStartOfDay(e.zone()).toInstant(); en = to[0].plusDays(1).atStartOfDay(e.zone()).toInstant(); }
                else { s = from[0].atTime(LocalTime.parse(slots.get(fromT.getSelectedItemPosition()))).atZone(e.zone()).toInstant(); en = to[0].atTime(LocalTime.parse(slots.get(toT.getSelectedItemPosition()))).atZone(e.zone()).toInstant(); }
                if (!en.isAfter(s)) { err.setText("La fine deve essere dopo l'inizio"); return; }
                JSONObject data = new JSONObject().put("absenceId", Crypto.uuid()).put("staffId", staff.getString("id")).put("startsAt", s.toString()).put("endsAt", en.toString()).put("force", false);
                if (!reason.getText().toString().trim().isEmpty()) data.put("reason", reason.getText().toString().trim());
                save.setEnabled(false); err.setText("Verifica appuntamenti sul server…");
                sendAbsence(m, data, () -> sh.dialog.dismiss(), msg -> { save.setEnabled(true); err.setText(msg); });
            } catch (Exception ex) { err.setText(ex.getMessage()); }
        });
        box.addView(save, lpm(-1, -2, dp(m, 4)));
        m.closeButton(sh);
        sh.dialog.show();
    }

    /**
     * Assenza online: con conflitti il server rifiuta e restituisce result.conflicts; dopo conferma
     * si reinvia con force:true come NUOVA operazione (nuovo id). Offline: accodata con force:false.
     */
    static void sendAbsence(MainActivity m, JSONObject data, Runnable done, java.util.function.Consumer<String> fail) {
        Engine e = m.engine;
        e.submit("staff.absence.add", data, (r, err) -> {
            if (err != null) {
                if (err instanceof Api.HttpError) { fail.accept(err.getMessage()); return; }
                m.confirm("Offline", "Server non raggiungibile: non è possibile verificare gli appuntamenti sovrapposti. Accodare l'assenza? Se ci sono appuntamenti verrà rifiutata e te lo segnaleremo.", "Accoda", () -> {
                    if (m.enqueue("staff.absence.add", data, "Assenza accodata")) done.run();
                });
                fail.accept("");
                return;
            }
            if (r.optBoolean("ok")) { m.toast("Assenza registrata"); done.run(); if (m.refreshTab != null) m.refreshTab.run(); return; }
            JSONObject res = r.optJSONObject("result");
            JSONArray conflicts = res == null ? null : res.optJSONArray("conflicts");
            if (conflicts == null || conflicts.length() == 0) { fail.accept(r.optString("error")); return; }
            StringBuilder sb = new StringBuilder("Appuntamenti sovrapposti:\n");
            for (int i = 0; i < conflicts.length(); i++) {
                JSONObject c = conflicts.optJSONObject(i);
                sb.append("• ").append(m.fmtDayTime(c.optString("startsAt"))).append(" ").append(c.optString("customerName")).append(" · ").append(c.optString("serviceName")).append("\n");
            }
            sb.append("\nRegistrando comunque l'assenza i clienti con email verranno avvisati. Gli appuntamenti NON vengono spostati: gestiscili dall'agenda.");
            fail.accept("");
            m.confirm("Conflitti con l'agenda", sb.toString(), "Registra comunque", () -> {
                try {
                    JSONObject forced = new JSONObject(data.toString()).put("force", true);
                    e.submit("staff.absence.add", forced, (r2, err2) -> {
                        if (err2 != null) { fail.accept(MainActivity.friendly(err2)); return; }
                        if (r2.optBoolean("ok")) { m.toast("Assenza registrata, clienti avvisati"); done.run(); if (m.refreshTab != null) m.refreshTab.run(); }
                        else fail.accept(r2.optString("error"));
                    });
                } catch (Exception ex) { fail.accept(ex.getMessage()); }
            });
        });
    }

    // ------------------------------------------------------------------ admin
    static void editStaff(MainActivity m, JSONObject s) {
        MainActivity.Sheet sh = m.newSheet(s == null ? "Nuovo collaboratore" : "Modifica collaboratore");
        EditText name = m.field(sh.box, "Nome", s == null ? "" : s.optString("name"), MainActivity.T_TEXT | android.text.InputType.TYPE_TEXT_FLAG_CAP_WORDS);
        EditText title = m.field(sh.box, "Ruolo (es. Stilista)", s == null || s.isNull("title") ? "" : s.optString("title"), MainActivity.T_TEXT);
        Button save = primary(m, "Salva");
        save.setOnClickListener(v -> {
            try {
                String n = name.getText().toString().trim();
                if (n.isEmpty()) { m.toast("Nome obbligatorio"); return; }
                JSONObject d = new JSONObject().put("staffId", s == null ? Crypto.uuid() : s.getString("id")).put("name", n);
                if (!title.getText().toString().trim().isEmpty()) d.put("title", title.getText().toString().trim());
                if (m.enqueue(s == null ? "staff.create" : "staff.update", d, "Collaboratore salvato")) { sh.dialog.dismiss(); if (m.refreshTab != null) m.refreshTab.run(); }
            } catch (Exception ex) { m.toast(ex.getMessage()); }
        });
        sh.box.addView(save, lpm(-1, -2, dp(m, 4)));
        if (s != null) {
            Button del = button(m, "Elimina collaboratore", WHITE, DANGER);
            del.setOnClickListener(v -> m.confirm("Elimina collaboratore", "Eliminare " + s.optString("name") + "? Con storico appuntamenti verrà solo disattivato. Turni, assenze e abilitazioni vengono rimossi.", "Elimina", () -> {
                if (m.enqueue("staff.delete", CustomerScreens.json("staffId", s.optString("id")), "Collaboratore eliminato")) { sh.dialog.dismiss(); if (m.refreshTab != null) m.refreshTab.run(); }
            }));
            sh.box.addView(del, lpm(-1, -2, dp(m, 4)));
        }
        m.closeButton(sh);
        sh.dialog.show();
    }

    static void services(MainActivity m, JSONObject s) {
        Engine e = m.engine;
        MainActivity.Sheet sh = m.newSheet("Servizi di " + s.optString("name"));
        // "Assegna categoria" della dashboard: abilita tutti i servizi attivi della categoria
        List<JSONObject> cats = new ArrayList<>();
        for (JSONObject c : e.items("serviceCategories")) if (c.optBoolean("active", true)) cats.add(c);
        if (!cats.isEmpty()) {
            LinearLayout cr = hbox(m);
            android.widget.Spinner csp = m.spinner(MainActivity.names(cats));
            cr.addView(csp, new LinearLayout.LayoutParams(0, dp(m, 52), 1));
            Button all = secondary(m, "Abilita categoria");
            all.setOnClickListener(v -> {
                String cid = cats.get(csp.getSelectedItemPosition()).optString("id");
                int n = 0;
                try {
                    for (JSONObject svc : e.activeServices()) if (cid.equals(svc.optString("categoryId")) && !e.staffDoes(s.optString("id"), svc.optString("id"))) {
                        e.enqueue("staff.service.assign", new JSONObject().put("staffId", s.getString("id")).put("serviceId", svc.getString("id"))); n++;
                    }
                } catch (Exception ex) { m.toast(ex.getMessage()); return; }
                m.toast(n == 0 ? "Servizi della categoria già abilitati" : "Abilitati " + n + " servizi");
                sh.dialog.dismiss(); services(m, s);
            });
            cr.addView(gap(m, 6)); cr.addView(all);
            sh.box.addView(cr, lpm(-1, -2, dp(m, 2)));
        }
        for (JSONObject svc : e.activeServices()) {
            CheckBox cb = new CheckBox(m);
            cb.setText(svc.optString("name") + (svc.optString("category").isEmpty() ? "" : " · " + svc.optString("category")));
            cb.setTextSize(16);
            cb.setChecked(e.staffDoes(s.optString("id"), svc.optString("id")));
            cb.setOnCheckedChangeListener((b, on) -> {
                try { m.enqueue(on ? "staff.service.assign" : "staff.service.remove", new JSONObject().put("staffId", s.getString("id")).put("serviceId", svc.getString("id")), null); }
                catch (Exception ex) { m.toast(ex.getMessage()); }
            });
            sh.box.addView(cb);
        }
        m.closeButton(sh);
        sh.dialog.show();
    }

    static void hours(MainActivity m, JSONObject s) {
        Engine e = m.engine;
        MainActivity.Sheet sh = m.newSheet("Orari di " + s.optString("name"));
        sh.box.addView(text(m, "Fino a 2 turni al giorno (es. 09:00–13:00 e 14:00–19:00). Vuoto = giorno libero.", 13, MUTED, false));
        List<EditText[]> fields = new ArrayList<>();
        for (int wd : new int[]{1, 2, 3, 4, 5, 6, 0}) {
            List<JSONObject> cur = shifts(e, s.optString("id"), wd);
            LinearLayout r = hbox(m);
            r.addView(text(m, Labels.WEEKDAYS[wd], 15, TEXT, true), lp(dp(m, 96), -2));
            EditText[] f = new EditText[4];
            for (int i = 0; i < 4; i++) {
                f[i] = input(m, i % 2 == 0 ? "inizio" : "fine", android.text.InputType.TYPE_CLASS_DATETIME | android.text.InputType.TYPE_DATETIME_VARIATION_TIME);
                f[i].setTextSize(15);
                int k = i / 2;
                if (k < cur.size()) f[i].setText(hm(i % 2 == 0 ? cur.get(k).optInt("startMinutes") : cur.get(k).optInt("endMinutes")));
                LinearLayout.LayoutParams p = weight(1); p.setMargins(dp(m, 2), dp(m, 2), dp(m, 2), dp(m, 2));
                r.addView(f[i], p);
            }
            f[0].setTag(wd);
            fields.add(f);
            sh.box.addView(r, lp(-1, -2));
        }
        TextView err = text(m, "", 15, DANGER, false);
        sh.box.addView(err);
        Button save = primary(m, "Salva orari");
        save.setOnClickListener(v -> {
            try {
                List<JSONObject> ops = new ArrayList<>();
                for (EditText[] f : fields) {
                    int wd = (Integer) f[0].getTag();
                    JSONArray shifts = new JSONArray();
                    for (int k = 0; k < 2; k++) {
                        String a = f[2 * k].getText().toString().trim(), b = f[2 * k + 1].getText().toString().trim();
                        if (a.isEmpty() && b.isEmpty()) continue;
                        String na = normTime(a), nb = normTime(b);
                        if (na == null || nb == null || LocalApply.minutes(na) >= LocalApply.minutes(nb)) { err.setText(Labels.WEEKDAYS[wd] + ": orario non valido"); return; }
                        shifts.put(new JSONObject().put("start", na).put("end", nb));
                    }
                    if (shifts.length() == 2 && LocalApply.minutes(shifts.getJSONObject(1).getString("start")) < LocalApply.minutes(shifts.getJSONObject(0).getString("end"))) {
                        err.setText(Labels.WEEKDAYS[wd] + ": i turni non possono sovrapporsi"); return;
                    }
                    // invia solo i giorni cambiati
                    if (!sameShifts(shifts(e, s.optString("id"), wd), shifts))
                        ops.add(new JSONObject().put("staffId", s.getString("id")).put("weekday", wd).put("shifts", shifts));
                }
                for (JSONObject d : ops) m.enqueue("hours.set", d, null);
                m.toast(ops.isEmpty() ? "Nessuna modifica" : "Orari salvati");
                sh.dialog.dismiss();
                if (m.refreshTab != null) m.refreshTab.run();
            } catch (Exception ex) { err.setText(ex.getMessage()); }
        });
        sh.box.addView(save, lpm(-1, -2, dp(m, 4)));
        m.closeButton(sh);
        sh.dialog.show();
    }

    static boolean sameShifts(List<JSONObject> cur, JSONArray next) {
        if (cur.size() != next.length()) return false;
        for (int i = 0; i < cur.size(); i++) {
            JSONObject n = next.optJSONObject(i);
            if (cur.get(i).optInt("startMinutes") != LocalApply.minutes(n.optString("start")) || cur.get(i).optInt("endMinutes") != LocalApply.minutes(n.optString("end"))) return false;
        }
        return true;
    }

    /** "9" → "09:00", "9.30"/"930"/"09:30" → "09:30"; null se non valido. */
    static String normTime(String s) {
        String t = s.trim().replace('.', ':');
        try {
            int h, mi;
            if (t.contains(":")) { String[] p = t.split(":"); h = Integer.parseInt(p[0]); mi = Integer.parseInt(p[1]); }
            else if (t.length() <= 2) { h = Integer.parseInt(t); mi = 0; }
            else { h = Integer.parseInt(t.substring(0, t.length() - 2)); mi = Integer.parseInt(t.substring(t.length() - 2)); }
            if (h < 0 || h > 24 || mi < 0 || mi > 59 || (h == 24 && mi > 0)) return null;
            return String.format(Locale.ROOT, "%02d:%02d", h, mi);
        } catch (Exception e) { return null; }
    }
}
