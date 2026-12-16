package it.alphaprenota.postazione;

import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.Spinner;
import android.widget.TextView;

import org.json.JSONObject;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

import static it.alphaprenota.postazione.Ui.*;

/** Magazzino: articoli con giacenza/minimo, movimenti, nuovi articoli e categorie. */
final class InventoryScreen {
    private InventoryScreen() {}

    static boolean low(JSONObject p) { return p.optInt("stock") <= p.optInt("minimumStock") && p.optInt("minimumStock") > 0 || p.optInt("stock") <= 0; }

    static void show(MainActivity m) {
        Engine e = m.engine;
        LinearLayout box = m.scrollPage();
        if (!e.inventory().optBoolean("enabled")) {
            box.addView(text(m, "Il modulo magazzino non è attivo. Attivalo dalla dashboard online (Configurazione › Moduli).", 16, MUTED, false));
            return;
        }
        EditText search = input(m, "Cerca articolo (nome o SKU)", android.text.InputType.TYPE_CLASS_TEXT);
        LinearLayout list = vbox(m);
        LinearLayout head = hbox(m);
        head.addView(text(m, "Magazzino", 20, TEXT, true), weight(1));
        Button cat = secondary(m, "+ Categoria"), add = primary(m, "+ Articolo");
        cat.setOnClickListener(v -> newCategory(m));
        add.setOnClickListener(v -> newProduct(m));
        head.addView(cat); head.addView(gap(m, 6)); head.addView(add);
        box.addView(head, lpm(-1, -2, dp(m, 4)));
        box.addView(search, lp(-1, -2));
        box.addView(list);
        m.refreshTab = () -> {
            list.removeAllViews();
            String q = search.getText().toString().trim().toLowerCase(Locale.ITALY);
            List<JSONObject> products = e.inventoryItems("products");
            products.sort((a, b) -> Boolean.compare(!low(a), !low(b)) != 0 ? Boolean.compare(!low(a), !low(b)) : a.optString("name").compareToIgnoreCase(b.optString("name")));
            int lowCount = 0;
            for (JSONObject p : products) if (low(p)) lowCount++;
            if (lowCount > 0) list.addView(text(m, lowCount + " articoli sotto scorta minima", 15, 0xFFE65100, true));
            for (JSONObject p : products) {
                if (!q.isEmpty() && !p.optString("name").toLowerCase(Locale.ITALY).contains(q) && !p.optString("sku").toLowerCase(Locale.ITALY).contains(q)) continue;
                LinearLayout r = hbox(m);
                card(m, r);
                if (low(p)) r.setBackground(round(0xFFFFF3E0, dp(m, 12), dp(m, 2), 0xFFE65100));
                LinearLayout info = vbox(m);
                JSONObject c = null;
                for (JSONObject x : e.inventoryItems("categories")) if (x.optString("id").equals(p.optString("categoryId"))) c = x;
                info.addView(text(m, p.optString("name"), 17, TEXT, true));
                info.addView(text(m, (c == null ? "" : c.optString("name") + " · ") + (p.optString("sku").isEmpty() || p.isNull("sku") ? "" : "SKU " + p.optString("sku") + " · ") + Money.fmt(p.optString("salePrice")), 14, MUTED, false));
                r.addView(info, weight(1));
                TextView st = text(m, p.optInt("stock") + " / min " + p.optInt("minimumStock"), 17, low(p) ? 0xFFE65100 : TEXT, true);
                st.setPadding(dp(m, 8), 0, dp(m, 8), 0);
                r.addView(st);
                Button mv = secondary(m, "Movimento");
                mv.setOnClickListener(v -> move(m, p));
                r.addView(mv);
                list.addView(r, lpm(-1, -2, dp(m, 3)));
            }
            if (products.isEmpty()) list.addView(text(m, "Nessun articolo.", 16, MUTED, false));
        };
        search.addTextChangedListener(MainActivity.watcher(x -> m.refreshTab.run()));
        m.refreshTab.run();
    }

