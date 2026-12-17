package it.alphaprenota.postazione;

import android.text.InputType;
import android.view.View;
import android.widget.ArrayAdapter;
import android.widget.AutoCompleteTextView;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.RadioButton;
import android.widget.RadioGroup;
import android.widget.Spinner;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

import static it.alphaprenota.postazione.Ui.*;

/**
 * Categorie animali (API v8): anagrafica animali, scelta dell'animale nel nuovo appuntamento, prezzi per taglia,
 * scheda per animale e sezione "Pensione" con occupazione. Dati dalla sincronizzazione: pets, petMode, serviceSizes, boarding.
 */
final class Pets {
    private Pets() {}

    static final String[] SIZES = {"TOY", "SMALL", "MEDIUM", "LARGE", "GIANT"};
    static final String[] SIZE_LABELS = {"Toy", "Piccola", "Media", "Grande", "Gigante"};
    static final String[] SIZE_SHORT = {"XS", "S", "M", "L", "XL"};
    static final String[] SPECIES = {"DOG", "CAT", "OTHER"};
    static final String[] SPECIES_LABELS = {"Cane", "Gatto", "Altro"};
    static final String[] BREEDS = {"Meticcio", "Barboncino", "Bichon frisé", "Bassotto", "Beagle", "Border collie", "Bulldog francese", "Cavalier King Charles", "Chihuahua", "Cocker spaniel",
            "Golden retriever", "Jack Russell terrier", "Labrador retriever", "Lagotto romagnolo", "Maltese", "Pastore tedesco", "Pinscher nano", "Pomerania", "Schnauzer", "Shih Tzu", "Spitz",
            "Terranova", "Volpino italiano", "West Highland white terrier", "Yorkshire terrier", "Europeo", "Persiano", "Maine Coon", "British Shorthair", "Siamese", "Ragdoll", "Coniglio", "Furetto"};
    static final int PET_COLOR = 0xFF3D7A6B;

    static JSONObject mode(Engine e) { JSONObject s = e.snapshot(); return s == null ? null : s.optJSONObject("petMode"); }
    static boolean enabled(Engine e) { return mode(e) != null; }
    static boolean requirePet(Engine e) { JSONObject m = mode(e); return m != null && m.optBoolean("requirePet"); }
    static boolean boarding(Engine e) { JSONObject m = mode(e); return m != null && "BOARDING".equals(m.optString("kind")); }

    static int sizeIndex(String size) { int i = Arrays.asList(SIZES).indexOf(size); return i < 0 ? 2 : i; }
    static String sizeLabel(String size) { return SIZE_LABELS[sizeIndex(size)]; }
    static String sizeShort(String size) { return SIZE_SHORT[sizeIndex(size)]; }
    static String icon(String species) { return "CAT".equals(species) ? "🐈" : "OTHER".equals(species) ? "🐾" : "🐕"; }
    static String speciesLabel(String species) { int i = Arrays.asList(SPECIES).indexOf(species); return SPECIES_LABELS[i < 0 ? 0 : i]; }
    /** "🐕 Fido · M" — nome, icona specie e taglia, usato in agenda e schede. */
    static String label(JSONObject pet) { return pet == null ? "" : icon(pet.optString("species")) + " " + pet.optString("name") + " · " + sizeShort(pet.optString("size")); }

    static List<JSONObject> of(Engine e, String customerId) {
        List<JSONObject> out = new ArrayList<>();
        for (JSONObject p : e.items("pets")) if (customerId != null && customerId.equals(p.optString("customerId")) && p.optBoolean("active", true)) out.add(p);
        out.sort((a, b) -> a.optString("name").compareToIgnoreCase(b.optString("name")));
        return out;
    }

    /** Durata/prezzo del servizio per la taglia: variante esatta, altrimenti la più vicina (prima verso l'alto), altrimenti il prezzo base. Stessa regola del server. */
    static JSONObject sized(Engine e, JSONObject svc, String size) { return sized(e.list("serviceSizes"), svc, size); }

