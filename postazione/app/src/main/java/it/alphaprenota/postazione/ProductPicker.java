package it.alphaprenota.postazione;

import android.app.Dialog;
import android.text.InputType;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.inputmethod.EditorInfo;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import org.json.JSONObject;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

import static it.alphaprenota.postazione.Ui.*;

/**
 * Scelta rapida dei prodotti (durante il servizio, in cassa, vendita al banco):
 * campo ricerca/scanner sempre a fuoco (lo scanner USB/Bluetooth scrive il codice e invia Invio → +1 dell'articolo con quello SKU/EAN),
 * filtri "Consigliati" (collegati ai servizi), "Frequenti", categorie; quantità con − / +; giacenza e prezzo in ogni riga;
 * esaurito = non selezionabile (il server rifiuta giacenze negative), sotto scorta = avviso arancione.
 */
final class ProductPicker {
    private ProductPicker() {}

    interface Done { void lines(List<JSONObject> lines); }

    static final String RECOMMENDED = "rec", FREQUENT = "freq", ALL = "all";
    static final int WARN = 0xFFE65100;

    /** Righe: {productId, quantity} oppure {description, unitPrice, quantity}. */
    static void open(MainActivity m, String title, List<String> serviceIds, String confirmVerb, Done done) {
        Engine e = m.engine;
        List<JSONObject> products = e.inventoryItems("products");
        List<JSONObject> categories = e.inventoryItems("categories");
        Set<String> recommended = recommended(e, serviceIds);
        List<String> frequent = frequent(e, 8);
        Map<String, Integer> cart = new LinkedHashMap<>();
        List<JSONObject> free = new ArrayList<>();
        final String[] filter = {!recommended.isEmpty() ? RECOMMENDED : !frequent.isEmpty() ? FREQUENT : ALL};
        boolean wide = tablet(m);

        Dialog d = m.sheet(wide ? 900 : 640);
        LinearLayout box = vbox(m);
        box.setPadding(dp(m, 16), dp(m, 14), dp(m, 16), dp(m, 8));
        box.addView(text(m, title, 22, TEXT, true));
        EditText search = input(m, "Cerca o scansiona il codice", InputType.TYPE_CLASS_TEXT);
        search.setTag("product-search");
        search.setImeOptions(EditorInfo.IME_ACTION_DONE);
        LinearLayout.LayoutParams sl = lp(-1, -2); sl.topMargin = dp(m, 8);
        box.addView(search, sl);
        TextView scanInfo = text(m, "", 14, MUTED, false);
        scanInfo.setTag("product-scan-info");
        box.addView(scanInfo);
        Grid chips = new Grid(m, 120, 6, 6);
        box.addView(chips, lpm(-1, -2, 0));
        LinearLayout list = vbox(m);
        list.setTag("product-list");
        box.addView(list);
        Button freeLine = secondary(m, "+ Riga libera (senza magazzino)");
        freeLine.setTag("product-free");
        box.addView(freeLine, lpm(-1, -2, dp(m, 2)));

        LinearLayout footer = vbox(m);
        footer.setBackgroundColor(WHITE);
        footer.setPadding(dp(m, 16), dp(m, 6), dp(m, 16), dp(m, 12));
        TextView total = text(m, "", 16, TEXT, true);
        total.setTag("product-total");
        footer.addView(total);
        LinearLayout buttons = hbox(m);
        Button cancel = secondary(m, "Annulla"), ok = big(m, confirmVerb, OK);
        ok.setTag("product-confirm");
        cancel.setMinHeight(dp(m, 64)); cancel.setMinimumHeight(dp(m, 64));
        buttons.addView(cancel, weight(1)); buttons.addView(gap(m, 8)); buttons.addView(ok, weight(2));
        footer.addView(buttons, lp(-1, -2));

        Runnable[] render = {null};
        Runnable updateTotal = () -> {
            int n = 0; BigDecimal sum = BigDecimal.ZERO;
            for (Map.Entry<String, Integer> c : cart.entrySet()) {
                JSONObject p = find(products, c.getKey());
                if (p == null) continue;
                n += c.getValue(); sum = sum.add(Money.of(p.optString("salePrice")).multiply(BigDecimal.valueOf(c.getValue())));
            }
            for (JSONObject f : free) { n += f.optInt("quantity", 1); sum = sum.add(Money.of(f.optString("unitPrice")).multiply(BigDecimal.valueOf(f.optInt("quantity", 1)))); }
            total.setText(n == 0 ? "Nessun prodotto scelto" : n + (n == 1 ? " prodotto" : " prodotti") + " · " + Money.fmt(Money.str(sum)));
            ok.setText(n == 0 ? confirmVerb : confirmVerb + " (" + n + ")");
            ok.setEnabled(n > 0);
            ok.setAlpha(n > 0 ? 1f : 0.5f);
        };
        // aggiunge q pezzi (q negativo = toglie); rispetta la giacenza
        java.util.function.BiConsumer<JSONObject, Integer> add = (p, q) -> {
            String id = p.optString("id");
            int now = cart.containsKey(id) ? cart.get(id) : 0, next = Math.max(0, now + q);
            if (next > p.optInt("stock")) { m.toast(p.optString("name") + ": giacenza insufficiente (" + p.optInt("stock") + ")"); return; }
            if (next == 0) cart.remove(id); else cart.put(id, next);
            render[0].run();
        };

        render[0] = () -> {
            chips.removeAllViews();
            List<String[]> opts = new ArrayList<>();
            if (!recommended.isEmpty()) opts.add(new String[]{RECOMMENDED, "★ Consigliati"});
            if (!frequent.isEmpty()) opts.add(new String[]{FREQUENT, "Frequenti"});
            opts.add(new String[]{ALL, "Tutti"});
            for (JSONObject c : categories) opts.add(new String[]{"cat:" + c.optString("id"), c.optString("name")});
            for (String[] o : opts) {
                Button b = BookingScreen.choiceButton(m, o[1]);
                b.setMinHeight(dp(m, 48)); b.setMinimumHeight(dp(m, 48));
                b.setSingleLine(true);
                b.setTag("pfilter-" + o[0]);
                choice(m, b, o[0].equals(filter[0]));
                b.setOnClickListener(v -> { filter[0] = o[0]; render[0].run(); });
                chips.addView(b);
            }
            list.removeAllViews();
            String q = search.getText().toString().trim().toLowerCase(Locale.ITALY);
            List<JSONObject> shown = new ArrayList<>();
            if (!q.isEmpty()) {
                for (JSONObject p : products) if (p.optString("name").toLowerCase(Locale.ITALY).contains(q) || Ui.str(p, "sku").toLowerCase(Locale.ITALY).contains(q)) shown.add(p);
            } else if (RECOMMENDED.equals(filter[0])) { for (JSONObject p : products) if (recommended.contains(p.optString("id"))) shown.add(p); }
            else if (FREQUENT.equals(filter[0])) { for (String id : frequent) { JSONObject p = find(products, id); if (p != null) shown.add(p); } }
            else if (filter[0].startsWith("cat:")) { for (JSONObject p : products) if (filter[0].equals("cat:" + p.optString("categoryId"))) shown.add(p); }
            else shown.addAll(products);
            // nel carrello sempre visibili in cima
            for (String id : cart.keySet()) { JSONObject p = find(products, id); if (p != null && !shown.contains(p)) shown.add(0, p); }
            if (shown.isEmpty()) list.addView(text(m, q.isEmpty() ? "Nessun prodotto in questo filtro." : "Nessun prodotto per «" + q + "».", 15, MUTED, false));
            Grid g = new Grid(m, 300, 8, 2);
            for (JSONObject p : shown) g.addView(row(m, p, cart.containsKey(p.optString("id")) ? cart.get(p.optString("id")) : 0, recommended.contains(p.optString("id")), add));
            list.addView(g, lpm(-1, -2, 0));
            for (JSONObject f : new ArrayList<>(free)) {
                LinearLayout r = hbox(m);
                r.setBackground(round(BRAND_SOFT, dp(m, 10), 0, 0));
                r.setPadding(dp(m, 12), dp(m, 4), dp(m, 4), dp(m, 4));
                r.addView(text(m, f.optInt("quantity") + " × " + f.optString("description") + " · " + Money.fmt(f.optString("unitPrice")), 16, TEXT, true), weight(1));
                Button x = secondary(m, "✕");
                x.setOnClickListener(v -> { free.remove(f); render[0].run(); });
                r.addView(x, lp(dp(m, 56), dp(m, 48)));
                list.addView(r, lpm(-1, -2, dp(m, 2)));
            }
            updateTotal.run();
        };
        search.addTextChangedListener(MainActivity.watcher(x -> render[0].run()));
        // Scanner: codice + Invio. Corrispondenza esatta su SKU/EAN (o unico risultato) → +1 e campo pulito per il prossimo.
        Runnable scan = () -> {
            String code = search.getText().toString().trim();
            if (code.isEmpty()) return;
            JSONObject hit = bySku(products, code);
            if (hit == null) {
                List<JSONObject> matches = new ArrayList<>();
                for (JSONObject p : products) if (p.optString("name").toLowerCase(Locale.ITALY).contains(code.toLowerCase(Locale.ITALY))) matches.add(p);
                if (matches.size() == 1) hit = matches.get(0);
            }
            if (hit == null) { scanInfo.setText("Codice «" + code + "» non trovato"); scanInfo.setTextColor(DANGER); return; }
            if (hit.optInt("stock") <= 0) { scanInfo.setText(hit.optString("name") + ": esaurito"); scanInfo.setTextColor(DANGER); search.setText(""); return; }
            add.accept(hit, 1);
            scanInfo.setText("✓ " + hit.optString("name") + " aggiunto"); scanInfo.setTextColor(OK);
            search.setText("");
        };
        search.setOnEditorActionListener((v, action, ev) -> {
            if (action == EditorInfo.IME_ACTION_DONE || action == EditorInfo.IME_ACTION_GO || (ev != null && ev.getKeyCode() == KeyEvent.KEYCODE_ENTER && ev.getAction() == KeyEvent.ACTION_DOWN)) { scan.run(); return true; }
            return false;
        });
        search.setOnKeyListener((v, code, ev) -> {
            if (code == KeyEvent.KEYCODE_ENTER || code == KeyEvent.KEYCODE_NUMPAD_ENTER) { if (ev.getAction() == KeyEvent.ACTION_UP) scan.run(); return true; }
            return false;
        });
        freeLine.setOnClickListener(v -> freeLineDialog(m, f -> { free.add(f); render[0].run(); }));
        cancel.setOnClickListener(v -> d.dismiss());
        final boolean[] confirmed = {false};
        ok.setOnClickListener(v -> {
            if (confirmed[0]) return; // doppio tocco: gli articoli si aggiungono una sola volta (ogni aggiunta scala la giacenza)
            List<JSONObject> lines = new ArrayList<>();
            try {
                for (Map.Entry<String, Integer> c : cart.entrySet()) lines.add(new JSONObject().put("productId", c.getKey()).put("quantity", c.getValue()));
                for (JSONObject f : free) lines.add(f);
            } catch (Exception ignored) {}
            if (lines.isEmpty()) return;
            confirmed[0] = true;
            d.dismiss();
            done.lines(lines);
        });
        render[0].run();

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
        search.requestFocus();
    }

