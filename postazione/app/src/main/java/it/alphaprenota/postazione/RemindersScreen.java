package it.alphaprenota.postazione;

import android.widget.Button;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.RadioButton;
import android.widget.RadioGroup;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

import static it.alphaprenota.postazione.Ui.*;

/**
 * Promemoria clienti (solo amministratori): come /app/settings/promemoria della dashboard.
 * Impostazioni da sync (reminders.settings/available), salvataggio con l'operazione "reminders.settings".
 */
final class RemindersScreen {
    private RemindersScreen() {}

    static final String[] CHANNELS = {"EMAIL", "PUSH", "WHATSAPP"};
    static final String[] INFO = {
            "Inviata ai clienti che hanno un indirizzo email.",
            "Arriva ai clienti che hanno installato l'app del salone e attivato le notifiche.",
            "Usa il numero WhatsApp Business collegato (messaggio approvato \"promemoria_prenotazione\")."};
    static final String[] MISSING = {
            "Email non configurata sul server.",
            "Notifiche push non configurate sul server.",
            "Collega WhatsApp Business dalla dashboard online (Account e funzioni)."};

    static JSONObject defaults() {
        try {
            return new JSONObject().put("enabled", false).put("mode", "HOURS_BEFORE").put("hoursBefore", 24).put("dayBeforeTime", "18:00")
                    .put("shortEnabled", false).put("shortHoursBefore", 2)
                    .put("channels", new JSONObject().put("EMAIL", true).put("PUSH", true).put("WHATSAPP", false).put("SMS", false));
        } catch (Exception e) { return new JSONObject(); }
    }

    static void show(MainActivity m) {
        Engine e = m.engine;
        LinearLayout box = m.scrollPage();
        m.refreshTab = () -> {
            if (box.findFocus() instanceof EditText) return;
            box.removeAllViews();
            fill(m, e, box);
        };
        m.refreshTab.run();
    }

