package it.alphaprenota.postazione;

import android.graphics.Bitmap;
import android.view.View;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;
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


    /** 0.14.2: in Scontrini il motivo di "non inviato"/"incerto" è visibile (breve, una riga). */
    @Test public void receiptsShowFailureReason() throws Exception {
        engine.snapshot().put("fiscal", j("model", "AXON_DADO", "host", "192.168.1.50", "port", 80, "vatCode", "1", "verified", true, "closings", new JSONArray()));
        String[][] cases = {{"fjn", FiscalJournal.NOT_SENT, "failed to connect to /192.168.5.30 (port 80) after 5000ms"}, {"fju", FiscalJournal.UNCERTAIN, "Read timed out"}};
        for (String[] c : cases) {
            FiscalJournal.Entry r = new FiscalJournal.Entry();
            r.id = c[0]; r.state = c[1]; r.detail = c[2]; r.model = "AXON_DADO"; r.amount = "10.00"; r.method = "CASH"; r.createdAt = System.currentTimeMillis();
            engine.db.save(r);
        }
        nav("scontrini");
        TextView n = (TextView) find("receipt-reason:fjn"), u = (TextView) find("receipt-reason:fju");
        assertNotNull(n); assertNotNull(u);
        assertEquals("Motivo: failed to connect to /192.168.5.30 (port 80) after 5000ms", n.getText().toString());
        assertEquals("Motivo: Read timed out", u.getText().toString());
        assertEquals(160, Engine.shortReason(new String(new char[400]).replace('\0', 'x')).length());
    }

    /** 0.14.2: riepilogo con annullato e netto; l'annullo di un acconto online eredita "pagamento elettronico (online)". */
    @Test public void receiptsNetAfterVoidAndVoidInheritsMethod() throws Exception {
        engine.snapshot().put("fiscal", j("model", "AXON_DADO", "host", "192.168.1.50", "port", 80, "vatCode", "1", "verified", true, "closings", new JSONArray()));
        FiscalJournal.Entry o = new FiscalJournal.Entry();
        o.id = "acc"; o.kind = FiscalJournal.ACCONTO; o.state = FiscalJournal.EMITTED; o.documentNumber = "0001-0046"; o.model = "AXON_DADO";
        o.amount = "0.00"; o.prepaid = "15.00"; o.method = "CARD"; o.createdAt = System.currentTimeMillis() - 60_000;
        engine.db.save(o);
        FiscalJournal.Entry v = new FiscalJournal.Entry();
        v.id = "voi"; v.kind = FiscalJournal.VOID; v.originalId = "acc"; v.state = FiscalJournal.EMITTED; v.documentNumber = "0001-0047"; v.model = "AXON_DADO";
        v.amount = "15.00"; v.method = "CARD"; v.createdAt = System.currentTimeMillis();
        engine.db.save(v);
        nav("scontrini");
        StringBuilder all = new StringBuilder();
        for (TextView t : texts(m.content)) all.append(t.getText()).append("\n");
        String s = all.toString();
        assertTrue(s, s.contains("Annullato") && s.contains("−" + Money.fmt("15.00")));
        assertTrue(s, s.contains("Netto\n" + Money.fmt("0.00")) || s.contains(Money.fmt("0.00")));
        String voidLine = null;
        for (TextView t : texts(m.content)) if (t.getText().toString().startsWith("Annullo emesso")) voidLine = t.getText().toString();
        assertNotNull(s, voidLine);
        assertTrue(voidLine, voidLine.contains("pagamento elettronico (online)"));
        assertFalse(voidLine, voidLine.contains("Carta"));
        long now = System.currentTimeMillis();
        assertEquals(0, ClosingScreen.receipts(engine.db.all(), now - 3_600_000, now + 60_000).net().signum());
    }

    /** Screenshot 0.14.1 (v5-*): acconti online da scontrinare, cassa con acconto già scontrinato, annullo da fare. */
    @Test public void v5Screenshots() throws Exception {
        String dir = System.getProperty("postazione.screenshots", System.getenv("POSTAZIONE_SCREENSHOTS"));
        org.junit.Assume.assumeTrue(dir != null && !dir.isEmpty());
        engine.snapshot().put("apiVersion", 12);
        engine.snapshot().put("fiscal", j("model", "AXON_DADO", "host", "192.168.1.50", "port", 80, "vatCode", "1", "verified", true, "closings", new JSONArray()));
        String paid = java.time.Instant.now().minusSeconds(5400).toString();
        engine.snapshot().put("onlineAcconti", new JSONArray()
                .put(j("appointmentId", "a1", "customerName", "Anna Rossi", "serviceName", "Piega", "appointmentStatus", "BOOKED", "amount", "15.00", "description", "Acconto prenotazione Piega del 24/12/2026",
                        "receiptText", "Acconto 24/12/26 Piega", "paidAt", paid, "claimedBy", JSONObject.NULL, "claimedByName", JSONObject.NULL))
                .put(j("appointmentId", "a2", "customerName", "Marta Bianchi", "serviceName", "Colore", "appointmentStatus", "NO_SHOW", "amount", "20.00", "description", "Acconto prenotazione Colore del 18/12/2026",
                        "receiptText", "Acconto 18/12/26 Colore", "paidAt", paid, "claimedBy", "dev2", "claimedByName", "Cassa ingresso")));
        nav("home"); shot(dir, "v5-home-badge");
        nav("scontrini"); shot(dir, "v5-acconti-da-scontrinare");
        // cassa: acconto già documentato dal suo scontrino → lo scontrino di oggi copre solo il resto
        engine.snapshot().put("onlineAcconti", new JSONArray());
        engine.find("appointments", "a1").put("onlinePaymentStatus", "PAID").put("onlinePaid", "15.00").put("amountPaid", "15.00")
                .put("onlineToFiscalize", "0.00").put("onlineAccontoFiscalized", "15.00").put("onlineAccontoDocument", "0012-0031");
        m.incassa("a1"); idle();
        dialogShot(dir, "v5-cassa-acconto-scontrinato", null);
        m.closeDialogs(); idle();
        // annullo da fare: uno automatico (Dado, scontrino di questa postazione) e uno manuale (altra postazione)
        FiscalJournal.Entry r = new FiscalJournal.Entry();
        r.id = "fja"; r.kind = FiscalJournal.ACCONTO; r.appointmentId = "a1"; r.state = FiscalJournal.EMITTED; r.documentNumber = "0012-0031"; r.model = "AXON_DADO";
        r.amount = "0.00"; r.prepaid = "15.00"; r.method = "CARD"; r.docDate = java.time.LocalDate.now().toString(); r.detail = "99MEX012345"; r.createdAt = System.currentTimeMillis() - 3600_000L;
        engine.db.save(r);
        engine.snapshot().put("onlineVoidTasks", new JSONArray()
                .put(j("appointmentId", "a1", "customerName", "Anna Rossi", "serviceName", "Piega", "document", "0012-0031", "documentDate", r.docDate, "amount", "15.00", "retained", "5.00"))
                .put(j("appointmentId", "a2", "customerName", "Marta Bianchi", "serviceName", "Colore", "document", "0011-0007", "documentDate", "2026-12-18", "amount", "20.00", "retained", "0.00")));
        nav("scontrini"); shot(dir, "v5-annullo-da-fare");
    }

    /** Screenshot 0.14.0 (v4-*): scontrini e storno, chiusura Z, richieste, registratore, login, vendita con cliente, annulla arrivo. */
    @Test public void v4Screenshots() throws Exception {
        String dir = System.getProperty("postazione.screenshots", System.getenv("POSTAZIONE_SCREENSHOTS"));
        org.junit.Assume.assumeTrue(dir != null && !dir.isEmpty());
        engine.snapshot().put("apiVersion", 11);
        engine.inventoryItems("products").get(0).put("stock", 8);
        String now = java.time.Instant.now().toString(), earlier = java.time.Instant.now().minusSeconds(3600).toString();
        engine.snapshot().put("counterSales", new JSONArray()
                .put(j("id", "cs1", "total", "15.50", "method", "CARD", "customerId", "c1", "customerName", "Anna Rossi", "createdAt", now, "voidedAt", JSONObject.NULL, "voidReason", JSONObject.NULL, "fidelityPoints", 1,
                        "lines", new JSONArray().put(j("lineId", "l1", "productId", "p1", "description", "Shampoo", "quantity", 2, "unitPrice", "3.00")).put(j("lineId", "l2", "productId", JSONObject.NULL, "description", "Spazzola", "quantity", 1, "unitPrice", "9.50"))))
                .put(j("id", "cs2", "total", "6.00", "method", "CASH", "customerId", JSONObject.NULL, "customerName", JSONObject.NULL, "createdAt", earlier, "voidedAt", now, "voidReason", "Prodotto difettoso", "fidelityPoints", 0,
                        "lines", new JSONArray().put(j("lineId", "l3", "productId", "p1", "description", "Shampoo", "quantity", 2, "unitPrice", "3.00")))));
        engine.snapshot().put("fiscal", j("model", "AXON_DADO", "host", "192.168.1.50", "port", 80, "vatCode", "1", "verified", true, "closings", new JSONArray()));
        FiscalJournal.Entry r1 = new FiscalJournal.Entry();
        r1.id = "fj1"; r1.saleId = "cs1"; r1.state = FiscalJournal.EMITTED; r1.documentNumber = "0012-0034"; r1.model = "AXON_DADO"; r1.amount = "15.50"; r1.method = "CARD";
        r1.docDate = java.time.LocalDate.now().toString(); r1.detail = "99MEX012345"; r1.createdAt = System.currentTimeMillis();
        engine.db.save(r1);
        FiscalJournal.Entry r2 = new FiscalJournal.Entry();
        r2.id = "fj2"; r2.appointmentId = "a2"; r2.state = FiscalJournal.EMITTED; r2.documentNumber = "0012-0033"; r2.model = "AXON_DADO"; r2.amount = "5.00"; r2.method = "CASH";
        r2.docDate = r1.docDate; r2.detail = "99MEX012345"; r2.createdAt = System.currentTimeMillis() - 7200_000L;
        engine.db.save(r2);
        engine.db.logCash("k1", "a2", "5.00", "CASH", "Titolare", CashLog.INCASSO, CashLog.OK);
        engine.db.logCash("k2", null, "15.50", "CARD", "Titolare", CashLog.VENDITA, CashLog.OK);
        engine.db.logCash("k3", null, "-6.00", "CASH", "Titolare", CashLog.STORNO, CashLog.OK);
        nav("scontrini"); shot(dir, "v4-scontrini");
        tagged("sale-void:cs1").performClick(); idle();
        ((android.widget.EditText) tagged("sale-void-reason")).setText("Il cliente ha cambiato idea");
        dialogShot(dir, "v4-storno-vendita", null);
        m.closeDialogs(); idle();
        nav("chiusura"); shot(dir, "v4-chiusura");
        engine.enqueue("appointment.note", new JSONObject().put("appointmentId", "a1").put("note", "x"));
        nav("chiusura"); shot(dir, "v4-chiusura-avvisi");
        nav("richieste"); shot(dir, "v4-richieste");
        nav("fiscale"); shot(dir, "v4-registratore");
        nav("home");
        if (find("menu-button") != null) {
            find("menu-button").performClick(); idle();
            m.drawer.animate().cancel(); m.drawer.setTranslationX(0);
            shot(dir, "v4-menu");
            m.onBackPressed(); idle();
        } else shot(dir, "v4-menu");
        m.setStatus(engine.find("appointments", "a1"), "ARRIVED"); idle();
        shot(dir, "v4-annulla-arrivo");
        m.closeDialogs(); idle();
        nav("sospesi");
        tagged("cassa-quick-sale").performClick(); idle();
        tagged("prod-plus-p1").performClick(); idle();
        tagged("product-confirm").performClick(); idle();
        tagged("sale-customer").performClick(); idle();
        dialogShot(dir, "v4-vendita-scegli-cliente", null);
        tagged("sale-customer-pick:c1").performClick(); idle();
        dialogShot(dir, "v4-vendita-con-cliente", null);
        m.closeDialogs(); idle();
        engine.lock(); idle();
        shot(dir, "v4-login");
    }

    /** Screenshot 0.13.0 (v2-*): prenotazione a passi, prodotti dalla scheda, cassa con prodotti, vendita al banco, magazzino. */
    @Test public void v2Screenshots() throws Exception {
        String dir = System.getProperty("postazione.screenshots", System.getenv("POSTAZIONE_SCREENSHOTS"));
        org.junit.Assume.assumeTrue(dir != null && !dir.isEmpty());
        engine.snapshot().put("apiVersion", 10);
        engine.inventoryItems("products").get(0).put("stock", 8);
        engine.snapshot().getJSONObject("inventory").getJSONArray("products")
                .put(j("id", "p2", "categoryId", "ic1", "name", "Balsamo nutriente", "sku", "8001234567890", "salePrice", "12.50", "stock", 0, "minimumStock", 2))
                .put(j("id", "p3", "categoryId", "ic1", "name", "Olio di argan 50 ml", "sku", "8001234567891", "salePrice", "18.00", "stock", 2, "minimumStock", 3))
                .put(j("id", "p4", "categoryId", "ic1", "name", "Lacca fissaggio forte", "sku", "LAC1", "salePrice", "9.90", "stock", 14, "minimumStock", 4));
        m.day = nextMonday();
        m.newAppointment(null, null); idle();
        dialogShot(dir, "v2-booking-1-cliente", null);
        fillCustomerAnna();
        ((android.widget.CheckBox) tagged("svc-s1")).setChecked(true);
        ((android.widget.CheckBox) tagged("svc-s2")).setChecked(true); idle();
        dialogShot(dir, "v2-booking-2-servizi", tagged("svc-s1"));
        tagged("slot-10:00").performClick(); idle();
        dialogShot(dir, "v2-booking-3-quando", tagged("booking-slots"));
        m.closeDialogs(); idle();
        ApptSheet.addProduct(m, "a1"); idle();
        tagged("prod-plus-p1").performClick(); idle();
        dialogShot(dir, "v2-prodotti-da-appuntamento", null);
        tagged("pfilter-all").performClick(); idle();
        dialogShot(dir, "v2-prodotti-tutti", null);
        m.closeDialogs(); idle();
        m.incassa("a1"); idle();
        dialogShot(dir, "v2-cassa-con-prodotti", null);
        m.closeDialogs(); idle();
        nav("sospesi"); screenShot(dir, "v2-cassa");
        tagged("cassa-quick-sale").performClick(); idle();
        tagged("prod-plus-p1").performClick(); idle();
        tagged("pfilter-all").performClick(); idle();
        tagged("prod-plus-p4").performClick(); idle();
        tagged("product-confirm").performClick(); idle();
        dialogShot(dir, "v2-vendita-banco", null);
        m.closeDialogs(); idle();
        nav("magazzino"); screenShot(dir, "v2-magazzino");
        tagged("inv-load-p3").performClick(); idle();
        ((android.widget.EditText) tagged("inv-move-qty")).setText("6"); idle();
        dialogShot(dir, "v2-magazzino-carico", null);
        m.closeDialogs(); idle();
    }

    /** Disegna la finestra in primo piano (scorrendo fino a {@code target} se indicato) senza chiuderla. */
    void dialogShot(String dir, String name, View target) throws Exception {
        View v = topDialog().getWindow().getDecorView();
        int w = m.getWindow().getDecorView().getWidth(), h = m.getWindow().getDecorView().getHeight();
        int dw = Math.min(w, (int) (v.getResources().getDisplayMetrics().density * (Ui.tablet(m) ? 900 : 640)));
        v.measure(View.MeasureSpec.makeMeasureSpec(dw, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(h, View.MeasureSpec.AT_MOST));
        v.layout(0, 0, v.getMeasuredWidth(), v.getMeasuredHeight());
        if (target != null) {
            android.widget.ScrollView sv = scrollOf(target);
            if (sv != null) { int top = 0; View x = target; while (x != null && x != sv) { top += x.getTop(); x = x.getParent() instanceof View ? (View) x.getParent() : null; } sv.scrollTo(0, Math.max(0, top - (int) (24 * v.getResources().getDisplayMetrics().density))); }
        }
        Bitmap b = Bitmap.createBitmap(w, Math.max(1, v.getMeasuredHeight()), Bitmap.Config.ARGB_8888);
        b.eraseColor(0xFF888888);
        android.graphics.Canvas c = new android.graphics.Canvas(b);
        c.translate((w - v.getMeasuredWidth()) / 2f, 0);
        v.draw(c);
        new File(dir).mkdirs();
        try (FileOutputStream f = new FileOutputStream(new File(dir, name + "-" + prefix().replaceAll("-$", "") + ".png"))) { b.compress(Bitmap.CompressFormat.PNG, 100, f); }
    }

    void screenShot(String dir, String name) throws Exception {
        shot(dir, name);
        new File(dir, prefix() + name + ".png").renameTo(new File(dir, name + "-" + prefix().replaceAll("-$", "") + ".png"));
    }

    static android.widget.ScrollView scrollOf(View v) {
        for (android.view.ViewParent p = v.getParent(); p != null; p = p.getParent()) if (p instanceof android.widget.ScrollView) return (android.widget.ScrollView) p;
        return null;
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