    static View row(MainActivity m, JSONObject p, int qty, boolean rec, java.util.function.BiConsumer<JSONObject, Integer> add) {
        int stock = p.optInt("stock"), min = p.optInt("minimumStock");
        boolean out = stock <= 0, low = !out && (stock - qty <= min && min > 0 || stock - qty <= 1);
        LinearLayout r = hbox(m);
        r.setTag("prod-" + p.optString("id"));
        r.setPadding(dp(m, 12), dp(m, 6), dp(m, 6), dp(m, 6));
        r.setBackground(round(qty > 0 ? 0xFFE8F5E9 : WHITE, dp(m, 12), dp(m, qty > 0 ? 2 : 1), qty > 0 ? OK : LINE));
        r.setMinimumHeight(dp(m, 64));
        LinearLayout info = vbox(m);
        TextView name = text(m, (rec ? "★ " : "") + p.optString("name"), 17, out ? MUTED : TEXT, true);
        name.setMaxLines(2);
        info.addView(name);
        TextView meta = text(m, Money.fmt(p.optString("salePrice")) + "  ·  " + (out ? "Esaurito" : "Giacenza " + stock + (low ? " · scorta bassa" : "")), 14, out ? DANGER : low ? WARN : MUTED, out || low);
        meta.setTag("prod-stock-" + p.optString("id"));
        info.addView(meta);
        r.addView(info, weight(1));
        Button minus = BookingScreen.choiceButton(m, "−"), plus = BookingScreen.choiceButton(m, "+");
        minus.setTag("prod-minus-" + p.optString("id")); plus.setTag("prod-plus-" + p.optString("id"));
        minus.setTextSize(22); plus.setTextSize(22);
        TextView q = text(m, String.valueOf(qty), 20, TEXT, true);
        q.setTag("prod-qty-" + p.optString("id"));
        q.setGravity(Gravity.CENTER);
        if (qty > 0) { r.addView(minus, lp(dp(m, 52), dp(m, 52))); r.addView(q, lp(dp(m, 40), -2)); }
        r.addView(plus, lp(dp(m, 52), dp(m, 52)));
        if (out) { plus.setEnabled(false); plus.setAlpha(0.4f); }
        choice(m, plus, !out);
        minus.setOnClickListener(v -> add.accept(p, -1));
        plus.setOnClickListener(v -> add.accept(p, 1));
        r.setOnClickListener(v -> { if (!out) add.accept(p, 1); });
        return r;
    }