    static JSONObject sized(JSONArray all, JSONObject svc, String size) {
        JSONObject out = new JSONObject();
        try {
            out.put("durationMinutes", svc.optInt("durationMinutes", 30)).put("price", Money.str(Money.of(svc.optString("price", "0")))).put("variant", false);
            if (size == null || all == null) return out;
            Map<String, JSONObject> v = new LinkedHashMap<>();
            for (int i = 0; i < all.length(); i++) { JSONObject x = all.optJSONObject(i); if (x != null && svc.optString("id").equals(x.optString("serviceId"))) v.put(x.optString("size"), x); }
            if (v.isEmpty()) return out;
            int idx = sizeIndex(size);
            List<Integer> order = new ArrayList<>(); order.add(idx);
            for (int d = 1; d < SIZES.length; d++) { order.add(idx + d); order.add(idx - d); }
            for (int i : order) {
                if (i < 0 || i >= SIZES.length || !v.containsKey(SIZES[i])) continue;
                JSONObject x = v.get(SIZES[i]);
                return out.put("durationMinutes", x.optInt("durationMinutes")).put("price", Money.str(Money.of(x.optString("price")))).put("variant", true);
            }
        } catch (Exception ignored) {}
        return out;
    }

    /** "per taglia 45–120 min · 30,00–80,00 €" per i servizi con matrice taglie. */
    static String range(Engine e, JSONObject svc) {
        JSONObject lo = sized(e, svc, SIZES[0]), hi = sized(e, svc, SIZES[SIZES.length - 1]);
        return "per taglia " + lo.optInt("durationMinutes") + "–" + hi.optInt("durationMinutes") + " min · " + Money.fmt(lo.optString("price")) + "–" + Money.fmt(hi.optString("price"));
    }

    static boolean hasSizes(Engine e, String serviceId) {
        JSONArray all = e.list("serviceSizes");
        for (int i = 0; i < all.length(); i++) if (serviceId.equals(all.optJSONObject(i).optString("serviceId"))) return true;
        return false;
    }

    /** Badge evidente con nome, specie e taglia dell'animale (agenda e scheda appuntamento). */
    static TextView badge(MainActivity m, JSONObject pet, float sp) {
        TextView t = text(m, label(pet), sp, WHITE, true);
        t.setTag("pet-badge");
        t.setBackground(round(PET_COLOR, dp(m, 10), 0, 0));
        t.setPadding(dp(m, 10), dp(m, 4), dp(m, 10), dp(m, 4));
        t.setSingleLine(true);
        return t;
    }

    static Spinner spinner(MainActivity m, String[] items, int sel) {
        Spinner s = m.spinner(Arrays.asList(items));
        s.setSelection(sel);
        return s;
    }

    // ------------------------------------------------------------ scelta dell'animale nel nuovo appuntamento

    /** Selettore: animali del proprietario + "Nuovo animale". Restituisce lo stato da leggere al salvataggio. */
    static final class Picker {
        LinearLayout view; RadioGroup group; LinearLayout newBox; EditText name; AutoCompleteTextView breed; Spinner species, size; List<JSONObject> pets = new ArrayList<>(); Runnable onChange; Map<Integer, String> ids = new LinkedHashMap<>();
        String selectedPetId() { return ids.get(group.getCheckedRadioButtonId()); }
        boolean isNew() { return group.getCheckedRadioButtonId() == R_NEW; }
        /** Taglia corrente: dell'animale scelto o del nuovo animale. */
        String size() {
            String id = selectedPetId();
            for (JSONObject p : pets) if (p.optString("id").equals(id)) return p.optString("size");
            return isNew() ? SIZES[size.getSelectedItemPosition()] : null;
        }
    }
    static final int R_NEW = 0x7e0001;

