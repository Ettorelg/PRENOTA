package it.alphaprenota.postazione;

import android.view.View;
import android.widget.Button;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.Spinner;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;

import static it.alphaprenota.postazione.Ui.*;

/** Servizi e categorie (solo amministratori). */
final class ServicesScreen {
    private ServicesScreen() {}

    static void show(MainActivity m) {
        Engine e = m.engine;
        LinearLayout box = m.scrollPage();
        m.refreshTab = () -> {
            if (box.findFocus() instanceof EditText) return;
            box.removeAllViews();
            LinearLayout head = hbox(m);
            head.addView(text(m, m.engine.label("services", "Servizi"), 20, TEXT, true), weight(1));
            Button cat = secondary(m, "+ Categoria");
            cat.setOnClickListener(v -> newCategory(m));
            Button add = primary(m, "+ Servizio");
            add.setOnClickListener(v -> edit(m, null));
            head.addView(cat); head.addView(gap(m, 6)); head.addView(add);
            box.addView(head, lpm(-1, -2, dp(m, 4)));
            List<JSONObject> cats = e.items("serviceCategories");
            cats.sort((a, b) -> a.optInt("sortOrder") - b.optInt("sortOrder"));
            List<JSONObject> services = e.activeServices();
            List<String> shown = new ArrayList<>();
            for (JSONObject c : cats) {
                m.sectionTitle(box, c.optString("name"));
                int n = 0;
                for (JSONObject s : services) if (c.optString("id").equals(s.optString("categoryId"))) { box.addView(serviceRow(m, s), lpm(-1, -2, dp(m, 3))); shown.add(s.optString("id")); n++; }
                if (n == 0) box.addView(text(m, "Nessun servizio.", 14, MUTED, false));
            }
            boolean header = false;
            for (JSONObject s : services) if (!shown.contains(s.optString("id"))) {
                if (!header) { m.sectionTitle(box, "Senza categoria"); header = true; }
                box.addView(serviceRow(m, s), lpm(-1, -2, dp(m, 3)));
            }
        };
        m.refreshTab.run();
    }

    static View serviceRow(MainActivity m, JSONObject s) {
        LinearLayout r = hbox(m);
        card(m, r);
        LinearLayout info = vbox(m);
        info.addView(text(m, s.optString("name"), 17, TEXT, true));
        String extra = s.optInt("durationMinutes") + " min · " + Money.fmt(s.optString("price"))
                + (s.optBoolean("repeatPriceEnabled") && !s.isNull("repeatPrice") ? " · ripetizione " + Money.fmt(s.optString("repeatPrice")) : "")
                + (s.optInt("capacity", 1) > 1 ? " · " + s.optInt("capacity") + " posti" : "")
                + (s.optBoolean("onlineBookable", true) ? " · online" : " · solo in salone")
                + (s.optBoolean("waitlistEnabled") ? " · lista d'attesa" : "");
        info.addView(text(m, extra, 14, MUTED, false));
        r.addView(info, weight(1));
        r.setOnClickListener(v -> edit(m, s));
        return r;
    }

    static void newCategory(MainActivity m) {
        MainActivity.Sheet sh = m.newSheet("Nuova categoria servizi");
        EditText name = m.field(sh.box, "Nome", "", MainActivity.T_TEXT);
        Button save = primary(m, "Crea");
        save.setOnClickListener(v -> {
            String n = name.getText().toString().trim();
            if (n.isEmpty()) { m.toast("Nome obbligatorio"); return; }
            try { if (m.enqueue("category.create", new JSONObject().put("categoryId", Crypto.uuid()).put("name", n), "Categoria creata")) { sh.dialog.dismiss(); m.refreshTab.run(); } }
            catch (Exception ex) { m.toast(ex.getMessage()); }
        });
        sh.box.addView(save, lpm(-1, -2, dp(m, 4)));
        m.closeButton(sh);
        sh.dialog.show();
    }