    static void freeLineDialog(MainActivity m, java.util.function.Consumer<JSONObject> cb) {
        MainActivity.Sheet sh = m.newSheet("Riga libera");
        EditText desc = m.field(sh.box, "Descrizione", "", MainActivity.T_TEXT);
        EditText price = m.field(sh.box, "Prezzo unitario (€)", "", MainActivity.T_MONEY);
        EditText qty = m.field(sh.box, "Quantità", "1", MainActivity.T_INT);
        Button save = primary(m, "Aggiungi riga");
        save.setOnClickListener(v -> {
            BigDecimal p = MainActivity.parseMoney(price.getText().toString());
            int q; try { q = Integer.parseInt(qty.getText().toString().trim()); } catch (Exception ex) { q = 0; }
            if (desc.getText().toString().trim().length() < 2 || p == null || p.signum() < 0 || q <= 0) { m.toast("Descrizione, prezzo e quantità obbligatori"); return; }
            try { cb.accept(new JSONObject().put("description", desc.getText().toString().trim()).put("unitPrice", Money.str(p)).put("quantity", q)); } catch (Exception ignored) {}
            sh.dialog.dismiss();
        });
        sh.box.addView(save, lpm(-1, -2, dp(m, 4)));
        m.closeButton(sh);
        sh.dialog.show();
    }