    static Picker picker(MainActivity m) {
        Picker p = new Picker();
        p.view = vbox(m);
        p.view.setTag("pet-picker");
        p.view.addView(m.label("Animale" + (requirePet(m.engine) ? " (obbligatorio)" : "")));
        p.group = new RadioGroup(m);
        p.view.addView(p.group);
        p.newBox = vbox(m);
        p.name = input(m, "Nome dell'animale", InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_WORDS);
        p.name.setTag("pet-new-name");
        p.breed = new AutoCompleteTextView(m);
        p.breed.setHint("Razza (facoltativa)");
        p.breed.setAdapter(new ArrayAdapter<>(m, android.R.layout.simple_dropdown_item_1line, BREEDS));
        p.breed.setThreshold(1);
        p.species = spinner(m, SPECIES_LABELS, 0);
        p.size = spinner(m, SIZE_LABELS, 2);
        p.size.setTag("pet-new-size");
        p.newBox.addView(p.name, lpm(-1, -2, dp(m, 2)));
        LinearLayout row = hbox(m);
        row.addView(p.species, weight(1)); row.addView(gap(m, 6)); row.addView(p.size, weight(1));
        p.newBox.addView(row, lp(-1, dp(m, 52)));
        p.newBox.addView(p.breed, lpm(-1, -2, dp(m, 2)));
        p.newBox.setVisibility(View.GONE);
        p.view.addView(p.newBox);
        p.group.setOnCheckedChangeListener((g, id) -> { p.newBox.setVisibility(id == R_NEW ? View.VISIBLE : View.GONE); if (p.onChange != null) p.onChange.run(); });
        p.size.setOnItemSelectedListener(new android.widget.AdapterView.OnItemSelectedListener() {
            public void onItemSelected(android.widget.AdapterView<?> a, View v, int pos, long id) { if (p.onChange != null) p.onChange.run(); }
            public void onNothingSelected(android.widget.AdapterView<?> a) {}
        });
        setOwner(m, p, null);
        return p;
    }

    static void setOwner(MainActivity m, Picker p, String customerId) {
        p.group.setOnCheckedChangeListener(null);
        p.group.clearCheck();
        p.group.removeAllViews();
        p.pets = of(m.engine, customerId);
        p.ids.clear();
        int first = -1;
        for (JSONObject pet : p.pets) {
            RadioButton r = new RadioButton(m);
            r.setId(View.generateViewId());
            p.ids.put(r.getId(), pet.optString("id"));
            if (first == -1) first = r.getId();
            r.setText(label(pet) + (str(pet, "breed").isEmpty() ? "" : " · " + pet.optString("breed")) + (str(pet, "alert").isEmpty() ? "" : "  ⚠ " + pet.optString("alert")));
            r.setTextSize(16); r.setMinHeight(dp(m, 44));
            r.setTag("pet-" + pet.optString("id"));
            p.group.addView(r);
        }
        RadioButton n = new RadioButton(m);
        n.setId(R_NEW); n.setText("+ Nuovo animale"); n.setTextSize(16); n.setMinHeight(dp(m, 44)); n.setTag("pet-new");
        p.group.addView(n);
        p.group.check(p.pets.size() == 1 ? first : p.pets.isEmpty() ? R_NEW : -1);
        p.newBox.setVisibility(p.group.getCheckedRadioButtonId() == R_NEW ? View.VISIBLE : View.GONE);
        p.group.setOnCheckedChangeListener((g, id) -> { p.newBox.setVisibility(id == R_NEW ? View.VISIBLE : View.GONE); if (p.onChange != null) p.onChange.run(); });
        if (p.onChange != null) p.onChange.run();
    }

    /** Dati di "pet.save" per il nuovo animale del selettore (null se non serve). Lancia se mancano campi. */
    static JSONObject newPetData(MainActivity m, Picker p, String customerId, JSONObject newCustomer) throws Exception {
        if (!p.isNew()) return null;
        String name = p.name.getText().toString().trim();
        if (name.isEmpty()) throw new Exception("Scrivi il nome dell'animale");
        JSONObject d = new JSONObject().put("petId", Crypto.uuid()).put("name", name).put("species", SPECIES[p.species.getSelectedItemPosition()]).put("size", SIZES[p.size.getSelectedItemPosition()]);
        if (!p.breed.getText().toString().trim().isEmpty()) d.put("breed", p.breed.getText().toString().trim());
        JSONObject mode = mode(m.engine);
        if (mode != null && !mode.isNull("defaultRecallWeeks")) d.put("recallWeeks", mode.optInt("defaultRecallWeeks"));
        if (newCustomer != null) d.put("newCustomer", newCustomer); else d.put("customerId", customerId);
        return d;
    }

    // ------------------------------------------------------------ anagrafica (scheda cliente)

