package it.alphaprenota.postazione;

import android.widget.Button;
import android.widget.CheckBox;
import android.widget.LinearLayout;
import android.widget.RadioButton;
import android.widget.RadioGroup;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

import static it.alphaprenota.postazione.Ui.*;

/** Tipo di attività e moduli attivi (solo amministratori): come "Funzioni attive" di /app/settings, operazione "business.modules". */
final class ModulesScreen {
    private ModulesScreen() {}

    static final String[] TYPES = {"BEAUTY", "PET_CARE", "CONSULTING", "GENERAL"};
    static final String[] TYPE_LABELS = {"Bellezza", "Cura animali", "Consulenze", "Generico"};
    static final String[] MODULES = {"STAFF", "PAYMENTS", "FIDELITY", "STATISTICS", "INVENTORY"};
    static final String[] MODULE_LABELS = {"Staff e turni", "Pagamenti sospesi", "Fidelity e promozioni", "Statistiche", "Magazzino e vendita articoli"};
    static final String[] MODULE_INFO = {
            "Collaboratori, turni, assenze e agenda per collaboratore.",
            "Incassi parziali e saldi da riscuotere.",
            "Punti, premi e promozioni ai clienti.",
            "Report e andamento dell'attività.",
            "Articoli, giacenze, scarico e vendita durante l'appuntamento."};

    static void show(MainActivity m) {
        LinearLayout box = m.scrollPage();
        m.refreshTab = () -> { box.removeAllViews(); fill(m, box); };
        m.refreshTab.run();
    }

    static boolean has(JSONArray a, String v) {
        if (a != null) for (int i = 0; i < a.length(); i++) if (v.equals(a.optString(i))) return true;
        return false;
    }

    static void fill(MainActivity m, LinearLayout box) {
        box.addView(text(m, "Moduli", 20, TEXT, true), lpm(-1, -2, dp(m, 4)));
        box.addView(text(m, "Funzioni attive per l'attività, sulla dashboard online, nelle app e nella pagina pubblica.", 14, MUTED, false));
        JSONObject mo = m.engine.modules();
        if (mo == null) {
            RemindersScreen.TextView0.empty(m, box, "Il server collegato non gestisce ancora i moduli dalla postazione: aggiorna il server o usa la dashboard online.");
            return;
        }
        LinearLayout c = vbox(m);
        card(m, c);
        c.addView(text(m, "Tipo di attività", 17, TEXT, true));
        RadioGroup type = new RadioGroup(m);
        List<RadioButton> radios = new ArrayList<>();
        for (int i = 0; i < TYPES.length; i++) {
            RadioButton r = new RadioButton(m);
            r.setText(TYPE_LABELS[i]); r.setTextSize(16); r.setMinHeight(dp(m, 44)); r.setId(android.view.View.generateViewId());
            r.setTag("type:" + TYPES[i]);
            type.addView(r); radios.add(r);
            if (TYPES[i].equals(mo.optString("businessType", "BEAUTY"))) type.check(r.getId());
        }
        c.addView(type);
        c.addView(text(m, "Il tipo cambia le parole usate (es. \"Trattamenti\", \"Consulenze\"), non i moduli.", 13, MUTED, false));
        c.addView(text(m, "Funzioni attive", 17, TEXT, true), lpm(-1, -2, 0));
        ((LinearLayout.LayoutParams) c.getChildAt(c.getChildCount() - 1).getLayoutParams()).topMargin = dp(m, 14);
        JSONArray on = mo.optJSONArray("enabled");
        List<CheckBox> boxes = new ArrayList<>();
        for (int i = 0; i < MODULES.length; i++) {
            CheckBox cb = RemindersScreen.check(m, MODULE_LABELS[i], has(on, MODULES[i]));
            cb.setTag("module:" + MODULES[i]);
            boxes.add(cb);
            c.addView(cb);
            RemindersScreen.TextView0.note(m, c, MODULE_INFO[i]);
        }
        Button save = primary(m, "Salva moduli");
        save.setTag("modules-save");
        save.setOnClickListener(v -> {
            try {
                JSONArray mods = new JSONArray();
                for (int i = 0; i < MODULES.length; i++) if (boxes.get(i).isChecked()) mods.put(MODULES[i]);
                String t = "BEAUTY";
                for (int i = 0; i < radios.size(); i++) if (radios.get(i).isChecked()) t = TYPES[i];
                m.enqueue("business.modules", new JSONObject().put("modules", mods).put("businessType", t), "Moduli salvati");
            } catch (Exception ex) { m.toast(ex.getMessage()); }
        });
        c.addView(save, lpm(-1, -2, dp(m, 8)));
        box.addView(c, lpm(-1, -2, dp(m, 4)));
        RemindersScreen.TextView0.empty(m, box, "WhatsApp Business (collegamento e modelli) si configura dalla dashboard online.");
    }
}