    static void move(MainActivity m, JSONObject p) {
        MainActivity.Sheet sh = m.newSheet("Movimento · " + p.optString("name"));
        sh.box.addView(text(m, "Giacenza attuale: " + p.optInt("stock"), 16, BRAND, true));
        String[] reasons = {"CARICO", "SCARICO", "VENDITA", "RETTIFICA"};
        List<String> labels = new ArrayList<>();
        for (String r : reasons) labels.add(Labels.stockReason(r));
        Spinner sp = m.spinner(labels);
        sh.box.addView(m.label("Causale")); sh.box.addView(sp, lp(-1, dp(m, 52)));
        EditText qty = m.field(sh.box, "Quantità (per rettifica: giacenza contata)", "", MainActivity.T_INT);
        EditText note = m.field(sh.box, "Nota (facoltativa)", "", MainActivity.T_TEXT);
        Button save = primary(m, "Registra");
        save.setOnClickListener(v -> {
            try {
                String reason = reasons[sp.getSelectedItemPosition()];
                int q = Integer.parseInt(qty.getText().toString().trim());
                if ("RETTIFICA".equals(reason) ? q < 0 : q <= 0) { m.toast("Quantità non valida"); return; }
                if (!"RETTIFICA".equals(reason) && !"CARICO".equals(reason) && q > p.optInt("stock")) { m.toast("Giacenza insufficiente"); return; }
                JSONObject d = new JSONObject().put("productId", p.getString("id")).put("reason", reason).put("quantity", q);
                if (!note.getText().toString().trim().isEmpty()) d.put("note", note.getText().toString().trim());
                if (m.enqueue("stock.move", d, "Movimento registrato")) { sh.dialog.dismiss(); m.refreshTab.run(); }
            } catch (Exception ex) { m.toast("Quantità non valida"); }
        });
        sh.box.addView(save, lpm(-1, -2, dp(m, 4)));
        m.closeButton(sh);
        sh.dialog.show();
    }

    static void newCategory(MainActivity m) {
        MainActivity.Sheet sh = m.newSheet("Nuova categoria articoli");
        EditText name = m.field(sh.box, "Nome", "", MainActivity.T_TEXT);
        Button save = primary(m, "Crea");
        save.setOnClickListener(v -> {
            String n = name.getText().toString().trim();
            if (n.isEmpty()) { m.toast("Nome obbligatorio"); return; }
            try { if (m.enqueue("product.category.create", new JSONObject().put("categoryId", Crypto.uuid()).put("name", n), "Categoria creata")) { sh.dialog.dismiss(); m.refreshTab.run(); } }
            catch (Exception ex) { m.toast(ex.getMessage()); }
        });
        sh.box.addView(save, lpm(-1, -2, dp(m, 4)));
        m.closeButton(sh);
        sh.dialog.show();
    }

    static void newProduct(MainActivity m) {
        List<JSONObject> cats = m.engine.inventoryItems("categories");
        if (cats.isEmpty()) { m.alert("Magazzino", "Crea prima una categoria articoli."); return; }
        MainActivity.Sheet sh = m.newSheet("Nuovo articolo");
        Spinner catSp = m.spinner(MainActivity.names(cats));
        sh.box.addView(m.label("Categoria")); sh.box.addView(catSp, lp(-1, dp(m, 52)));
        EditText name = m.field(sh.box, "Nome", "", MainActivity.T_TEXT);
        EditText sku = m.field(sh.box, "SKU / codice (facoltativo, univoco)", "", android.text.InputType.TYPE_CLASS_TEXT);
        EditText price = m.field(sh.box, "Prezzo di vendita (€)", "", MainActivity.T_MONEY);
        EditText stock = m.field(sh.box, "Giacenza iniziale", "0", MainActivity.T_INT);
        EditText min = m.field(sh.box, "Scorta minima", "0", MainActivity.T_INT);
        Button save = primary(m, "Crea articolo");
        save.setOnClickListener(v -> {
            try {
                String n = name.getText().toString().trim();
                BigDecimal p = MainActivity.parseMoney(price.getText().toString());
                int s = Integer.parseInt(stock.getText().toString().trim()), mi = Integer.parseInt(min.getText().toString().trim());
                if (n.isEmpty() || p == null || p.signum() < 0 || s < 0 || mi < 0) { m.toast("Controlla nome, prezzo e quantità"); return; }
                JSONObject d = new JSONObject().put("productId", Crypto.uuid()).put("categoryId", cats.get(catSp.getSelectedItemPosition()).getString("id"))
                        .put("name", n).put("price", Money.str(p)).put("stock", s).put("minimum", mi);
                if (!sku.getText().toString().trim().isEmpty()) d.put("sku", sku.getText().toString().trim());
                if (m.enqueue("product.create", d, "Articolo creato")) { sh.dialog.dismiss(); m.refreshTab.run(); }
            } catch (Exception ex) { m.toast("Valori non validi"); }
        });
        sh.box.addView(save, lpm(-1, -2, dp(m, 4)));
        m.closeButton(sh);
        sh.dialog.show();
    }
}