    static void section(MainActivity m, LinearLayout box, String customerId) {
        Engine e = m.engine;
        m.sectionTitle(box, "Animali");
        List<JSONObject> list = of(e, customerId);
        if (list.isEmpty()) box.addView(text(m, "Nessun animale registrato.", 14, MUTED, false));
        for (JSONObject pet : list) {
            LinearLayout r = vbox(m);
            r.setPadding(dp(m, 10), dp(m, 8), dp(m, 10), dp(m, 8));
            r.setBackground(round(WHITE, dp(m, 8), dp(m, 1), LINE));
            r.addView(text(m, label(pet) + (str(pet, "breed").isEmpty() ? "" : " · " + pet.optString("breed")), 17, TEXT, true));
            if (!str(pet, "alert").isEmpty()) r.addView(alertBanner(m, pet.optString("alert")));
            String info = (str(pet, "lastVisit").isEmpty() ? "" : "Ultima visita " + TechCard.day(pet.optString("lastVisit")) + " · ") + (str(pet, "nextRecall").isEmpty() ? "Nessun richiamo" : "Prossima toelettatura " + TechCard.day(pet.optString("nextRecall")));
            r.addView(text(m, info, 13, MUTED, false));
            LinearLayout actions = hbox(m);
            actions.addView(ApptSheet.btn(m, e.label("techCard", "Scheda"), () -> TechCard.show(m, customerId, pet.optString("id"))), weight(1));
            if (e.can("clienti.edit")) { actions.addView(gap(m, 6)); actions.addView(ApptSheet.btn(m, "Modifica", () -> editor(m, customerId, pet)), weight(1)); }
            r.addView(actions, lpm(-1, -2, dp(m, 2)));
            LinearLayout.LayoutParams lp = lp(-1, -2); lp.bottomMargin = dp(m, 6);
            box.addView(r, lp);
        }
        if (e.can("clienti.edit")) box.addView(ApptSheet.btn(m, "+ Aggiungi animale", () -> editor(m, customerId, null)), lpm(-1, -2, dp(m, 2)));
    }