    static void fill(MainActivity m, Engine e, LinearLayout box) {
        box.addView(text(m, "Promemoria clienti", 20, TEXT, true), lpm(-1, -2, dp(m, 4)));
        box.addView(text(m, "Ricorda automaticamente l'appuntamento ai clienti, con i link per confermare, spostare o annullare.", 14, MUTED, false));
        JSONObject snap = e.snapshot();
        JSONObject r = snap == null ? null : snap.optJSONObject("reminders");
        if (r == null) {
            TextView0.empty(m, box, "Il server collegato non gestisce ancora i promemoria: aggiorna il server o usa la dashboard online.");
            return;
        }
        JSONObject s = r.optJSONObject("settings");
        if (s == null) s = defaults();
        JSONObject avail = r.optJSONObject("available");
        if (avail == null) avail = new JSONObject();

        LinearLayout c = vbox(m);
        card(m, c);
        CheckBox enabled = check(m, "Invia promemoria automatici", s.optBoolean("enabled"));
        enabled.setTag("rem-enabled");
        c.addView(enabled);

        c.addView(m.label("Quando"));
        RadioGroup mode = new RadioGroup(m);
        RadioButton hours = new RadioButton(m); hours.setText("Ore prima dell'appuntamento"); hours.setTextSize(16); hours.setId(android.view.View.generateViewId()); hours.setMinHeight(dp(m, 44));
        RadioButton day = new RadioButton(m); day.setText("Il giorno prima a un orario fisso"); day.setTextSize(16); day.setId(android.view.View.generateViewId()); day.setMinHeight(dp(m, 44));
        mode.addView(hours); mode.addView(day);
        boolean dayMode = "DAY_BEFORE_AT".equals(s.optString("mode"));
        mode.check(dayMode ? day.getId() : hours.getId());
        c.addView(mode);
        Grid g = new Grid(m, 220, 6, 2);
        LinearLayout c1 = vbox(m), c2 = vbox(m);
        EditText hoursBefore = m.field(c1, "Ore prima (3-72)", String.valueOf(s.optInt("hoursBefore", 24)), MainActivity.T_INT);
        EditText dayTime = m.field(c2, "Orario il giorno prima (HH:MM)", s.optString("dayBeforeTime", "18:00"), android.text.InputType.TYPE_CLASS_DATETIME | android.text.InputType.TYPE_DATETIME_VARIATION_TIME);
        g.addView(c1); g.addView(c2);
        c.addView(g, lp(-1, -2));
        CheckBox shortOn = check(m, "Secondo promemoria poco prima dell'appuntamento", s.optBoolean("shortEnabled"));
        c.addView(shortOn);
        EditText shortHours = m.field(c, "Ore prima del secondo promemoria (1-6)", String.valueOf(s.optInt("shortHoursBefore", 2)), MainActivity.T_INT);
        Runnable sync = () -> {
            boolean dm = mode.getCheckedRadioButtonId() == day.getId();
            hoursBefore.setEnabled(!dm); c1.setAlpha(dm ? 0.45f : 1f);
            dayTime.setEnabled(dm); c2.setAlpha(dm ? 1f : 0.45f);
            shortHours.setEnabled(shortOn.isChecked()); shortHours.setAlpha(shortOn.isChecked() ? 1f : 0.45f);
        };
        mode.setOnCheckedChangeListener((gr, idx) -> sync.run());
        shortOn.setOnCheckedChangeListener((v, on) -> sync.run());
        sync.run();
        c.addView(text(m, "Orari nel fuso dell'attività (" + e.zone().getId() + "). Nessun promemoria per appuntamenti prenotati dopo l'orario del promemoria, annullati, già passati o a clienti che li hanno disattivati.", 13, MUTED, false));

        c.addView(m.label("Canali"));
        JSONObject ch = s.optJSONObject("channels");
        List<CheckBox> boxes = new ArrayList<>();
        for (int i = 0; i < CHANNELS.length; i++) {
            boolean ok = avail.optBoolean(CHANNELS[i]);
            CheckBox cb = check(m, Labels.channel(CHANNELS[i]) + (ok ? "" : " (non disponibile)"), ch != null && ch.optBoolean(CHANNELS[i]) && ok);
            cb.setEnabled(ok);
            cb.setTag("rem-ch:" + CHANNELS[i]);
            boxes.add(cb);
            c.addView(cb);
            TextView0.note(m, c, ok ? INFO[i] : MISSING[i]);
        }
        final JSONObject chFinal = ch;
        final JSONObject availFinal = avail;
        Button save = primary(m, "Salva promemoria");
        save.setTag("rem-save");
        save.setOnClickListener(v -> {
            int h = parse(hoursBefore.getText().toString(), -1), sh = parse(shortHours.getText().toString(), -1);
            String t = dayTime.getText().toString().trim();
            boolean dm = mode.getCheckedRadioButtonId() == day.getId();
            if (!dm && (h < 3 || h > 72)) { hoursBefore.setError("Da 3 a 72 ore"); return; }
            if (dm && !t.matches("([01]\\d|2[0-3]):[0-5]\\d")) { dayTime.setError("Formato HH:MM, es. 18:00"); return; }
            if (shortOn.isChecked() && (sh < 1 || sh > 6)) { shortHours.setError("Da 1 a 6 ore"); return; }
            try {
                JSONObject chans = new JSONObject();
                for (int i = 0; i < CHANNELS.length; i++) {
                    // canale non disponibile: si conserva la scelta salvata (come la dashboard)
                    boolean keep = !availFinal.optBoolean(CHANNELS[i]) && chFinal != null && chFinal.optBoolean(CHANNELS[i]);
                    chans.put(CHANNELS[i], boxes.get(i).isChecked() || keep);
                }
                JSONObject data = new JSONObject().put("enabled", enabled.isChecked()).put("mode", dm ? "DAY_BEFORE_AT" : "HOURS_BEFORE")
                        .put("hoursBefore", h < 3 || h > 72 ? 24 : h).put("dayBeforeTime", t.matches("([01]\\d|2[0-3]):[0-5]\\d") ? t : "18:00")
                        .put("shortEnabled", shortOn.isChecked()).put("shortHoursBefore", sh < 1 || sh > 6 ? 2 : sh).put("channels", chans);
                box.clearFocus();
                m.enqueue("reminders.settings", data, enabled.isChecked() ? "Promemoria attivati" : "Impostazioni salvate (promemoria spenti)");
            } catch (Exception ex) { m.toast(ex.getMessage()); }
        });
        c.addView(save, lpm(-1, -2, dp(m, 8)));
        box.addView(c, lpm(-1, -2, dp(m, 4)));

        m.sectionTitle(box, "Ultimi promemoria");
        List<String[]> rows = new ArrayList<>();
        for (JSONObject a : e.items("appointments")) {
            JSONArray l = a.optJSONArray("reminders");
            if (l == null) continue;
            for (int i = 0; i < l.length(); i++) {
                JSONObject x = l.optJSONObject(i);
                rows.add(new String[]{x.optString("at"), a.optString("customerName") + " · " + Labels.channel(x.optString("channel")) + ("SHORT".equals(x.optString("kind")) ? " (breve)" : ""),
                        "Appuntamento " + m.fmtDayTime(a.optString("startsAt")) + " · " + Labels.reminderStatus(x.optString("status")) + (x.isNull("at") ? "" : " " + m.fmtDayTime(x.optString("at")))
                                + (x.isNull("detail") || x.optString("detail").isEmpty() ? "" : " · " + x.optString("detail")), a.optString("id")});
            }
        }
        rows.sort((x, y) -> y[0].compareTo(x[0]));
        if (rows.isEmpty()) TextView0.empty(m, box, "Nessun promemoria per gli appuntamenti in agenda.");
        for (int i = 0; i < Math.min(20, rows.size()); i++) {
            String[] x = rows.get(i);
            android.widget.TextView t = text(m, x[1] + "\n" + x[2], 15, TEXT, false);
            t.setPadding(0, dp(m, 8), 0, dp(m, 8));
            t.setMinHeight(dp(m, 48));
            t.setOnClickListener(v -> m.appointmentSheet(x[3]));
            box.addView(t);
        }
    }

    static int parse(String s, int def) { try { return Integer.parseInt(s.trim()); } catch (Exception e) { return def; } }

    static CheckBox check(MainActivity m, String label, boolean on) {
        CheckBox cb = new CheckBox(m);
        cb.setText(label);
        cb.setTextSize(16);
        cb.setChecked(on);
        cb.setMinHeight(dp(m, 48));
        return cb;
    }

    /** Piccoli testi ricorrenti. */
    static final class TextView0 {
        static void empty(MainActivity m, LinearLayout box, String s) {
            android.widget.TextView t = text(m, s, 15, MUTED, false);
            t.setPadding(0, dp(m, 12), 0, dp(m, 12));
            box.addView(t);
        }
        static void note(MainActivity m, LinearLayout box, String s) {
            android.widget.TextView t = text(m, s, 13, MUTED, false);
            t.setPadding(dp(m, 32), 0, 0, dp(m, 6));
            box.addView(t);
        }
    }
}
