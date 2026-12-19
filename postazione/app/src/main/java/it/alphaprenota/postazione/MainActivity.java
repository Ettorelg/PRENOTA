package it.alphaprenota.postazione;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.DatePickerDialog;
import android.app.Dialog;
import android.app.ProgressDialog;
import android.content.Intent;
import android.graphics.Typeface;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.text.Editable;
import android.text.InputType;
import android.text.TextWatcher;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowManager;
import android.widget.ArrayAdapter;
import android.widget.Button;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.GridLayout;
import android.widget.HorizontalScrollView;
import android.widget.LinearLayout;
import android.widget.RadioButton;
import android.widget.RadioGroup;
import android.widget.ScrollView;
import android.widget.Spinner;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

import static it.alphaprenota.postazione.Ui.*;

/** Unica Activity: attivazione, blocco operatore, area di lavoro a schede. Viste costruite da codice. */
public class MainActivity extends Activity {
    static final DateTimeFormatter HM = DateTimeFormatter.ofPattern("HH:mm", Locale.ITALY);
    static final DateTimeFormatter DAY = DateTimeFormatter.ofPattern("EEEE d MMMM yyyy", Locale.ITALY);

    Engine engine;
    FrameLayout root;
    final Handler handler = new Handler(Looper.getMainLooper());
    final Runnable onChange = this::onEngineChanged;
    final List<Dialog> dialogs = new ArrayList<>();