    static void editor(MainActivity m, String customerId, JSONObject pet) {
        MainActivity.Sheet sh = m.newSheet(pet == null ? "Nuovo animale" : "Modifica · " + pet.optString("name"));
        if (pet != null && !str(pet, "photoKey").isEmpty()) {
            android.widget.ImageView img = new android.widget.ImageView(m);
            img.setTag("pet-photo-view");
            img.setScaleType(android.widget.ImageView.ScaleType.CENTER_CROP);
            sh.box.addView(img, lp(dp(m, 120), dp(m, 120)));
            m.engine.thumbnail(pet.optString("photoKey"), dp(m, 240), (b, err) -> { if (b != null) img.setImageBitmap(b); });
        }
        EditText name = m.field(sh.box, "Nome", pet == null ? "" : pet.optString("name"), InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_WORDS);
        name.setTag("pet-name");
        sh.box.addView(m.label("Specie"));
        Spinner species = spinner(m, SPECIES_LABELS, pet == null ? 0 : Math.max(0, Arrays.asList(SPECIES).indexOf(pet.optString("species"))));
        sh.box.addView(species, lp(-1, dp(m, 52)));
        sh.box.addView(m.label("Taglia"));
        Spinner size = spinner(m, SIZE_LABELS, pet == null ? 2 : sizeIndex(pet.optString("size")));
        sh.box.addView(size, lp(-1, dp(m, 52)));
        sh.box.addView(m.label("Razza"));
        AutoCompleteTextView breed = new AutoCompleteTextView(m);
        breed.setAdapter(new ArrayAdapter<>(m, android.R.layout.simple_dropdown_item_1line, BREEDS));
        breed.setThreshold(1);
        breed.setText(pet == null ? "" : str(pet, "breed"));
        sh.box.addView(breed, lp(-1, -2));
        EditText weight = m.field(sh.box, "Peso (kg)", pet == null || pet.isNull("weightKg") ? "" : pet.optString("weightKg"), MainActivity.T_MONEY);
        EditText coat = m.field(sh.box, "Tipo di manto", pet == null ? "" : str(pet, "coatType"), MainActivity.T_TEXT);
        EditText chip = m.field(sh.box, "Microchip (facoltativo)", pet == null ? "" : str(pet, "microchip"), InputType.TYPE_CLASS_TEXT);
        EditText alert = m.field(sh.box, "Avviso in evidenza (es. morde, ansioso)", pet == null ? "" : str(pet, "alert"), MainActivity.T_TEXT);
        EditText notes = m.field(sh.box, "Note sul comportamento", pet == null ? "" : str(pet, "behaviourNotes"), MainActivity.T_TEXT | InputType.TYPE_TEXT_FLAG_MULTI_LINE);
        JSONObject mode = mode(m.engine);
        String defRecall = pet != null ? (pet.isNull("recallWeeks") ? "" : pet.optString("recallWeeks")) : mode == null || mode.isNull("defaultRecallWeeks") ? "" : mode.optString("defaultRecallWeeks");
        EditText recall = m.field(sh.box, "Richiamo toelettatura (settimane)", defRecall, MainActivity.T_INT);
        TextView err = text(m, "", 15, DANGER, false);
        sh.box.addView(err);
        Button save = primary(m, "Salva");
        save.setTag("pet-save");
        save.setOnClickListener(v -> {
            try {
                if (name.getText().toString().trim().isEmpty()) { err.setText("Scrivi il nome"); return; }
                JSONObject d = new JSONObject().put("petId", pet == null ? Crypto.uuid() : pet.optString("id")).put("customerId", customerId).put("name", name.getText().toString().trim())
                        .put("species", SPECIES[species.getSelectedItemPosition()]).put("size", SIZES[size.getSelectedItemPosition()]).put("breed", breed.getText().toString().trim())
                        .put("coatType", coat.getText().toString().trim()).put("microchip", chip.getText().toString().trim()).put("alert", alert.getText().toString().trim()).put("behaviourNotes", notes.getText().toString().trim());
                String w = weight.getText().toString().trim().replace(',', '.');
                if (!w.isEmpty()) d.put("weightKg", Double.parseDouble(w));
                if (!recall.getText().toString().trim().isEmpty()) d.put("recallWeeks", Integer.parseInt(recall.getText().toString().trim()));
                if (pet != null) for (String k : new String[]{"sex", "birthDate", "vaccinationDate", "antiparasiticDate"}) if (!pet.isNull(k)) d.put(k, pet.opt(k));
                if (m.enqueue("pet.save", d, "Animale salvato")) sh.dialog.dismiss();
            } catch (Exception ex) { err.setText("Controlla i campi: " + ex.getMessage()); }
        });
        sh.box.addView(save, lpm(-1, -2, dp(m, 4)));
        if (pet != null && !pet.optBoolean("local")) {
            Button photo = secondary(m, str(pet, "photoKey").isEmpty() ? "Aggiungi foto" : "Cambia foto");
            photo.setTag("pet-photo");
            photo.setOnClickListener(v -> ProfileScreen.pick(m, "pet:" + pet.optString("id"), key -> { m.toast("Foto salvata"); m.engine.syncAsync(null); }));
            sh.box.addView(photo, lpm(-1, -2, dp(m, 4)));
        }
        m.closeButton(sh);
        sh.dialog.show();
    }

    // ------------------------------------------------------------ matrice taglie (servizi, solo admin)

