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
        Button links = secondary(m, "Collegamenti"), cat = secondary(m, "+ Categoria"), add = primary(m, "+ Articolo");
        links.setOnClickListener(v -> links(m));
        cat.setOnClickListener(v -> newCategory(m));
        add.setOnClickListener(v -> newProduct(m));
        head.addView(links); head.addView(gap(m, 6)); head.addView(cat); head.addView(gap(m, 6)); head.addView(add);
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
                String used = usedBy(e, p.optString("id"));
                if (!used.isEmpty()) info.addView(text(m, "Usato in: " + used, 13, BRAND, false));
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
            List<JSONObject> moves = e.inventoryItems("movements");
            if (!moves.isEmpty()) {
                m.sectionTitle(list, "Ultimi movimenti");
                for (JSONObject mv : moves) {
                    JSONObject p = find(products, mv.optString("productId"));
                    int qn = mv.optInt("quantity");
                    list.addView(text(m, m.fmtDayTime(mv.optString("createdAt")) + " · " + (p == null ? "Articolo" : p.optString("name")) + " · " + (qn > 0 ? "+" : "") + qn
                            + " · " + Labels.stockReason(mv.optString("reason")) + (mv.optString("note").isEmpty() || mv.isNull("note") ? "" : " · " + mv.optString("note")), 14, MUTED, false));
                }
            }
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

    static JSONObject find(List<JSONObject> l, String id) { for (JSONObject o : l) if (id.equals(o.optString("id"))) return o; return null; }

    static String usedBy(Engine e, String productId) {
        StringBuilder sb = new StringBuilder();
        for (JSONObject l : e.inventoryItems("productServices")) {
            if (!productId.equals(l.optString("productId"))) continue;
            JSONObject s = e.find("services", l.optString("serviceId"));
            if (sb.length() > 0) sb.append(", ");
            sb.append(s == null ? "servizio" : s.optString("name")).append(" ×").append(l.optInt("quantity", 1));
        }
        return sb.toString();
    }

    /** Collegamenti articolo↔servizio (quantità usata) e categoria articoli↔servizio/categoria servizi (come la dashboard). */
    static void links(MainActivity m) {
        Engine e = m.engine;
        List<JSONObject> products = e.inventoryItems("products"), cats = e.inventoryItems("categories"), services = e.activeServices();
        List<JSONObject> svcCats = e.items("serviceCategories");
        MainActivity.Sheet sh = m.newSheet("Collegamenti magazzino");
        LinearLayout box = sh.box;
        box.addView(text(m, "Indica quali articoli o categorie di articoli si usano nei servizi: in agenda vengono proposti per primi.", 14, MUTED, false));

        m.sectionTitle(box, "Articolo → servizio");
        if (products.isEmpty() || services.isEmpty()) box.addView(text(m, "Servono almeno un articolo e un servizio.", 14, MUTED, false));
        else {
            Spinner ps = m.spinner(MainActivity.names(products)), ss = m.spinner(MainActivity.names(services));
            box.addView(m.label("Articolo")); box.addView(ps, lp(-1, dp(m, 52)));
            box.addView(m.label("Servizio")); box.addView(ss, lp(-1, dp(m, 52)));
            EditText qty = m.field(box, "Quantità usata per servizio", "1", MainActivity.T_INT);
            Button link = primary(m, "Collega articolo");
            link.setOnClickListener(v -> {
                try {
                    int q = Integer.parseInt(qty.getText().toString().trim());
                    if (q < 1) { m.toast("Quantità non valida"); return; }
                    if (m.enqueue("inventory.link.product", new JSONObject().put("productId", products.get(ps.getSelectedItemPosition()).getString("id"))
                            .put("serviceId", services.get(ss.getSelectedItemPosition()).getString("id")).put("quantity", q), "Articolo collegato")) { sh.dialog.dismiss(); links(m); m.refreshTab.run(); }
                } catch (Exception ex) { m.toast("Quantità non valida"); }
            });
            box.addView(link, lpm(-1, -2, dp(m, 4)));
        }
        for (JSONObject l : e.inventoryItems("productServices")) {
            JSONObject p = find(products, l.optString("productId")), s = e.find("services", l.optString("serviceId"));
            box.addView(text(m, "• " + (p == null ? "Articolo" : p.optString("name")) + " → " + (s == null ? "servizio" : s.optString("name")) + " ×" + l.optInt("quantity", 1), 14, TEXT, false));
        }

        m.sectionTitle(box, "Categoria articoli → servizio o categoria servizi");
        List<String> targets = new ArrayList<>();
        List<String[]> targetIds = new ArrayList<>();
        for (JSONObject s : services) { targets.add("Servizio: " + s.optString("name")); targetIds.add(new String[]{"serviceId", s.optString("id")}); }
        for (JSONObject c : svcCats) { if (!c.optBoolean("active", true)) continue; targets.add("Categoria servizi: " + c.optString("name")); targetIds.add(new String[]{"serviceCategoryId", c.optString("id")}); }
        if (cats.isEmpty() || targets.isEmpty()) box.addView(text(m, "Servono almeno una categoria articoli e un servizio.", 14, MUTED, false));
        else {
            Spinner cs = m.spinner(MainActivity.names(cats)), ts = m.spinner(targets);
            box.addView(m.label("Categoria articoli")); box.addView(cs, lp(-1, dp(m, 52)));
            box.addView(m.label("Collega a")); box.addView(ts, lp(-1, dp(m, 52)));
            Button link = primary(m, "Collega categoria");
            link.setOnClickListener(v -> {
                try {
                    String[] t = targetIds.get(ts.getSelectedItemPosition());
                    if (m.enqueue("inventory.link.category", new JSONObject().put("inventoryCategoryId", cats.get(cs.getSelectedItemPosition()).getString("id")).put(t[0], t[1]), "Categoria collegata")) { sh.dialog.dismiss(); links(m); }
                } catch (Exception ex) { m.toast(ex.getMessage()); }
            });
            box.addView(link, lpm(-1, -2, dp(m, 4)));
        }
        for (JSONObject l : e.inventoryItems("categoryServices")) {
            JSONObject c = find(cats, l.optString("inventoryCategoryId")), s = e.find("services", l.optString("serviceId"));
            box.addView(text(m, "• " + (c == null ? "Categoria" : c.optString("name")) + " → " + (s == null ? "servizio" : s.optString("name")), 14, TEXT, false));
        }
        for (JSONObject l : e.inventoryItems("categoryServiceCategories")) {
            JSONObject c = find(cats, l.optString("inventoryCategoryId")), s = e.find("serviceCategories", l.optString("serviceCategoryId"));
            box.addView(text(m, "• " + (c == null ? "Categoria" : c.optString("name")) + " → categoria " + (s == null ? "servizi" : s.optString("name")), 14, TEXT, false));
        }
        m.closeButton(sh);
        sh.dialog.show();
    }
}