    String screen = "";
    String tab = "home";
    LocalDate day;
    /** Vista agenda: "day" (colonne per collaboratore), "week" (elenco 7 giorni), "month" (giorni del mese con conteggi). */
    String agendaView = "day";
    TextView syncChip;
    FrameLayout content;
    Runnable refreshTab;

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        engine = Engine.get(this);
        getWindow().setStatusBarColor(BRAND);
        if (android.os.Build.VERSION.SDK_INT >= 28) {
            WindowManager.LayoutParams wl = getWindow().getAttributes();
            wl.layoutInDisplayCutoutMode = (android.os.Build.VERSION.SDK_INT >= 30 ? WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS : WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES);
            getWindow().setAttributes(wl);
        }
        root = new FrameLayout(this);
        root.setBackgroundColor(BG);
        // contenuti fuori dal notch: padding pari alle zone sicure del ritaglio (le barre di sistema sono nascoste)
        // la finestra disegna fino ai bordi (anche sotto il notch): barra e sfondo a tutta larghezza,
        // solo i contenuti interattivi rientrano della zona sicura del ritaglio
        root.setOnApplyWindowInsetsListener((v, in) -> {
            android.view.DisplayCutout c = in.getDisplayCutout();
            int[] n = c == null ? new int[4] : new int[]{c.getSafeInsetLeft(), c.getSafeInsetTop(), c.getSafeInsetRight(), c.getSafeInsetBottom()};
            if (!java.util.Arrays.equals(n, cut)) { cut = n; applyCutout(); }
            return in;
        });
        setContentView(root);
        immersive();
        engine.addListener(onChange);
        render();
        handler.postDelayed(updateTick, 5_000);
    }

    // ------------------------------------------------------------ aggiornamento in-app
    static final long UPDATE_CHECK_MS = 4 * 3600_000L;
    AppUpdateUi updater;
    AppUpdateUi updater() {
        String url = engine.updateManifestUrl();
        if (updater == null || !url.equals(updater.manifestUrl())) updater = new AppUpdateUi(this, url, engine::updateDeferReason);
        return updater;
    }
    final Runnable updateTick = new Runnable() { public void run() {
        if (!"robolectric".equals(android.os.Build.FINGERPRINT)) updater().check(false);
        handler.postDelayed(this, UPDATE_CHECK_MS);
    } };

    @Override protected void onDestroy() { engine.removeListener(onChange); handler.removeCallbacksAndMessages(null); clockHandler.removeCallbacksAndMessages(null); super.onDestroy(); }
    int[] cut = new int[4];
    View cutBar, cutBody;

    /** Rientro dal notch: la barra marrone si estende sotto il ritaglio ma i suoi controlli no; il corpo rientra con sfondo uguale. */
    void applyCutout() {
        if (cutBar != null) cutBar.setPadding(barBase[0] + cut[0], barBase[1] + cut[1], barBase[2] + cut[2], barBase[3]);
        if (cutBody != null) cutBody.setPadding(cut[0], 0, cut[2], cut[3]);
        if (drawer != null) drawer.setPadding(cut[0], 0, 0, cut[3]);
    }
    int[] barBase = new int[4];

    /** Schermo intero "sticky immersive": barre di stato e navigazione nascoste, ricompaiono con uno swipe dal bordo. */
    @SuppressWarnings("deprecation")
    void immersive() {
        Window w = getWindow();
        if (android.os.Build.VERSION.SDK_INT >= 30) {
            w.setDecorFitsSystemWindows(false);
            android.view.WindowInsetsController c = w.getInsetsController();
            if (c != null) {
                c.hide(android.view.WindowInsets.Type.systemBars());
                c.setSystemBarsBehavior(android.view.WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            }
        } else {
            w.getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                    | View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
        }
    }

    @Override public void onWindowFocusChanged(boolean focus) { super.onWindowFocusChanged(focus); if (focus) immersive(); }

    @Override public void onConfigurationChanged(android.content.res.Configuration c) {
        super.onConfigurationChanged(c);
        immersive();
        if ("main".equals(screen)) render();
    }

    @SuppressWarnings("deprecation")
    @Override public void onBackPressed() {
        if (drawerOpen) { setDrawer(false); return; }
        super.onBackPressed();
    }

    // ---------------------------------------------------------------- risultati di altre app (foto)
    interface ResultHandler { void handle(int resultCode, android.content.Intent data); }
    static final int REQ_EXTERNAL = 4201;
    ResultHandler pendingResult;

    void startForResult(android.content.Intent i, ResultHandler h) {
        pendingResult = h;
        try { startActivityForResult(i, REQ_EXTERNAL); }
        catch (Exception e) { pendingResult = null; toast("Nessuna app disponibile per questa azione"); }
    }

    @Override protected void onActivityResult(int requestCode, int resultCode, android.content.Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQ_EXTERNAL && pendingResult != null) { ResultHandler h = pendingResult; pendingResult = null; h.handle(resultCode, data); }
    }

    @Override protected void onResume() { super.onResume(); immersive(); wifiLock(true); engine.startLoop(); engine.syncAsync(null); }
    @Override protected void onPause() { wifiLock(false); super.onPause(); }

    private android.net.wifi.WifiManager.WifiLock wifiLock;
    /** Tiene il Wi-Fi sveglio mentre la postazione è in primo piano: senza, dopo un periodo fermo
     *  il tablet può perdere per qualche secondo il registratore in rete locale (prova reale su Axon Dado). */
    private void wifiLock(boolean on) {
        try {
            if (on) {
                if (wifiLock == null) {
                    android.net.wifi.WifiManager wm = (android.net.wifi.WifiManager) getApplicationContext().getSystemService(WIFI_SERVICE);
                    if (wm == null) return;
                    int mode = android.os.Build.VERSION.SDK_INT >= 29 ? android.net.wifi.WifiManager.WIFI_MODE_FULL_LOW_LATENCY : android.net.wifi.WifiManager.WIFI_MODE_FULL_HIGH_PERF;
                    wifiLock = wm.createWifiLock(mode, "AlphaPostazione:fiscal");
                    wifiLock.setReferenceCounted(false);
                }
                if (!wifiLock.isHeld()) wifiLock.acquire();
            } else if (wifiLock != null && wifiLock.isHeld()) wifiLock.release();
        } catch (RuntimeException ignored) { }
    }

    // Nessun blocco automatico a tempo (0.10.0): l'operatore resta collegato finché preme "Blocca" o cambia operatore.

    String wantedScreen() {
        if (!engine.activated()) return "activation";
        if (engine.operator() == null) return "lock";
        return "main";
    }

    String renderedOperator = "";

    String operatorKey() { JSONObject o = engine.operator(); return o == null ? "" : o.optString("id") + "|" + o.optString("permissions") + "|" + o.optBoolean("admin"); }

    void render() {
        screen = wantedScreen();
        renderedOperator = operatorKey();
        root.removeAllViews();
        refreshTab = null; syncChip = null; cutBar = null; cutBody = null;
        if (screen.equals("activation")) root.addView(activationView());
        else if (screen.equals("lock")) root.addView(lockView());
        else root.addView(mainView());
        // la barra "Annulla" sopravvive ai ridisegni completi (rotazione) ma non al cambio operatore
        if (undoView != null) { if (screen.equals("main")) root.addView(undoView); else undoView = null; }
        applyCutout();
    }

    void onEngineChanged() {
        if (updater != null) updater.resumeDeferred();
        if (!screen.equals(wantedScreen())) { closeDialogs(); render(); return; }
        if (screen.equals("lock")) { render(); return; }
        if (screen.equals("main") && !renderedOperator.equals(operatorKey())) { closeDialogs(); render(); return; } // operatore o permessi cambiati
        if (screen.equals("main")) {
            updateChip();
            if (refreshTab != null) refreshTab.run();
            List<String> errors = engine.takeOperationErrors();
            if (!errors.isEmpty()) {
                boolean conflict = false;
                for (String x : errors) if (x.contains("modificato") || x.contains("in conflitto")) conflict = true;
                alert(conflict ? "Dati cambiati su un'altra postazione" : "Operazioni rifiutate dal server",
                        String.join("\n", errors) + (conflict ? "\n\nL'agenda è stata aggiornata con i dati attuali: ricontrolla e ripeti la modifica se serve." : ""));
            }
        }
    }

    void closeDialogs() { for (Dialog d : new ArrayList<>(dialogs)) try { d.dismiss(); } catch (Exception ignored) {} dialogs.clear(); }

    Dialog track(Dialog d) { dialogs.add(d); d.setOnDismissListener(x -> dialogs.remove(d)); return d; }

    void toast(String s) { Toast.makeText(this, s, Toast.LENGTH_LONG).show(); }

    void alert(String title, String msg) { track(new AlertDialog.Builder(this).setTitle(title).setMessage(msg).setPositiveButton("OK", null).show()); }

    void confirm(String title, String msg, String yes, Runnable action) {
        track(new AlertDialog.Builder(this).setTitle(title).setMessage(msg).setNegativeButton("Indietro", null).setPositiveButton(yes, (d, w) -> action.run()).show());
    }

    // ================================================================ attivazione
    View activationView() {
        ScrollView sv = new ScrollView(this);
        cutBody = sv;
        LinearLayout box = vbox(this);
        int pad = dp(this, 24);
        box.setPadding(pad, pad, pad, pad);
        box.setGravity(Gravity.CENTER_HORIZONTAL);
        LinearLayout form = vbox(this);
        card(this, form);
        form.addView(text(this, "Alpha Prenota · Postazione", 26, BRAND, true));
        form.addView(text(this, "Inserisci il codice generato dal titolare in dashboard › Dispositivi (valido 10 minuti).", 15, MUTED, false));
        form.addView(gap(this, 16));
        EditText code = input(this, "Codice di attivazione (es. ABCD-1234)", InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_CHARACTERS);
        EditText name = input(this, "Nome postazione (es. Cassa reception)", InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_SENTENCES);
        String saved = engine.db.get("device_name");
        name.setText(saved == null ? android.os.Build.MODEL : saved);
        EditText url = input(this, "Indirizzo server", InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        url.setText(engine.baseUrl());
        url.setVisibility(View.GONE);
        TextView advanced = text(this, "Avanzate", 14, MUTED, false);
        advanced.setPadding(0, dp(this, 12), 0, dp(this, 12));
        advanced.setOnClickListener(v -> url.setVisibility(url.getVisibility() == View.VISIBLE ? View.GONE : View.VISIBLE));
        TextView error = text(this, "", 15, DANGER, false);
        Button go = primary(this, "Attiva postazione");
        form.addView(code, lpm(-1, -2, dp(this, 4)));
        form.addView(name, lpm(-1, -2, dp(this, 4)));
        form.addView(advanced);
        form.addView(url, lpm(-1, -2, dp(this, 4)));
        form.addView(error);
        form.addView(go, lpm(-1, -2, dp(this, 4)));
        if (engine.leaseError != null && engine.leaseError.contains("revocata")) error.setText("Questa postazione è stata revocata: richiedi un nuovo codice.");
        go.setOnClickListener(v -> {
            String c = code.getText().toString().trim(), n = name.getText().toString().trim();
            if (c.isEmpty() || n.isEmpty()) { error.setText("Inserisci codice e nome postazione"); return; }
            go.setEnabled(false); error.setText(""); go.setText("Attivazione in corso…");
            engine.activate(url.getText().toString(), c, n, (x, e) -> {
                go.setEnabled(true); go.setText("Attiva postazione");
                if (e != null) error.setText(e instanceof java.io.IOException ? "Server non raggiungibile: controlla la connessione e riprova" : e.getMessage());
                else render();
            });
        });
        box.addView(form, new LinearLayout.LayoutParams(Math.min(dp(this, 520), getResources().getDisplayMetrics().widthPixels - 2 * pad), -2));
        sv.addView(box);
        return sv;
    }

    // ================================================================ blocco / login operatore
    View lockView() {
        LinearLayout box = vbox(this);
        box.addView(topBar(false));
        ScrollView sv = new ScrollView(this);
        LinearLayout body = vbox(this);
        int pad = dp(this, 24);
        body.setPadding(pad, pad, pad, pad);
        sv.addView(body);
        box.addView(sv, new LinearLayout.LayoutParams(-1, 0, 1));
        cutBody = sv;
        body.addView(text(this, "Chi sta lavorando?", 24, TEXT, true));
        if (!engine.leaseValid()) {
            body.addView(text(this, engine.leaseError == null ? "Licenza non valida" : engine.leaseError, 16, DANGER, false));
        }
        JSONArray ops = engine.list("operators");
        if (!engine.hasSnapshot()) {
            body.addView(text(this, engine.syncing ? "Prima sincronizzazione in corso…" : "Dati non ancora scaricati. " + (engine.lastSyncError == null ? "" : engine.lastSyncError), 16, MUTED, false));
            Button retry = secondary(this, "Sincronizza ora");
            retry.setOnClickListener(v -> engine.syncAsync(null));
            body.addView(retry, lpm(-2, -2, dp(this, 8)));
            return box;
        }
        if (ops.length() == 0) body.addView(text(this, "Nessun operatore: crealo in dashboard › Operatori.", 16, MUTED, false));
        body.addView(text(this, "Tocca il tuo nome e inserisci il PIN.", 16, MUTED, false));
        GridLayout grid = new GridLayout(this);
        int cols = Math.max(2, getResources().getDisplayMetrics().widthPixels / dp(this, 220));
        grid.setColumnCount(cols);
        // ultimo operatore per primo (cambio turno più rapido), poi in ordine alfabetico come arrivano dal server
        String last = engine.db.get("last_operator");
        List<JSONObject> list = new ArrayList<>();
        for (int i = 0; i < ops.length(); i++) { JSONObject op = ops.optJSONObject(i); if (op != null) { if (op.optString("id").equals(last)) list.add(0, op); else list.add(op); } }
        for (JSONObject op : list) {
            LinearLayout tile = vbox(this);
            tile.setTag("operator:" + op.optString("name"));
            tile.setGravity(Gravity.CENTER);
            tile.setPadding(dp(this, 10), dp(this, 14), dp(this, 10), dp(this, 14));
            boolean lastOne = op.optString("id").equals(last);
            tile.setBackground(new android.graphics.drawable.RippleDrawable(android.content.res.ColorStateList.valueOf(0x22000000), round(WHITE, dp(this, 14), dp(this, lastOne ? 2 : 1), lastOne ? BRAND : LINE), null));
            TextView avatar = text(this, initials(op.optString("name")), 22, WHITE, true);
            avatar.setGravity(Gravity.CENTER);
            avatar.setBackground(round(op.optBoolean("admin") ? BRAND : INFO, dp(this, 28), 0, 0));
            tile.addView(avatar, new LinearLayout.LayoutParams(dp(this, 56), dp(this, 56)));
            TextView n = text(this, op.optString("name"), 18, TEXT, true);
            n.setGravity(Gravity.CENTER); n.setSingleLine(true); n.setEllipsize(android.text.TextUtils.TruncateAt.END);
            n.setPadding(0, dp(this, 8), 0, 0);
            tile.addView(n, lp(-1, -2));
            TextView role = text(this, roleLabel(op) + (lastOne ? " · ultimo accesso" : ""), 13, MUTED, false);
            role.setGravity(Gravity.CENTER); role.setSingleLine(true);
            tile.addView(role, lp(-1, -2));
            GridLayout.LayoutParams p = new GridLayout.LayoutParams(GridLayout.spec(GridLayout.UNDEFINED), GridLayout.spec(GridLayout.UNDEFINED, 1f));
            p.width = 0; p.setMargins(dp(this, 6), dp(this, 6), dp(this, 6), dp(this, 6));
            tile.setOnClickListener(v -> pinPad(op));
            grid.addView(tile, p);
        }
        body.addView(grid, lp(-1, -2));
        return box;
    }

    static String initials(String name) {
        String[] p = name.trim().split("\\s+");
        String s = p.length == 0 || p[0].isEmpty() ? "?" : p[0].substring(0, 1) + (p.length > 1 && !p[1].isEmpty() ? p[1].substring(0, 1) : "");
        return s.toUpperCase(Locale.ITALY);
    }

    /** Ruolo leggibile (come i profili operatore di AlphaMenu): Titolare, Cassa, Agenda, Sola lettura. */
    static String roleLabel(JSONObject op) {
        if (op.optBoolean("admin")) return "Titolare";
        JSONArray p = op.optJSONArray("permissions");
        String all = p == null ? "" : p.toString();
        List<String> r = new ArrayList<>();
        if (all.contains("\"agenda.edit\"")) r.add("Agenda");
        if (all.contains("\"cassa.incassa\"")) r.add("Cassa");
        if (all.contains("\"magazzino\"")) r.add("Magazzino");
        if (all.contains("\"chiusure\"")) r.add("Chiusura");
        return r.isEmpty() ? "Sola consultazione" : android.text.TextUtils.join(" · ", r);
    }

    /** Area utile della finestra in pixel (schermo intero, meno il ritaglio). */
    int[] usable() {
        android.util.DisplayMetrics dm = getResources().getDisplayMetrics();
        return new int[]{dm.widthPixels - cut[0] - cut[2], dm.heightPixels - cut[1] - cut[3]};
    }

    /** Tastierino PIN: sta sempre nello schermo. Su schermi bassi (orizzontale) nome/punti a sinistra e tasti a destra. */
    void pinPad(JSONObject op) {
        if (!engine.leaseValid()) { alert("Licenza", engine.leaseError + "\n\nCollega la postazione a Internet per rinnovarla."); return; }
        Dialog d = track(new Dialog(this));
        d.requestWindowFeature(Window.FEATURE_NO_TITLE);
        int[] u = usable();
        int availH = u[1] - dp(this, 24); // margini della finestra
        boolean side = u[0] > u[1] || availH < dp(this, 560);
        LinearLayout box = side ? hbox(this) : vbox(this);
        card(this, box);
        int padV = dp(this, side ? 10 : 14);
        box.setPadding(dp(this, 16), padV, dp(this, 16), padV);
        box.setGravity(Gravity.CENTER);
        LinearLayout info = vbox(this);
        info.setGravity(Gravity.CENTER_HORIZONTAL);
        TextView name = text(this, op.optString("name"), side ? 20 : 22, TEXT, true);
        name.setGravity(Gravity.CENTER);
        info.addView(name, lp(-1, -2));
        TextView dots = text(this, "", side ? 26 : 32, BRAND, true);
        dots.setTag("pin-dots");
        dots.setGravity(Gravity.CENTER);
        dots.setSingleLine(true);
        TextView msg = text(this, "Inserisci il PIN", 15, MUTED, false);
        msg.setGravity(Gravity.CENTER);
        info.addView(dots, lp(-1, dp(this, side ? 44 : 56)));
        info.addView(msg, lp(-1, -2));
        // tasti dimensionati sull'altezza disponibile: 4 righe + (in verticale) l'intestazione
        int gapK = dp(this, side ? 3 : 4);
        int header = side ? 0 : dp(this, 130);
        int keyH = Math.max(dp(this, 40), Math.min(dp(this, 72), (availH - 2 * padV - header) / 4 - 2 * gapK));
        int keyW = Math.min(dp(this, 96), Math.max(dp(this, 64), keyH * 5 / 4));
        StringBuilder pin = new StringBuilder();
        GridLayout g = new GridLayout(this);
        g.setColumnCount(3);
        String[] keys = {"1", "2", "3", "4", "5", "6", "7", "8", "9", "C", "0", "OK"};
        Runnable show = () -> { StringBuilder s = new StringBuilder(); for (int i = 0; i < pin.length(); i++) s.append("● "); dots.setText(s.toString().trim()); };
        for (String k : keys) {
            Button b = k.equals("OK") ? primary(this, k) : secondary(this, k);
            b.setTag("pin-" + k);
            b.setTextSize(keyH < dp(this, 56) ? 20 : 24);
            b.setMinHeight(0); b.setMinimumHeight(0); b.setMinWidth(0); b.setMinimumWidth(0);
            b.setPadding(0, 0, 0, 0);
            GridLayout.LayoutParams p = new GridLayout.LayoutParams();
            p.width = keyW; p.height = keyH;
            p.setMargins(gapK, gapK, gapK, gapK);
            b.setOnClickListener(v -> {
                if (k.equals("C")) { pin.setLength(0); show.run(); return; }
                if (!k.equals("OK")) { if (pin.length() < 12) pin.append(k); show.run(); return; }
                if (pin.length() == 0) return;
                msg.setText("Verifica…");
                b.setEnabled(false);
                engine.checkPin(op, pin.toString(), (ok, e) -> {
                    b.setEnabled(true);
                    if (Boolean.TRUE.equals(ok)) { d.dismiss(); engine.db.put("last_operator", op.optString("id")); engine.login(op); }
                    else { pin.setLength(0); show.run(); msg.setText(e != null ? e.getMessage() : "PIN errato"); msg.setTextColor(DANGER); }
                });
            });
            g.addView(b, p);
        }
        if (side) {
            box.addView(info, new LinearLayout.LayoutParams(dp(this, 200), -2));
            box.addView(gap(this, 12));
            box.addView(g);
        } else {
            box.addView(info, lp(-1, -2));
            box.addView(g);
        }
        // ripiego: se comunque non entra, si scorre
        ScrollView sv = new ScrollView(this);
        sv.setFillViewport(false);
        sv.addView(box);
        d.setContentView(sv);
        fitDialog(d);
        d.show();
    }

    /** Finestre di dialogo a schermo intero (niente barre di sistema), altezza limitata allo schermo. */
    @SuppressWarnings("deprecation")
    void fitDialog(Dialog d) { fitDialog(d, null); }

    @SuppressWarnings("deprecation")
    void fitDialog(Dialog d, Runnable onShow) {
        Window w = d.getWindow();
        if (w == null) return;
        w.setFlags(WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE, WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE);
        w.getDecorView().setSystemUiVisibility(getWindow().getDecorView().getSystemUiVisibility());
        if (android.os.Build.VERSION.SDK_INT >= 28) w.getAttributes().layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
        d.setOnShowListener(x -> {
            if (onShow != null) onShow.run();
            w.clearFlags(WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE);
            if (android.os.Build.VERSION.SDK_INT >= 30) {
                android.view.WindowInsetsController c = w.getInsetsController();
                if (c != null) { c.hide(android.view.WindowInsets.Type.systemBars()); c.setSystemBarsBehavior(android.view.WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE); }
            }
        });
    }

    // ================================================================ area di lavoro
    View topBar(boolean withLock) { return topBar(withLock, false); }

    /** Altezza della barra: compatta sui telefoni, più alta e leggibile sui tablet (sw >= 600dp). */
    int barHeightDp() { return tablet(this) ? 60 : 44; }

    TextView clock;
    final android.os.Handler clockHandler = new android.os.Handler(android.os.Looper.getMainLooper());
    final Runnable clockTick = new Runnable() { public void run() {
        updateClock();
        long now = System.currentTimeMillis();
        clockHandler.postDelayed(this, 60_000 - (now % 60_000) + 50);
    } };

    String nowLabel() { return java.time.ZonedDateTime.now(engine.zone()).format(HM); }

    void updateClock() {
        if (clock != null) clock.setText(nowLabel());
        if (nowLineUpdater != null) nowLineUpdater.run();
    }

    /** Runnable della linea "adesso" dell'agenda (null se non visibile). */
    Runnable nowLineUpdater;

    /** Barra superiore: orologio sempre visibile; con menu=true mostra il pulsante ☰ del cassetto laterale. */
    View topBar(boolean withLock, boolean menu) {
        boolean big = tablet(this);
        int h = barHeightDp();
        LinearLayout bar = hbox(this);
        bar.setBackgroundColor(BRAND);
        bar.setPadding(dp(this, menu ? 2 : 12), 0, dp(this, 6), 0);
        bar.setMinimumHeight(dp(this, h));
        barBase = new int[]{bar.getPaddingLeft(), bar.getPaddingTop(), bar.getPaddingRight(), bar.getPaddingBottom()};
        cutBar = bar;
        if (menu) {
            TextView burger = text(this, "\u2630", big ? 26 : 22, WHITE, true);
            burger.setTag("menu-button");
            burger.setContentDescription("Menu");
            burger.setGravity(Gravity.CENTER);
            burger.setOnClickListener(v -> setDrawer(!drawerOpen));
            bar.addView(burger, lp(dp(this, big ? 56 : 44), dp(this, h)));
        }
        clock = text(this, nowLabel(), big ? 26 : 20, WHITE, true);
        clock.setTag("top-clock");
        clock.setSingleLine(true);
        clock.setPadding(dp(this, menu ? 2 : 0), 0, dp(this, big ? 16 : 10), 0);
        clock.setContentDescription("Ora attuale");
        bar.addView(clock);
        clockHandler.removeCallbacks(clockTick);
        clockHandler.post(clockTick);
        TextView biz = text(this, engine.businessName().isEmpty() ? "Alpha Prenota" : engine.businessName(), big ? 19 : 15, WHITE, true);
        biz.setSingleLine(true);
        biz.setEllipsize(android.text.TextUtils.TruncateAt.END);
        bar.addView(biz, weight(1));
        JSONObject op = engine.operator();
        if (op != null) {
            TextView who = text(this, op.optString("name"), big ? 16 : 13, WHITE, false);
            who.setSingleLine(true);
            who.setEllipsize(android.text.TextUtils.TruncateAt.END);
            who.setMaxWidth(dp(this, 120));
            who.setPadding(dp(this, 6), 0, dp(this, 6), 0);
            bar.addView(who);
        }
        syncChip = text(this, "", big ? 14 : 12, WHITE, false);
        syncChip.setSingleLine(true);
        syncChip.setPadding(dp(this, 8), dp(this, 3), dp(this, 8), dp(this, 3));
        syncChip.setBackground(round(0x33FFFFFF, dp(this, 12), 0, 0));
        syncChip.setOnClickListener(v -> { engine.syncAsync((x, e) -> { if (e != null) toast("Sincronizzazione non riuscita: " + e.getMessage()); }); });
        bar.addView(syncChip);
        updateChip();
        if (withLock) {
            Button lock = button(this, "Blocca", 0x33FFFFFF, WHITE);
            lock.setTextSize(big ? 15 : 13);
            lock.setMinHeight(dp(this, 28)); lock.setMinimumHeight(dp(this, 28));
            lock.setMinWidth(0); lock.setMinimumWidth(0);
            lock.setPadding(dp(this, 10), 0, dp(this, 10), 0);
            lock.setOnClickListener(v -> engine.lock());
            LinearLayout.LayoutParams p = lp(-2, dp(this, big ? 40 : 32)); p.leftMargin = dp(this, 6);
            bar.addView(lock, p);
        }
        return bar;
    }

    void updateChip() {
        if (syncChip == null) return;
        int pending = engine.pendingOps();
        String state = engine.syncing ? "Sincronizzo…" : engine.online ? "● Online" : "● Offline";
        syncChip.setText(state + (pending > 0 ? " · " + pending + " in coda" : ""));
        syncChip.setTextColor(engine.online || engine.syncing ? WHITE : 0xFFFFCDD2);
    }

    /** Sezioni della barra laterale: id, etichetta, visibile per l'operatore corrente. */
    List<String[]> sections() {
        List<String[]> out = new ArrayList<>();
        boolean admin = engine.isAdmin();
        if (engine.can("agenda.view")) { out.add(new String[]{"home", "Oggi"}); out.add(new String[]{"agenda", "Agenda"}); }
        if (engine.can("agenda.view")) {
            int n = engine.list("rescheduleRequests").length() + engine.list("waitlist").length();
            out.add(new String[]{"richieste", n > 0 ? "Richieste (" + n + ")" : "Richieste"});
        }
        if (engine.can("clienti.view")) out.add(new String[]{"clienti", engine.label("customers", "Clienti")});
        if (engine.can("agenda.view") && Pets.boarding(engine)) out.add(new String[]{"pensione", "Pensione"});
        if (engine.can("agenda.view") || admin) out.add(new String[]{"staff", engine.label("staff", "Staff")});
        // cassa (come AlphaMenu: incasso, storico scontrini, chiusura vicini)
        if (engine.can("cassa.incassa")) out.add(new String[]{"sospesi", "Cassa"});
        if (ReceiptsScreen.visible(engine)) out.add(new String[]{"scontrini", "Scontrini"});
        if (engine.can("chiusure")) out.add(new String[]{"chiusura", "Chiusura Z"});
        if (engine.can("report.view")) out.add(new String[]{"report", "Report"});
        // gestione
        if (engine.can("magazzino")) out.add(new String[]{"magazzino", "Magazzino"});
        if (admin) out.add(new String[]{"servizi", engine.label("services", "Servizi")});
        if (admin) out.add(new String[]{"fidelity", "Fidelity"});
        if (admin) out.add(new String[]{"promemoria", "Promemoria"});
        if (admin) out.add(new String[]{"profilo", "Profilo attività"});
        if (admin) out.add(new String[]{"moduli", "Moduli"});
        if (engine.can("cassa.fiscale") || admin) out.add(new String[]{"fiscale", "Registratore"});
        return out;
    }

    /** Gruppo della voce di menu (intestazioni del menu laterale). */
    static String sectionGroup(String id) {
        switch (id) {
            case "sospesi": case "scontrini": case "chiusura": case "report": return "Cassa";
            case "magazzino": case "servizi": case "fidelity": case "promemoria": case "profilo": case "moduli": case "fiscale": return "Gestione";
            default: return "Lavoro";
        }
    }

    boolean drawerOpen, railPinned;
    View drawer, scrim;

    /** Menu fisso solo su schermi larghi (>= 900dp, tablet orizzontali); altrimenti cassetto a scomparsa. */
    boolean pinnedRail() { return getResources().getConfiguration().screenWidthDp >= 900; }

    int railWidth() { return dp(this, railPinned ? 168 : 240); }

    View mainView() {
        if (day == null) day = LocalDate.now(engine.zone());
        List<String[]> secs = sections();
        boolean found = false;
        for (String[] x : secs) if (x[0].equals(tab)) found = true;
        if (!found && !secs.isEmpty()) tab = secs.get(0)[0];
        railPinned = pinnedRail();
        drawerOpen = false;
        FrameLayout frame = new FrameLayout(this);
        LinearLayout box = vbox(this);
        box.addView(topBar(true, !railPinned));
        LinearLayout body = hbox(this);
        body.setGravity(Gravity.TOP);
        ScrollView railScroll = new ScrollView(this);
        railScroll.setTag("drawer");
        LinearLayout rail = vbox(this);
        rail.setBackgroundColor(WHITE);
        rail.setPadding(dp(this, 6), dp(this, 8), dp(this, 6), dp(this, 8));
        if (!railPinned) {
            TextView head = text(this, engine.businessName().isEmpty() ? "Alpha Prenota" : engine.businessName(), 18, BRAND, true);
            head.setPadding(dp(this, 14), dp(this, 8), dp(this, 10), dp(this, 10));
            rail.addView(head);
        }
        railScroll.addView(rail);
        railScroll.setBackgroundColor(WHITE);
        String group = null;
        for (String[] x : secs) {
            String g = sectionGroup(x[0]);
            if (!g.equals(group)) {
                group = g;
                TextView gh = text(this, g.toUpperCase(Locale.ITALY), 12, MUTED, true);
                gh.setLetterSpacing(0.08f);
                gh.setPadding(dp(this, 14), dp(this, rail.getChildCount() > 1 ? 14 : 4), dp(this, 10), dp(this, 4));
                rail.addView(gh);
            }
            boolean on = x[0].equals(tab);
            TextView t = text(this, x[1], 16, on ? WHITE : TEXT, on);
            t.setTag("nav:" + x[0]);
            t.setSingleLine(true);
            t.setPadding(dp(this, 14), dp(this, 12), dp(this, 10), dp(this, 12));
            t.setBackground(on ? round(BRAND, dp(this, 10), 0, 0) : null);
            t.setOnClickListener(v -> { drawerOpen = false; tab = x[0]; render(); });
            rail.addView(t, lpm(-1, -2, dp(this, 2)));
        }
        // operatore attuale e cambio rapido (come il cambio cameriere di AlphaMenu): un tocco, poi PIN
        JSONObject who = engine.operator();
        if (who != null) {
            View sepOp = new View(this); sepOp.setBackgroundColor(LINE);
            LinearLayout.LayoutParams sl = lp(-1, 1); sl.setMargins(dp(this, 8), dp(this, 12), dp(this, 8), dp(this, 8));
            rail.addView(sepOp, sl);
            TextView me = text(this, who.optString("name") + (who.optBoolean("admin") ? " · Titolare" : ""), 14, TEXT, true);
            me.setPadding(dp(this, 14), 0, dp(this, 10), dp(this, 4));
            me.setSingleLine(true);
            rail.addView(me);
            Button sw = secondary(this, "Cambia operatore");
            sw.setTag("nav-switch-operator");
            sw.setTextSize(14);
            sw.setOnClickListener(v -> engine.lock());
            rail.addView(sw, lpm(-1, -2, dp(this, 4)));
        }
        if (railPinned) {
            body.addView(railScroll, new LinearLayout.LayoutParams(railWidth(), -1));
            View sep = new View(this); sep.setBackgroundColor(LINE);
            body.addView(sep, new LinearLayout.LayoutParams(1, -1));
        }
        content = new FrameLayout(this);
        body.addView(content, new LinearLayout.LayoutParams(0, -1, 1));
        box.addView(body, new LinearLayout.LayoutParams(-1, 0, 1));
        cutBody = body;
        frame.addView(box, new FrameLayout.LayoutParams(-1, -1));
        if (railPinned) { drawer = null; scrim = null; }
        else {
            scrim = new View(this);
            scrim.setTag("drawer-scrim");
            scrim.setBackgroundColor(0x66000000);
            scrim.setVisibility(View.GONE);
            scrim.setOnClickListener(v -> setDrawer(false));
            frame.addView(scrim, new FrameLayout.LayoutParams(-1, -1));
            railScroll.setElevation(dp(this, 8));
            railScroll.setVisibility(View.GONE);
            frame.addView(railScroll, new FrameLayout.LayoutParams(Math.min(railWidth(), getResources().getDisplayMetrics().widthPixels * 4 / 5), -1, Gravity.START));
            drawer = railScroll;
        }
        showTab();
        return frame;
    }

    /** Apre/chiude il cassetto laterale con scorrimento da sinistra. */
    void setDrawer(boolean open) {
        if (drawer == null) return;
        drawerOpen = open;
        drawer.animate().cancel();
        if (open) {
            drawer.setVisibility(View.VISIBLE); scrim.setVisibility(View.VISIBLE);
            drawer.setTranslationX(-railWidth());
            drawer.animate().translationX(0).setDuration(180).start();
        } else {
            scrim.setVisibility(View.GONE);
            drawer.animate().translationX(-drawer.getWidth()).setDuration(160).withEndAction(() -> { if (!drawerOpen) drawer.setVisibility(View.GONE); }).start();
        }
    }

    /** Larghezza utile dell'area contenuti (schermo meno eventuale barra laterale fissa). */
    int contentWidth() { return getResources().getDisplayMetrics().widthPixels - root.getPaddingLeft() - root.getPaddingRight() - (railPinned ? railWidth() + 1 : 0); }

    void go(String section) { tab = section; render(); }

    void showTab() {
        content.removeAllViews();
        refreshTab = null;
        nowLineUpdater = null;
        switch (tab) {
            case "home": if (engine.can("agenda.view")) { HomeScreen.show(this); return; } break;
            case "agenda": if (engine.can("agenda.view")) { agendaTab(); return; } break;
            case "sospesi": if (engine.can("cassa.incassa")) { sospesiTab(); return; } break;
            case "clienti": if (engine.can("clienti.view")) { clientiTab(); return; } break;
            case "pensione": if (engine.can("agenda.view") && Pets.boarding(engine)) { Pets.boardingScreen(this); return; } break;
            case "staff": if (engine.can("agenda.view") || engine.isAdmin()) { StaffScreen.show(this); return; } break;
            case "servizi": if (engine.isAdmin()) { ServicesScreen.show(this); return; } break;
            case "magazzino": if (engine.can("magazzino")) { InventoryScreen.show(this); return; } break;
            case "fidelity": if (engine.isAdmin()) { FidelityScreen.show(this); return; } break;
            case "promemoria": if (engine.isAdmin()) { RemindersScreen.show(this); return; } break;
            case "profilo": if (engine.isAdmin()) { ProfileScreen.show(this); return; } break;
            case "moduli": if (engine.isAdmin()) { ModulesScreen.show(this); return; } break;
            case "richieste": if (engine.can("agenda.view")) { RequestsScreen.page(this); return; } break;
            case "report": if (engine.can("report.view")) { ReportScreen.show(this); return; } break;
            case "chiusura": if (engine.can("chiusure")) { ClosingScreen.show(this); return; } break;
            case "fiscale": if (engine.can("cassa.fiscale") || engine.isAdmin()) { fiscaleTab(); return; } break;
            case "scontrini": if (ReceiptsScreen.visible(engine)) { ReceiptsScreen.show(this); return; } break;
        }
        TextView t = text(this, "Non hai i permessi per questa sezione.", 18, MUTED, false);
        t.setPadding(dp(this, 24), dp(this, 24), dp(this, 24), dp(this, 24));
        content.addView(t);
    }

    // ---------------------------------------------------------------- helper condivisi dalle schermate
    static final class Sheet { Dialog dialog; LinearLayout box; }

    /** Finestra a scheda con contenuto scorrevole; chiamare sh.dialog.show() dopo averla riempita. */
    Sheet newSheet(String title) {
        Sheet sh = new Sheet();
        sh.dialog = sheet();
        sh.box = vbox(this);
        card(this, sh.box);
        if (title != null) sh.box.addView(text(this, title, 20, TEXT, true));
        ScrollView sv = new ScrollView(this);
        sv.addView(sh.box);
        sh.dialog.setContentView(sv);
        return sh;
    }

    void closeButton(Sheet sh) {
        Button close = secondary(this, "Chiudi");
        close.setOnClickListener(v -> sh.dialog.dismiss());
        sh.box.addView(close, lpm(-1, -2, dp(this, 4)));
    }

    EditText field(LinearLayout parent, String labelText, String value, int type) {
        parent.addView(label(labelText));
        EditText e = input(this, labelText, type);
        if (value != null) e.setText(value);
        parent.addView(e, lp(-1, -2));
        return e;
    }

    static final int T_TEXT = InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_SENTENCES;
    static final int T_MONEY = InputType.TYPE_CLASS_NUMBER | InputType.TYPE_NUMBER_FLAG_DECIMAL;
    static final int T_INT = InputType.TYPE_CLASS_NUMBER;

    /** Importo digitato ("12,50") → BigDecimal; null se non valido. */
    static BigDecimal parseMoney(String s) {
        try { BigDecimal v = new BigDecimal(s.trim().replace(',', '.')); return v.scale() > 2 ? null : v.setScale(2); } catch (Exception e) { return null; }
    }

    static String moneyInput(String s) { return Money.str(Money.of(s)).replace('.', ','); }

    /** Accoda un'operazione con aggiornamento locale immediato. */
    boolean enqueue(String type, JSONObject data, String done) {
        try { engine.enqueue(type, data); if (done != null) toast(done); return true; }
        catch (Exception e) { toast(e.getMessage()); return false; }
    }

    TextView sectionTitle(LinearLayout parent, String s) {
        TextView t = text(this, s, 20, TEXT, true);
        t.setPadding(0, dp(this, 12), 0, dp(this, 6));
        parent.addView(t);
        return t;
    }

    /** Contenitore scorrevole standard per una sezione. */
    LinearLayout scrollPage() {
        ScrollView sv = new ScrollView(this);
        LinearLayout box = vbox(this);
        box.setPadding(dp(this, 16), dp(this, 8), dp(this, 16), dp(this, 24));
        sv.addView(box);
        content.addView(sv);
        return box;
    }

    String fmtTime(String iso) { try { return Instant.parse(iso).atZone(engine.zone()).format(HM); } catch (Exception e) { return ""; } }
    String fmtDayTime(String iso) { try { return Instant.parse(iso).atZone(engine.zone()).format(DateTimeFormatter.ofPattern("EEE d MMM HH:mm", Locale.ITALY)); } catch (Exception e) { return iso == null ? "" : iso; } }

    void pickDate(LocalDate initial, java.util.function.Consumer<LocalDate> cb) {
        track(new DatePickerDialog(this, (dp, y, m, d) -> cb.accept(LocalDate.of(y, m + 1, d)), initial.getYear(), initial.getMonthValue() - 1, initial.getDayOfMonth())).show();
    }

    /** Errore leggibile per l'operatore (rete, conflitti di versione). */
    static String friendly(Exception e) {
        if (e instanceof java.io.IOException) return "Server non raggiungibile: serve la connessione Internet.";
        return e.getMessage();
    }

    // ================================================================ agenda
    /** Pulsante più basso (40dp) per barre strumenti dense. */
    Button compact(Button b) {
        // tablet: pulsanti della barra a misura di dito (52dp, testo 16); telefono: compatti per lasciare spazio alla griglia
        boolean big = getResources().getConfiguration().screenWidthDp >= 1000;
        b.setTextSize(big ? 16 : 14); b.setSingleLine(true);
        b.setMinHeight(dp(this, big ? 52 : 40)); b.setMinimumHeight(dp(this, big ? 52 : 40));
        b.setMinWidth(dp(this, big ? 56 : 44)); b.setMinimumWidth(dp(this, big ? 56 : 44));
        b.setPadding(dp(this, big ? 16 : 12), 0, dp(this, big ? 16 : 12), 0);
        return b;
    }

    void agendaTab() {
        LinearLayout box = vbox(this);
        // barra compatta: riga 1 = navigazione data, riga 2 (scorrevole) = azioni; in orizzontale largo tutto su una riga
        boolean wide = getResources().getConfiguration().screenWidthDp >= 720;
        LinearLayout nav = hbox(this);
        nav.setPadding(dp(this, 8), dp(this, 6), dp(this, 8), dp(this, 2));
        Button prev = compact(secondary(this, "\u25C0")), today = compact(secondary(this, "Oggi")), next = compact(secondary(this, "\u25B6"));
        TextView label = text(this, "", wide ? 17 : 15, TEXT, true);
        label.setSingleLine(true);
        label.setEllipsize(android.text.TextUtils.TruncateAt.END);
        label.setPadding(dp(this, 8), 0, dp(this, 4), 0);
        label.setOnClickListener(v -> track(new DatePickerDialog(this, (dp, y, m, d) -> { day = LocalDate.of(y, m + 1, d); refreshTab.run(); },
                day.getYear(), day.getMonthValue() - 1, day.getDayOfMonth())).show());
        prev.setOnClickListener(v -> { day = "month".equals(agendaView) ? day.minusMonths(1) : day.minusDays("week".equals(agendaView) ? 7 : 1); refreshTab.run(); });
        next.setOnClickListener(v -> { day = "month".equals(agendaView) ? day.plusMonths(1) : day.plusDays("week".equals(agendaView) ? 7 : 1); refreshTab.run(); });
        today.setOnClickListener(v -> { day = LocalDate.now(engine.zone()); refreshTab.run(); });
        nav.addView(prev); nav.addView(gap(this, 4)); nav.addView(today); nav.addView(gap(this, 4)); nav.addView(next);
        nav.addView(label, weight(1));
        LinearLayout actions = hbox(this);
        if (engine.can("agenda.edit")) {
            Button add = compact(primary(this, "+ Appuntamento"));
            add.setTag("agenda-add");
            add.setOnClickListener(v -> newAppointment(null, null));
            actions.addView(add);
            actions.addView(gap(this, 6));
        }
        Button view = compact(secondary(this, ""));
        view.setTag("agenda-view");
        view.setOnClickListener(v -> { agendaView = "day".equals(agendaView) ? "week" : "week".equals(agendaView) ? "month" : "day"; refreshTab.run(); });
        actions.addView(view);
        Button cancelledToggle = compact(secondary(this, ""));
        cancelledToggle.setTag("agenda-show-cancelled");
        cancelledToggle.setOnClickListener(v -> {
            getSharedPreferences(AgendaVisibility.PREF, MODE_PRIVATE).edit().putBoolean(AgendaVisibility.KEY_SHOW_CANCELLED, !showCancelled()).apply();
            refreshTab.run();
        });
        actions.addView(gap(this, 6));
        actions.addView(cancelledToggle);
        Button req = compact(secondary(this, "Richieste"));
        req.setOnClickListener(v -> RequestsScreen.show(this));
        actions.addView(gap(this, 6));
        actions.addView(req);
        if (wide) { nav.addView(gap(this, 6)); nav.addView(actions); box.addView(nav, lp(-1, -2)); }
        else {
            box.addView(nav, lp(-1, -2));
            HorizontalScrollView hs = new HorizontalScrollView(this);
            hs.setHorizontalScrollBarEnabled(false);
            actions.setPadding(dp(this, 8), dp(this, 2), dp(this, 8), dp(this, 6));
            hs.addView(actions);
            box.addView(hs, lp(-1, -2));
        }
        FrameLayout gridHolder = new FrameLayout(this);
        box.addView(gridHolder, new LinearLayout.LayoutParams(-1, 0, 1));
        content.addView(box);
        final int[] scroll = {-1, 0};
        refreshTab = () -> {
            int pend = engine.list("rescheduleRequests").length(), wait = engine.list("waitlist").length();
            req.setText(pend + wait == 0 ? "Richieste" : "Richieste " + pend + " · Attesa " + wait);
            req.setTypeface(pend > 0 ? android.graphics.Typeface.DEFAULT_BOLD : android.graphics.Typeface.DEFAULT);
            req.setTextColor(pend > 0 ? 0xFFB45309 : TEXT);
            view.setText("day".equals(agendaView) ? "Giorno" : "week".equals(agendaView) ? "Settimana" : "Mese");
            cancelledToggle.setText(showCancelled() ? "Nascondi annullati" : "Mostra annullati");
            View old = gridHolder.getChildCount() > 0 ? gridHolder.getChildAt(0) : null;
            if (old != null && old.getTag() instanceof Integer) { scroll[0] = (Integer) old.getTag(); }
            gridHolder.removeAllViews();
            nowLineUpdater = null;
            if ("week".equals(agendaView)) {
                LocalDate monday = day.minusDays(day.getDayOfWeek().getValue() - 1);
                label.setText("Settimana dal " + monday.format(DateTimeFormatter.ofPattern("d MMM", Locale.ITALY)) + " al " + monday.plusDays(6).format(DateTimeFormatter.ofPattern("d MMM yyyy", Locale.ITALY)));
                gridHolder.addView(agendaWeek(monday));
            } else if ("month".equals(agendaView)) {
                label.setText(capital(day.format(DateTimeFormatter.ofPattern("MMMM yyyy", Locale.ITALY))));
                gridHolder.addView(agendaMonth(day.withDayOfMonth(1)));
            } else {
                label.setText(capital(day.format(DAY)));
                gridHolder.addView(agendaGrid(scroll));
            }
        };
        refreshTab.run();
    }

    /** Vista settimana: elenco per giorno (come la vista settimana della dashboard). Tocco su un giorno = vista giorno. */
    View agendaWeek(LocalDate monday) {
        ScrollView sv = new ScrollView(this);
        LinearLayout box = vbox(this);
        box.setPadding(dp(this, 16), dp(this, 4), dp(this, 16), dp(this, 24));
        sv.addView(box);
        for (int i = 0; i < 7; i++) {
            LocalDate d = monday.plusDays(i);
            List<JSONObject> appts = AgendaVisibility.forList(engine.appointmentsOn(d), showCancelled());
            appts.sort((x, y) -> x.optString("startsAt").compareTo(y.optString("startsAt")));
            TextView h = sectionTitle(box, capital(d.format(DateTimeFormatter.ofPattern("EEEE d MMMM", Locale.ITALY))) + " · " + appts.size());
            h.setOnClickListener(v -> { day = d; agendaView = "day"; refreshTab.run(); });
            boolean today = d.equals(LocalDate.now(engine.zone())), marked = false;
            String nowIso = Instant.now().toString();
            for (JSONObject a : appts) {
                if (today && !marked && a.optString("startsAt").compareTo(nowIso) > 0) { box.addView(nowMarker()); marked = true; }
                box.addView(apptLine(a), lpm(-1, -2, dp(this, 2)));
            }
            if (today && !marked) box.addView(nowMarker());
            if (appts.isEmpty()) box.addView(text(this, "Nessun appuntamento", 14, MUTED, false));
        }
        return sv;
    }

    /** Segnaposto "Adesso" nell'elenco settimanale (giorno corrente). */
    View nowMarker() {
        LinearLayout r = hbox(this);
        r.setTag("now-line");
        TextView t = text(this, "Adesso " + nowLabel(), 12, 0xFFE53935, true);
        r.addView(t);
        View l = new View(this); l.setBackgroundColor(0xFFE53935);
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(0, dp(this, 2), 1); p.leftMargin = dp(this, 8);
        r.addView(l, p);
        r.setPadding(0, dp(this, 4), 0, dp(this, 4));
        return r;
    }

    LinearLayout apptLine(JSONObject a) {
        LinearLayout r = hbox(this);
        card(this, r);
        r.addView(text(this, fmtTime(a.optString("startsAt")), 17, BRAND, true), lp(dp(this, 64), -2));
        JSONObject st = engine.find("staff", a.optString("staffId"));
        String status = a.optString("status");
        JSONObject pet = a.isNull("petId") ? null : engine.find("pets", a.optString("petId"));
        TextView t = text(this, (pet == null ? "" : Pets.label(pet) + " · ") + a.optString("customerName", "Cliente") + " · " + a.optString("serviceName") + (st == null ? "" : " · " + st.optString("name")), 15, TEXT, pet != null);
        if ("CANCELLED".equals(status)) t.setPaintFlags(t.getPaintFlags() | android.graphics.Paint.STRIKE_THRU_TEXT_FLAG);
        r.addView(t, weight(1));
        TextView b = text(this, Labels.status(status), 12, WHITE, true);
        b.setBackground(round(Labels.statusColor(status), dp(this, 10), 0, 0));
        b.setPadding(dp(this, 8), dp(this, 3), dp(this, 8), dp(this, 3));
        r.addView(b);
        r.setOnClickListener(v -> appointmentSheet(a.optString("id")));
        return r;
    }

    /** Vista mese: griglia dei giorni con numero di appuntamenti attivi (dati sincronizzati: da ieri a +30 giorni). */
    View agendaMonth(LocalDate first) {
        ScrollView sv = new ScrollView(this);
        LinearLayout box = vbox(this);
        box.setPadding(dp(this, 16), dp(this, 4), dp(this, 16), dp(this, 24));
        sv.addView(box);
        android.widget.GridLayout g = new android.widget.GridLayout(this);
        g.setColumnCount(7);
        int cell = Math.max(dp(this, 44), (contentWidth() - dp(this, 40)) / 7);
        for (String w : new String[]{"Lun", "Mar", "Mer", "Gio", "Ven", "Sab", "Dom"}) { TextView t = text(this, w, 13, MUTED, true); t.setGravity(Gravity.CENTER); g.addView(t, new android.widget.GridLayout.LayoutParams(new ViewGroup.LayoutParams(cell, dp(this, 28)))); }
        for (int i = 1; i < first.getDayOfWeek().getValue(); i++) g.addView(new View(this), new android.widget.GridLayout.LayoutParams(new ViewGroup.LayoutParams(cell, dp(this, 64))));
        LocalDate today = LocalDate.now(engine.zone());
        for (LocalDate d = first; d.getMonth() == first.getMonth(); d = d.plusDays(1)) {
            int n = 0;
            for (JSONObject a : engine.appointmentsOn(d)) if (!"CANCELLED".equals(a.optString("status")) && !"NO_SHOW".equals(a.optString("status"))) n++;
            LinearLayout c = vbox(this);
            c.setGravity(Gravity.CENTER);
            c.setBackground(round(d.equals(today) ? alpha(BRAND, 40) : WHITE, dp(this, 8), dp(this, 1), LINE));
            c.addView(text(this, String.valueOf(d.getDayOfMonth()), 16, TEXT, true));
            c.addView(text(this, n == 0 ? "" : n + " app.", 12, BRAND, false));
            final LocalDate dd = d;
            c.setOnClickListener(v -> { day = dd; agendaView = "day"; refreshTab.run(); });
            android.widget.GridLayout.LayoutParams p = new android.widget.GridLayout.LayoutParams(new ViewGroup.LayoutParams(cell - dp(this, 4), dp(this, 60)));
            p.setMargins(dp(this, 2), dp(this, 2), dp(this, 2), dp(this, 2));
            g.addView(c, p);
        }
        box.addView(g);
        box.addView(text(this, "La postazione conserva gli appuntamenti da ieri a 30 giorni: per periodi più lontani usa Report o la scheda cliente.", 13, MUTED, false), lpm(-1, -2, dp(this, 6)));
        return sv;
    }

    boolean showCancelled() { return getSharedPreferences(AgendaVisibility.PREF, MODE_PRIVATE).getBoolean(AgendaVisibility.KEY_SHOW_CANCELLED, false); }

    static String capital(String s) { return s.isEmpty() ? s : Character.toUpperCase(s.charAt(0)) + s.substring(1); }

    /** Collaboratori in colonna: il membro dello staff collegato all'operatore per primo. */
    List<JSONObject> agendaStaff() {
        List<JSONObject> staff = engine.activeStaff();
        String own = engine.linkedStaffId();
        if (own != null) for (int i = 0; i < staff.size(); i++) if (own.equals(staff.get(i).optString("id"))) { staff.add(0, staff.remove(i)); break; }
        return staff;
    }

    View agendaGrid(int[] scrollMemory) {
        List<JSONObject> staff = agendaStaff();
        List<JSONObject> appts = AgendaVisibility.forGrid(engine.appointmentsOn(day), showCancelled());
        java.time.ZoneId z = engine.zone();
        int startHour = 8, endHour = 20;
        for (JSONObject a : appts) {
            try {
                ZonedDateTime s = Instant.parse(a.getString("startsAt")).atZone(z), e = Instant.parse(a.getString("endsAt")).atZone(z);
                startHour = Math.min(startHour, s.getHour());
                endHour = Math.max(endHour, e.getHour() + (e.getMinute() > 0 ? 1 : 0));
            } catch (Exception ignored) {}
        }
        endHour = Math.min(24, endHour);
        final float perMin = dp(this, 1.6f);
        int timeCol = dp(this, 56), header = dp(this, 44);
        int width = contentWidth() - timeCol - dp(this, 8);
        int colW = Math.max(dp(this, tablet(this) ? 180 : 150), staff.isEmpty() ? width : width / staff.size());
        int height = Math.round((endHour - startHour) * 60 * perMin);

        HorizontalScrollView hs = new HorizontalScrollView(this);
        hs.setFillViewport(true);
        LinearLayout col = vbox(this);
        hs.addView(col, new FrameLayout.LayoutParams(-2, -1));
        LinearLayout head = hbox(this);
        head.setBackgroundColor(WHITE);
        head.addView(new View(this), lp(timeCol, header));
        for (JSONObject s : staff) {
            TextView t = text(this, s.optString("name"), 16, TEXT, true);
            t.setGravity(Gravity.CENTER);
            t.setSingleLine(true);
            head.addView(t, lp(colW, header));
        }
        col.addView(head);
        ScrollView vs = new ScrollView(this);
        col.addView(vs, new LinearLayout.LayoutParams(-2, 0, 1));
        FrameLayout grid = new FrameLayout(this);
        vs.addView(grid, new FrameLayout.LayoutParams(timeCol + colW * Math.max(1, staff.size()), height + dp(this, 16)));
        if (staff.isEmpty()) {
            TextView t = text(this, "Nessun collaboratore attivo: aggiungili in dashboard.", 16, MUTED, false);
            t.setPadding(dp(this, 16), dp(this, 16), 0, 0);
            grid.addView(t);
        }
        for (int h = startHour; h <= endHour; h++) {
            int y = Math.round((h - startHour) * 60 * perMin);
            View line = new View(this); line.setBackgroundColor(LINE);
            FrameLayout.LayoutParams p = new FrameLayout.LayoutParams(-1, 1); p.topMargin = y; grid.addView(line, p);
            TextView t = text(this, String.format(Locale.ROOT, "%02d:00", h), 12, MUTED, false);
            FrameLayout.LayoutParams tp = new FrameLayout.LayoutParams(timeCol, -2); tp.topMargin = y + 2; tp.leftMargin = dp(this, 6);
            grid.addView(t, tp);
        }
        final int sh = startHour;
        for (int i = 0; i < staff.size(); i++) {
            final JSONObject s = staff.get(i);
            View column = new View(this);
            column.setBackgroundColor(i % 2 == 0 ? 0x08000000 : 0x00000000);
            FrameLayout.LayoutParams cp = new FrameLayout.LayoutParams(colW, height); cp.leftMargin = timeCol + i * colW;
            final float[] touchY = {0};
            column.setOnTouchListener((v, ev) -> { touchY[0] = ev.getY(); return false; });
            column.setOnClickListener(v -> {
                if (!engine.canEditFor(s.optString("id"))) return;
                int minutes = Math.round(touchY[0] / perMin / 15f) * 15;
                newAppointment(s.optString("id"), LocalTime.of(sh, 0).plusMinutes(Math.min(minutes, (24 - sh) * 60 - 15)));
            });
            grid.addView(column, cp);
        }
        // assenze: fasce grigie non prenotabili
        for (JSONObject ab : engine.items("absences")) {
            int idx = -1;
            for (int i = 0; i < staff.size(); i++) if (staff.get(i).optString("id").equals(ab.optString("staffId"))) idx = i;
            if (idx < 0) continue;
            try {
                ZonedDateTime dayStart = day.atTime(startHour, 0).atZone(z), dayEnd = day.atTime(LocalTime.MIDNIGHT).plusHours(endHour).atZone(z);
                ZonedDateTime s0 = Instant.parse(ab.getString("startsAt")).atZone(z), e0 = Instant.parse(ab.getString("endsAt")).atZone(z);
                if (!e0.isAfter(dayStart) || !s0.isBefore(dayEnd)) continue;
                if (s0.isBefore(dayStart)) s0 = dayStart;
                if (e0.isAfter(dayEnd)) e0 = dayEnd;
                int top = Math.round(java.time.Duration.between(dayStart, s0).toMinutes() * perMin);
                int h = Math.max(dp(this, 20), Math.round(java.time.Duration.between(s0, e0).toMinutes() * perMin));
                TextView blk = text(this, "Assenza" + (ab.optString("reason").isEmpty() ? "" : " · " + ab.optString("reason")), 12, MUTED, false);
                blk.setPadding(dp(this, 6), dp(this, 4), dp(this, 6), 0);
                blk.setBackgroundColor(0x22000000);
                FrameLayout.LayoutParams bp = new FrameLayout.LayoutParams(colW, h);
                bp.leftMargin = timeCol + idx * colW; bp.topMargin = top;
                grid.addView(blk, bp);
            } catch (Exception ignored) {}
        }
        for (JSONObject a : appts) {
            int idx = -1;
            for (int i = 0; i < staff.size(); i++) if (staff.get(i).optString("id").equals(a.optString("staffId"))) idx = i;
            if (idx < 0) continue;
            ZonedDateTime s, e;
            try { s = Instant.parse(a.getString("startsAt")).atZone(z); e = Instant.parse(a.getString("endsAt")).atZone(z); } catch (Exception ex) { continue; }
            int top = Math.round(((s.getHour() - startHour) * 60 + s.getMinute()) * perMin);
            int h = Math.max(dp(this, 28), Math.round(java.time.Duration.between(s, e).toMinutes() * perMin) - 2);
            String status = a.optString("status");
            int color = Labels.statusColor(status);
            LinearLayout block = vbox(this);
            block.setBackground(round("CANCELLED".equals(status) || "NO_SHOW".equals(status) ? 0xFFEDEEF0 : alpha(color, 40), dp(this, 8), dp(this, 2), color));
            block.setPadding(dp(this, 8), dp(this, 4), dp(this, 6), dp(this, 4));
            JSONObject pet = a.isNull("petId") ? null : engine.find("pets", a.optString("petId"));
            TextView t1 = text(this, s.format(HM) + "  " + (pet == null ? a.optString("customerName", "Cliente") : Pets.label(pet) + " (" + a.optString("customerName", "") + ")"), 14, TEXT, true);
            t1.setSingleLine(true);
            TextView t2 = text(this, a.optString("serviceName") + " · " + Labels.status(status), 13, MUTED, false);
            t2.setSingleLine(true);
            block.addView(t1); block.addView(t2);
            if (AgendaVisibility.isCancelled(status)) {
                // annullato: grigio, barrato, sotto gli attivi (disegnato prima) e senza riquadro colorato
                t1.setPaintFlags(t1.getPaintFlags() | android.graphics.Paint.STRIKE_THRU_TEXT_FLAG);
                t1.setTextColor(MUTED);
                block.setBackground(round(0xFFF3F4F6, dp(this, 8), dp(this, 1), LINE));
                block.setAlpha(0.6f);
                block.setTag("agenda-cancelled");
            }
            block.setOnClickListener(v -> appointmentSheet(a.optString("id")));
            FrameLayout.LayoutParams bp = new FrameLayout.LayoutParams(colW - dp(this, 6), h);
            bp.leftMargin = timeCol + idx * colW + dp(this, 3); bp.topMargin = top + 1;
            grid.addView(block, bp);
        }
        // linea "adesso" (solo oggi), aggiornata ogni minuto dall'orologio della barra
        nowLineUpdater = null;
        if (day.equals(LocalDate.now(z)) && !staff.isEmpty()) {
            int full = colW * staff.size();
            final int nowColor = 0xFFE53935;
            View line = new View(this);
            line.setTag("now-line");
            line.setBackgroundColor(nowColor);
            View dot = new View(this);
            dot.setBackground(round(nowColor, dp(this, 6), 0, 0));
            TextView lbl = text(this, "", 11, WHITE, true);
            lbl.setTag("now-label");
            lbl.setBackground(round(nowColor, dp(this, 4), 0, 0));
            lbl.setPadding(dp(this, 4), 0, dp(this, 4), 0);
            FrameLayout.LayoutParams lpLine = new FrameLayout.LayoutParams(full, dp(this, 2));
            FrameLayout.LayoutParams lpDot = new FrameLayout.LayoutParams(dp(this, 12), dp(this, 12));
            FrameLayout.LayoutParams lpLbl = new FrameLayout.LayoutParams(-2, -2);
            lpLine.leftMargin = timeCol; lpDot.leftMargin = timeCol - dp(this, 6); lpLbl.leftMargin = dp(this, 2);
            final int maxMin = (endHour - startHour) * 60;
            Runnable place = () -> {
                LocalTime now = LocalTime.now(z);
                int minutes = (now.getHour() - sh) * 60 + now.getMinute();
                boolean visible = minutes >= 0 && minutes <= maxMin;
                int y = Math.round(minutes * perMin);
                line.setVisibility(visible ? View.VISIBLE : View.GONE); dot.setVisibility(line.getVisibility()); lbl.setVisibility(line.getVisibility());
                lpLine.topMargin = y; lpDot.topMargin = y - dp(this, 5); lpLbl.topMargin = Math.max(0, y - dp(this, 8));
                lbl.setText(now.format(HM));
                line.setLayoutParams(lpLine); dot.setLayoutParams(lpDot); lbl.setLayoutParams(lpLbl);
            };
            grid.addView(line, lpLine); grid.addView(dot, lpDot); grid.addView(lbl, lpLbl);
            place.run();
            nowLineUpdater = place;
        }
        hs.setTag(0);
        // memoria posizione di scorrimento tra un aggiornamento e l'altro
        int restore = scrollMemory[0] >= 0 ? scrollMemory[0] : Math.max(0, Math.round(((LocalTime.now(z).getHour() - startHour) * 60 - 30) * perMin));
        vs.post(() -> vs.scrollTo(0, day.equals(LocalDate.now(z)) || scrollMemory[0] >= 0 ? restore : 0));
        vs.getViewTreeObserver().addOnScrollChangedListener(() -> hs.setTag(vs.getScrollY()));
        return hs;
    }

    // ================================================================ dettaglio appuntamento
    void appointmentSheet(String id) { ApptSheet.show(this, id); }

    LinearLayout.LayoutParams weightOrFull() {
        LinearLayout.LayoutParams p = tablet(this) ? new LinearLayout.LayoutParams(0, -2, 1) : lp(-1, -2);
        p.setMargins(dp(this, 3), dp(this, 6), dp(this, 3), 0);
        return p;
    }

    Button action(String label, int color, Runnable r) { Button b = button(this, label, color, WHITE); b.setOnClickListener(v -> r.run()); return b; }

    View row(String k, String v) {
        LinearLayout r = hbox(this);
        r.setPadding(0, dp(this, 6), 0, dp(this, 6));
        TextView kt = text(this, k, 15, MUTED, false);
        r.addView(kt, lp(dp(this, 130), -2));
        TextView vt = text(this, v, 16, TEXT, false);
        r.addView(vt, weight(1));
        return r;
    }

    Dialog sheet() { return sheet(640); }

    /** Finestra a scheda larga al massimo {@code maxDp} (prenotazione e scelta prodotti: 900dp su tablet). */
    Dialog sheet(int maxDp) {
        Dialog d = track(new Dialog(this));
        d.requestWindowFeature(Window.FEATURE_NO_TITLE);
        Window w = d.getWindow();
        if (w != null) {
            w.setBackgroundDrawable(new android.graphics.drawable.ColorDrawable(0));
            fitDialog(d, () -> w.setLayout(Math.min(dp(this, maxDp), getResources().getDisplayMetrics().widthPixels), WindowManager.LayoutParams.WRAP_CONTENT));
        }
        return d;
    }

    void setStatus(JSONObject a, String status) {
        String from = a.optString("status");
        try { engine.enqueue("appointment.status", new JSONObject().put("appointmentId", a.getString("id")).put("status", status)); }
        catch (Exception e) { toast(e.getMessage()); return; }
        // v11: "Arrivato" toccato per sbaglio si annulla subito dalla barra in basso (server: ARRIVED → CONFIRMED senza incassi)
        if ("ARRIVED".equals(status) && canUndoArrival(a)) undoBar(a.optString("customerName") + " · Arrivato", "Annulla", () -> undoArrival(a.optString("id"), from));
        else toast(Labels.status(status));
    }

    /** Annulla arrivo consentito: server v11, permesso agenda, nulla incassato. */
    boolean canUndoArrival(JSONObject a) {
        return engine.apiVersion() >= 11 && engine.canEditFor(a.optString("staffId")) && Money.of(a.optString("amountPaid")).signum() <= 0;
    }

    /** ARRIVED → CONFIRMED (il server non riporta a BOOKED: lo stato "confermato" è il più vicino e resta prenotato). */
    void undoArrival(String appointmentId, String previous) {
        JSONObject a = engine.find("appointments", appointmentId);
        if (a == null || !"ARRIVED".equals(a.optString("status"))) { toast("Arrivo già cambiato"); return; }
        try { engine.enqueue("appointment.status", new JSONObject().put("appointmentId", appointmentId).put("status", "CONFIRMED")); toast("Arrivo annullato"); }
        catch (Exception e) { toast(e.getMessage()); }
    }

    View undoView;

    /** Barra "annulla" in basso (tipo Snackbar, senza librerie): 8 secondi, un'azione. */
    void undoBar(String message, String action, Runnable onAction) {
        if (undoView != null) root.removeView(undoView);
        LinearLayout bar = hbox(this);
        bar.setTag("undo-bar");
        bar.setBackground(round(0xFF323232, dp(this, 10), 0, 0));
        bar.setPadding(dp(this, 18), dp(this, 6), dp(this, 6), dp(this, 6));
        bar.setGravity(android.view.Gravity.CENTER_VERTICAL);
        bar.setElevation(dp(this, 8));
        bar.addView(text(this, message, 17, WHITE, false), weight(1));
        Button b = button(this, action, 0xFF323232, 0xFFFFD54F);
        b.setTag("undo-action");
        b.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
        bar.addView(b);
        FrameLayout.LayoutParams p = new FrameLayout.LayoutParams(Math.min(dp(this, 560), getResources().getDisplayMetrics().widthPixels - dp(this, 24)), -2, android.view.Gravity.BOTTOM | android.view.Gravity.CENTER_HORIZONTAL);
        p.bottomMargin = dp(this, 20);
        root.addView(bar, p);
        undoView = bar;
        Runnable hide = () -> { if (undoView == bar) { root.removeView(bar); undoView = null; } };
        b.setOnClickListener(v -> { hide.run(); onAction.run(); });
        handler.postDelayed(hide, 8000);
    }

    // ================================================================ nuovo appuntamento
    /** Nuova prenotazione al banco: vedi {@link BookingScreen}. */
    void newAppointment(String staffId, LocalTime time) { BookingScreen.show(this, staffId, time); }

    /** Avviso importante e note del cliente scelto, in evidenza (v6). */
    void showCustomerAlert(LinearLayout box, JSONObject c) {
        box.removeAllViews();
        if (c == null) return;
        if (!Ui.str(c, "alert").isEmpty()) box.addView(alertBanner(this, Ui.str(c, "alert")));
        if (!Ui.str(c, "notes").isEmpty()) { TextView n = text(this, "Note: " + Ui.str(c, "notes"), 14, TEXT, false); n.setPadding(0, dp(this, 4), 0, dp(this, 4)); box.addView(n); }
    }

    static List<Overlap.Slot> slotsOf(List<JSONObject> appts) {
        List<Overlap.Slot> out = new ArrayList<>();
        for (JSONObject a : appts) {
            try { out.add(new Overlap.Slot(a.getString("id"), a.optString("staffId"), Instant.parse(a.getString("startsAt")).toEpochMilli(), Instant.parse(a.getString("endsAt")).toEpochMilli(), a.optString("status"))); }
            catch (Exception ignored) {}
        }
        return out;
    }

    List<JSONObject> searchCustomers(String q, int limit) {
        List<JSONObject> out = new ArrayList<>();
        String needle = q.trim().toLowerCase(Locale.ITALY), digits = q.replaceAll("[^0-9]", "");
        JSONArray all = engine.list("customers");
        for (int i = 0; i < all.length() && out.size() < limit; i++) {
            JSONObject c = all.optJSONObject(i);
            if (c == null) continue;
            if (needle.isEmpty() || c.optString("name").toLowerCase(Locale.ITALY).contains(needle) || c.optString("email").toLowerCase(Locale.ITALY).contains(needle)
                    || (digits.length() >= 3 && c.optString("phone").replaceAll("[^0-9]", "").contains(digits))) out.add(c);
        }
        return out;
    }

    TextView label(String s) { TextView t = text(this, s, 14, MUTED, false); t.setPadding(0, dp(this, 10), 0, dp(this, 2)); return t; }

    Spinner spinner(List<String> items) {
        Spinner s = new Spinner(this);
        ArrayAdapter<String> a = new ArrayAdapter<>(this, android.R.layout.simple_spinner_item, items);
        a.setDropDownViewResource(android.R.layout.simple_spinner_dropdown_item);
        s.setAdapter(a);
        s.setBackground(round(WHITE, dp(this, 10), dp(this, 1), LINE));
        return s;
    }

    static List<String> names(List<JSONObject> l) { List<String> o = new ArrayList<>(); for (JSONObject j : l) o.add(j.optString("name")); return o; }

    static List<String> serviceLabels(List<JSONObject> l) {
        List<String> o = new ArrayList<>();
        for (JSONObject j : l) o.add(j.optString("name") + " · " + j.optInt("durationMinutes") + " min · " + Money.fmt(j.optString("price")));
        return o;
    }

    interface Text { void changed(String s); }

    static TextWatcher watcher(Text t) {
        return new TextWatcher() {
            public void beforeTextChanged(CharSequence s, int a, int b, int c) {}
            public void onTextChanged(CharSequence s, int a, int b, int c) {}
            public void afterTextChanged(Editable e) { t.changed(e.toString()); }
        };
    }

    // ================================================================ cassa
    void incassa(String appointmentId) {
        JSONObject a = engine.find("appointments", appointmentId);
        if (a == null || !engine.can("cassa.incassa")) return;
        BigDecimal residual = Money.of(a.optString("total")).subtract(Money.of(a.optString("amountPaid")));
        Dialog d = sheet();
        LinearLayout box = vbox(this);
        card(this, box);
        box.addView(text(this, "Incassa · " + a.optString("customerName"), 22, TEXT, true));
        box.addView(text(this, a.optString("serviceName"), 15, MUTED, false));
        // v9: parte pagata online da registrare sullo scontrino come pagamento elettronico
        final BigDecimal prepaid = engine.prepaidToFiscalize(appointmentId);
        JSONObject payer = engine.find("customers", a.optString("customerId"));
        if (payer != null && !Ui.str(payer, "alert").isEmpty()) box.addView(alertBanner(this, Ui.str(payer, "alert")));
        // riepilogo: totale, già pagato (online o prima), da incassare in grande
        BigDecimal paid = Money.of(a.optString("amountPaid"));
        LinearLayout sum = vbox(this);
        sum.setTag("cassa-summary");
        sum.setBackground(round(BRAND_SOFT, dp(this, 12), 0, 0));
        sum.setPadding(dp(this, 16), dp(this, 12), dp(this, 16), dp(this, 12));
        sum.addView(sumRow("Totale", Money.fmt(a.optString("total")), 17, TEXT));
        String online = Labels.onlinePayment(a);
        if (paid.signum() > 0) sum.addView(sumRow(online != null ? "Già pagato online" : "Già pagato", "− " + Money.fmt(paid), 17, OK));
        if (online != null) { TextView o = text(this, online, 14, OK, false); sum.addView(o); }
        LinearLayout due = sumRow("Da incassare", Money.fmt(residual.max(BigDecimal.ZERO)), 26, TEXT);
        due.setTag("cassa-due");
        LinearLayout.LayoutParams dlp = lp(-1, -2); dlp.topMargin = dp(this, 6);
        sum.addView(due, dlp);
        if (prepaid.signum() > 0) sum.addView(text(this, "Scontrino: totale " + Money.fmt(prepaid.add(residual.max(BigDecimal.ZERO))) + " · elettronico (online) " + Money.fmt(prepaid) + " + incasso ora", 14, MUTED, false));
        // v12: acconto online già documentato con il suo scontrino → lo scontrino di oggi copre solo il resto
        BigDecimal acconto = engine.accontoFiscalized(a);
        if (prepaid.signum() == 0 && acconto.signum() > 0) {
            String doc = engine.accontoDocument(a);
            TextView an = text(this, "✓ Acconto online " + Money.fmt(acconto) + " già scontrinato" + (doc == null ? "" : " (n. " + doc + ")")
                    + ": lo scontrino di oggi copre solo il resto" + (residual.signum() > 0 ? " (" + Money.fmt(residual) + ")" : " — nessun nuovo scontrino per il servizio") + ".", 14, OK, true);
            an.setTag("cassa-acconto-note");
            sum.addView(an);
        }
        LinearLayout.LayoutParams slp = lp(-1, -2); slp.topMargin = dp(this, 10);
        box.addView(sum, slp);
        cashProducts(box, a, d);
        box.addView(label("Importo da incassare ora (€)"));
        EditText amount = input(this, "0,00", InputType.TYPE_CLASS_NUMBER | InputType.TYPE_NUMBER_FLAG_DECIMAL);
        amount.setTag("cassa-amount");
        amount.setText(Money.str(residual.max(BigDecimal.ZERO)).replace('.', ','));
        amount.setTextSize(28);
        amount.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
        box.addView(amount, lp(-1, -2));
        box.addView(label("Come paga"));
        String[] codes = {"CASH", "CARD", "TRANSFER", "OTHER"};
        final int[] sel = {0};
        Grid methods = new Grid(this, 120, 8, 4);
        Button[] mb = new Button[codes.length];
        CheckBox fiscal = new CheckBox(this);
        fiscal.setTextSize(16);
        fiscal.setMinHeight(dp(this, 48));
        String unavailable = engine.fiscalUnavailableReason();
        boolean fiscalAllowed = engine.can("cassa.fiscale") && unavailable == null;
        fiscal.setText(fiscalAllowed ? "Emetti scontrino (" + engine.fiscalModel().replace("AXON_", "Axon ") + ")" : "Scontrino non disponibile: " + (unavailable != null ? unavailable : "permesso cassa.fiscale mancante"));
        fiscal.setChecked(fiscalAllowed);
        fiscal.setEnabled(fiscalAllowed);
        for (int i = 0; i < codes.length; i++) {
            final int idx = i;
            mb[i] = button(this, Labels.method(codes[i]), WHITE, TEXT);
            mb[i].setTextSize(18); mb[i].setSingleLine(true); mb[i].setGravity(android.view.Gravity.CENTER); mb[i].setPadding(dp(this, 6), 0, dp(this, 6), 0);
            mb[i].setMinHeight(dp(this, 60)); mb[i].setMinimumHeight(dp(this, 60));
            mb[i].setTag("method-" + codes[i]);
            mb[i].setOnClickListener(v -> {
                sel[0] = idx;
                for (int k = 0; k < mb.length; k++) choice(this, mb[k], k == idx);
                boolean ok2 = fiscalAllowed && (idx == 0 || idx == 1); fiscal.setEnabled(ok2); fiscal.setChecked(ok2);
            });
            choice(this, mb[i], i == 0);
            methods.addView(mb[i]);
        }
        box.addView(methods, lp(-1, -2));
        box.addView(fiscal);
        if (engine.apiVersion() >= 6 && residual.signum() > 0) WalletScreens.cashOptions(this, box, a, d);
        TextView err = text(this, "", 15, DANGER, false);
        box.addView(err);
        LinearLayout buttons = hbox(this);
        Button cancel = secondary(this, "Annulla"), ok = big(this, "Incassa", OK);
        ok.setTag("cassa-confirm");
        ok.setSingleLine(true);
        Runnable okLabel = () -> {
            String raw = amount.getText().toString().trim().replace(',', '.');
            BigDecimal v; try { v = new BigDecimal(raw); } catch (Exception ex) { v = null; }
            ok.setText(v == null ? "Incassa" : v.signum() == 0 && prepaid.signum() > 0 ? "Emetti scontrino" : "Incassa " + Money.fmt(Money.str(v.setScale(2, java.math.RoundingMode.HALF_UP))));
        };
        amount.addTextChangedListener(watcher(q -> okLabel.run()));
        okLabel.run();
        cancel.setMinHeight(dp(this, 64)); cancel.setMinimumHeight(dp(this, 64));
        buttons.addView(cancel, weight(1)); buttons.addView(gap(this, 10)); buttons.addView(ok, weight(2));
        // pulsanti sempre visibili in fondo (anche su telefono orizzontale, senza scorrere)
        buttons.setPadding(dp(this, 16), dp(this, 8), dp(this, 16), dp(this, 12));
        buttons.setBackgroundColor(WHITE);
        cancel.setOnClickListener(v -> d.dismiss());
        ok.setOnClickListener(v -> {
            BigDecimal value;
            try { value = new BigDecimal(amount.getText().toString().trim().replace(',', '.')).setScale(2, java.math.RoundingMode.UNNECESSARY); }
            catch (Exception e) { err.setText("Importo non valido"); return; }
            String method = codes[sel[0]];
            boolean emit = fiscal.isChecked() && fiscal.isEnabled();
            if (value.signum() == 0 && prepaid.signum() > 0 && emit) {
                // Interamente prepagato: solo scontrino elettronico, nessun incasso.
                d.dismiss();
                emitReceipt(appointmentId, a.optString("serviceName"), BigDecimal.ZERO.setScale(2), prepaid, method);
                return;
            }
            if (value.signum() <= 0) { err.setText("Importo non valido"); return; }
            Runnable record = () -> {
                try {
                    engine.enqueue("payment.record", new JSONObject().put("appointmentId", appointmentId).put("amount", Money.str(value)).put("method", method));
                } catch (Exception e) { toast(e.getMessage()); return; }
                d.dismiss();
                if (emit) emitReceipt(appointmentId, a.optString("serviceName"), value, prepaid, method);
                else toast("Incasso registrato: " + Money.fmt(value));
            };
            if (value.compareTo(residual) > 0) confirm("Importo superiore al residuo", "Registrare " + Money.fmt(value) + " (residuo " + Money.fmt(residual) + ")?", "Registra", record);
            else record.run();
        });
        ScrollView sv = new ScrollView(this);
        box.setBackground(null);
        sv.addView(box);
        LinearLayout frame = vbox(this);
        frame.setBackground(round(WHITE, dp(this, 12), dp(this, 1), LINE));
        frame.addView(sv, new LinearLayout.LayoutParams(-1, -2, 1f));
        frame.addView(buttons, lp(-1, -2));
        d.setContentView(frame);
        d.show();
    }

    /**
     * Cassa: prodotti del conto (rimovibili finché l'appuntamento è attivo) e "+ Prodotto" (stesso selettore della scheda).
     * Gli articoli finiscono sull'appuntamento (appointment.product.add), quindi nel totale e nello scontrino; la cassa si riapre aggiornata.
     */
    void cashProducts(LinearLayout box, JSONObject a, Dialog d) {
        String id = a.optString("id"), status = a.optString("status");
        boolean canAdd = engine.inventory().optBoolean("enabled") && engine.can("agenda.edit") && engine.canEditFor(a.optString("staffId")) && !"CANCELLED".equals(status) && !"NO_SHOW".equals(status);
        boolean canRemove = canAdd && ApptSheet.active(status);
        JSONArray products = a.optJSONArray("products");
        LinearLayout list = vbox(this);
        list.setTag("cassa-products");
        if (products != null && products.length() > 0) {
            list.addView(label("Prodotti nel conto"));
            for (int i = 0; i < products.length(); i++) {
                JSONObject p = products.optJSONObject(i);
                LinearLayout r = hbox(this);
                r.setPadding(dp(this, 12), 0, 0, 0);
                r.setBackground(round(WHITE, dp(this, 10), dp(this, 1), LINE));
                BigDecimal line = Money.of(p.optString("unitPrice")).multiply(BigDecimal.valueOf(p.optInt("quantity", 1)));
                r.addView(text(this, p.optInt("quantity", 1) + " × " + p.optString("description"), 16, TEXT, false), weight(1));
                r.addView(text(this, Money.fmt(Money.str(line)), 16, TEXT, true));
                if (canRemove) {
                    r.addView(gap(this, 8));
                    Button x = secondary(this, "✕");
                    x.setTag("cassa-remove-" + p.optString("id"));
                    x.setOnClickListener(v -> confirm("Togli prodotto", "Togliere " + p.optString("description") + " dal conto?" + (p.isNull("productId") ? "" : " La giacenza verrà ricaricata."), "Togli", () -> {
                        try { engine.enqueue("appointment.product.remove", new JSONObject().put("lineId", p.getString("id"))); } catch (Exception ex) { toast(ex.getMessage()); return; }
                        d.dismiss(); incassa(id);
                    }));
                    r.addView(x, lp(dp(this, 56), dp(this, 48)));
                } else r.addView(gap(this, 12));
                list.addView(r, lpm(-1, -2, dp(this, 2)));
            }
        }
        if (canAdd) {
            Button add = secondary(this, "+ Prodotto");
            add.setTag("cassa-add-product");
            add.setOnClickListener(v -> { d.dismiss(); ApptSheet.addProduct(this, id, () -> incassa(id)); });
            list.addView(add, lpm(-1, -2, dp(this, 2)));
        }
        if (list.getChildCount() > 0) box.addView(list, lp(-1, -2));
    }

    LinearLayout sumRow(String label, String value, float sp, int color) {
        LinearLayout r = hbox(this);
        r.addView(text(this, label, sp == 17 ? 16 : 18, sp == 17 ? MUTED : TEXT, sp != 17), weight(1));
        TextView v = text(this, value, sp, color, true);
        v.setSingleLine(true);
        r.addView(v);
        return r;
    }

    @SuppressWarnings("deprecation")
    void emitReceipt(String appointmentId, String description, BigDecimal amount, String method) {
        emitReceipt(appointmentId, description, amount, BigDecimal.ZERO, method);
    }

    @SuppressWarnings("deprecation")
    void emitReceipt(String appointmentId, String description, BigDecimal amount, BigDecimal prepaid, String method) {
        emitReceipt(appointmentId, null, description, amount, prepaid, method);
    }

    @SuppressWarnings("deprecation")
    void emitReceipt(String appointmentId, String saleId, String description, BigDecimal amount, BigDecimal prepaid, String method) {
        ProgressDialog p = new ProgressDialog(this);
        p.setMessage("Emissione scontrino in corso… non spegnere il registratore");
        p.setCancelable(false);
        track(p).show();
        engine.emitReceipt(appointmentId, saleId, description, amount, prepaid, method, (e, error) -> {
            p.dismiss();
            if (error != null) { alert("Scontrino non emesso", error.getMessage() + "\n\nL'incasso è stato registrato."); return; }
            switch (e.state) {
                case FiscalJournal.EMITTED: toast("Scontrino emesso n. " + e.documentNumber); break;
                case FiscalJournal.NOT_SENT: alert("Scontrino non emesso", e.detail + "\n\nNessun comando di vendita è stato inviato: puoi riprovare da Cassa / Fiscale dopo aver risolto. L'incasso è stato registrato."); break;
                default: alert("ESITO INCERTO", "Lo scontrino potrebbe essere stato emesso.\n\n" + e.detail + "\n\nNON RIPETERE l'operazione: controlla il registratore e indica l'esito in Cassa / Fiscale › Registro.");
            }
        });
    }

    void sospesiTab() {
        ScrollView sv = new ScrollView(this);
        LinearLayout list = vbox(this);
        list.setPadding(dp(this, 16), dp(this, 12), dp(this, 16), dp(this, 12));
        sv.addView(list);
        content.addView(sv);
        refreshTab = () -> {
            list.removeAllViews();
            if (QuickSale.available(engine) && engine.inventory().optBoolean("enabled")) {
                Button sale = big(this, "Vendita al banco (prodotti)", OK);
                sale.setTag("cassa-quick-sale");
                sale.setOnClickListener(v -> QuickSale.start(this));
                list.addView(sale, lpm(-1, -2, dp(this, 4)));
            }
            if (ReceiptsScreen.visible(engine)) {
                Button hist = secondary(this, "Scontrini e vendite di oggi (storno, annullo)");
                hist.setTag("cassa-receipts");
                hist.setOnClickListener(v -> go("scontrini"));
                list.addView(hist, lpm(-1, -2, dp(this, 4)));
            }
            list.addView(text(this, "Sospesi (completati non saldati)", 20, TEXT, true));
            JSONArray all = engine.list("appointments");
            java.time.ZoneId z = engine.zone();
            int n = 0;
            for (int i = 0; i < all.length(); i++) {
                JSONObject a = all.optJSONObject(i);
                if (a == null || !"COMPLETED".equals(a.optString("status"))) continue;
                BigDecimal residual = Money.of(a.optString("total")).subtract(Money.of(a.optString("amountPaid")));
                if (residual.signum() <= 0) continue;
                n++;
                LinearLayout r = hbox(this);
                card(this, r);
                LinearLayout info = vbox(this);
                String when = "";
                try { when = Instant.parse(a.getString("startsAt")).atZone(z).format(DateTimeFormatter.ofPattern("d MMM HH:mm", Locale.ITALY)); } catch (Exception ignored) {}
                info.addView(text(this, a.optString("customerName"), 17, TEXT, true));
                info.addView(text(this, when + " · " + a.optString("serviceName") + " · pagato " + Money.fmt(a.optString("amountPaid")) + " su " + Money.fmt(a.optString("total")), 14, MUTED, false));
                r.addView(info, weight(1));
                Button b = primary(this, "Incassa " + Money.fmt(residual));
                b.setOnClickListener(v -> incassa(a.optString("id")));
                r.addView(b);
                list.addView(r, lpm(-1, -2, dp(this, 4)));
            }
            if (n == 0) list.addView(text(this, "Nessun sospeso.", 16, MUTED, false));
        };
        refreshTab.run();
    }

    // ================================================================ clienti
    void clientiTab() {
        LinearLayout box = vbox(this);
        box.setPadding(dp(this, 16), dp(this, 12), dp(this, 16), 0);
        EditText search = input(this, "Cerca per nome, telefono o email", InputType.TYPE_CLASS_TEXT);
        box.addView(search, lp(-1, -2));
        ScrollView sv = new ScrollView(this);
        LinearLayout list = vbox(this);
        sv.addView(list);
        box.addView(sv, new LinearLayout.LayoutParams(-1, 0, 1));
        content.addView(box);
        refreshTab = () -> {
            list.removeAllViews();
            List<JSONObject> found = searchCustomers(search.getText().toString(), 200);
            for (JSONObject c : found) {
                LinearLayout r = hbox(this);
                card(this, r);
                LinearLayout info = vbox(this);
                info.addView(text(this, c.optString("name"), 17, TEXT, true));
                String contact = c.optString("phone") + (c.optString("phone").isEmpty() || c.optString("email").isEmpty() ? "" : " · ") + c.optString("email");
                if (!contact.isEmpty()) info.addView(text(this, contact, 14, MUTED, false));
                if (!Ui.str(c, "alert").isEmpty()) {
                    TextView warn = text(this, "⚠ " + Ui.str(c, "alert"), 14, DANGER, true);
                    warn.setSingleLine(true); warn.setEllipsize(android.text.TextUtils.TruncateAt.END);
                    info.addView(warn);
                }
                r.addView(info, weight(1));
                r.addView(text(this, c.optInt("points") + " pt", 15, BRAND, true));
                r.setMinimumHeight(dp(this, 64));
                r.setGravity(android.view.Gravity.CENTER_VERTICAL);
                if (engine.can("agenda.edit")) {
                    // azione più frequente dalla lista: prenotare per quel cliente senza aprire la scheda
                    Button book = secondary(this, "Prenota");
                    book.setTag("clienti-book");
                    book.setMinHeight(dp(this, 52)); book.setMinimumHeight(dp(this, 52));
                    book.setOnClickListener(v -> BookingScreen.show(this, null, null, c.optString("id")));
                    r.addView(gap(this, 12));
                    r.addView(book, lp(dp(this, getResources().getConfiguration().screenWidthDp >= 600 ? 120 : 100), -2));
                }
                r.setOnClickListener(v -> customerSheet(c));
                list.addView(r, lpm(-1, -2, dp(this, 4)));
            }
            if (found.isEmpty()) {
                String q = search.getText().toString().trim();
                list.addView(text(this, q.isEmpty() ? "Ancora nessun cliente: si aggiungono con la prima prenotazione." : "Nessun cliente per «" + q + "».", 16, MUTED, false));
                if (!q.isEmpty() && engine.can("agenda.edit")) {
                    Button nb = primary(this, "+ Nuova prenotazione con nuovo cliente");
                    nb.setOnClickListener(v -> newAppointment(null, null));
                    list.addView(nb, lpm(-1, -2, dp(this, 8)));
                }
            }
        };
        search.addTextChangedListener(watcher(q -> refreshTab.run()));
        refreshTab.run();
    }

    void customerSheet(JSONObject c) { CustomerScreens.detail(this, c.optString("id")); }

    // ================================================================ fiscale
    void fiscaleTab() {
        ScrollView sv = new ScrollView(this);
        LinearLayout box = vbox(this);
        box.setPadding(dp(this, 16), dp(this, 12), dp(this, 16), dp(this, 24));
        sv.addView(box);
        content.addView(sv);
        refreshTab = () -> {
            // non ricostruire mentre l'amministratore sta modificando le impostazioni
            if (box.findFocus() instanceof EditText) return;
            box.removeAllViews();
            box.addView(text(this, "Registratore telematico", 20, TEXT, true));
            // stato in un colpo d'occhio (pronto / da verificare / non configurato) e azioni rapide
            FiscalJournal.Entry blocking = FiscalJournal.blocking(engine.db);
            FiscalClosing.Entry zBlock = FiscalClosing.blocking(engine.db);
            String why = engine.fiscalUnavailableReason();
            String stateText; int fg, bg;
            if (blocking != null || zBlock != null) { stateText = "⚠ Esito da verificare: nessuna emissione finché non indichi l'esito qui sotto"; fg = 0xFFE65100; bg = 0xFFFFF3E0; }
            else if (engine.fiscalModel() == null) { stateText = "Nessun registratore configurato: gli incassi si registrano senza scontrino"; fg = MUTED; bg = BG; }
            else if (why != null) { stateText = "✕ " + why; fg = DANGER; bg = 0xFFFDECEA; }
            else { stateText = "✓ Pronto per emettere scontrini"; fg = OK; bg = 0xFFE8F5E9; }
            TextView st = text(this, stateText, 17, fg, true);
            st.setTag("fiscal-state");
            st.setBackground(round(bg, dp(this, 12), 0, 0));
            st.setPadding(dp(this, 16), dp(this, 14), dp(this, 16), dp(this, 14));
            box.addView(st, lpm(-1, -2, dp(this, 6)));
            LinearLayout quick = hbox(this);
            if (engine.fiscalModel() != null && engine.can("cassa.fiscale")) {
                Button tq = secondary(this, "Test connessione");
                tq.setTag("fiscal-test-quick");
                tq.setOnClickListener(v -> { tq.setEnabled(false); engine.testFiscal((r, e) -> { tq.setEnabled(true); alert("Test registratore", e != null ? "Non raggiungibile: " + e.getMessage() : r); }); });
                quick.addView(tq, weight(1)); quick.addView(gap(this, 8));
            }
            Button hist = secondary(this, "Scontrini di oggi");
            hist.setOnClickListener(v -> go("scontrini"));
            quick.addView(hist, weight(1));
            box.addView(quick, lpm(-1, -2, dp(this, 4)));
            LinearLayout info = vbox(this);
            card(this, info);
            JSONObject f = engine.fiscalConfig();
            String model = engine.fiscalModel();
            info.addView(row("Modello", model == null ? "Non configurato" : model.equals("AXON_DADO") ? "Axon Dado RT (G100, rete)" : model.equals("AXON_DCR13") ? "Axon DCR13/C80 integrata" : model));
            if ("AXON_DADO".equals(model)) info.addView(row("Indirizzo", f.optString("host") + ":" + f.optInt("port", 80)));
            info.addView(row("Reparto IVA", String.valueOf(engine.department()) + " (vatCode " + (f == null ? "" : f.optString("vatCode")) + ")"));
            info.addView(row("Verificato", f != null && f.optBoolean("verified") ? "Sì" : "No"));
            String reason = engine.fiscalUnavailableReason();
            if (reason != null) info.addView(text(this, reason, 15, DANGER, false));
            box.addView(info, lpm(-1, -2, dp(this, 4)));
            if (engine.isAdmin()) fiscalConfigCard(box, f);
            if (engine.isAdmin()) {
                LinearLayout local = vbox(this);
                card(this, local);
                local.addView(text(this, "Impostazioni locali di questa postazione", 16, TEXT, true));
                EditText cash = numberField(local, "Totalizzatore contanti (1-20)", engine.localInt("fiscal_cash_index", 1));
                EditText card = numberField(local, "Totalizzatore carta/POS (1-20)", engine.localInt("fiscal_card_index", 2));
                EditText dept = numberField(local, "Reparto (0 = usa vatCode della dashboard)", engine.localInt("fiscal_department", 0));
                Button save = secondary(this, "Salva impostazioni");
                save.setOnClickListener(v -> {
                    try {
                        int c1 = Integer.parseInt(cash.getText().toString()), c2 = Integer.parseInt(card.getText().toString()), dp = Integer.parseInt(dept.getText().toString());
                        if (c1 < 1 || c1 > 20 || c2 < 1 || c2 > 20 || dp < 0 || dp > 99) throw new Exception();
                        engine.setLocalInt("fiscal_cash_index", c1); engine.setLocalInt("fiscal_card_index", c2); engine.setLocalInt("fiscal_department", dp);
                        toast("Impostazioni salvate");
                    } catch (Exception e) { toast("Valori non validi"); }
                });
                local.addView(save, lpm(-1, -2, dp(this, 4)));
                Button test = primary(this, "Test connessione");
                test.setOnClickListener(v -> {
                    test.setEnabled(false); test.setText("Verifica in corso…");
                    engine.testFiscal((r, e) -> { test.setEnabled(true); test.setText("Test connessione"); alert("Test registratore", e != null ? "Non raggiungibile: " + e.getMessage() : r); });
                });
                local.addView(test, lpm(-1, -2, dp(this, 4)));
                box.addView(local, lpm(-1, -2, dp(this, 4)));
            }
            box.addView(text(this, "Registro scontrini di questa postazione", 18, TEXT, true));
            List<FiscalJournal.Entry> entries = engine.db.all();
            if (entries.isEmpty()) box.addView(text(this, "Nessuna emissione.", 15, MUTED, false));
            DateTimeFormatter fmt = DateTimeFormatter.ofPattern("d MMM HH:mm", Locale.ITALY);
            for (FiscalJournal.Entry e : entries.subList(0, Math.min(100, entries.size()))) {
                LinearLayout r = vbox(this);
                card(this, r);
                boolean review = FiscalJournal.needsReview(e);
                if (review) r.setBackground(round(0xFFFFF3E0, dp(this, 12), dp(this, 2), 0xFFE65100));
                r.addView(text(this, Instant.ofEpochMilli(e.createdAt).atZone(engine.zone()).format(fmt) + " · " + Money.fmt(e.amount) + " · " + Labels.method(e.method == null ? "" : e.method), 16, TEXT, true));
                r.addView(text(this, Labels.fiscalState(e.state) + (e.documentNumber == null ? "" : " · n. " + e.documentNumber), 15, review ? 0xFFE65100 : MUTED, review));
                boolean failed = FiscalJournal.NOT_SENT.equals(e.state) || FiscalJournal.UNCERTAIN.equals(e.state);
                if (e.detail != null && !e.detail.isEmpty()) r.addView(text(this, failed ? "Motivo: " + Engine.shortReason(e.detail) : e.detail, 13, failed && review ? 0xFFE65100 : MUTED, false));
                if (review && engine.can("cassa.fiscale")) {
                    LinearLayout bs = hbox(this);
                    Button yes = secondary(this, "È stato emesso"), no = secondary(this, "Non è stato emesso");
                    yes.setOnClickListener(v -> {
                        EditText num = input(this, "Numero documento (es. 0012-0034)", InputType.TYPE_CLASS_TEXT);
                        track(new AlertDialog.Builder(this).setTitle("Scontrino emesso").setMessage("Verificato sul registratore (giornale elettronico) che lo scontrino è stato emesso?")
                                .setView(num).setNegativeButton("Indietro", null)
                                .setPositiveButton("Confermo", (dd, w) -> engine.reviewFiscal(e.id, true, num.getText().toString().trim(), (x, err) -> { if (err != null) toast(err.getMessage()); refreshTab.run(); })).show());
                    });
                    no.setOnClickListener(v -> confirm("Scontrino non emesso", "Verificato sul registratore che lo scontrino NON è stato emesso? Potrai emetterne uno nuovo.", "Confermo",
                            () -> engine.reviewFiscal(e.id, false, null, (x, err) -> { if (err != null) toast(err.getMessage()); refreshTab.run(); })));
                    bs.addView(yes, weight(1)); bs.addView(gap(this, 8)); bs.addView(no, weight(1));
                    r.addView(bs, lpm(-1, -2, dp(this, 2)));
                }
                if (FiscalJournal.NOT_SENT.equals(e.state) || FiscalJournal.VERIFIED_NOT_EMITTED.equals(e.state)) {
                    JSONObject a = e.appointmentId == null ? null : engine.find("appointments", e.appointmentId);
                    if (a != null && engine.can("cassa.fiscale") && engine.fiscalUnavailableReason() == null) {
                        Button retry = secondary(this, "Emetti di nuovo");
                        BigDecimal retryPrepaid = engine.retryPrepaid(e);
                        retry.setOnClickListener(v -> confirm("Nuova emissione", "Emettere uno scontrino di " + Money.fmt(Money.of(e.amount).add(retryPrepaid)) + "?", "Emetti",
                                () -> emitReceipt(e.appointmentId, a.optString("serviceName"), Money.of(e.amount), retryPrepaid, e.method)));
                        r.addView(retry, lpm(-1, -2, dp(this, 2)));
                    }
                }
                box.addView(r, lpm(-1, -2, dp(this, 4)));
            }
            box.addView(text(this, "Postazione: " + engine.db.get("device_name") + " · " + engine.deviceId() + " · v" + BuildConfig.VERSION_NAME, 12, MUTED, false));
            Button upd = secondary(this, "Controlla aggiornamenti app");
            upd.setOnClickListener(v -> updater().check(true));
            box.addView(upd, lpm(-1, -2, dp(this, 4)));
        };
        refreshTab.run();
    }

    /** Bozza della configurazione registratore (sopravvive ai ridisegni durante la sync). */
    JSONObject fiscalDraft;

    static final String[] FISCAL_MODELS = {"", "AXON_DADO", "AXON_DCR13"};
    static final String[] FISCAL_MODEL_LABELS = {"Nessun registratore", "Axon-Micrelec Dado RT / RT30 (rete)", "Axon DCR13 / C80 (Android integrato)"};

    /** Configurazione del registratore per tutte le postazioni (come dashboard › Dispositivi), operazione "fiscal.settings". */
    void fiscalConfigCard(LinearLayout box, JSONObject saved) {
        LinearLayout c = vbox(this);
        card(this, c);
        c.addView(text(this, "Configurazione registratore (tutte le postazioni)", 16, TEXT, true));
        boolean supported = engine.apiVersion() >= 5;
        try {
            if (fiscalDraft == null) {
                JSONObject f = saved == null ? new JSONObject() : saved;
                fiscalDraft = new JSONObject().put("model", f.isNull("model") ? "" : f.optString("model")).put("host", f.isNull("host") ? "" : f.optString("host"))
                        .put("port", String.valueOf(f.optInt("port", 80))).put("vatCode", f.optString("vatCode", "1")).put("verified", f.optBoolean("verified"));
            }
        } catch (Exception ignored) {}
        JSONObject d = fiscalDraft;
        android.widget.RadioGroup model = new android.widget.RadioGroup(this);
        int[] ids = new int[FISCAL_MODELS.length];
        for (int i = 0; i < FISCAL_MODELS.length; i++) {
            android.widget.RadioButton r = new android.widget.RadioButton(this);
            r.setText(FISCAL_MODEL_LABELS[i]); r.setTextSize(16); r.setMinHeight(dp(this, 44));
            ids[i] = View.generateViewId(); r.setId(ids[i]); r.setTag("fiscal-model:" + (FISCAL_MODELS[i].isEmpty() ? "NONE" : FISCAL_MODELS[i]));
            model.addView(r);
            if (FISCAL_MODELS[i].equals(d.optString("model"))) model.check(ids[i]);
        }
        c.addView(model);
        Grid g = new Grid(this, 200, 8, 3);
        LinearLayout h1 = vbox(this), h2 = vbox(this), h3 = vbox(this);
        EditText host = field(h1, "Indirizzo IP (Dado)", d.optString("host"), InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        EditText port = field(h2, "Porta", d.optString("port"), InputType.TYPE_CLASS_NUMBER);
        EditText vat = field(h3, "Reparto / codice IVA", d.optString("vatCode"), InputType.TYPE_CLASS_TEXT);
        host.setTag("fiscal-host"); port.setTag("fiscal-port"); vat.setTag("fiscal-vat");
        g.addView(h1); g.addView(h2); g.addView(h3);
        c.addView(g, lp(-1, -2));
        android.widget.CheckBox verified = RemindersScreen.check(this, "Registratore verificato", d.optBoolean("verified"));
        verified.setTag("fiscal-verified");
        c.addView(verified);
        Runnable keep = () -> {
            try {
                int sel = model.getCheckedRadioButtonId(); String mv = "";
                for (int i = 0; i < ids.length; i++) if (ids[i] == sel) mv = FISCAL_MODELS[i];
                d.put("model", mv).put("host", host.getText().toString().trim()).put("port", port.getText().toString().trim())
                        .put("vatCode", vat.getText().toString().trim()).put("verified", verified.isChecked());
                boolean dado = "AXON_DADO".equals(mv);
                h1.setAlpha(dado ? 1f : 0.45f); h2.setAlpha(dado ? 1f : 0.45f); host.setEnabled(dado); port.setEnabled(dado);
            } catch (Exception ignored) {}
        };
        android.text.TextWatcher tw = new android.text.TextWatcher() {
            public void beforeTextChanged(CharSequence s, int a, int b, int c2) {}
            public void onTextChanged(CharSequence s, int a, int b, int c2) {}
            public void afterTextChanged(android.text.Editable s) { keep.run(); }
        };
        host.addTextChangedListener(tw); port.addTextChangedListener(tw); vat.addTextChangedListener(tw);
        model.setOnCheckedChangeListener((gr, id) -> { verified.setChecked(false); keep.run(); });
        verified.setOnCheckedChangeListener((v, on) -> keep.run());
        keep.run();
        LinearLayout bs = hbox(this);
        Button check = secondary(this, "Verifica"), save = primary(this, "Salva");
        check.setTag("fiscal-check"); save.setTag("fiscal-save");
        check.setOnClickListener(v -> {
            String err = fiscalDraftError(d);
            if (err != null) { toast(err); return; }
            if (d.optString("model").isEmpty()) { toast("Seleziona il modello del registratore"); return; }
            check.setEnabled(false); check.setText("Verifica…");
            JSONObject cfg;
            try { cfg = new JSONObject().put("model", d.optString("model")).put("host", d.optString("host")).put("port", Integer.parseInt(d.optString("port", "80"))); }
            catch (Exception ex) { check.setEnabled(true); check.setText("Verifica"); return; }
            engine.testFiscal(cfg, (r, e) -> {
                check.setEnabled(true); check.setText("Verifica");
                if (e == null) verified.setChecked(true);
                alert("Verifica registratore", e != null ? "Non raggiungibile: " + e.getMessage() : r + "\n\nRicorda di salvare la configurazione.");
            });
        });
        save.setEnabled(supported); save.setAlpha(supported ? 1f : 0.45f);
        save.setOnClickListener(v -> {
            String err = fiscalDraftError(d);
            if (err != null) { toast(err); return; }
            try {
                String mv = d.optString("model");
                JSONObject data = new JSONObject().put("model", mv.isEmpty() ? JSONObject.NULL : mv).put("host", "AXON_DADO".equals(mv) ? d.optString("host") : JSONObject.NULL)
                        .put("port", Integer.parseInt(d.optString("port", "80"))).put("vatCode", d.optString("vatCode")).put("verified", !mv.isEmpty() && d.optBoolean("verified"));
                box.clearFocus();
                fiscalDraft = null;
                enqueue("fiscal.settings", data, "Configurazione registratore salvata");
            } catch (Exception ex) { toast(ex.getMessage()); }
        });
        bs.addView(check, weight(1)); bs.addView(gap(this, 8)); bs.addView(save, weight(1));
        c.addView(bs, lpm(-1, -2, dp(this, 4)));
        if (!supported) c.addView(text(this, "Il server collegato non accetta ancora la configurazione dalla postazione: usa la dashboard online (Dispositivi).", 13, DANGER, false));
        else c.addView(text(this, "Vale per tutte le postazioni dell'attività. \"Verifica\" prova la connessione da questa postazione senza emettere documenti.", 13, MUTED, false));
        box.addView(c, lpm(-1, -2, dp(this, 4)));
    }

    /** Validazione come il server (null = ok). */
    static String fiscalDraftError(JSONObject d) {
        String mv = d.optString("model");
        int port;
        try { port = Integer.parseInt(d.optString("port", "80")); } catch (Exception e) { port = -1; }
        if (port < 1 || port > 65535) return "Porta non valida (1-65535)";
        String vat = d.optString("vatCode").trim();
        if (vat.isEmpty() || vat.length() > 4) return "Reparto / codice IVA: da 1 a 4 caratteri";
        if ("AXON_DADO".equals(mv) && d.optString("host").trim().isEmpty()) return "Indica l'indirizzo IP del registratore";
        if (d.optString("host").length() > 100) return "Indirizzo troppo lungo";
        return null;
    }

    EditText numberField(LinearLayout parent, String label, int value) {
        parent.addView(label(label));
        EditText e = input(this, label, InputType.TYPE_CLASS_NUMBER);
        e.setText(String.valueOf(value));
        parent.addView(e, lp(-1, -2));
        return e;
    }
}
