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

    @Override protected void onResume() { super.onResume(); immersive(); engine.startLoop(); engine.syncAsync(null); }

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
        GridLayout grid = new GridLayout(this);
        int cols = Math.max(2, getResources().getDisplayMetrics().widthPixels / dp(this, 200));
        grid.setColumnCount(cols);
        for (int i = 0; i < ops.length(); i++) {
            JSONObject op = ops.optJSONObject(i);
            Button b = button(this, op.optString("name") + (op.optBoolean("admin") ? "\nTitolare" : ""), WHITE, TEXT);
            b.setTextSize(18);
            b.setMinHeight(dp(this, 96));
            GridLayout.LayoutParams p = new GridLayout.LayoutParams(GridLayout.spec(GridLayout.UNDEFINED), GridLayout.spec(GridLayout.UNDEFINED, 1f));
            p.width = 0; p.setMargins(dp(this, 6), dp(this, 6), dp(this, 6), dp(this, 6));
            b.setOnClickListener(v -> pinPad(op));
            grid.addView(b, p);
        }
        body.addView(grid, lp(-1, -2));
        return box;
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
                    if (Boolean.TRUE.equals(ok)) { d.dismiss(); engine.login(op); }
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
        if (engine.can("cassa.incassa")) out.add(new String[]{"sospesi", "Sospesi"});
        if (engine.can("clienti.view")) out.add(new String[]{"clienti", engine.label("customers", "Clienti")});
        if (engine.can("agenda.view") && Pets.boarding(engine)) out.add(new String[]{"pensione", "Pensione"});
        if (engine.can("agenda.view") || admin) out.add(new String[]{"staff", engine.label("staff", "Staff")});
        if (admin) out.add(new String[]{"servizi", engine.label("services", "Servizi")});
        if (engine.can("magazzino")) out.add(new String[]{"magazzino", "Magazzino"});
        if (admin) out.add(new String[]{"fidelity", "Fidelity"});
        if (admin) out.add(new String[]{"promemoria", "Promemoria"});
        if (admin) out.add(new String[]{"profilo", "Profilo attività"});
        if (admin) out.add(new String[]{"moduli", "Moduli"});
        if (engine.can("report.view")) out.add(new String[]{"report", "Report"});
        if (engine.can("chiusure")) out.add(new String[]{"chiusura", "Chiusura"});
        if (engine.can("cassa.fiscale") || admin) out.add(new String[]{"fiscale", "Fiscale"});
        return out;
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
        for (String[] x : secs) {
            boolean on = x[0].equals(tab);
            TextView t = text(this, x[1], 16, on ? WHITE : TEXT, on);
            t.setTag("nav:" + x[0]);
            t.setSingleLine(true);
            t.setPadding(dp(this, 14), dp(this, 12), dp(this, 10), dp(this, 12));
            t.setBackground(on ? round(BRAND, dp(this, 10), 0, 0) : null);
            t.setOnClickListener(v -> { drawerOpen = false; tab = x[0]; render(); });
            rail.addView(t, lpm(-1, -2, dp(this, 2)));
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
        b.setTextSize(14); b.setSingleLine(true);
        b.setMinHeight(dp(this, 40)); b.setMinimumHeight(dp(this, 40));
        b.setMinWidth(dp(this, 44)); b.setMinimumWidth(dp(this, 44));
        b.setPadding(dp(this, 12), 0, dp(this, 12), 0);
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
            req.setText("Richieste " + pend + " · Attesa " + wait);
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

    Dialog sheet() {
        Dialog d = track(new Dialog(this));
        d.requestWindowFeature(Window.FEATURE_NO_TITLE);
        Window w = d.getWindow();
        if (w != null) {
            w.setBackgroundDrawable(new android.graphics.drawable.ColorDrawable(0));
            fitDialog(d, () -> w.setLayout(Math.min(dp(this, 640), getResources().getDisplayMetrics().widthPixels), WindowManager.LayoutParams.WRAP_CONTENT));
        }
        return d;
    }

    void setStatus(JSONObject a, String status) {
        try { engine.enqueue("appointment.status", new JSONObject().put("appointmentId", a.getString("id")).put("status", status)); toast(Labels.status(status)); }
        catch (Exception e) { toast(e.getMessage()); }
    }

    // ================================================================ nuovo appuntamento
    void newAppointment(String staffId, LocalTime time) {
        List<JSONObject> staff = engine.editableStaff(), services = engine.activeServices();
        if (staff.isEmpty() || services.isEmpty()) { alert("Dati mancanti", "Servono almeno un collaboratore e un servizio attivi (configurali in dashboard)."); return; }
        Dialog d = sheet();
        LinearLayout box = vbox(this);
        card(this, box);
        box.addView(text(this, "Nuova prenotazione · " + day.format(DateTimeFormatter.ofPattern("EEEE d MMM", Locale.ITALY)), 22, TEXT, true));
        // avanzamento: tre passi sempre visibili (Cliente → Servizi → Quando), con spunta quando completati
        TextView progress = text(this, "", 15, MUTED, true);
        progress.setTag("booking-progress");
        progress.setPadding(0, dp(this, 4), 0, 0);
        box.addView(progress);
        Spinner staffSp = spinner(names(staff));
        for (int i = 0; i < staff.size(); i++) if (staff.get(i).optString("id").equals(staffId)) staffSp.setSelection(i);
        List<String> slots = new ArrayList<>();
        for (int m = 6 * 60; m < 23 * 60; m += 15) slots.add(String.format(Locale.ROOT, "%02d:%02d", m / 60, m % 60));
        Spinner timeSp = spinner(slots);
        LocalTime t0 = time != null ? time : LocalTime.of(Math.max(6, Math.min(22, LocalTime.now(engine.zone()).getHour() + 1)), 0);
        timeSp.setSelection(Math.max(0, Math.min(slots.size() - 1, (t0.getHour() * 60 + t0.getMinute() - 360) / 15)));
        // Più servizi: il primo spuntato è il principale, gli altri sono aggiuntivi in sequenza (stessa logica della prenotazione online)
        List<JSONObject> picked = new ArrayList<>();
        TextView totalLabel = text(this, "Nessun servizio scelto", 17, BRAND, true);
        totalLabel.setPadding(0, dp(this, 6), 0, 0);
        final JSONObject[] chosen = {null};
        CheckBox isNew = new CheckBox(this);
        Runnable[] progressRef = {null};
        totalLabel.setTag("services-total");
        // v8: categorie animali, durata e prezzo seguono la taglia dell'animale scelto
        final Pets.Picker petPicker = Pets.enabled(engine) && !Pets.boarding(engine) ? Pets.picker(this) : null;
        Runnable refreshTotal = () -> {
            int minutes = 0; BigDecimal price = BigDecimal.ZERO; StringBuilder names = new StringBuilder();
            String size = petPicker == null ? null : petPicker.size();
            for (int i = 0; i < picked.size(); i++) {
                JSONObject orig = picked.get(i), sv = Pets.sized(engine, orig, size);
                if (i == 0 || orig.optBoolean("addsDuration", true)) minutes += sv.optInt("durationMinutes", 30);
                price = price.add(Money.of(sv.optString("price")));
                names.append(i == 0 ? "" : " + ").append(orig.optString("name"));
            }
            if (progressRef[0] != null) progressRef[0].run();
            totalLabel.setText(picked.isEmpty() ? "Nessun servizio scelto" : "Totale " + minutes + " min · " + Money.fmt(Money.str(price)) + (size == null ? "" : " · taglia " + Pets.sizeLabel(size).toLowerCase(Locale.ITALY)) + "\n" + names);
        };
        if (petPicker != null) petPicker.onChange = () -> { try { refreshTotal.run(); } catch (Exception ignored) {} };
        LinearLayout svcBox = vbox(this);
        svcBox.setBackground(round(WHITE, dp(this, 10), dp(this, 1), LINE));
        svcBox.setPadding(dp(this, 10), dp(this, 4), dp(this, 10), dp(this, 6));
        String lastCategory = null;
        for (JSONObject sv : services) {
            String cat = sv.isNull("category") || sv.optString("category").isEmpty() ? "Altri servizi" : sv.optString("category");
            if (!cat.equals(lastCategory)) {
                TextView h = text(this, cat.toUpperCase(Locale.ITALY), 13, MUTED, true);
                h.setPadding(0, dp(this, 8), 0, dp(this, 2));
                svcBox.addView(h);
                lastCategory = cat;
            }
            CheckBox cb = new CheckBox(this);
            cb.setText(sv.optString("name") + " · " + (petPicker != null && Pets.hasSizes(engine, sv.optString("id")) ? Pets.range(engine, sv) : sv.optInt("durationMinutes") + " min · " + Money.fmt(sv.optString("price"))));
            cb.setTextSize(16);
            cb.setMinHeight(dp(this, 52));
            cb.setTag("svc-" + sv.optString("id"));
            cb.setOnCheckedChangeListener((b, on) -> { if (on) { if (!picked.contains(sv)) picked.add(sv); } else picked.remove(sv); refreshTotal.run(); });
            svcBox.addView(cb);
        }
        EditText search = input(this, "Cerca cliente (nome o telefono)", InputType.TYPE_CLASS_TEXT);
        LinearLayout results = vbox(this);
        box.addView(step(this, 1, "Cliente"));
        box.addView(search, lpm(-1, -2, dp(this, 2)));
        box.addView(results);
        TextView chosenLabel = text(this, "", 18, OK, true);
        box.addView(chosenLabel);
        LinearLayout alertBox = vbox(this);
        box.addView(alertBox);
        isNew.setText("Nuovo cliente"); isNew.setTag("booking-new-customer"); isNew.setTextSize(16); isNew.setMinHeight(dp(this, 52));
        box.addView(isNew);
        LinearLayout newBox = vbox(this);
        EditText nName = input(this, "Nome e cognome", InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_WORDS);
        EditText nPhone = input(this, "Telefono", InputType.TYPE_CLASS_PHONE);
        EditText nEmail = input(this, "Email (facoltativa)", InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS);
        newBox.addView(nName, lpm(-1, -2, dp(this, 2))); newBox.addView(nPhone, lpm(-1, -2, dp(this, 2))); newBox.addView(nEmail, lpm(-1, -2, dp(this, 2)));
        newBox.setVisibility(View.GONE);
        box.addView(newBox);
        isNew.setOnCheckedChangeListener((b, c) -> { newBox.setVisibility(c ? View.VISIBLE : View.GONE); search.setEnabled(!c); if (progressRef[0] != null) progressRef[0].run(); if (c) { chosen[0] = null; chosenLabel.setText(""); alertBox.removeAllViews(); results.removeAllViews(); if (petPicker != null) Pets.setOwner(this, petPicker, null); } });
        if (petPicker != null) box.addView(petPicker.view);
        box.addView(step(this, 2, "Servizi"));
        box.addView(svcBox, lp(-1, -2));
        box.addView(totalLabel);
        box.addView(step(this, 3, "Quando e con chi"));
        LinearLayout when = tablet(this) ? hbox(this) : vbox(this);
        LinearLayout wStaff = vbox(this), wTime = vbox(this);
        wStaff.addView(label("Collaboratore")); wStaff.addView(staffSp, lp(-1, dp(this, 56)));
        wTime.addView(label("Ora di inizio")); wTime.addView(timeSp, lp(-1, dp(this, 56)));
        if (tablet(this)) { when.addView(wStaff, weight(1)); when.addView(gap(this, 10)); when.addView(wTime, weight(1)); }
        else { when.addView(wStaff, lp(-1, -2)); when.addView(wTime, lp(-1, -2)); }
        box.addView(when, lp(-1, -2));
        box.addView(label("Note"));
        EditText notes = input(this, "Note (facoltative)", InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_SENTENCES);
        box.addView(notes, lpm(-1, -2, dp(this, 2)));
        search.addTextChangedListener(watcher(q -> {
            results.removeAllViews();
            if (q.trim().length() < 2) return;
            for (JSONObject c : searchCustomers(q, 6)) {
                TextView r = text(this, c.optString("name") + "  " + c.optString("phone"), 17, TEXT, false);
                r.setPadding(dp(this, 14), 0, dp(this, 14), 0);
                r.setGravity(android.view.Gravity.CENTER_VERTICAL);
                r.setMinHeight(dp(this, 52));
                r.setBackground(round(WHITE, dp(this, 8), dp(this, 1), LINE));
                LinearLayout.LayoutParams rp = lp(-1, -2); rp.topMargin = dp(this, 4);
                r.setLayoutParams(rp);
                r.setOnClickListener(v -> { chosen[0] = c; chosenLabel.setText("✓ " + c.optString("name")); if (progressRef[0] != null) progressRef[0].run(); results.removeAllViews(); showCustomerAlert(alertBox, c); if (petPicker != null) Pets.setOwner(this, petPicker, c.optString("id")); });
                results.addView(r);
            }
        }));
        progressRef[0] = () -> progress.setText((chosen[0] != null || isNew.isChecked() ? "✓ " : "1 ") + "Cliente   ›   " + (picked.isEmpty() ? "2 " : "✓ ") + "Servizi   ›   3 Quando");
        progressRef[0].run();
        TextView err = text(this, "", 15, DANGER, false);
        box.addView(err);
        LinearLayout buttons = hbox(this);
        Button cancel = secondary(this, "Annulla"), save = big(this, "Salva appuntamento", BRAND);
        buttons.addView(cancel, weight(1)); buttons.addView(gap(this, 8)); buttons.addView(save, weight(2));
        cancel.setMinHeight(dp(this, 64)); cancel.setMinimumHeight(dp(this, 64));
        buttons.setPadding(dp(this, 16), dp(this, 8), dp(this, 16), dp(this, 12));
        buttons.setBackgroundColor(WHITE);
        cancel.setOnClickListener(v -> d.dismiss());
        save.setOnClickListener(v -> {
            try {
                JSONObject st = staff.get(staffSp.getSelectedItemPosition());
                if (picked.isEmpty()) { err.setText("Scegli almeno un servizio"); return; }
                JSONObject svc = picked.get(0);
                LocalTime lt = LocalTime.parse(slots.get(timeSp.getSelectedItemPosition()));
                Instant start = day.atTime(lt).atZone(engine.zone()).toInstant();
                String petSize = petPicker == null ? null : petPicker.size();
                if (petPicker != null && Pets.requirePet(engine) && petPicker.selectedPetId() == null && !petPicker.isNew()) { err.setText("Scegli l'animale"); return; }
                int minutes = Pets.sized(engine, svc, petSize).optInt("durationMinutes", svc.optInt("durationMinutes", 30));
                JSONArray extras = new JSONArray();
                for (JSONObject x : picked.subList(1, picked.size())) {
                    if (!engine.staffDoes(st.getString("id"), x.getString("id"))) { err.setText(x.optString("name") + " non è abilitato per " + st.optString("name")); return; }
                    int xm = x.optBoolean("addsDuration", true) ? x.optInt("durationMinutes", 0) : 0;
                    minutes += xm;
                    extras.put(new JSONObject().put("extraId", Crypto.uuid()).put("serviceId", x.getString("id")).put("durationMinutes", xm).put("price", Money.str(Money.of(x.optString("price")))));
                }
                Instant end = start.plusSeconds(minutes * 60L);
                JSONObject data = new JSONObject().put("appointmentId", Crypto.uuid()).put("staffId", st.getString("id")).put("serviceId", svc.getString("id")).put("startsAt", start.toString());
                if (extras.length() > 0) data.put("extras", extras);
                JSONObject newPet = null;
                if (isNew.isChecked()) {
                    if (nName.getText().toString().trim().isEmpty() || nPhone.getText().toString().trim().isEmpty()) { err.setText("Nome e telefono obbligatori per il nuovo cliente"); return; }
                    JSONObject c = new JSONObject().put("name", nName.getText().toString().trim()).put("phone", nPhone.getText().toString().trim());
                    if (!nEmail.getText().toString().trim().isEmpty()) c.put("email", nEmail.getText().toString().trim());
                    if (petPicker != null && petPicker.isNew()) {
                        // Nuovo proprietario + nuovo animale: il proprietario nasce con l'animale (pet.save), poi l'appuntamento lo usa per id.
                        newPet = Pets.newPetData(this, petPicker, null, c.put("id", Crypto.uuid()));
                        data.put("customerId", c.getString("id"));
                    } else data.put("customer", c);
                } else if (chosen[0] != null) {
                    data.put("customerId", chosen[0].getString("id"));
                    if (petPicker != null) newPet = Pets.newPetData(this, petPicker, chosen[0].getString("id"), null);
                } else { err.setText("Scegli un cliente o inserisci un nuovo cliente"); return; }
                if (newPet != null) data.put("petId", newPet.getString("petId"));
                else if (petPicker != null && petPicker.selectedPetId() != null) data.put("petId", petPicker.selectedPetId());
                if (petPicker != null && Pets.requirePet(engine) && !data.has("petId")) { err.setText("Scegli l'animale"); return; }
                final JSONObject petToSave = newPet;
                if (!notes.getText().toString().trim().isEmpty()) data.put("notes", notes.getText().toString().trim());
                Overlap.Slot clash = Overlap.find(slotsOf(engine.appointmentsOn(day)), st.getString("id"), start.toEpochMilli(), end.toEpochMilli(), null);
                Runnable commit = () -> { if (petToSave != null) engine.enqueue("pet.save", petToSave); engine.enqueue("appointment.create", data); d.dismiss(); toast("Appuntamento salvato"); };
                if (clash != null) {
                    JSONObject other = engine.find("appointments", clash.id);
                    confirm("Sovrapposizione", st.optString("name") + " ha già un appuntamento in quell'orario" + (other == null ? "" : " (" + other.optString("customerName") + ")") + ". Salvare comunque?", "Salva comunque", commit);
                } else commit.run();
            } catch (Exception e) { err.setText(e.getMessage()); }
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
        LinearLayout.LayoutParams slp = lp(-1, -2); slp.topMargin = dp(this, 10);
        box.addView(sum, slp);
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
        ProgressDialog p = new ProgressDialog(this);
        p.setMessage("Emissione scontrino in corso… non spegnere il registratore");
        p.setCancelable(false);
        track(p).show();
        engine.emitReceipt(appointmentId, description, amount, prepaid, method, (e, error) -> {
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
                r.addView(info, weight(1));
                r.addView(text(this, c.optInt("points") + " pt", 15, BRAND, true));
                r.setOnClickListener(v -> customerSheet(c));
                list.addView(r, lpm(-1, -2, dp(this, 4)));
            }
            if (found.isEmpty()) list.addView(text(this, "Nessun cliente trovato.", 16, MUTED, false));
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
                if (e.detail != null && !e.detail.isEmpty()) r.addView(text(this, e.detail, 13, MUTED, false));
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
