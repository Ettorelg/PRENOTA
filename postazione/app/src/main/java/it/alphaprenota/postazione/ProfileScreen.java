package it.alphaprenota.postazione;

import android.app.AlertDialog;
import android.app.Dialog;
import android.content.Intent;
import android.net.Uri;
import android.text.InputType;
import android.view.Gravity;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

import static it.alphaprenota.postazione.Ui.*;

/**
 * Profilo attività (solo amministratori): come /app/profile della dashboard.
 * Dati pubblici e immagini (logo, copertina, galleria) con l'operazione "business.profile";
 * le foto (galleria del dispositivo o fotocamera) sono ridotte sul dispositivo e caricate su /api/postazioni/media.
 */
final class ProfileScreen {
    private ProfileScreen() {}

    static final int MAX_GALLERY = 12;
    static final String EMAIL = "^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$";
    static final String[] TEXT_KEYS = {"name", "address", "city", "postalCode", "phone", "email", "description", "website", "instagram"};

    static void show(MainActivity m) {
        LinearLayout box = m.scrollPage();
        m.refreshTab = () -> {
            if (box.findFocus() instanceof EditText) return;
            box.removeAllViews();
            fill(m, box);
        };
        m.refreshTab.run();
    }

    static String str(JSONObject p, String k) { return p == null || p.isNull(k) ? "" : p.optString(k); }

    static List<String> gallery(JSONObject p) {
        List<String> out = new ArrayList<>();
        JSONArray a = p == null ? null : p.optJSONArray("galleryKeys");
        if (a != null) for (int i = 0; i < a.length(); i++) if (!a.optString(i).isEmpty()) out.add(a.optString(i));
        return out;
    }

    /** Dati dell'operazione business.profile: testi indicati (o quelli salvati) + immagini. */
    static JSONObject data(JSONObject saved, JSONObject texts, String logo, String cover, List<String> gallery) throws Exception {
        JSONObject d = new JSONObject();
        for (String k : TEXT_KEYS) d.put(k, texts != null && texts.has(k) ? texts.optString(k).trim() : str(saved, k));
        d.put("logoKey", logo == null || logo.isEmpty() ? JSONObject.NULL : logo);
        d.put("coverKey", cover == null || cover.isEmpty() ? JSONObject.NULL : cover);
        d.put("galleryKeys", new JSONArray(gallery));
        return d;
    }

    /** Validazione come il server (null = ok, altrimenti chiave del campo + messaggio). */
    static String[] validate(JSONObject t) {
        if (t.optString("name").trim().length() < 2) return new String[]{"name", "Almeno 2 caratteri"};
        String email = t.optString("email").trim();
        if (!email.isEmpty() && !email.matches(EMAIL)) return new String[]{"email", "Email non valida"};
        int[] max = {120, 160, 80, 16, 30, 200, 800, 200, 100};
        for (int i = 0; i < TEXT_KEYS.length; i++) if (t.optString(TEXT_KEYS[i]).trim().length() > max[i]) return new String[]{TEXT_KEYS[i], "Massimo " + max[i] + " caratteri"};
        return null;
    }