    /** Articoli collegati ai servizi: diretti (productServices), per categoria articoli collegata al servizio o alla sua categoria. */
    static Set<String> recommended(Engine e, List<String> serviceIds) {
        Set<String> out = new HashSet<>();
        if (serviceIds == null || serviceIds.isEmpty()) return out;
        Set<String> svcCats = new HashSet<>(), invCats = new HashSet<>();
        for (String id : serviceIds) { JSONObject s = e.find("services", id); if (s != null && !Ui.str(s, "categoryId").isEmpty()) svcCats.add(s.optString("categoryId")); }
        for (JSONObject l : e.inventoryItems("productServices")) if (serviceIds.contains(l.optString("serviceId"))) out.add(l.optString("productId"));
        for (JSONObject l : e.inventoryItems("categoryServices")) if (serviceIds.contains(l.optString("serviceId"))) invCats.add(l.optString("inventoryCategoryId"));
        for (JSONObject l : e.inventoryItems("categoryServiceCategories")) if (svcCats.contains(l.optString("serviceCategoryId"))) invCats.add(l.optString("inventoryCategoryId"));
        for (JSONObject p : e.inventoryItems("products")) if (invCats.contains(p.optString("categoryId"))) out.add(p.optString("id"));
        return out;
    }

    /** Più usati: righe articolo degli appuntamenti in cache + uscite di magazzino recenti. */
    static List<String> frequent(Engine e, int limit) {
        Map<String, Integer> count = new HashMap<>();
        for (JSONObject a : e.items("appointments")) {
            org.json.JSONArray pr = a.optJSONArray("products");
            if (pr != null) for (int i = 0; i < pr.length(); i++) { JSONObject l = pr.optJSONObject(i); if (l != null && !Ui.str(l, "productId").isEmpty()) count.merge(l.optString("productId"), l.optInt("quantity", 1), Integer::sum); }
        }
        for (JSONObject mv : e.inventoryItems("movements")) if (mv.optInt("quantity") < 0) count.merge(mv.optString("productId"), -mv.optInt("quantity"), Integer::sum);
        List<String> ids = new ArrayList<>(count.keySet());
        Collections.sort(ids, (a, b) -> count.get(b) - count.get(a));
        List<String> out = new ArrayList<>();
        for (String id : ids) { if (findIn(e, id)) out.add(id); if (out.size() >= limit) break; }
        return out;
    }

    static boolean findIn(Engine e, String id) { for (JSONObject p : e.inventoryItems("products")) if (p.optString("id").equals(id)) return true; return false; }

    static JSONObject bySku(List<JSONObject> products, String code) {
        for (JSONObject p : products) if (!Ui.str(p, "sku").isEmpty() && p.optString("sku").equalsIgnoreCase(code)) return p;
        return null;
    }

    static JSONObject find(List<JSONObject> list, String id) { for (JSONObject o : list) if (o.optString("id").equals(id)) return o; return null; }
}
