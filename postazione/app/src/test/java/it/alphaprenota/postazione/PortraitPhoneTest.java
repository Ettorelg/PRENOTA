package it.alphaprenota.postazione;

import android.graphics.Bitmap;
import android.view.View;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONArray;
import org.junit.Test;
import org.robolectric.annotation.Config;
import org.robolectric.annotation.GraphicsMode;

import java.io.File;
import java.io.FileOutputStream;

import static org.junit.Assert.*;

/**
 * Stessi test di UiSmokeTest su telefono verticale 360x800dp, più: cassetto laterale a scomparsa,
 * barra superiore compatta e screenshot (se -Dpostazione.screenshots=dir o env POSTAZIONE_SCREENSHOTS).
 */
@Config(sdk = 34, qualifiers = "w360dp-h800dp-port-xhdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
public class PortraitPhoneTest extends UiSmokeTest {

    String prefix() { return m.getResources().getConfiguration().orientation == android.content.res.Configuration.ORIENTATION_LANDSCAPE ? "landscape-" + m.getResources().getConfiguration().screenWidthDp + "dp-" : "portrait-"; }

    View find(String tag) { return m.getWindow().getDecorView().findViewWithTag(tag); }

    @Test public void drawerOpensAndClosesOnPhone() {
        assertFalse(m.railPinned);
        View drawer = find("drawer"), scrim = find("drawer-scrim"), burger = find("menu-button");
        assertNotNull(burger);
        assertEquals(View.GONE, drawer.getVisibility());
        assertTrue(burger.performClick()); idle();
        assertTrue(m.drawerOpen);
        assertEquals(View.VISIBLE, drawer.getVisibility());
        assertEquals(View.VISIBLE, scrim.getVisibility());
        // tocco fuori = chiude
        assertTrue(scrim.performClick()); idle();
        assertFalse(m.drawerOpen);
        // tasto indietro = chiude
        burger.performClick(); idle();
        m.onBackPressed(); idle();
        assertFalse(m.drawerOpen);
        assertEquals("main", m.screen);
        // voce di menu = naviga e chiude
        find("menu-button").performClick(); idle();
        assertTrue(find("nav:report").performClick()); idle();
        assertEquals("report", m.tab);
        assertFalse(m.drawerOpen);
        assertEquals(View.GONE, find("drawer").getVisibility());
    }

    @Test public void compactTopBarAndAgendaToolbar() {
        View bar = ((LinearLayout) ((android.widget.FrameLayout) m.root.getChildAt(0)).getChildAt(0)).getChildAt(0);
        float density = m.getResources().getDisplayMetrics().density;
        assertTrue("barra alta " + bar.getHeight() / density + "dp", bar.getHeight() / density <= 46);
        TextView clock = (TextView) find("top-clock");
        assertNotNull("orologio nella barra", clock);
        assertTrue(clock.getText().toString().matches("\\d{2}:\\d{2}"));
        assertTrue(clock.getWidth() > 0);
        nav("agenda");
        View add = find("agenda-add");
        assertNotNull(add);
        assertTrue(add.getHeight() > 0);
        int[] loc = new int[2]; add.getLocationOnScreen(loc);
        assertTrue("+ Appuntamento in alto", loc[1] / density < 120);
    }

    @Test public void kpiLabelsAreNotBrokenMidWord() {
        nav("home");
        int checked = 0;
        for (TextView t : texts(m.content)) {
            String s = t.getText().toString();
            if (s.equals("Appuntamenti") || s.equals("Da incassare") || s.equals("Incassato oggi")) {
                assertEquals(s, 1, t.getLineCount()); checked++;
            }
        }
        assertEquals(3, checked);
    }

    static java.util.List<TextView> texts(View v) {
        java.util.List<TextView> out = new java.util.ArrayList<>();
        if (v instanceof TextView) out.add((TextView) v);
        if (v instanceof android.view.ViewGroup) for (int i = 0; i < ((android.view.ViewGroup) v).getChildCount(); i++) out.addAll(texts(((android.view.ViewGroup) v).getChildAt(i)));
        return out;
    }

    @Test public void screenshots() throws Exception {
        String dir = System.getProperty("postazione.screenshots", System.getenv("POSTAZIONE_SCREENSHOTS"));
        for (String s : new String[]{"home", "agenda", "sospesi", "clienti", "staff", "servizi", "magazzino", "fidelity", "promemoria", "profilo", "moduli", "richieste", "report", "chiusura", "fiscale"}) {
            nav(s);
            if ("report".equals(s)) {
                LinearLayout out = (LinearLayout) ((LinearLayout) ((android.widget.ScrollView) m.content.getChildAt(0)).getChildAt(0)).getChildAt(1);
                out.removeAllViews();
                ReportScreen.fill(m, out, j("revenue", "1234.50", "previousRevenue", "980.00", "growthPercent", 26, "averageTicket", "41.15", "completed", 30, "appointments", 34, "completionRatePercent", 88,
                        "paymentsByMethod", new JSONArray().put(j("method", "CASH", "amount", "500.00", "count", 12))));
                idle();
            }
            if ("profilo".equals(s)) {
                // anteprime finte (in produzione arrivano dal bucket via URL firmato)
                int[] colors = {0xFF8D6E63, 0xFFD7CCC8, 0xFFA1887F, 0xFF6D4C41};
                String[] keys = {"businesses/biz/logo.jpg", "businesses/biz/g1.jpg", "businesses/biz/g2.jpg", "businesses/biz/g3.jpg"};
                for (int i = 0; i < keys.length; i++) {
                    android.graphics.Bitmap b = android.graphics.Bitmap.createBitmap(160, 120, android.graphics.Bitmap.Config.ARGB_8888);
                    b.eraseColor(colors[i]);
                    engine.thumbs.put(keys[i], b);
                }
                m.refreshTab.run(); idle();
                shot(dir, s);
                scrollMiddle(); shot(dir, s + "-immagini");
                scrollBottom(); shot(dir, s + "-fine");
                continue;
            }
            if ("fiscale".equals(s)) { shot(dir, s); scrollMiddle(); shot(dir, s + "-configurazione"); continue; }
            shot(dir, s);
        }
        nav("agenda");
        View v = find("agenda-view"); v.performClick(); idle(); shot(dir, "agenda-week");
        v.performClick(); idle(); shot(dir, "agenda-month"); v.performClick(); idle();
        nav("home");
        if (find("menu-button") != null) {
            find("menu-button").performClick(); idle();
            m.drawer.animate().cancel(); m.drawer.setTranslationX(0);
            shot(dir, "drawer");
            m.onBackPressed(); idle();
        }
        sheetShot(dir, "sheet-appointment", () -> m.appointmentSheet("a1"));
        sheetShot(dir, "sheet-customer", () -> CustomerScreens.detail(m, "c1"));
        sheetShot(dir, "sheet-requests", () -> RequestsScreen.show(m));
        sheetShot(dir, "sheet-note", () -> ApptSheet.addNote(m, "a1"));
        sheetShot(dir, "sheet-new-appointment-multi", this::fillMultiServiceAppointment);
        sheetShot(dir, "sheet-incassa-wallet", () -> m.incassa("a1"));
        sheetShot(dir, "sheet-tech-card", this::openTechCard);
        sheetShot(dir, "sheet-sell-package", () -> WalletScreens.sellPackage(m, "c1"));
        sheetShot(dir, "sheet-sell-giftcard", () -> WalletScreens.sellCard(m, "c1", "GIFT"));
        sheetShot(dir, "sheet-pay-voucher", () -> { m.incassa("a1"); idle(); WalletScreens.payVoucher(m, engine.find("appointments", "a1"), m.dialogs.get(m.dialogs.size() - 1)); });
        sheetShot(dir, "sheet-customer-edit", () -> CustomerScreens.edit(m, "c1"));
    }

    static android.widget.Button button(View v, String label) {
        if (v instanceof android.widget.Button && label.equals(((android.widget.Button) v).getText().toString())) return (android.widget.Button) v;
        if (v instanceof android.view.ViewGroup) for (int i = 0; i < ((android.view.ViewGroup) v).getChildCount(); i++) { android.widget.Button b = button(((android.view.ViewGroup) v).getChildAt(i), label); if (b != null) return b; }
        return null;
    }

    void scrollMiddle() {
        scrollBottom();
        android.widget.ScrollView sv = (android.widget.ScrollView) m.content.getChildAt(0);
        sv.scrollTo(0, sv.getScrollY() / 2);
    }

    void scrollBottom() {
        android.widget.ScrollView sv = (android.widget.ScrollView) m.content.getChildAt(0);
        View root = m.getWindow().getDecorView();
        root.measure(View.MeasureSpec.makeMeasureSpec(root.getWidth(), View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(root.getHeight(), View.MeasureSpec.EXACTLY));
        root.layout(0, 0, root.getWidth(), root.getHeight());
        sv.scrollTo(0, Math.max(0, sv.getChildAt(0).getHeight() - sv.getHeight()));
    }

    /** Chiusura Z (Axon Dado): conferma con riepilogo e avviso scontrini incerti (non bloccante), poi stato incerto con "Verifica". */
    @Test public void closingZScreen() throws Exception {
        String dir = System.getProperty("postazione.screenshots", System.getenv("POSTAZIONE_SCREENSHOTS"));
        m.engine.snapshot().getJSONObject("fiscal").put("model", "AXON_DADO").put("host", "192.168.1.50");
        FiscalJournal.Entry r = new FiscalJournal.Entry();
        r.id = Crypto.uuid(); r.model = "AXON_DADO"; r.state = FiscalJournal.UNCERTAIN; r.amount = "30.00"; r.method = "CASH"; r.createdAt = System.currentTimeMillis();
        m.engine.db.save(r);
        nav("home"); nav("chiusura"); scrollBottom();
        android.widget.Button z = button(m.content, "CHIUSURA FISCALE Z");
        assertNotNull(z); assertTrue("scontrini incerti non bloccano", z.isEnabled());
        shot(dir, "chiusura-z");
        sheetShot(dir, "chiusura-z-conferma", z::performClick);

        FiscalClosing.Entry c = new FiscalClosing.Entry();
        c.id = Crypto.uuid(); c.kind = FiscalClosing.Z; c.model = "AXON_DADO"; c.state = FiscalClosing.UNCERTAIN; c.day = m.engine.today();
        c.total = "0.00"; c.operator = "Admin"; c.createdAt = System.currentTimeMillis(); c.detail = "Esito non ricevuto (timeout)";
        m.engine.db.saveClosing(c);
        nav("home"); nav("chiusura"); scrollBottom();
        assertFalse("Z incerta blocca nuova Z", button(m.content, "CHIUSURA FISCALE Z").isEnabled());
        assertNotNull(button(m.content, "Verifica chiusura"));
        shot(dir, "chiusura-z-incerta");
    }

    void sheetShot(String dir, String name, Runnable open) throws Exception {
        open.run(); idle();
        assertFalse(m.dialogs.isEmpty());
        android.app.Dialog d = m.dialogs.get(m.dialogs.size() - 1);
        if (dir != null && !dir.isEmpty()) {
            View v = d.getWindow().getDecorView();
            int w = m.getWindow().getDecorView().getWidth(), h = m.getWindow().getDecorView().getHeight();
            v.measure(View.MeasureSpec.makeMeasureSpec(w, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(h, View.MeasureSpec.AT_MOST));
            v.layout(0, 0, v.getMeasuredWidth(), v.getMeasuredHeight());
            Bitmap b = Bitmap.createBitmap(w, Math.max(1, v.getMeasuredHeight()), Bitmap.Config.ARGB_8888);
            b.eraseColor(0xFF888888);
            v.draw(new android.graphics.Canvas(b));
            try (FileOutputStream f = new FileOutputStream(new File(dir, prefix() + name + ".png"))) { b.compress(Bitmap.CompressFormat.PNG, 100, f); }
        }
        m.closeDialogs(); idle();
    }

    void shot(String dir, String name) throws Exception {
        if (dir == null || dir.isEmpty()) return;
        View root = m.getWindow().getDecorView();
        root.measure(View.MeasureSpec.makeMeasureSpec(root.getWidth(), View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(root.getHeight(), View.MeasureSpec.EXACTLY));
        root.layout(0, 0, root.getWidth(), root.getHeight());
        Bitmap b = Bitmap.createBitmap(root.getWidth(), root.getHeight(), Bitmap.Config.ARGB_8888);
        root.draw(new android.graphics.Canvas(b));
        new File(dir).mkdirs();
        try (FileOutputStream f = new FileOutputStream(new File(dir, prefix() + name + ".png"))) { b.compress(Bitmap.CompressFormat.PNG, 100, f); }
    }
}