    static void sizesEditor(MainActivity m, JSONObject svc) {
        MainActivity.Sheet sh = m.newSheet("Taglie · " + svc.optString("name"));
        sh.box.addView(text(m, "Durata (minuti) e prezzo per taglia. Lascia vuoto per usare la taglia più vicina o il prezzo base (" + svc.optInt("durationMinutes") + " min · " + Money.fmt(svc.optString("price")) + ").", 14, MUTED, false));
        JSONArray all = m.engine.list("serviceSizes");
        EditText[] mins = new EditText[SIZES.length], prices = new EditText[SIZES.length];
        for (int i = 0; i < SIZES.length; i++) {
            JSONObject cur = null;
            for (int j = 0; j < all.length(); j++) { JSONObject x = all.optJSONObject(j); if (svc.optString("id").equals(x.optString("serviceId")) && SIZES[i].equals(x.optString("size"))) cur = x; }
            LinearLayout row = hbox(m);
            row.addView(text(m, SIZE_LABELS[i], 15, TEXT, true), weight(1));
            mins[i] = input(m, "min", MainActivity.T_INT); prices[i] = input(m, "€", MainActivity.T_MONEY);
            mins[i].setTag("size-min-" + SIZES[i]); prices[i].setTag("size-price-" + SIZES[i]);
            if (cur != null) { mins[i].setText(cur.optString("durationMinutes")); prices[i].setText(MainActivity.moneyInput(cur.optString("price"))); }
            row.addView(mins[i], weight(1)); row.addView(gap(m, 6)); row.addView(prices[i], weight(1));
            sh.box.addView(row, lpm(-1, -2, dp(m, 2)));
        }
        TextView err = text(m, "", 15, DANGER, false);
        sh.box.addView(err);
        Button save = primary(m, "Salva taglie");
        save.setOnClickListener(v -> {
            try {
                JSONArray sizes = new JSONArray();
                for (int i = 0; i < SIZES.length; i++) {
                    String a = mins[i].getText().toString().trim(), b = prices[i].getText().toString().trim();
                    if (a.isEmpty() && b.isEmpty()) continue;
                    BigDecimal price = MainActivity.parseMoney(b);
                    if (a.isEmpty() || price == null) { err.setText("Completa minuti e prezzo per " + SIZE_LABELS[i]); return; }
                    sizes.put(new JSONObject().put("size", SIZES[i]).put("durationMinutes", Integer.parseInt(a)).put("price", Money.str(price)));
                }
                if (m.enqueue("service.sizes", new JSONObject().put("serviceId", svc.optString("id")).put("sizes", sizes), "Taglie salvate")) sh.dialog.dismiss();
            } catch (Exception ex) { err.setText(ex.getMessage()); }
        });
        sh.box.addView(save, lpm(-1, -2, dp(m, 4)));
        m.closeButton(sh);
        sh.dialog.show();
    }

    // ------------------------------------------------------------ pensione

    static final String[][] STAY_NEXT = {{"REQUESTED", "CONFIRMED", "Conferma"}, {"REQUESTED", "REJECTED", "Rifiuta"}, {"CONFIRMED", "CHECKED_IN", "Check-in"}, {"CONFIRMED", "CANCELLED", "Annulla"}, {"CHECKED_IN", "COMPLETED", "Check-out"}};
    static String stayStatus(String s) {
        switch (s) { case "REQUESTED": return "Richiesta"; case "CONFIRMED": return "Confermato"; case "CHECKED_IN": return "In pensione"; case "COMPLETED": return "Concluso"; case "CANCELLED": return "Annullato"; case "REJECTED": return "Rifiutato"; default: return s; }
    }
    static boolean occupying(String s) { return "REQUESTED".equals(s) || "CONFIRMED".equals(s) || "CHECKED_IN".equals(s); }

    static List<JSONObject> stays(Engine e) {
        JSONObject s = e.snapshot(), b = s == null ? null : s.optJSONObject("boarding");
        JSONArray a = b == null ? null : b.optJSONArray("stays");
        List<JSONObject> out = new ArrayList<>();
        if (a != null) for (int i = 0; i < a.length(); i++) out.add(a.optJSONObject(i));
        out.sort((x, y) -> x.optString("checkIn").compareTo(y.optString("checkIn")));
        return out;
    }
    static int places(Engine e) { JSONObject s = e.snapshot(), b = s == null ? null : s.optJSONObject("boarding"); JSONObject st = b == null ? null : b.optJSONObject("settings"); return st == null ? 0 : st.optInt("places"); }
    static String dailyPrice(Engine e) { JSONObject s = e.snapshot(), b = s == null ? null : s.optJSONObject("boarding"); JSONObject st = b == null ? null : b.optJSONObject("settings"); return st == null ? "0" : st.optString("dailyPrice", "0"); }

    /** Notti occupate (stati che tengono il posto): il giorno di uscita libera il posto. */
    static int occupancy(List<JSONObject> stays, LocalDate night) {
        int n = 0; String d = night.toString();
        for (JSONObject s : stays) if (occupying(s.optString("status")) && s.optString("checkIn").compareTo(d) <= 0 && d.compareTo(s.optString("checkOut")) < 0) n++;
        return n;
    }