    static void edit(MainActivity m, JSONObject s) {
        Engine e = m.engine;
        List<JSONObject> cats = e.items("serviceCategories");
        if (cats.isEmpty()) { m.alert("Servizi", "Crea prima una categoria."); return; }
        MainActivity.Sheet sh = m.newSheet(s == null ? "Nuovo servizio" : "Modifica servizio");
        LinearLayout box = sh.box;
        Spinner catSp = m.spinner(MainActivity.names(cats));
        for (int i = 0; i < cats.size(); i++) if (s != null && cats.get(i).optString("id").equals(s.optString("categoryId"))) catSp.setSelection(i);
        box.addView(m.label("Categoria")); box.addView(catSp, lp(-1, dp(m, 52)));
        EditText name = m.field(box, "Nome", s == null ? "" : s.optString("name"), MainActivity.T_TEXT);
        EditText desc = m.field(box, "Descrizione", s == null || s.isNull("description") ? "" : s.optString("description"), MainActivity.T_TEXT);
        EditText dur = m.field(box, "Durata (minuti, 5-480)", s == null ? "30" : String.valueOf(s.optInt("durationMinutes")), MainActivity.T_INT);
        EditText price = m.field(box, "Prezzo (€)", s == null ? "" : MainActivity.moneyInput(s.optString("price")), MainActivity.T_MONEY);
        CheckBox repEn = check(m, box, "Prezzo/durata ripetizione per clienti già serviti", s != null && s.optBoolean("repeatPriceEnabled"));
        EditText repPrice = m.field(box, "Prezzo ripetizione (€)", s == null || s.isNull("repeatPrice") ? "" : MainActivity.moneyInput(s.optString("repeatPrice")), MainActivity.T_MONEY);
        EditText repDur = m.field(box, "Durata ripetizione (minuti, facoltativa)", s == null || s.isNull("repeatDurationMinutes") ? "" : String.valueOf(s.optInt("repeatDurationMinutes")), MainActivity.T_INT);
        CheckBox online = check(m, box, "Prenotabile online", s == null || s.optBoolean("onlineBookable", true));
        EditText cap = m.field(box, "Capienza (1 = appuntamento singolo)", s == null ? "1" : String.valueOf(s.optInt("capacity", 1)), MainActivity.T_INT);
        CheckBox wl = check(m, box, "Lista d'attesa", s != null && s.optBoolean("waitlistEnabled"));
        EditText wlMin = m.field(box, "Minuti per confermare l'offerta lista d'attesa", s == null ? "120" : String.valueOf(s.optInt("waitlistConfirmationMinutes", 120)), MainActivity.T_INT);
        CheckBox adds = check(m, box, "Come aggiuntivo allunga la durata", s == null || s.optBoolean("addsDuration", true));
        String[] modes = {"ALL", "NONE", "SELECTED"};
        List<String> ml = new ArrayList<>(); ml.add("Tutti i servizi aggiuntivi"); ml.add("Nessun aggiuntivo"); ml.add("Solo selezionati");
        Spinner modeSp = m.spinner(ml);
        String curMode = s == null ? "ALL" : s.optString("additionalServiceMode", "ALL");
        for (int i = 0; i < modes.length; i++) if (modes[i].equals(curMode)) modeSp.setSelection(i);
        box.addView(m.label("Servizi aggiuntivi compatibili")); box.addView(modeSp, lp(-1, dp(m, 52)));
        LinearLayout compat = vbox(m);
        List<CheckBox> compatBoxes = new ArrayList<>();
        List<String> compatIds = new ArrayList<>();
        JSONArray cur = s == null ? null : s.optJSONArray("compatibleServiceIds");
        for (JSONObject o : e.activeServices()) {
            if (s != null && o.optString("id").equals(s.optString("id"))) continue;
            boolean on = false;
            if (cur != null) for (int i = 0; i < cur.length(); i++) if (o.optString("id").equals(cur.optString(i))) on = true;
            CheckBox cb = check(m, compat, o.optString("name"), on);
            compatBoxes.add(cb); compatIds.add(o.optString("id"));
        }
        box.addView(compat);
        compat.setVisibility("SELECTED".equals(curMode) ? View.VISIBLE : View.GONE);
        modeSp.setOnItemSelectedListener(new android.widget.AdapterView.OnItemSelectedListener() {
            public void onItemSelected(android.widget.AdapterView<?> p, View v, int pos, long l) { compat.setVisibility(pos == 2 ? View.VISIBLE : View.GONE); }
            public void onNothingSelected(android.widget.AdapterView<?> p) {}
        });
        TextView err = text(m, "", 15, DANGER, false);
        box.addView(err);
        Button save = primary(m, "Salva servizio");
        save.setOnClickListener(v -> {
            try {
                String n = name.getText().toString().trim();
                int d = Integer.parseInt(dur.getText().toString().trim()), c = Integer.parseInt(cap.getText().toString().trim()), w = Integer.parseInt(wlMin.getText().toString().trim());
                BigDecimal p = MainActivity.parseMoney(price.getText().toString());
                if (n.isEmpty() || d < 5 || d > 480 || p == null || p.signum() < 0 || c < 1 || w < 1) { err.setText("Controlla nome, durata (5-480), prezzo e capienza"); return; }
                JSONObject data = new JSONObject().put("serviceId", s == null ? Crypto.uuid() : s.getString("id"))
                        .put("categoryId", cats.get(catSp.getSelectedItemPosition()).getString("id")).put("name", n)
                        .put("durationMinutes", d).put("price", Money.str(p)).put("repeatPriceEnabled", repEn.isChecked())
                        .put("onlineBookable", online.isChecked()).put("capacity", c).put("waitlistEnabled", wl.isChecked())
                        .put("waitlistConfirmationMinutes", w).put("addsDuration", adds.isChecked())
                        .put("additionalServiceMode", modes[modeSp.getSelectedItemPosition()]);
                if (!desc.getText().toString().trim().isEmpty()) data.put("description", desc.getText().toString().trim());
                String rp = repPrice.getText().toString().trim(), rd = repDur.getText().toString().trim();
                if (!rp.isEmpty()) { BigDecimal x = MainActivity.parseMoney(rp); if (x == null || x.signum() < 0) { err.setText("Prezzo ripetizione non valido"); return; } data.put("repeatPrice", Money.str(x)); }
                if (!rd.isEmpty()) { int x = Integer.parseInt(rd); if (x < 5 || x > 480) { err.setText("Durata ripetizione 5-480"); return; } data.put("repeatDurationMinutes", x); }
                if (repEn.isChecked() && rp.isEmpty()) { err.setText("Indica il prezzo ripetizione"); return; }
                if (s != null) {
                    JSONArray ids = new JSONArray();
                    for (int i = 0; i < compatBoxes.size(); i++) if (compatBoxes.get(i).isChecked()) ids.put(compatIds.get(i));
                    data.put("compatibleServiceIds", ids);
                }
                if (m.enqueue(s == null ? "service.create" : "service.update", data, "Servizio salvato")) { sh.dialog.dismiss(); m.refreshTab.run(); }
            } catch (NumberFormatException ex) { err.setText("Valori numerici non validi"); }
            catch (Exception ex) { err.setText(ex.getMessage()); }
        });
        box.addView(save, lpm(-1, -2, dp(m, 4)));
        if (s == null) box.addView(text(m, "I servizi compatibili \"selezionati\" si impostano modificando il servizio dopo la creazione.", 13, MUTED, false));
        if (s != null && Pets.enabled(m.engine)) {
            Button sizes = secondary(m, "Prezzi e durate per taglia");
            sizes.setTag("service-sizes");
            sizes.setOnClickListener(v -> Pets.sizesEditor(m, s));
            box.addView(sizes, lpm(-1, -2, dp(m, 4)));
        }
        if (s != null) {
            Button del = button(m, "Disattiva servizio", WHITE, DANGER);
            del.setOnClickListener(v -> m.confirm("Disattiva servizio", "Disattivare " + s.optString("name") + "? Non sarà più prenotabile e verrà tolto ai collaboratori.", "Disattiva", () -> {
                if (m.enqueue("service.delete", CustomerScreens.json("serviceId", s.optString("id")), "Servizio disattivato")) { sh.dialog.dismiss(); m.refreshTab.run(); }
            }));
            box.addView(del, lpm(-1, -2, dp(m, 4)));
        }
        m.closeButton(sh);
        sh.dialog.show();
    }

    static CheckBox check(MainActivity m, LinearLayout parent, String label, boolean on) {
        CheckBox c = new CheckBox(m); c.setText(label); c.setTextSize(16); c.setChecked(on);
        parent.addView(c);
        return c;
    }
}
