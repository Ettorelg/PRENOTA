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

    static final int WARN = 0xFFE65100;

    /**
     * Magazzino (0.13.0): ricerca/scanner (codice + Invio apre subito il carico dell'articolo), filtri Tutti / Sotto scorta / categorie,
     * giacenza grande con evidenza della scorta bassa, "+ Carico" e "Rettifica" a un tocco su ogni articolo.
     */
    static void show(MainActivity m) {
        Engine e = m.engine;
        LinearLayout box = m.scrollPage();
        if (!e.inventory().optBoolean("enabled")) {
            box.addView(text(m, "Il modulo magazzino non è attivo. Attivalo dalla dashboard online (Configurazione › Moduli).", 16, MUTED, false));
            return;
        }
        boolean wide = tablet(m);
        EditText search = input(m, "Cerca o scansiona il codice", android.text.InputType.TYPE_CLASS_TEXT);
        search.setTag("inv-search");
        search.setImeOptions(android.view.inputmethod.EditorInfo.IME_ACTION_DONE);
        LinearLayout list = vbox(m);
        m.sectionTitle(box, "Magazzino");
        Grid head = new Grid(m, 120, 6, 4);
        Button links = secondary(m, "Collegamenti"), cat = secondary(m, "+ Categoria"), add = primary(m, "+ Articolo");
        links.setOnClickListener(v -> links(m));
        cat.setOnClickListener(v -> newCategory(m));
        add.setOnClickListener(v -> newProduct(m));
        List<Button> headButtons = new ArrayList<>();
        if (QuickSale.available(e)) { Button sale = button(m, "Vendi", OK, WHITE); sale.setTag("inv-sale"); sale.setOnClickListener(v -> QuickSale.start(m)); headButtons.add(sale); }
        headButtons.add(add); headButtons.add(cat); headButtons.add(links);
        for (Button b : headButtons) { b.setSingleLine(true); b.setPadding(dp(m, 8), 0, dp(m, 8), 0); head.addView(b); }
        box.addView(head, lpm(-1, -2, dp(m, 4)));
        box.addView(search, lp(-1, -2));
        Grid chips = new Grid(m, 120, 6, 6);
        box.addView(chips, lpm(-1, -2, 0));
        box.addView(list);
        final String[] filter = {"all"};
        m.refreshTab = () -> {
            List<JSONObject> products = e.inventoryItems("products");
            List<JSONObject> cats = e.inventoryItems("categories");
            int lowCount = 0;
            for (JSONObject p : products) if (low(p)) lowCount++;
            chips.removeAllViews();
            List<String[]> opts = new ArrayList<>();
            opts.add(new String[]{"all", "Tutti (" + products.size() + ")"});
            if (lowCount > 0) opts.add(new String[]{"low", "⚠ Sotto scorta (" + lowCount + ")"});
            for (JSONObject c : cats) opts.add(new String[]{"cat:" + c.optString("id"), c.optString("name")});
            for (String[] o : opts) {
                Button b = BookingScreen.choiceButton(m, o[1]);
                b.setSingleLine(true); b.setMinHeight(dp(m, 48)); b.setMinimumHeight(dp(m, 48));
                b.setTag("inv-filter-" + o[0]);
                choice(m, b, o[0].equals(filter[0]));
                if ("low".equals(o[0]) && !o[0].equals(filter[0])) b.setTextColor(WARN);
                b.setOnClickListener(v -> { filter[0] = o[0]; m.refreshTab.run(); });
                chips.addView(b);
            }
            list.removeAllViews();
            String q = search.getText().toString().trim().toLowerCase(Locale.ITALY);
            products.sort((a, b) -> Boolean.compare(!low(a), !low(b)) != 0 ? Boolean.compare(!low(a), !low(b)) : a.optString("name").compareToIgnoreCase(b.optString("name")));
            Grid g = new Grid(m, 420, 8, 2);
            int shown = 0;
            for (JSONObject p : products) {
                if (!q.isEmpty() && !p.optString("name").toLowerCase(Locale.ITALY).contains(q) && !str(p, "sku").toLowerCase(Locale.ITALY).contains(q)) continue;
                if ("low".equals(filter[0]) && !low(p)) continue;
                if (filter[0].startsWith("cat:") && !filter[0].equals("cat:" + p.optString("categoryId"))) continue;
                g.addView(productCard(m, p, find(cats, p.optString("categoryId"))));
                shown++;
            }
            list.addView(g, lp(-1, -2));
            if (shown == 0) list.addView(text(m, products.isEmpty() ? "Nessun articolo: aggiungine uno con «+ Articolo»." : "Nessun articolo per questo filtro.", 16, MUTED, false));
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
        // scanner: codice esatto + Invio → carico di quell'articolo
        Runnable scan = () -> {
            String code = search.getText().toString().trim();
            JSONObject hit = ProductPicker.bySku(e.inventoryItems("products"), code);
            if (hit != null) { search.setText(""); move(m, hit, "CARICO"); }
        };
        search.setOnEditorActionListener((v, action, ev) -> { if (action == android.view.inputmethod.EditorInfo.IME_ACTION_DONE || (ev != null && ev.getKeyCode() == android.view.KeyEvent.KEYCODE_ENTER)) { scan.run(); return true; } return false; });
        search.setOnKeyListener((v, code, ev) -> { if (code == android.view.KeyEvent.KEYCODE_ENTER || code == android.view.KeyEvent.KEYCODE_NUMPAD_ENTER) { if (ev.getAction() == android.view.KeyEvent.ACTION_UP) scan.run(); return true; } return false; });
        m.refreshTab.run();
    }

    static android.view.View productCard(MainActivity m, JSONObject p, JSONObject c) {
        Engine e = m.engine;
        LinearLayout card = vbox(m);
        card.setTag("inv-" + p.optString("id"));
        card.setPadding(dp(m, 14), dp(m, 10), dp(m, 10), dp(m, 10));
        boolean low = low(p), out = p.optInt("stock") <= 0;
        card.setBackground(low ? round(0xFFFFF3E0, dp(m, 12), dp(m, 2), WARN) : round(WHITE, dp(m, 12), dp(m, 1), LINE));
        LinearLayout top = hbox(m);
        LinearLayout info = vbox(m);
        info.addView(text(m, p.optString("name"), 17, TEXT, true));
        info.addView(text(m, (c == null ? "" : c.optString("name") + " · ") + (str(p, "sku").isEmpty() ? "" : str(p, "sku") + " · ") + Money.fmt(p.optString("salePrice")), 14, MUTED, false));
        String used = usedBy(e, p.optString("id"));
        if (!used.isEmpty()) info.addView(text(m, "Usato in: " + used, 13, BRAND, false));
        top.addView(info, weight(1));
        LinearLayout st = vbox(m);
        st.setGravity(android.view.Gravity.END);
        TextView n = text(m, String.valueOf(p.optInt("stock")), 28, out ? DANGER : low ? WARN : TEXT, true);
        n.setTag("inv-stock-" + p.optString("id"));
        n.setGravity(android.view.Gravity.END);
        st.addView(n);
        st.addView(text(m, out ? "esaurito" : low ? "sotto scorta (min " + p.optInt("minimumStock") + ")" : "min " + p.optInt("minimumStock"), 13, out ? DANGER : low ? WARN : MUTED, low));
        top.addView(st);
        card.addView(top, lp(-1, -2));
        LinearLayout actions = hbox(m);
        Button load = button(m, "+ Carico", OK, WHITE), fix = secondary(m, "Rettifica"), other = secondary(m, "Altro…");
        load.setTag("inv-load-" + p.optString("id")); fix.setTag("inv-fix-" + p.optString("id"));
        load.setOnClickListener(v -> move(m, p, "CARICO"));
        fix.setOnClickListener(v -> move(m, p, "RETTIFICA"));
        other.setOnClickListener(v -> move(m, p, "SCARICO"));
        for (Button b : new Button[]{load, fix, other}) { b.setSingleLine(true); b.setPadding(dp(m, 6), 0, dp(m, 6), 0); }
        actions.addView(load, weight(1.2f)); actions.addView(gap(m, 6)); actions.addView(fix, weight(1)); actions.addView(gap(m, 6)); actions.addView(other, weight(1));
        LinearLayout.LayoutParams al = lp(-1, -2); al.topMargin = dp(m, 8);
        card.addView(actions, al);
        return card;
    }

    static void move(MainActivity m, JSONObject p) { move(m, p, "CARICO"); }

    /**
     * Movimento: CARICO (merce arrivata: + pezzi, tasti rapidi +1/+6/+12), RETTIFICA (giacenza contata, motivo obbligatorio),
     * SCARICO/VENDITA (uscite manuali). Stesse regole del server: mai sotto zero.
     */
    static void move(MainActivity m, JSONObject p, String initial) {
        MainActivity.Sheet sh = m.newSheet(p.optString("name"));
        TextView now = text(m, "In magazzino: " + p.optInt("stock") + " pezzi", 18, BRAND, true);
        now.setTag("inv-move-now");
        sh.box.addView(now);
        String[] reasons = {"CARICO", "RETTIFICA", "SCARICO", "VENDITA"};
        String[] labels = {"+ Carico", "Rettifica", "Scarico", "Vendita"};
        final int[] sel = {Math.max(0, java.util.Arrays.asList(reasons).indexOf(initial))};
        Grid g = new Grid(m, 110, 6, 4);
        Button[] rb = new Button[reasons.length];
        TextView qLabel = m.label("");
        EditText qty = input(m, "0", MainActivity.T_INT);
        qty.setTag("inv-move-qty");
        qty.setTextSize(26);
        Grid presets = new Grid(m, 70, 6, 4);
        TextView preview = text(m, "", 16, TEXT, true);
        preview.setTag("inv-move-preview");
        EditText note = input(m, "", MainActivity.T_TEXT);
        note.setTag("inv-move-note");
        TextView noteLabel = m.label("");
        Runnable[] update = {null};
        for (int i = 0; i < reasons.length; i++) {
            final int idx = i;
            rb[i] = BookingScreen.choiceButton(m, labels[i]);
            rb[i].setTag("inv-reason-" + reasons[i]);
            rb[i].setOnClickListener(v -> { sel[0] = idx; update[0].run(); });
            g.addView(rb[i]);
        }
        for (int add : new int[]{1, 6, 12, 24}) {
            Button b = BookingScreen.choiceButton(m, "+" + add);
            b.setOnClickListener(v -> { int cur; try { cur = Integer.parseInt(qty.getText().toString().trim()); } catch (Exception ex) { cur = 0; } qty.setText(String.valueOf(cur + add)); });
            presets.addView(b);
        }
        update[0] = () -> {
            String r = reasons[sel[0]];
            for (int k = 0; k < rb.length; k++) choice(m, rb[k], k == sel[0]);
            boolean fix = "RETTIFICA".equals(r);
            qLabel.setText(fix ? "Pezzi contati sullo scaffale" : "CARICO".equals(r) ? "Pezzi arrivati" : "Pezzi usciti");
            presets.setVisibility("CARICO".equals(r) ? android.view.View.VISIBLE : android.view.View.GONE);
            noteLabel.setText(fix ? "Motivo (obbligatorio)" : "Nota (facoltativa, es. fornitore o DDT)");
            note.setHint(fix ? "es. inventario, rotture, scaduti" : "Nota");
            int q; try { q = Integer.parseInt(qty.getText().toString().trim()); } catch (Exception ex) { q = -1; }
            int next = q < 0 ? -1 : "CARICO".equals(r) ? p.optInt("stock") + q : fix ? q : p.optInt("stock") - q;
            preview.setText(q < 0 ? "" : next < 0 ? "Giacenza insufficiente" : "Dopo il movimento: " + next + " pezzi" + (fix ? " (" + (next - p.optInt("stock") >= 0 ? "+" : "") + (next - p.optInt("stock")) + ")" : ""));
            preview.setTextColor(next < 0 && q >= 0 ? DANGER : TEXT);
        };
        qty.addTextChangedListener(MainActivity.watcher(x -> update[0].run()));
        sh.box.addView(g, lpm(-1, -2, 0));
        sh.box.addView(qLabel);
        sh.box.addView(qty, lp(-1, -2));
        sh.box.addView(presets, lpm(-1, -2, 0));
        sh.box.addView(preview);
        sh.box.addView(noteLabel);
        sh.box.addView(note, lp(-1, -2));
        update[0].run();
        Button save = big(m, "Registra", BRAND);
        save.setTag("inv-move-save");
        save.setOnClickListener(v -> {
            if (!save.isEnabled()) return; // doppio tocco: un solo movimento (un carico doppio falserebbe la giacenza)
            try {
                String reason = reasons[sel[0]];
                int q = Integer.parseInt(qty.getText().toString().trim());
                if ("RETTIFICA".equals(reason) ? q < 0 : q <= 0) { m.toast("Quantità non valida"); return; }
                if (!"RETTIFICA".equals(reason) && !"CARICO".equals(reason) && q > p.optInt("stock")) { m.toast("Giacenza insufficiente"); return; }
                if ("RETTIFICA".equals(reason) && note.getText().toString().trim().length() < 3) { m.toast("Scrivi il motivo della rettifica"); return; }
                JSONObject d = new JSONObject().put("productId", p.getString("id")).put("reason", reason).put("quantity", q);
                if (!note.getText().toString().trim().isEmpty()) d.put("note", note.getText().toString().trim());
                if (m.enqueue("stock.move", d, "Movimento registrato")) { save.setEnabled(false); sh.dialog.dismiss(); if (m.refreshTab != null) m.refreshTab.run(); }
            } catch (Exception ex) { m.toast("Quantità non valida"); }
        });
        sh.box.addView(save, lpm(-1, -2, dp(m, 4)));
        m.closeButton(sh);
        sh.dialog.show();
        qty.requestFocus();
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