    static void boardingScreen(MainActivity m) {
        Engine e = m.engine;
        LinearLayout box = m.scrollPage();
        box.setTag("boarding-screen");
        m.sectionTitle(box, "Pensione · " + places(e) + " posti");
        LocalDate today = LocalDate.now(e.zone());
        List<JSONObject> stays = stays(e);
        int cols = Math.max(4, Math.min(14, m.contentWidth() / dp(m, 72)));
        android.widget.GridLayout grid = new android.widget.GridLayout(m);
        grid.setTag("boarding-calendar");
        grid.setColumnCount(cols);
        DateTimeFormatter f = DateTimeFormatter.ofPattern("EEE d", Locale.ITALY);
        int cell = (m.contentWidth() - dp(m, 40)) / cols;
        for (int i = 0; i < 28; i++) {
            LocalDate d = today.plusDays(i);
            int n = occupancy(stays, d), places = places(e);
            TextView t = text(m, d.format(f) + "\n" + n + "/" + places, 13, n >= places && places > 0 ? DANGER : TEXT, n >= places);
            t.setGravity(android.view.Gravity.CENTER);
            t.setBackground(round(n >= places ? 0xFFFDE8E8 : n > 0 ? 0xFFFFF1D6 : 0xFFE7F1EE, dp(m, 8), 0, 0));
            t.setPadding(dp(m, 2), dp(m, 6), dp(m, 2), dp(m, 6));
            android.widget.GridLayout.LayoutParams p = new android.widget.GridLayout.LayoutParams();
            p.width = cell - dp(m, 4); p.setMargins(dp(m, 2), dp(m, 2), dp(m, 2), dp(m, 2));
            grid.addView(t, p);
        }
        box.addView(grid);
        if (e.can("agenda.edit")) { Button add = primary(m, "+ Nuovo soggiorno"); add.setTag("stay-add"); add.setOnClickListener(v -> stayEditor(m)); box.addView(add, lpm(-1, -2, dp(m, 6))); }
        m.sectionTitle(box, "Soggiorni");
        if (stays.isEmpty()) box.addView(text(m, "Nessun soggiorno nel periodo.", 15, MUTED, false));
        for (JSONObject s : stays) {
            LinearLayout r = vbox(m);
            card(m, r);
            JSONObject pet = e.find("pets", s.optString("petId"));
            LinearLayout head = hbox(m);
            head.addView(badge(m, pet != null ? pet : new JSONObject(), 15));
            head.addView(gap(m, 8));
            head.addView(text(m, s.optString("ownerName"), 16, TEXT, true), weight(1));
            head.addView(ApptSheet.badge(m, stayStatus(s.optString("status")), occupying(s.optString("status")) ? PET_COLOR : 0xFF9AA0A6));
            r.addView(head);
            r.addView(text(m, TechCard.day(s.optString("checkIn")) + " → " + TechCard.day(s.optString("checkOut")) + " · " + s.optInt("nights") + (s.optInt("nights") == 1 ? " notte · " : " notti · ") + Money.fmt(s.optString("total")) + (str(s, "notes").isEmpty() ? "" : "\n" + s.optString("notes")), 14, MUTED, false));
            if (e.can("agenda.edit")) {
                LinearLayout acts = hbox(m);
                for (String[] t : STAY_NEXT) if (t[0].equals(s.optString("status"))) {
                    acts.addView(ApptSheet.btn(m, t[2], () -> { try { m.enqueue("boarding.stay.status", new JSONObject().put("stayId", s.optString("id")).put("status", t[1]), "Soggiorno aggiornato"); m.render(); } catch (Exception ex) { m.toast(ex.getMessage()); } }), weight(1));
                    acts.addView(gap(m, 6));
                }
                if (acts.getChildCount() > 0) r.addView(acts, lpm(-1, -2, dp(m, 2)));
            }
            LinearLayout.LayoutParams lp = lp(-1, -2); lp.bottomMargin = dp(m, 8);
            box.addView(r, lp);
        }
    }