    static void fill(MainActivity m, LinearLayout box) {
        Engine e = m.engine;
        box.addView(text(m, "Profilo attività", 20, TEXT, true), lpm(-1, -2, dp(m, 4)));
        box.addView(text(m, "Dati e immagini mostrati nella pagina pubblica di prenotazione.", 14, MUTED, false));
        JSONObject p = e.profile();
        if (p == null) {
            RemindersScreen.TextView0.empty(m, box, "Il server collegato non gestisce ancora il profilo dalla postazione: aggiorna il server o usa la dashboard online.");
            HomeScreen.shareSection(m, box);
            return;
        }

        // ---- dati pubblici
        LinearLayout c = vbox(m);
        card(m, c);
        c.addView(text(m, "Dati pubblici", 17, TEXT, true));
        EditText name = m.field(c, "Nome attività", str(p, "name"), MainActivity.T_TEXT | InputType.TYPE_TEXT_FLAG_CAP_WORDS);
        EditText address = m.field(c, "Indirizzo", str(p, "address"), MainActivity.T_TEXT | InputType.TYPE_TEXT_VARIATION_POSTAL_ADDRESS);
        Grid g1 = new Grid(m, 220, 8, 2);
        LinearLayout a1 = vbox(m), a2 = vbox(m);
        EditText city = m.field(a1, "Città", str(p, "city"), MainActivity.T_TEXT | InputType.TYPE_TEXT_FLAG_CAP_WORDS);
        EditText cap = m.field(a2, "CAP", str(p, "postalCode"), InputType.TYPE_CLASS_NUMBER);
        g1.addView(a1); g1.addView(a2);
        c.addView(g1, lp(-1, -2));
        Grid g2 = new Grid(m, 220, 8, 2);
        LinearLayout b1 = vbox(m), b2 = vbox(m);
        EditText phone = m.field(b1, "Telefono / WhatsApp", str(p, "phone"), InputType.TYPE_CLASS_PHONE);
        EditText email = m.field(b2, "Email", str(p, "email"), InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS);
        g2.addView(b1); g2.addView(b2);
        c.addView(g2, lp(-1, -2));
        c.addView(m.label("Descrizione dell'attività"));
        EditText desc = input(m, "Descrizione dell'attività", InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_MULTI_LINE | InputType.TYPE_TEXT_FLAG_CAP_SENTENCES);
        desc.setSingleLine(false); desc.setMinLines(3); desc.setMaxLines(8); desc.setGravity(Gravity.TOP | Gravity.START);
        desc.setText(str(p, "description"));
        c.addView(desc, lp(-1, -2));
        EditText site = m.field(c, "Sito web", str(p, "website"), InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        EditText insta = m.field(c, "Instagram", str(p, "instagram"), InputType.TYPE_CLASS_TEXT);
        EditText[] fields = {name, address, city, cap, phone, email, desc, site, insta};
        name.setTag("profile-name");
        Button save = primary(m, "Salva profilo");
        save.setTag("profile-save");
        save.setOnClickListener(v -> {
            try {
                JSONObject t = new JSONObject();
                for (int i = 0; i < TEXT_KEYS.length; i++) t.put(TEXT_KEYS[i], fields[i].getText().toString().trim());
                String[] err = validate(t);
                if (err != null) {
                    for (int i = 0; i < TEXT_KEYS.length; i++) if (TEXT_KEYS[i].equals(err[0])) { fields[i].setError(err[1]); fields[i].requestFocus(); }
                    return;
                }
                JSONObject cur = e.profile();
                box.clearFocus();
                m.enqueue("business.profile", data(cur, t, str(cur, "logoKey"), str(cur, "coverKey"), gallery(cur)), "Profilo salvato");
            } catch (Exception ex) { m.toast(ex.getMessage()); }
        });
        c.addView(save, lpm(-1, -2, dp(m, 8)));
        box.addView(c, lpm(-1, -2, dp(m, 4)));

        // ---- immagini
        boolean uploads = p.optBoolean("mediaUploads", true);
        LinearLayout im = vbox(m);
        card(m, im);
        im.addView(text(m, "Immagini", 17, TEXT, true));
        im.addView(text(m, "JPG ridotte automaticamente prima dell'invio. Le modifiche alle immagini si salvano subito.", 13, MUTED, false));
        if (!uploads) im.addView(text(m, "Archivio immagini non configurato sul server: il caricamento non è disponibile.", 14, DANGER, false));
        mediaRow(m, im, "Logo dell'attività", "logo", str(p, "logoKey"), uploads, key -> saveMedia(m, key, null, null, false));
        mediaRow(m, im, "Immagine copertina", "cover", str(p, "coverKey"), uploads, key -> saveMedia(m, null, key, null, false));

        List<String> gal = gallery(p);
        im.addView(m.label("Galleria (" + gal.size() + "/" + MAX_GALLERY + ")"));
        Grid grid = new Grid(m, 120, 8, 6);
        grid.setTag("profile-gallery");
        for (int i = 0; i < gal.size(); i++) {
            final int idx = i;
            LinearLayout cell = vbox(m);
            cell.addView(thumb(m, gal.get(i), 150, 110), lp(-1, dp(m, 110)));
            LinearLayout tools = hbox(m);
            Button left = m.compact(secondary(m, "\u25C0")), right = m.compact(secondary(m, "\u25B6")), del = m.compact(secondary(m, "\u2715"));
            left.setContentDescription("Sposta prima"); right.setContentDescription("Sposta dopo"); del.setContentDescription("Elimina foto");
            del.setTag("gallery-del:" + i);
            left.setEnabled(i > 0); left.setAlpha(i > 0 ? 1f : 0.35f);
            right.setEnabled(i < gal.size() - 1); right.setAlpha(i < gal.size() - 1 ? 1f : 0.35f);
            left.setOnClickListener(v -> { List<String> l = gallery(e.profile()); if (idx > 0 && idx < l.size()) { l.add(idx - 1, l.remove(idx)); saveMedia(m, null, null, l, true); } });
            right.setOnClickListener(v -> { List<String> l = gallery(e.profile()); if (idx < l.size() - 1) { l.add(idx + 1, l.remove(idx)); saveMedia(m, null, null, l, true); } });
            del.setOnClickListener(v -> m.confirm("Elimina foto", "Togliere questa foto dalla galleria?", "Elimina", () -> {
                List<String> l = gallery(e.profile()); if (idx < l.size()) { l.remove(idx); saveMedia(m, null, null, l, true); }
            }));
            tools.addView(left, weight(1)); tools.addView(gap(m, 4)); tools.addView(right, weight(1)); tools.addView(gap(m, 4)); tools.addView(del, weight(1));
            cell.addView(tools, lpm(-1, -2, 0));
            grid.addView(cell);
        }
        if (!gal.isEmpty()) im.addView(grid, lpm(-1, -2, dp(m, 2)));
        else im.addView(text(m, "Nessuna foto in galleria.", 14, MUTED, false));
        if (gal.size() < MAX_GALLERY) {
            Button add = secondary(m, "+ Aggiungi foto alla galleria");
            add.setTag("gallery-add");
            add.setEnabled(uploads); add.setAlpha(uploads ? 1f : 0.45f);
            add.setOnClickListener(v -> pick(m, "gallery", key -> { List<String> l = gallery(e.profile()); if (!l.contains(key)) l.add(key); saveMedia(m, null, null, l, true); }));
            im.addView(add, lpm(-1, -2, dp(m, 4)));
        }
        box.addView(im, lpm(-1, -2, dp(m, 4)));

        // ---- pagina pubblica
        HomeScreen.shareSection(m, box);
        String url = e.bookingUrl();
        if (url != null) {
            Button open = secondary(m, "Apri la pagina pubblica");
            open.setOnClickListener(v -> { try { m.startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url))); } catch (Exception ex) { m.toast("Nessun browser disponibile"); } });
            box.addView(open, lpm(-1, -2, dp(m, 4)));
        }
    }

    interface KeyCallback { void done(String key); }

    static void mediaRow(MainActivity m, LinearLayout parent, String label, String kind, String key, boolean uploads, KeyCallback saved) {
        parent.addView(m.label(label));
        LinearLayout row = hbox(m);
        row.addView(thumb(m, key.isEmpty() ? null : key, 120, 72), lp(dp(m, 120), dp(m, 72)));
        LinearLayout bs = vbox(m);
        Button change = m.compact(secondary(m, key.isEmpty() ? "Carica" : "Cambia"));
        change.setTag("media-" + kind);
        change.setEnabled(uploads); change.setAlpha(uploads ? 1f : 0.45f);
        change.setOnClickListener(v -> pick(m, kind, saved::done));
        bs.addView(change, lp(-1, -2));
        if (!key.isEmpty()) {
            Button rm = m.compact(secondary(m, "Rimuovi"));
            rm.setTag("media-remove-" + kind);
            rm.setOnClickListener(v -> m.confirm("Rimuovi immagine", "Togliere " + label.toLowerCase(java.util.Locale.ITALY) + " dalla pagina pubblica?", "Rimuovi", () -> saved.done("")));
            bs.addView(rm, lpm(-1, -2, 0));
            ((LinearLayout.LayoutParams) rm.getLayoutParams()).topMargin = dp(m, 6);
        }
        LinearLayout.LayoutParams bp = weight(1); bp.leftMargin = dp(m, 12);
        row.addView(bs, bp);
        parent.addView(row, lpm(-1, -2, 0));
    }

    /** Anteprima (caricata in background dal server, con segnaposto). */
    static FrameLayout thumb(MainActivity m, String key, int wDp, int hDp) {
        FrameLayout f = new FrameLayout(m);
        f.setBackground(round(BG, dp(m, 10), dp(m, 1), LINE));
        TextView ph = text(m, key == null ? "Nessuna immagine" : "Caricamento…", 12, MUTED, false);
        ph.setGravity(Gravity.CENTER);
        f.addView(ph, new FrameLayout.LayoutParams(-1, -1));
        if (key == null) return f;
        ImageView iv = new ImageView(m);
        iv.setScaleType(ImageView.ScaleType.CENTER_CROP);
        iv.setClipToOutline(true);
        iv.setBackground(round(WHITE, dp(m, 10), 0, 0));
        f.addView(iv, new FrameLayout.LayoutParams(-1, -1));
        m.engine.thumbnail(key, Math.max(dp(m, wDp), dp(m, hDp)), (b, err) -> {
            if (b != null) { iv.setImageBitmap(b); ph.setVisibility(android.view.View.GONE); }
            else ph.setText("Anteprima non disponibile");
        });
        return f;
    }

    /** Salva subito le immagini mantenendo i testi già salvati. */
    static void saveMedia(MainActivity m, String logo, String cover, List<String> gal, boolean galleryChanged) {
        try {
            JSONObject cur = m.engine.profile();
            m.enqueue("business.profile", data(cur, null, logo != null ? logo : str(cur, "logoKey"), cover != null ? cover : str(cur, "coverKey"), galleryChanged ? gal : gallery(cur)), "Immagini aggiornate");
        } catch (Exception ex) { m.toast(ex.getMessage()); }
    }

    /** Scelta dell'origine: galleria del dispositivo o fotocamera; poi riduzione e caricamento con avanzamento. */
    static void pick(MainActivity m, String kind, KeyCallback cb) {
        String[] options = {"Scegli dalla galleria", "Scatta una foto"};
        m.track(new AlertDialog.Builder(m).setTitle("Aggiungi immagine").setItems(options, (d, which) -> {
            if (which == 0) {
                Intent i = new Intent(Intent.ACTION_GET_CONTENT).setType("image/*").addCategory(Intent.CATEGORY_OPENABLE)
                        .putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"image/jpeg", "image/png", "image/webp"});
                m.startForResult(Intent.createChooser(i, "Scegli un'immagine"), (res, data) -> {
                    if (res == android.app.Activity.RESULT_OK && data != null && data.getData() != null) process(m, kind, data.getData(), cb);
                });
            } else {
                Uri out = PhotoProvider.uri(m);
                //noinspection ResultOfMethodCallIgnored
                PhotoProvider.file(m).delete();
                Intent i = new Intent(android.provider.MediaStore.ACTION_IMAGE_CAPTURE).putExtra(android.provider.MediaStore.EXTRA_OUTPUT, out)
                        .addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                i.setClipData(android.content.ClipData.newRawUri("", out));
                m.startForResult(i, (res, data) -> {
                    if (res == android.app.Activity.RESULT_OK && PhotoProvider.file(m).length() > 0) process(m, kind, Uri.fromFile(PhotoProvider.file(m)), cb);
                });
            }
        }).setNegativeButton("Annulla", null).show());
    }

    static void process(MainActivity m, String kind, Uri uri, KeyCallback cb) {
        Dialog d = new Dialog(m);
        LinearLayout box = vbox(m);
        card(m, box);
        TextView msg = text(m, "Preparazione immagine…", 16, TEXT, false);
        box.addView(msg);
        ProgressBar bar = new ProgressBar(m, null, android.R.attr.progressBarStyleHorizontal);
        bar.setTag("upload-progress");
        bar.setMax(100);
        bar.setIndeterminate(true);
        box.addView(bar, lpm(-1, -2, dp(m, 8)));
        d.setContentView(box);
        d.setCancelable(false);
        m.track(d).show();
        new Thread(() -> {
            byte[] jpeg;
            try {
                jpeg = "file".equals(uri.getScheme()) ? ImageTools.prepare(ImageTools.readAll(new java.io.FileInputStream(uri.getPath())), ImageTools.maxSide(kind))
                        : ImageTools.prepare(m.getContentResolver(), uri, ImageTools.maxSide(kind));
            } catch (Throwable ex) {
                m.runOnUiThread(() -> { d.dismiss(); m.alert("Immagine non valida", ex.getMessage() == null ? "Impossibile leggere l'immagine." : ex.getMessage()); });
                return;
            }
            final int kb = Math.max(1, jpeg.length / 1024);
            m.runOnUiThread(() -> { msg.setText("Caricamento (" + kb + " KB)…"); bar.setIndeterminate(false); bar.setProgress(0); });
            String petId = kind.startsWith("pet:") ? kind.substring(4) : null;
            m.engine.uploadImage(jpeg, petId != null ? "pet.jpg" : kind + ".jpg", petId, (sent, total) -> m.runOnUiThread(() -> bar.setProgress((int) (sent * 100 / Math.max(1, total)))), (key, err) -> {
                d.dismiss();
                if (err != null) { m.alert("Caricamento non riuscito", MainActivity.friendly(err)); return; }
                cb.done(key);
            });
        }, "image-upload").start();
    }
}