    static void stayEditor(MainActivity m) {
        Engine e = m.engine;
        MainActivity.Sheet sh = m.newSheet("Nuovo soggiorno");
        List<JSONObject> pets = new ArrayList<>();
        for (JSONObject p : e.items("pets")) if (p.optBoolean("active", true)) pets.add(p);
        if (pets.isEmpty()) { sh.box.addView(text(m, "Registra prima l'animale dalla scheda del proprietario.", 15, MUTED, false)); m.closeButton(sh); sh.dialog.show(); return; }
        List<String> labels = new ArrayList<>();
        for (JSONObject p : pets) { JSONObject c = e.find("customers", p.optString("customerId")); labels.add(label(p) + " (" + (c == null ? "" : c.optString("name")) + ")"); }
        sh.box.addView(m.label("Animale"));
        Spinner sp = m.spinner(labels);
        sh.box.addView(sp, lp(-1, dp(m, 52)));
        LocalDate today = LocalDate.now(e.zone());
        final LocalDate[] in = {today}, out = {today.plusDays(1)};
        sh.box.addView(m.label("Ingresso"));
        Button bIn = secondary(m, TechCard.day(in[0].toString()));
        sh.box.addView(bIn, lp(-1, -2));
        sh.box.addView(m.label("Uscita"));
        Button bOut = secondary(m, TechCard.day(out[0].toString()));
        sh.box.addView(bOut, lp(-1, -2));
        TextView total = text(m, "", 16, BRAND, true);
        sh.box.addView(total);
        Runnable refresh = () -> {
            long n = java.time.temporal.ChronoUnit.DAYS.between(in[0], out[0]);
            int free = Integer.MAX_VALUE;
            for (LocalDate d = in[0]; d.isBefore(out[0]); d = d.plusDays(1)) free = Math.min(free, places(e) - occupancy(stays(e), d));
            total.setText(n < 1 ? "Uscita dopo l'ingresso" : n + (n == 1 ? " notte · " : " notti · ") + Money.fmt(Money.str(Money.of(dailyPrice(e)).multiply(BigDecimal.valueOf(n)))) + (free <= 0 ? " · POSTI ESAURITI" : " · posti liberi: " + free));
        };
        bIn.setOnClickListener(v -> m.pickDate(in[0], d -> { in[0] = d; if (!out[0].isAfter(d)) out[0] = d.plusDays(1); bIn.setText(TechCard.day(d.toString())); bOut.setText(TechCard.day(out[0].toString())); refresh.run(); }));
        bOut.setOnClickListener(v -> m.pickDate(out[0], d -> { out[0] = d; bOut.setText(TechCard.day(d.toString())); refresh.run(); }));
        refresh.run();
        EditText notes = m.field(sh.box, "Note (alimentazione, terapie…)", "", MainActivity.T_TEXT);
        TextView err = text(m, "", 15, DANGER, false);
        sh.box.addView(err);
        Button save = primary(m, "Registra soggiorno");
        save.setOnClickListener(v -> {
            try {
                if (!out[0].isAfter(in[0])) { err.setText("L'uscita deve essere dopo l'ingresso"); return; }
                for (LocalDate d = in[0]; d.isBefore(out[0]); d = d.plusDays(1)) if (occupancy(stays(e), d) >= places(e)) { err.setText("Posti esauriti la notte del " + TechCard.day(d.toString())); return; }
                JSONObject p = pets.get(sp.getSelectedItemPosition());
                JSONObject d = new JSONObject().put("stayId", Crypto.uuid()).put("customerId", p.optString("customerId")).put("petId", p.optString("id")).put("checkIn", in[0].toString()).put("checkOut", out[0].toString()).put("status", "CONFIRMED");
                if (!notes.getText().toString().trim().isEmpty()) d.put("notes", notes.getText().toString().trim());
                if (m.enqueue("boarding.stay.create", d, "Soggiorno registrato")) { sh.dialog.dismiss(); m.render(); }
            } catch (Exception ex) { err.setText(ex.getMessage()); }
        });
        sh.box.addView(save, lpm(-1, -2, dp(m, 4)));
        m.closeButton(sh);
        sh.dialog.show();
    }
}
