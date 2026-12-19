package it.alphaprenota.postazione;

import android.app.Application;
import android.view.View;

import org.bouncycastle.crypto.params.Ed25519PrivateKeyParameters;
import org.bouncycastle.crypto.signers.Ed25519Signer;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.android.controller.ActivityController;
import org.robolectric.annotation.Config;

import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;

import static org.junit.Assert.*;
import static org.robolectric.Shadows.shadowOf;

/** Avvia MainActivity con dati di prova (server irraggiungibile) e apre tutte le schermate e schede. */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = 34, qualifiers = "w1280dp-h800dp-land")
public class UiSmokeTest {
    Engine engine;
    ActivityController<MainActivity> controller;
    MainActivity m;

    static JSONObject j(Object... kv) throws Exception { JSONObject o = new JSONObject(); for (int i = 0; i < kv.length; i += 2) o.put((String) kv[i], kv[i + 1]); return o; }

    static String at(LocalDate d, int h, int min) { return d.atTime(h, min).atZone(ZoneId.of("Europe/Rome")).toInstant().toString(); }

    static JSONObject snapshot() throws Exception {
        LocalDate today = LocalDate.now(ZoneId.of("Europe/Rome"));
        JSONArray perms = new JSONArray();
        return j("apiVersion", 6, "serverTime", Instant.now().toString(),
                "business", j("id", "biz", "name", "Salone Test", "slug", "test", "timezone", "Europe/Rome", "bookingUrl", "https://prenota.example.test/s/test"),
                "serviceCategories", new JSONArray().put(j("id", "k1", "name", "Capelli", "sortOrder", 0, "active", true)),
                "services", new JSONArray()
                        .put(j("id", "s1", "name", "Piega", "durationMinutes", 30, "price", "20.00", "category", "Capelli", "categoryId", "k1", "active", true, "additionalServiceMode", "ALL", "compatibleServiceIds", new JSONArray(), "capacity", 1))
                        .put(j("id", "s2", "name", "Maschera", "durationMinutes", 15, "price", "10.00", "category", "Capelli", "categoryId", "k1", "active", true, "additionalServiceMode", "SELECTED", "compatibleServiceIds", new JSONArray().put("s1"), "capacity", 8)),
                "staff", new JSONArray().put(j("id", "t1", "name", "Giulia", "title", "Stilista", "active", true)).put(j("id", "t2", "name", "Marco", "title", JSONObject.NULL, "active", true)),
                "staffServices", new JSONArray().put(j("staffId", "t1", "serviceId", "s1")).put(j("staffId", "t1", "serviceId", "s2")),
                "workingHours", new JSONArray().put(j("id", "w1", "staffId", "t1", "weekday", 1, "startMinutes", 540, "endMinutes", 780)),
                "absences", new JSONArray().put(j("id", "ab1", "staffId", "t2", "startsAt", at(today, 9, 0), "endsAt", at(today.plusDays(1), 0, 0), "reason", "Ferie")),
                "serviceOccurrences", new JSONArray().put(j("id", "o1", "serviceId", "s2", "staffId", "t1", "startsAt", at(today.plusDays(2), 18, 0), "endsAt", at(today.plusDays(2), 19, 0), "capacity", 8)),
                "operators", new JSONArray().put(j("id", "op1", "name", "Titolare", "pinSalt", "AAAA", "pinHash", "AAAA", "iterations", 210000, "permissions", perms, "admin", true)),
                "customers", new JSONArray().put(j("id", "c1", "name", "Anna Rossi", "phone", "3331234567", "email", "anna@example.test", "points", 12, "notes", "Preferisce Giulia", "remindersOptOut", false, "alert", "Allergica al PPD: test cutaneo prima del colore")),
                "appointments", new JSONArray()
                        .put(j("id", "a1", "staffId", "t1", "serviceId", "s1", "serviceName", "Piega", "customerId", "c1", "customerName", "Anna Rossi", "customerPhone", "3331234567",
                                "startsAt", at(today, 23, 0), "endsAt", at(today, 23, 30), "status", "BOOKED", "price", "20.00", "total", "33.00", "amountPaid", "0.00", "paymentStatus", "UNPAID",
                                "notes", "", "source", "PUBLIC", "version", 2, "durationMinutes", 30,
                                "reminders", new JSONArray().put(j("kind", "MAIN", "channel", "EMAIL", "status", "SENT", "detail", JSONObject.NULL, "at", Instant.now().minusSeconds(3600).toString()))
                                        .put(j("kind", "MAIN", "channel", "WHATSAPP", "status", "FAILED", "detail", "Numero non valido", "at", Instant.now().minusSeconds(3500).toString())),
                                "extras", new JSONArray().put(j("id", "x1", "serviceId", "s2", "serviceName", "Maschera", "durationMinutes", 0, "price", "10.00")),
                                "products", new JSONArray().put(j("id", "l1", "productId", "p1", "description", "Shampoo", "quantity", 1, "unitPrice", "3.00"))))
                        .put(j("id", "a2", "staffId", "t1", "serviceId", "s1", "serviceName", "Piega", "customerId", "c1", "customerName", "Anna Rossi", "customerPhone", "",
                                "startsAt", at(today, 8, 0), "endsAt", at(today, 8, 30), "status", "COMPLETED", "price", "20.00", "total", "20.00", "amountPaid", "5.00", "paymentStatus", "PARTIALLY_PAID",
                                "notes", "", "source", "POSTAZIONE", "version", 1, "durationMinutes", 30, "extras", new JSONArray(), "products", new JSONArray())),
                "rescheduleRequests", new JSONArray().put(j("id", "r1", "appointmentId", "a1", "proposedStaffId", "t1", "proposedStartsAt", at(today.plusDays(1), 10, 0),
                        "proposedEndsAt", at(today.plusDays(1), 10, 30), "proposerType", "CUSTOMER", "expiresAt", at(today.plusDays(1), 9, 0), "createdAt", Instant.now().toString())),
                "waitlist", new JSONArray().put(j("id", "wl1", "serviceId", "s1", "staffId", JSONObject.NULL, "customerId", "c1", "customerName", "Anna Rossi", "email", "", "phone", "333",
                        "startsAt", JSONObject.NULL, "requestedDay", today.plusDays(3).toString(), "anyStaff", true, "status", "WAITING", "offerExpiresAt", JSONObject.NULL, "createdAt", Instant.now().toString())),
                "inventory", j("enabled", true, "categories", new JSONArray().put(j("id", "ic1", "name", "Rivendita")),
                        "products", new JSONArray().put(j("id", "p1", "categoryId", "ic1", "name", "Shampoo", "sku", "SH1", "salePrice", "3.00", "stock", 1, "minimumStock", 2)),
                        "productServices", new JSONArray().put(j("productId", "p1", "serviceId", "s1", "quantity", 1)),
                        "categoryServices", new JSONArray().put(j("inventoryCategoryId", "ic1", "serviceId", "s2")),
                        "categoryServiceCategories", new JSONArray().put(j("inventoryCategoryId", "ic1", "serviceCategoryId", "k1")),
                        "movements", new JSONArray().put(j("id", "mv1", "productId", "p1", "quantity", -1, "reason", "VENDITA", "note", JSONObject.NULL, "createdAt", Instant.now().toString()))),
                "fidelity", j("settings", JSONObject.NULL, "rules", new JSONArray().put(j("id", "rule1", "points", 10, "type", "DISCOUNT_EUR", "value", 500, "serviceId", JSONObject.NULL)),
                        "promotions", new JSONArray().put(j("id", "pr1", "serviceId", "s1", "discountPercent", 20, "startsAt", at(today, 0, 0), "endsAt", at(today.plusDays(7), 23, 59))),
                        "broadcasts", new JSONArray().put(j("id", "b1", "promotionId", "pr1", "status", "PARTIAL", "recipients", 10, "sent", 8, "failed", 2, "sentAt", Instant.now().toString(), "createdAt", Instant.now().toString()))),
                "reminders", j("settings", j("enabled", false, "mode", "HOURS_BEFORE", "hoursBefore", 24, "dayBeforeTime", "18:00", "shortEnabled", false, "shortHoursBefore", 2,
                        "channels", j("EMAIL", true, "PUSH", true, "WHATSAPP", false, "SMS", false)), "available", j("EMAIL", true, "PUSH", false, "WHATSAPP", true, "SMS", false)),
                "techTypes", new JSONArray().put("Allergie e sensibilità").put("Colore").put("Tecnica eseguita"),
                "wallet", j("settings", j("packageReceiptAtSale", true),
                        "packageTemplates", new JSONArray().put(j("id", "pt1", "name", "5 pieghe", "serviceId", "s1", "sessions", 5, "price", "80.00", "validityDays", 365, "active", true)),
                        "packages", new JSONArray().put(j("id", "pk1", "customerId", "c1", "templateId", "pt1", "name", "5 pieghe", "serviceId", "s1", "sessionsTotal", 5, "sessionsUsed", 2, "price", "80.00",
                                "paymentMethod", "CARD", "expiresAt", Instant.now().plusSeconds(86400L * 200).toString(), "createdAt", Instant.now().toString())),
                        "giftCards", new JSONArray().put(j("id", "g1", "kind", "PREPAID", "code", "GC-AB12-CD34", "customerId", "c1", "beneficiary", JSONObject.NULL, "initialAmount", "100.00", "balance", "64.00",
                                "paymentMethod", "CASH", "expiresAt", JSONObject.NULL, "active", true, "createdAt", Instant.now().toString()))),
                "fiscal", j("model", JSONObject.NULL, "host", "", "port", 80, "vatCode", "1", "verified", false),
                "profile", j("name", "Salone Test", "address", "Via Roma 1", "city", "Milano", "postalCode", "20100", "phone", "021234567", "email", "info@salone.test",
                        "description", "Parrucchiere e centro estetico in centro.", "website", "https://salone.test", "instagram", "@salonetest",
                        "logoKey", "businesses/biz/logo.jpg", "coverKey", JSONObject.NULL, "galleryKeys", new JSONArray().put("businesses/biz/g1.jpg").put("businesses/biz/g2.jpg").put("businesses/biz/g3.jpg"),
                        "mediaUploads", true),
                "modules", j("businessType", "BEAUTY", "enabled", new JSONArray().put("STAFF").put("PAYMENTS").put("FIDELITY").put("STATISTICS").put("INVENTORY"),
                        "available", new JSONArray().put("STAFF").put("PAYMENTS").put("FIDELITY").put("STATISTICS").put("INVENTORY")));
    }

    @Before public void setUp() throws Exception {
        engine = seed(snapshot());
        controller = Robolectric.buildActivity(MainActivity.class).setup();
        m = controller.get();
        idle();
    }

    /** Prepara un Engine registrato (lease valido, operatore admin collegato) con l'istantanea data. */
    static Engine seed(JSONObject snap) throws Exception {
        SecureStore.impl = new FakeSealer();
        Engine.resetForTests();
        Application app = RuntimeEnvironment.getApplication();
        Engine seed = Engine.get(app);
        Ed25519PrivateKeyParameters key = new Ed25519PrivateKeyParameters(new SecureRandom());
        long now = System.currentTimeMillis();
        byte[] payload = j("deviceId", "dev1", "businessId", "biz", "issuedAt", Instant.ofEpochMilli(now - 60_000).toString(), "expiresAt", Instant.ofEpochMilli(now + 72 * 3600_000L).toString(),
                "permissions", new JSONArray()).toString().getBytes(StandardCharsets.UTF_8);
        Ed25519Signer s = new Ed25519Signer(); s.init(true, key); s.update(payload, 0, payload.length);
        seed.db.put("base_url", "http://127.0.0.1:9");
        seed.db.put("credential", SecureStore.seal("cred"));
        seed.db.put("business_id", "biz");
        seed.db.put("lease", j("payload", Crypto.b64url(payload), "signature", Crypto.b64url(s.generateSignature())).toString());
        seed.db.put("clock_max", String.valueOf(now));
        seed.db.put("lease_public_key", Crypto.b64url(key.generatePublicKey().getEncoded()));
        seed.db.put("device_name", "Test");
        seed.db.put("snapshot", snap.toString());
        seed.db.put("device_id", "dev1");
        Engine.resetForTests();
        Engine engine = Engine.get(app);
        engine.autoFlush = false;
        assertTrue(engine.leaseValid());
        engine.login(engine.find("operators", "op1"));
        return engine;
    }

    @After public void tearDown() { if (controller != null) controller.pause().stop().destroy(); Engine.resetForTests(); }

    void idle() { shadowOf(android.os.Looper.getMainLooper()).idle(); }

    void nav(String section) {
        View v = m.getWindow().getDecorView().findViewWithTag("nav:" + section);
        assertNotNull("voce di menu " + section, v);
        assertTrue(v.performClick());
        idle();
        assertEquals(section, m.tab);
    }

    void dialog(Runnable open) { open.run(); idle(); assertFalse("finestra aperta", m.dialogs.isEmpty()); m.closeDialogs(); idle(); }

    @Test public void navigatesAllSectionsAndSheets() {
        assertEquals("main", m.screen);
        for (String s : new String[]{"home", "agenda", "sospesi", "clienti", "staff", "servizi", "magazzino", "fidelity", "promemoria", "profilo", "moduli", "richieste", "report", "chiusura", "fiscale"}) nav(s);
        nav("agenda");
        View view = m.getWindow().getDecorView().findViewWithTag("agenda-view");
        assertTrue(view.performClick()); idle(); assertEquals("week", m.agendaView);
        assertTrue(view.performClick()); idle(); assertEquals("month", m.agendaView);
        assertTrue(view.performClick()); idle(); assertEquals("day", m.agendaView);
        dialog(() -> m.appointmentSheet("a1"));
        dialog(() -> ApptSheet.reschedule(m, "a1"));
        dialog(() -> ApptSheet.changeService(m, "a1"));
        dialog(() -> ApptSheet.addExtra(m, "a1"));
        dialog(() -> ApptSheet.addProduct(m, "a1"));
        dialog(() -> ApptSheet.editPrice(m, "a1"));
        dialog(() -> ApptSheet.addNote(m, "a1"));
        dialog(() -> m.newAppointment("t1", null));
        dialog(() -> m.incassa("a2"));
        dialog(() -> RequestsScreen.show(m));
        dialog(() -> RequestsScreen.newSeries(m));
        dialog(() -> CustomerScreens.detail(m, "c1"));
        dialog(() -> CustomerScreens.edit(m, "c1"));
        dialog(() -> CustomerScreens.redeem(m, "c1", "a1"));
        JSONObject t1 = engine.find("staff", "t1");
        dialog(() -> StaffScreen.addAbsence(m, t1));
        dialog(() -> StaffScreen.editStaff(m, t1));
        dialog(() -> StaffScreen.services(m, t1));
        dialog(() -> StaffScreen.hours(m, t1));
        dialog(() -> ServicesScreen.edit(m, engine.find("services", "s2")));
        dialog(() -> ServicesScreen.edit(m, null));
        dialog(() -> ServicesScreen.newCategory(m));
        dialog(() -> InventoryScreen.move(m, engine.inventoryItems("products").get(0)));
        dialog(() -> InventoryScreen.newProduct(m));
        dialog(() -> InventoryScreen.newCategory(m));
        dialog(() -> InventoryScreen.links(m));
        dialog(() -> FidelityScreen.newRule(m));
        dialog(() -> FidelityScreen.newPromotion(m));
        dialog(() -> WalletScreens.sellPackage(m, "c1"));
        dialog(() -> WalletScreens.sellCard(m, "c1", "GIFT"));
        dialog(() -> WalletScreens.sellCard(m, "c1", "PREPAID"));
        dialog(() -> TechCard.show(m, "c1"));
        dialog(() -> m.incassa("a1"));
    }

    View tagged(String tag) {
        for (int i = m.dialogs.size() - 1; i >= 0; i--) { View v = m.dialogs.get(i).getWindow().getDecorView().findViewWithTag(tag); if (v != null) return v; }
        return m.getWindow().getDecorView().findViewWithTag(tag);
    }

    static android.widget.TextView textStarting(View v, String prefix) {
        if (v instanceof android.widget.TextView && !(v instanceof android.widget.EditText) && ((android.widget.TextView) v).getText().toString().startsWith(prefix)) return (android.widget.TextView) v;
        if (v instanceof android.view.ViewGroup) for (int i = 0; i < ((android.view.ViewGroup) v).getChildCount(); i++) { android.widget.TextView t = textStarting(((android.view.ViewGroup) v).getChildAt(i), prefix); if (t != null) return t; }
        return null;
    }

    /** Nuovo appuntamento con due servizi e cliente con avviso: totale sommato, avviso in evidenza, operazione con extras[]. */
    void fillMultiServiceAppointment() {
        m.newAppointment("t1", java.time.LocalTime.of(10, 0)); idle();
        ((android.widget.CheckBox) tagged("svc-s1")).setChecked(true);
        ((android.widget.CheckBox) tagged("svc-s2")).setChecked(true);
        android.app.Dialog d = m.dialogs.get(m.dialogs.size() - 1);
        android.widget.EditText search = null;
        for (android.widget.TextView t : PortraitPhoneTest.texts(d.getWindow().getDecorView())) if (t instanceof android.widget.EditText && "Cerca cliente (nome o telefono)".contentEquals(t.getHint())) search = (android.widget.EditText) t;
        assertNotNull(search);
        search.setText("Anna"); idle();
        android.widget.TextView result = textStarting(d.getWindow().getDecorView(), "Anna Rossi");
        assertNotNull(result);
        assertTrue(result.performClick()); idle();
    }

    @Test public void newAppointmentWithMultipleServicesAndCustomerAlert() throws Exception {
        fillMultiServiceAppointment();
        assertEquals("Totale 45 min · " + Money.fmt("30.00") + "\nPiega + Maschera", ((android.widget.TextView) tagged("services-total")).getText().toString());
        android.widget.TextView alert = (android.widget.TextView) tagged("customer-alert");
        assertNotNull("avviso cliente in evidenza", alert);
        assertTrue(alert.getText().toString().contains("PPD"));
        android.app.Dialog d = m.dialogs.get(m.dialogs.size() - 1);
        assertTrue(PortraitPhoneTest.button(d.getWindow().getDecorView(), "Salva appuntamento").performClick()); idle();
        assertEquals(1, engine.pendingOps());
        JSONObject created = null;
        for (JSONObject a : engine.items("appointments")) if (a.optBoolean("local") && a.optJSONArray("extras") != null && a.optJSONArray("extras").length() == 1 && !"a1".equals(a.optString("id"))) created = a;
        assertNotNull(created);
        assertEquals(45, created.getInt("durationMinutes"));
        assertEquals("30.00", created.getString("total"));
    }

    Outbox.Op lastOp(String type) { Outbox.Op op = null; for (Outbox.Op o : engine.db.pending(100)) if (type.equals(o.type)) op = o; return op; }

    /** Home: card "Prossimo cliente" con Arrivato e Incassa a un tocco (0.13.0). */
    @Test public void homeNextCustomerOneTapActions() throws Exception {
        nav("home");
        org.junit.Assume.assumeTrue("a1 (23:00) ancora in arrivo", !HomeScreen.upcoming(engine, engine.appointmentsOn(LocalDate.now(engine.zone()))).isEmpty());
        assertNotNull(tagged("home-next"));
        assertNotNull("nuova prenotazione in primo piano", tagged("home-new"));
        android.widget.Button pay = (android.widget.Button) tagged("home-pay");
        assertEquals("Incassa " + Money.fmt("33.00"), pay.getText().toString().replace('\n', ' '));
        float density = m.getResources().getDisplayMetrics().density;
        assertTrue("pulsante grande", pay.getHeight() / density >= 56);
        assertTrue(pay.performClick()); idle();
        assertNotNull("si apre la cassa", tagged("cassa-due"));
        m.closeDialogs(); idle();
        assertTrue(tagged("home-arrived").performClick()); idle();
        Outbox.Op st = lastOp("appointment.status");
        assertNotNull(st);
        assertEquals("a1", st.data.getString("appointmentId"));
        assertEquals("ARRIVED", st.data.getString("status"));
    }

    /** Cassa: metodo scelto con pulsanti grandi, il pulsante principale mostra l'importo. */
    @Test public void cashMethodButtonsRecordChosenMethod() throws Exception {
        m.incassa("a1"); idle();
        android.widget.Button ok = (android.widget.Button) tagged("cassa-confirm");
        assertEquals("Incassa " + Money.fmt("33.00"), ok.getText().toString());
        ((android.widget.EditText) tagged("cassa-amount")).setText("20,00"); idle();
        assertEquals("Incassa " + Money.fmt("20.00"), ok.getText().toString());
        assertTrue(tagged("method-CASH").isSelected());
        assertTrue(tagged("method-CARD").performClick()); idle();
        assertTrue(tagged("method-CARD").isSelected());
        assertFalse(tagged("method-CASH").isSelected());
        assertTrue(ok.performClick()); idle();
        Outbox.Op pay = lastOp("payment.record");
        assertNotNull(pay);
        assertEquals("CARD", pay.data.getString("method"));
        assertEquals("20.00", pay.data.getString("amount"));
    }

    /** Prenotazione: avanzamento a passi aggiornato man mano. */
    @Test public void bookingShowsStepProgress() throws Exception {
        m.newAppointment("t1", null); idle();
        android.widget.TextView p = (android.widget.TextView) tagged("booking-progress");
        assertTrue(p.getText().toString().startsWith("1 Cliente"));
        ((android.widget.CheckBox) tagged("svc-s1")).setChecked(true); idle();
        assertTrue(p.getText().toString().contains("✓ Servizi"));
        ((android.widget.CheckBox) tagged("booking-new-customer")).setChecked(true); idle();
        assertTrue(p.getText().toString().startsWith("✓ Cliente"));
    }

    @Test public void appointmentSheetAndCashShowAlertAndWalletOptions() throws Exception {
        m.appointmentSheet("a1"); idle();
        assertNotNull(tagged("customer-alert"));
        m.closeDialogs(); idle();
        m.incassa("a2"); idle();
        assertNotNull("seduta pacchetto disponibile", tagged("pay-package"));
        assertTrue(((android.widget.Button) tagged("pay-package")).getText().toString().contains("3 residue"));
        assertTrue(tagged("pay-voucher").performClick()); idle();
        // a2 ha già un acconto: niente gift card/prepagata (regola: niente acconto né conto diviso)
        assertEquals("Il conto ha già un acconto o un pagamento parziale: con gift card o prepagata si può pagare solo l'intero conto, senza acconti né divisione.", WalletScreens.voucherBlock(engine.find("appointments", "a2")));
        assertNull(WalletScreens.voucherBlock(engine.find("appointments", "a1")));
        m.closeDialogs(); idle();
        assertEquals("3 sedute residue · credito " + Money.fmt("64.00"), WalletScreens.summary(engine, "c1"));
    }

    static JSONObject techResponse() throws Exception {
        return j("customer", j("id", "c1", "name", "Anna Rossi"), "techTypes", new JSONArray().put("Allergie e sensibilità").put("Colore").put("Tecnica eseguita"),
                "techEntries", new JSONArray().put(j("id", "e1", "type", "Colore", "date", "2026-11-20", "text", "7.1 + ossigeno 20 vol, posa 35 min", "author", "Postazione · Giulia"))
                        .put(j("id", "e2", "type", "Colore", "date", "2026-10-02", "text", "7.0 ricrescita", "author", JSONObject.NULL))
                        .put(j("id", "e3", "type", "Allergie e sensibilità", "date", "2026-09-01", "text", "Reazione al PPD: usare linea senza PPD", "author", JSONObject.NULL)));
    }

    void openTechCard() {
        try {
            MainActivity.Sheet sh = m.newSheet("Scheda tecnica · Anna Rossi");
            TechCard.fill(m, sh, sh.box, "c1", techResponse());
            sh.dialog.show();
        } catch (Exception e) { throw new RuntimeException(e); }
    }

    @Test public void techCardListsEntriesByTypeAndPrintsHtml() throws Exception {
        openTechCard(); idle();
        android.view.View root = m.dialogs.get(m.dialogs.size() - 1).getWindow().getDecorView();
        assertNotNull(textStarting(root, "7.1 + ossigeno"));
        assertNotNull(tagged("tech-print"));
        assertNotNull(tagged("tech-add"));
        String html = TechCard.html("Salone", "Anna <R>", TechCard.types(techResponse(), null), techResponse());
        assertTrue(html.contains("Anna &lt;R&gt;"));
        assertTrue(html.indexOf("20/11/2026") < html.indexOf("02/10/2026"));
        assertTrue(html.contains("Tecnica eseguita</h2><p class=\"m\">Nessuna voce."));
        m.closeDialogs(); idle();
    }

    @Test public void homeShowsBookingLinkAndQr() {
        nav("home");
        View url = m.getWindow().getDecorView().findViewWithTag("booking-url");
        assertNotNull(url);
        assertEquals("https://prenota.example.test/s/test", ((android.widget.TextView) url).getText().toString());
        android.widget.ImageView qr = m.getWindow().getDecorView().findViewWithTag("booking-qr");
        assertNotNull("QR code", qr);
        assertNotNull(qr.getDrawable());
    }

    @Test public void fidelityScreenSavesSettingsAsOperation() throws Exception {
        nav("fidelity");
        View save = m.getWindow().getDecorView().findViewWithTag("fidelity-save");
        assertNotNull(save);
        assertTrue(save.performClick());
        idle();
        assertEquals(1, engine.pendingOps());
        JSONObject st = engine.fidelity().getJSONObject("settings");
        assertEquals("BY_SPEND", st.getString("awardMode"));
        assertEquals(1000, st.getInt("spendCents"));
        assertTrue(m.enqueue("inventory.link.product", j("productId", "p1", "serviceId", "s2", "quantity", 2), null));
        assertEquals(2, engine.inventoryItems("productServices").size());
    }

    @Test public void operatorLinkedToStaffIsLimitedToOwnAgenda() throws Exception {
        JSONObject op = j("id", "op3", "name", "Marco", "permissions", new JSONArray().put("agenda.view").put("agenda.edit"), "admin", false, "staffId", "t2");
        engine.login(op);
        idle();
        assertEquals("t2", engine.restrictedStaffId());
        assertTrue(engine.canEditFor("t2"));
        assertFalse(engine.canEditFor("t1"));
        assertEquals(1, engine.editableStaff().size());
        assertEquals("t2", engine.editableStaff().get(0).getString("id"));
        assertEquals("t2", m.agendaStaff().get(0).getString("id")); // propria colonna per prima
        nav("agenda");
        dialog(() -> m.appointmentSheet("a1")); // appuntamento di un altro: sola lettura
        dialog(() -> m.newAppointment(null, null));
        // con agenda.all nessuna restrizione
        engine.login(j("id", "op4", "name", "Marco", "permissions", new JSONArray().put("agenda.view").put("agenda.edit").put("agenda.all"), "admin", false, "staffId", "t2"));
        idle();
        assertNull(engine.restrictedStaffId());
        assertTrue(engine.canEditFor("t1"));
        assertFalse(m.sections().stream().anyMatch(x -> "fidelity".equals(x[0])));
    }

    @Test public void quickActionsUpdateLocalStateAndQueue() throws Exception {
        nav("home");
        m.setStatus(engine.find("appointments", "a1"), "CONFIRMED");
        assertEquals("CONFIRMED", engine.find("appointments", "a1").getString("status"));
        assertEquals(1, engine.pendingOps());
        idle();
        nav("agenda"); // ridisegno con modifiche locali
        assertTrue(m.enqueue("reschedule.reject", j("requestId", "r1"), null));
        assertEquals(0, engine.list("rescheduleRequests").length());
        assertEquals(2, engine.pendingOps());
    }

    @Test public void limitedOperatorSeesOnlyAllowedSections() throws Exception {
        JSONObject op = j("id", "op2", "name", "Cassa", "permissions", new JSONArray().put("agenda.view").put("cassa.incassa"), "admin", false);
        engine.login(op);
        idle();
        java.util.List<String> ids = new java.util.ArrayList<>();
        for (String[] s : m.sections()) ids.add(s[0]);
        assertEquals(java.util.Arrays.asList("home", "agenda", "richieste", "staff", "sospesi", "scontrini"), ids);
        assertNull(m.getWindow().getDecorView().findViewWithTag("nav:report"));
        assertNull(m.getWindow().getDecorView().findViewWithTag("nav:clienti"));
    }

    @Test public void remindersSettingsNoteAndOptOutAreQueued() throws Exception {
        nav("promemoria");
        View enabled = m.getWindow().getDecorView().findViewWithTag("rem-enabled");
        assertNotNull(enabled);
        android.widget.CheckBox push = m.getWindow().getDecorView().findViewWithTag("rem-ch:PUSH");
        assertFalse("canale non disponibile disabilitato", push.isEnabled());
        ((android.widget.CheckBox) enabled).setChecked(true);
        ((android.widget.CheckBox) m.getWindow().getDecorView().findViewWithTag("rem-ch:WHATSAPP")).setChecked(true);
        assertTrue(m.getWindow().getDecorView().findViewWithTag("rem-save").performClick());
        idle();
        assertEquals(1, engine.pendingOps());
        JSONObject st = engine.snapshot().getJSONObject("reminders").getJSONObject("settings");
        assertTrue(st.getBoolean("enabled"));
        assertTrue(st.getJSONObject("channels").getBoolean("WHATSAPP"));
        assertTrue("scelta salvata conservata su canale non disponibile", st.getJSONObject("channels").getBoolean("PUSH"));
        // nota appuntamento
        assertTrue(m.enqueue("appointment.note", j("appointmentId", "a1", "note", "Allergia ammoniaca"), null));
        assertEquals("Allergia ammoniaca", engine.find("appointments", "a1").getString("notes"));
        assertTrue(m.enqueue("appointment.note", j("appointmentId", "a1", "note", "Porta il colore"), null));
        assertEquals("Allergia ammoniaca\nPorta il colore", engine.find("appointments", "a1").getString("notes"));
        // disattivazione promemoria dalla scheda cliente
        CustomerScreens.detail(m, "c1"); idle();
        android.widget.Switch sw = null;
        for (android.app.Dialog d : m.dialogs) { View v = d.getWindow().getDecorView().findViewWithTag("reminders-optin"); if (v != null) sw = (android.widget.Switch) v; }
        assertNotNull(sw);
        assertTrue(sw.isChecked());
        sw.setChecked(false);
        idle();
        assertTrue(engine.find("customers", "c1").getBoolean("remindersOptOut"));
        assertEquals(4, engine.pendingOps());
        m.closeDialogs(); idle();
    }

    @Test public void lockReturnsToOperatorGrid() {
        engine.lock();
        idle();
        assertEquals("lock", m.screen);
    }

    View find(String tag) { View v = m.getWindow().getDecorView().findViewWithTag(tag); assertNotNull(tag, v); return v; }

    JSONObject lastOp() { java.util.List<Outbox.Op> ops = engine.db.pending(100); return ops.isEmpty() ? null : ops.get(ops.size() - 1).data; }
    String lastType() { java.util.List<Outbox.Op> ops = engine.db.pending(100); return ops.isEmpty() ? null : ops.get(ops.size() - 1).type; }

    @Test public void fiscalConfigurationIsSavedAndUsedImmediately() throws Exception {
        nav("fiscale");
        assertNull(engine.fiscalModel());
        find("fiscal-model:AXON_DADO").performClick(); idle();
        assertTrue(((android.widget.RadioButton) find("fiscal-model:AXON_DADO")).isChecked());
        ((android.widget.EditText) find("fiscal-host")).setText("192.168.1.60");
        ((android.widget.EditText) find("fiscal-port")).setText("8080");
        ((android.widget.EditText) find("fiscal-vat")).setText("2");
        assertTrue(find("fiscal-save").performClick()); idle();
        assertEquals("fiscal.settings", lastType());
        JSONObject d = lastOp();
        assertEquals("AXON_DADO", d.getString("model"));
        assertEquals("192.168.1.60", d.getString("host"));
        assertEquals(8080, d.getInt("port"));
        assertFalse(d.getBoolean("verified"));
        // il motore usa subito la nuova configurazione
        assertEquals("AXON_DADO", engine.fiscalModel());
        assertEquals(2, engine.department());
        assertNull(engine.fiscalUnavailableReason());
        // validazione: Dado senza indirizzo non viene salvato
        int before = engine.pendingOps();
        ((android.widget.EditText) find("fiscal-host")).setText("");
        assertTrue(find("fiscal-save").performClick()); idle();
        assertEquals(before, engine.pendingOps());
    }

    @Test public void profileSavesTextsAndManagesGallery() throws Exception {
        nav("profilo");
        android.widget.EditText name = (android.widget.EditText) find("profile-name");
        name.setText("Salone Nuovo");
        assertTrue(find("profile-save").performClick()); idle();
        assertEquals("business.profile", lastType());
        JSONObject d = lastOp();
        assertEquals("Salone Nuovo", d.getString("name"));
        assertEquals("businesses/biz/logo.jpg", d.getString("logoKey"));
        assertTrue(d.isNull("coverKey"));
        assertEquals(3, d.getJSONArray("galleryKeys").length());
        assertEquals("Salone Nuovo", engine.businessName());
        // riordino: la seconda foto diventa la prima (testi salvati invariati)
        View grid = find("profile-gallery");
        View secondLeft = ((android.view.ViewGroup) ((android.view.ViewGroup) ((android.view.ViewGroup) grid).getChildAt(1)).getChildAt(1)).getChildAt(0);
        assertTrue(secondLeft.performClick()); idle();
        JSONArray g = engine.profile().getJSONArray("galleryKeys");
        assertEquals("businesses/biz/g2.jpg", g.getString(0));
        assertEquals("businesses/biz/g1.jpg", g.getString(1));
        assertEquals("Salone Nuovo", lastOp().getString("name"));
        // eliminazione con conferma
        assertTrue(find("gallery-del:2").performClick()); idle();
        android.app.AlertDialog dlg = (android.app.AlertDialog) m.dialogs.get(m.dialogs.size() - 1);
        dlg.getButton(android.content.DialogInterface.BUTTON_POSITIVE).performClick(); idle();
        assertEquals(2, engine.profile().getJSONArray("galleryKeys").length());
        // email non valida: nessuna operazione
        int before = engine.pendingOps();
        for (android.widget.TextView t : PortraitPhoneTest.texts(m.content)) if (t instanceof android.widget.EditText && "info@salone.test".equals(t.getText().toString())) t.setText("non-email");
        assertTrue(find("profile-save").performClick()); idle();
        assertEquals(before, engine.pendingOps());
        assertNotNull("link pagina pubblica", find("booking-url"));
    }

    @Test public void cameraAndGalleryPickersUseIntents() throws Exception {
        nav("profilo");
        assertTrue(find("gallery-add").performClick()); idle();
        android.app.AlertDialog chooser = (android.app.AlertDialog) m.dialogs.get(m.dialogs.size() - 1);
        chooser.getListView().performItemClick(null, 1, 1); idle();
        android.content.Intent cam = shadowOf(m).getNextStartedActivityForResult().intent;
        assertEquals(android.provider.MediaStore.ACTION_IMAGE_CAPTURE, cam.getAction());
        android.net.Uri out = cam.getParcelableExtra(android.provider.MediaStore.EXTRA_OUTPUT);
        assertEquals("content", out.getScheme());
        assertTrue((cam.getFlags() & android.content.Intent.FLAG_GRANT_WRITE_URI_PERMISSION) != 0);
        assertNotNull(m.pendingResult);
        m.pendingResult = null;
        assertTrue(find("media-logo").performClick()); idle();
        chooser = (android.app.AlertDialog) m.dialogs.get(m.dialogs.size() - 1);
        chooser.getListView().performItemClick(null, 0, 0); idle();
        android.content.Intent pick = shadowOf(m).getNextStartedActivityForResult().intent;
        assertEquals(android.content.Intent.ACTION_CHOOSER, pick.getAction());
        android.content.Intent inner = pick.getParcelableExtra(android.content.Intent.EXTRA_INTENT);
        assertEquals(android.content.Intent.ACTION_GET_CONTENT, inner.getAction());
        assertEquals("image/*", inner.getType());
    }

    @Test public void photoProviderServesOnlyTheCaptureFile() throws Exception {
        PhotoProvider p = Robolectric.setupContentProvider(PhotoProvider.class, PhotoProvider.authority(m));
        assertNotNull(p.openFile(PhotoProvider.uri(m), "rw"));
        try { p.openFile(android.net.Uri.parse("content://" + PhotoProvider.authority(m) + "/../databases/x"), "r"); fail(); } catch (java.io.FileNotFoundException expected) {}
        try { p.openFile(android.net.Uri.parse("content://" + PhotoProvider.authority(m) + "/other.jpg"), "r"); fail(); } catch (java.io.FileNotFoundException expected) {}
    }

    @Test public void modulesAreSavedAndInventoryFollows() throws Exception {
        nav("moduli");
        android.widget.CheckBox inv = (android.widget.CheckBox) find("module:INVENTORY");
        assertTrue(inv.isChecked());
        inv.setChecked(false);
        find("type:PET_CARE").performClick();
        assertTrue(find("modules-save").performClick()); idle();
        assertEquals("business.modules", lastType());
        JSONObject d = lastOp();
        assertEquals("PET_CARE", d.getString("businessType"));
        assertEquals(4, d.getJSONArray("modules").length());
        assertFalse(engine.inventory().getBoolean("enabled"));
        assertEquals("PET_CARE", engine.modules().getString("businessType"));
    }

    @Test public void limitedOperatorDoesNotSeeConfiguration() throws Exception {
        JSONObject op = new JSONObject(engine.find("operators", "op1").toString()).put("admin", false).put("permissions", new JSONArray().put("agenda.view").put("cassa.fiscale"));
        engine.login(op); idle();
        assertNull(m.getWindow().getDecorView().findViewWithTag("nav:profilo"));
        assertNull(m.getWindow().getDecorView().findViewWithTag("nav:moduli"));
        nav("fiscale");
        assertNull(m.getWindow().getDecorView().findViewWithTag("fiscal-save"));
    }

    // ---------------------------------------------------------------- scheda appuntamento (0.7.0)
    android.app.Dialog topDialog() { return m.dialogs.get(m.dialogs.size() - 1); }
    View inSheet(String tag) { return topDialog().getWindow().getDecorView().findViewWithTag(tag); }

    void openSheet(String id) { m.closeDialogs(); idle(); m.appointmentSheet(id); idle(); }

    /** Esegue l'azione e verifica l'operazione accodata (con eventuale conferma). */
    void statusAction(String tag, String status, boolean confirm) throws Exception {
        openSheet("a1");
        View b = inSheet(tag);
        assertNotNull(tag, b);
        int before = engine.pendingOps();
        assertTrue(b.performClick()); idle();
        if (confirm) {
            assertEquals("serve conferma per " + tag, before, engine.pendingOps());
            ((android.app.AlertDialog) topDialog()).getButton(android.content.DialogInterface.BUTTON_POSITIVE).performClick(); idle();
        }
        assertEquals(before + 1, engine.pendingOps());
        assertEquals("appointment.status", lastType());
        assertEquals(status, lastOp().getString("status"));
        assertEquals(status, engine.find("appointments", "a1").getString("status"));
        // ripristino per l'azione successiva
        engine.find("appointments", "a1").put("status", "BOOKED");
    }

    @Test public void appointmentSheetActions() throws Exception {
        openSheet("a1");
        View root = topDialog().getWindow().getDecorView();
        for (android.widget.TextView t : PortraitPhoneTest.texts(root)) assertFalse("niente tasto chiamata: " + t.getText(), t instanceof android.widget.Button && t.getText().toString().contains("3331234567"));
        android.widget.Button pay = (android.widget.Button) inSheet("appt-incassa");
        assertNotNull(pay);
        assertTrue(pay.getText().toString().startsWith("Incassa") && pay.getText().toString().contains("33"));
        // l'incasso è il primo pulsante d'azione, a tutta larghezza
        int[] lp = new int[2]; pay.getLocationOnScreen(lp);
        int[] lc = new int[2]; inSheet("appt-confirm").getLocationOnScreen(lc);
        assertTrue("Incassa sopra gli stati", lp[1] < lc[1]);
        assertTrue("Incassa largo", pay.getWidth() >= ((View) pay.getParent()).getWidth() - 2 * pay.getPaddingLeft());
        assertTrue(pay.performClick()); idle();
        assertTrue(PortraitPhoneTest.texts(topDialog().getWindow().getDecorView()).stream().anyMatch(t -> t.getText().toString().startsWith("Incassa · Anna Rossi")));

        statusAction("appt-confirm", "CONFIRMED", false);
        statusAction("appt-arrived", "ARRIVED", false);
        statusAction("appt-complete", "COMPLETED", false);
        statusAction("appt-noshow", "NO_SHOW", true);
        statusAction("appt-cancel", "CANCELLED", true);

        // ogni pulsante di modifica apre la propria finestra
        String[][] opens = {{"appt-move", "Sposta"}, {"appt-service", "Cambia servizio"}, {"appt-extra", "aggiuntivo"}, {"appt-product", "rodott"}, {"appt-price", "rezzo"}, {"appt-note", "ota"}, {"appt-customer", "Anna Rossi"}, {"appt-redeem", "remio"}};
        for (String[] o : opens) {
            openSheet("a1");
            View b = inSheet(o[0]);
            assertNotNull(o[0], b);
            assertTrue(b.performClick()); idle();
            assertFalse(o[0] + " apre una finestra", m.dialogs.isEmpty());
            boolean found = false;
            for (android.widget.TextView t : PortraitPhoneTest.texts(topDialog().getWindow().getDecorView())) if (t.getText().toString().contains(o[1])) found = true;
            assertTrue(o[0] + " → " + o[1], found);
        }
        m.closeDialogs(); idle();
    }

    @Test public void appointmentSheetHidesInvalidActions() throws Exception {
        // completato con residuo: solo incasso/prezzo/nota, nessun cambio di stato o annullamento
        openSheet("a2");
        assertNotNull(inSheet("appt-incassa"));
        for (String t : new String[]{"appt-confirm", "appt-arrived", "appt-complete", "appt-move", "appt-cancel", "appt-noshow", "appt-service"}) assertNull(t, inSheet(t));
        // arrivato: si può ancora segnare non presentato (come il server)
        engine.find("appointments", "a1").put("status", "ARRIVED");
        openSheet("a1");
        assertNotNull(inSheet("appt-noshow"));
        assertNull(inSheet("appt-arrived"));
        assertNull(inSheet("appt-move"));
        // annullato: niente incasso, prezzo, premio
        engine.find("appointments", "a1").put("status", "CANCELLED");
        openSheet("a1");
        for (String t : new String[]{"appt-incassa", "appt-price", "appt-redeem", "appt-cancel", "appt-complete"}) assertNull(t, inSheet(t));
        // operatore senza cassa: niente incasso
        engine.find("appointments", "a1").put("status", "BOOKED");
        JSONObject op = new JSONObject(engine.find("operators", "op1").toString()).put("admin", false).put("permissions", new JSONArray().put("agenda.view").put("agenda.edit"));
        engine.login(op); idle();
        openSheet("a1");
        assertNull(inSheet("appt-incassa"));
        assertNotNull(inSheet("appt-confirm"));
        m.closeDialogs();
    }

    @Test public void clockAndNowLine() throws Exception {
        android.widget.TextView clock = (android.widget.TextView) m.getWindow().getDecorView().findViewWithTag("top-clock");
        assertNotNull(clock);
        assertEquals(java.time.ZonedDateTime.now(engine.zone()).format(MainActivity.HM), clock.getText().toString());
        View bar = (View) clock.getParent();
        float density = m.getResources().getDisplayMetrics().density;
        if (Ui.tablet(m)) assertTrue("barra tablet " + bar.getHeight() / density, bar.getHeight() / density >= 56);
        nav("agenda");
        assertNotNull("linea adesso (giorno)", m.content.findViewWithTag("now-line"));
        assertNotNull(m.nowLineUpdater);
        m.updateClock();
        m.content.findViewWithTag("agenda-view").performClick(); idle();
        assertNotNull("linea adesso (settimana)", m.content.findViewWithTag("now-line"));
    }

    // ================================================================ 0.13.0: prenotazione, prodotti, vendita al banco, magazzino
    static LocalDate nextMonday() { return LocalDate.now(ZoneId.of("Europe/Rome")).with(java.time.temporal.TemporalAdjusters.next(java.time.DayOfWeek.MONDAY)); }

    void clickPositive() { ((android.app.AlertDialog) topDialog()).getButton(android.content.DialogInterface.BUTTON_POSITIVE).performClick(); idle(); }

    /** Tessere servizio: scelta visibile (✓ e colore pieno), griglia orari liberi dai turni, riepilogo e salvataggio all'orario scelto. */
    @Test public void bookingTilesAndFreeSlotGrid() throws Exception {
        LocalDate monday = nextMonday();
        m.day = monday;
        m.newAppointment("t1", null); idle();
        android.widget.CheckBox tile = (android.widget.CheckBox) tagged("svc-s1");
        tile.setChecked(true); idle();
        assertTrue("tessera spuntata in modo visibile", tile.getText().toString().startsWith("✓ Piega"));
        assertEquals(Ui.WHITE, tile.getCurrentTextColor());
        assertNotNull("orario libero dal turno (lun 9-13)", tagged("slot-09:00"));
        assertNull("fuori turno", tagged("slot-13:00"));
        assertTrue(tagged("slot-09:30").performClick()); idle();
        String summary = ((android.widget.TextView) tagged("booking-summary")).getText().toString();
        assertTrue(summary, summary.contains("09:30 con Giulia") && summary.contains("Piega"));
        assertTrue(((android.widget.TextView) tagged("booking-progress")).getText().toString().endsWith("✓ Quando"));
        fillCustomerAnna();
        assertTrue(tagged("booking-save").performClick()); idle();
        Outbox.Op op = lastOp("appointment.create");
        assertNotNull(op);
        assertEquals("t1", op.data.getString("staffId"));
        assertEquals(monday.atTime(9, 30).atZone(ZoneId.of("Europe/Rome")).toInstant().toString(), op.data.getString("startsAt"));
    }

    void fillCustomerAnna() {
        android.widget.EditText search = (android.widget.EditText) tagged("booking-search");
        search.setText("Anna"); idle();
        android.widget.TextView r = textStarting(topDialog().getWindow().getDecorView(), "Anna Rossi");
        assertNotNull(r);
        assertTrue(r.performClick()); idle();
    }

    /** "Primo libero": ogni orario mostra il primo collaboratore libero; il salvataggio usa quel collaboratore. */
    @Test public void bookingFirstFreeStaff() throws Exception {
        m.day = nextMonday();
        m.newAppointment(null, null); idle();
        assertTrue(tagged("staff-any").isSelected());
        android.widget.TextView late = (android.widget.TextView) tagged("slot-13:00");
        assertNotNull("Marco senza turni configurati = 9-19", late);
        assertTrue(late.getText().toString().contains("Marco"));
        assertTrue(late.performClick()); idle();
        assertTrue(((android.widget.TextView) tagged("booking-summary")).getText().toString().contains("13:00 con Marco"));
        assertTrue(tagged("day-tomorrow").performClick()); idle();
        assertTrue("cambio giorno = orario da riscegliere", ((android.widget.TextView) tagged("booking-summary")).getText().toString().contains("Orario da scegliere"));
    }

    /** Cliente non trovato: "+ Nuovo cliente «testo»" apre il nuovo cliente con il nome già scritto. Suggerimenti senza digitare. */
    @Test public void bookingInlineNewCustomerAndSuggestions() throws Exception {
        m.newAppointment("t1", java.time.LocalTime.of(10, 0)); idle();
        assertNotNull("clienti di oggi/recenti senza digitare", textStarting(topDialog().getWindow().getDecorView(), "Anna Rossi"));
        ((android.widget.EditText) tagged("booking-search")).setText("Mario Bianchi"); idle();
        assertTrue(tagged("booking-add-typed").performClick()); idle();
        assertTrue(((android.widget.CheckBox) tagged("booking-new-customer")).isChecked());
        assertEquals("Mario Bianchi", ((android.widget.EditText) tagged("booking-new-name")).getText().toString());
        ((android.widget.EditText) tagged("booking-new-phone")).setText("3339998888");
        ((android.widget.CheckBox) tagged("svc-s1")).setChecked(true); idle();
        assertTrue(tagged("booking-save").performClick()); idle();
        Outbox.Op op = lastOp("appointment.create");
        assertNotNull(op);
        assertEquals("Mario Bianchi", op.data.getJSONObject("customer").getString("name"));
        assertFalse("solo nome e telefono", op.data.getJSONObject("customer").has("email"));
    }

    /** "+ Prodotto" dalla scheda: consigliati per il servizio, giacenza rispettata, scanner (codice + Invio), riga sull'appuntamento. */
    @Test public void productPickerFromAppointment() throws Exception {
        openSheet("a1");
        assertTrue(inSheet("appt-product").performClick()); idle();
        assertTrue("consigliati per il servizio", tagged("pfilter-rec").isSelected());
        assertNotNull(tagged("prod-p1"));
        assertTrue(((android.widget.TextView) tagged("prod-stock-p1")).getText().toString().contains("Giacenza 1"));
        assertTrue(tagged("prod-plus-p1").performClick()); idle();
        assertEquals("1", ((android.widget.TextView) tagged("prod-qty-p1")).getText().toString());
        assertTrue(tagged("prod-plus-p1").performClick()); idle();
        assertEquals("oltre la giacenza non si aggiunge", "1", ((android.widget.TextView) tagged("prod-qty-p1")).getText().toString());
        assertTrue(((android.widget.TextView) tagged("product-total")).getText().toString().contains(Money.fmt("3.00")));
        assertTrue(tagged("product-confirm").performClick()); idle();
        Outbox.Op op = lastOp("appointment.product.add");
        assertNotNull(op);
        assertEquals("p1", op.data.getString("productId"));
        assertEquals(1, op.data.getInt("quantity"));
        assertEquals("giacenza scalata subito", 0, engine.inventoryItems("products").get(0).getInt("stock"));
        assertEquals("36.00", engine.find("appointments", "a1").getString("total"));
    }

    @Test public void productPickerBarcodeScanner() throws Exception {
        engine.inventoryItems("products").get(0).put("stock", 5);
        ApptSheet.addProduct(m, "a1"); idle();
        android.widget.EditText scan = (android.widget.EditText) tagged("product-search");
        scan.setText("sh1");
        scan.onEditorAction(android.view.inputmethod.EditorInfo.IME_ACTION_DONE); idle();
        scan.setText("SH1");
        scan.onEditorAction(android.view.inputmethod.EditorInfo.IME_ACTION_DONE); idle();
        assertEquals("due scansioni = 2 pezzi", "2", ((android.widget.TextView) tagged("prod-qty-p1")).getText().toString());
        assertEquals("campo pronto per il prossimo codice", "", scan.getText().toString());
        scan.setText("0000000000000");
        scan.onEditorAction(android.view.inputmethod.EditorInfo.IME_ACTION_DONE); idle();
        assertTrue(((android.widget.TextView) tagged("product-scan-info")).getText().toString().contains("non trovato"));
    }

    /** Cassa: prodotti del conto visibili e rimovibili, "+ Prodotto" riapre la cassa col nuovo totale. */
    @Test public void cassaShowsProductsRemovableAndAddable() throws Exception {
        m.incassa("a1"); idle();
        assertNotNull(tagged("cassa-products"));
        assertNotNull(tagged("cassa-add-product"));
        assertTrue(tagged("cassa-remove-l1").performClick()); idle();
        clickPositive();
        Outbox.Op op = lastOp("appointment.product.remove");
        assertNotNull(op);
        assertEquals("l1", op.data.getString("lineId"));
        assertEquals("30.00", engine.find("appointments", "a1").getString("total"));
        assertEquals("Incassa " + Money.fmt("30.00"), ((android.widget.Button) tagged("cassa-confirm")).getText().toString());
        assertTrue(tagged("cassa-add-product").performClick()); idle();
        assertTrue(tagged("prod-plus-p1").performClick()); idle();
        assertTrue(tagged("product-confirm").performClick()); idle();
        assertEquals("Incassa " + Money.fmt("33.00"), ((android.widget.Button) tagged("cassa-confirm")).getText().toString());
    }

    /** Vendita al banco (v10): prodotti → conto → incasso con metodo; operazione sale.quick e giacenza locale. */
    @Test public void quickSaleWithoutAppointment() throws Exception {
        engine.snapshot().put("apiVersion", 10);
        engine.inventoryItems("products").get(0).put("stock", 4);
        nav("sospesi");
        assertTrue(tagged("cassa-quick-sale").performClick()); idle();
        assertTrue(tagged("prod-plus-p1").performClick()); idle();
        assertTrue(tagged("prod-plus-p1").performClick()); idle();
        assertTrue(tagged("product-confirm").performClick()); idle();
        android.widget.Button ok = (android.widget.Button) tagged("sale-confirm");
        assertEquals("Incassa " + Money.fmt("6.00"), ok.getText().toString());
        assertTrue(tagged("sale-method-CARD").performClick()); idle();
        assertTrue(ok.performClick()); idle();
        Outbox.Op op = lastOp("sale.quick");
        assertNotNull(op);
        assertEquals("CARD", op.data.getString("method"));
        assertEquals("6.00", op.data.getString("total"));
        assertEquals(1, op.data.getJSONArray("lines").length());
        assertEquals("p1", op.data.getJSONArray("lines").getJSONObject(0).getString("productId"));
        assertEquals(2, op.data.getJSONArray("lines").getJSONObject(0).getInt("quantity"));
        assertEquals("0.13.1: prezzo bloccato su quello dello scontrino", "3.00", op.data.getJSONArray("lines").getJSONObject(0).getString("unitPrice"));
        assertEquals(2, engine.inventoryItems("products").get(0).getInt("stock"));
        // doppio tocco: nessuna seconda vendita
        ok.performClick(); idle();
        int n = 0; for (Outbox.Op o : engine.db.pending(100)) if ("sale.quick".equals(o.type)) n++;
        assertEquals(1, n);
    }

    /** 0.13.1: "Prenota" dalla lista clienti apre la prenotazione con il cliente già scelto. */
    @Test public void bookFromCustomerList() throws Exception {
        nav("clienti");
        assertTrue(tagged("clienti-book").performClick()); idle();
        View chosen = tagged("booking-chosen");
        assertEquals(View.VISIBLE, chosen.getVisibility());
        assertTrue(((android.widget.TextView) ((android.widget.LinearLayout) chosen).getChildAt(0)).getText().toString().contains("Anna Rossi"));
    }

    @Test public void quickSaleHiddenOnOldServer() throws Exception {
        nav("sospesi");
        assertNull("server < v10: niente vendita al banco", m.getWindow().getDecorView().findViewWithTag("cassa-quick-sale"));
    }

    /** Magazzino: sotto scorta evidenziato, "+ Carico" con anteprima, rettifica con motivo obbligatorio. */
    @Test public void inventoryQuickLoadAndAdjustment() throws Exception {
        nav("magazzino");
        assertNotNull("filtro sotto scorta", tagged("inv-filter-low"));
        assertTrue(tagged("inv-load-p1").performClick()); idle();
        ((android.widget.EditText) tagged("inv-move-qty")).setText("6"); idle();
        assertEquals("Dopo il movimento: 7 pezzi", ((android.widget.TextView) tagged("inv-move-preview")).getText().toString());
        assertTrue(tagged("inv-move-save").performClick()); idle();
        Outbox.Op op = lastOp("stock.move");
        assertEquals("CARICO", op.data.getString("reason"));
        assertEquals(6, op.data.getInt("quantity"));
        assertEquals("7", ((android.widget.TextView) tagged("inv-stock-p1")).getText().toString());
        int before = engine.pendingOps();
        assertTrue(tagged("inv-fix-p1").performClick()); idle();
        ((android.widget.EditText) tagged("inv-move-qty")).setText("5"); idle();
        assertTrue(tagged("inv-move-save").performClick()); idle();
        assertEquals("rettifica senza motivo non registrata", before, engine.pendingOps());
        ((android.widget.EditText) tagged("inv-move-note")).setText("Inventario");
        assertTrue(tagged("inv-move-save").performClick()); idle();
        assertEquals("RETTIFICA", lastOp("stock.move").data.getString("reason"));
        assertEquals(5, engine.inventoryItems("products").get(0).getInt("stock"));
    }

    @Test public void inventoryScannerOpensLoad() throws Exception {
        nav("magazzino");
        android.widget.EditText scan = (android.widget.EditText) tagged("inv-search");
        scan.setText("SH1");
        scan.onEditorAction(android.view.inputmethod.EditorInfo.IME_ACTION_DONE); idle();
        assertNotNull("si apre il carico dell'articolo", tagged("inv-move-qty"));
        assertTrue(tagged("inv-reason-CARICO").isSelected());
    }

    int count(String type) { int n = 0; for (Outbox.Op o : engine.db.pending(100)) if (type.equals(o.type)) n++; return n; }

    /** 0.14.0: "Arrivato" toccato per sbaglio si annulla dalla barra in basso o dalla scheda (server v11, nulla incassato). */
    @Test public void undoArrival() throws Exception {
        engine.snapshot().put("apiVersion", 11);
        m.setStatus(engine.find("appointments", "a1"), "ARRIVED"); idle();
        assertEquals("ARRIVED", engine.find("appointments", "a1").getString("status"));
        assertTrue(tagged("undo-action").performClick()); idle();
        assertEquals("CONFIRMED", lastOp("appointment.status").data.getString("status"));
        assertEquals("CONFIRMED", engine.find("appointments", "a1").getString("status"));
        m.setStatus(engine.find("appointments", "a1"), "ARRIVED"); idle();
        m.appointmentSheet("a1"); idle();
        assertTrue(tagged("appt-undo-arrived").performClick()); idle();
        assertEquals("CONFIRMED", engine.find("appointments", "a1").getString("status"));
    }

    @Test public void noUndoArrivalOnOldServerOrAfterPayment() throws Exception {
        m.setStatus(engine.find("appointments", "a1"), "ARRIVED"); idle();
        assertNull("server < v11", m.getWindow().getDecorView().findViewWithTag("undo-bar"));
        engine.snapshot().put("apiVersion", 11);
        engine.find("appointments", "a1").put("amountPaid", "5.00");
        m.appointmentSheet("a1"); idle();
        assertNull("già incassato: si usa lo storno", m.getWindow().getDecorView().findViewWithTag("appt-undo-arrived"));
    }

    /** 0.14.0: cliente facoltativo sulla vendita al banco; la vendita compare subito in "Scontrini". */
    @Test public void quickSaleWithCustomer() throws Exception {
        engine.snapshot().put("apiVersion", 11);
        engine.inventoryItems("products").get(0).put("stock", 4);
        nav("sospesi");
        assertTrue(tagged("cassa-quick-sale").performClick()); idle();
        assertTrue(tagged("prod-plus-p1").performClick()); idle();
        assertTrue(tagged("product-confirm").performClick()); idle();
        assertTrue(tagged("sale-customer").performClick()); idle();
        ((android.widget.EditText) tagged("sale-customer-search")).setText("ross"); idle();
        assertTrue(tagged("sale-customer-pick:c1").performClick()); idle();
        assertTrue(((android.widget.TextView) tagged("sale-customer-name")).getText().toString().startsWith("Anna Rossi"));
        assertTrue(tagged("sale-confirm").performClick()); idle();
        Outbox.Op op = lastOp("sale.quick");
        assertEquals("c1", op.data.getString("customerId"));
        nav("scontrini");
        assertNotNull("vendita in attesa visibile nello storico", tagged("sale-row:" + op.data.getString("saleId")));
        assertNull("in attesa del server: niente storno", m.getWindow().getDecorView().findViewWithTag("sale-void:" + op.data.getString("saleId")));
    }

    /** 0.14.0: storno vendita al banco = operazione online con motivo obbligatorio (mai in coda). */
    @Test public void counterSaleVoidNeedsReasonAndServer() throws Exception {
        engine.snapshot().put("apiVersion", 11).put("counterSales", new JSONArray().put(j("id", "cs1", "total", "6.00", "method", "CASH", "customerId", JSONObject.NULL, "customerName", JSONObject.NULL,
                "createdAt", Instant.now().toString(), "voidedAt", JSONObject.NULL, "voidReason", JSONObject.NULL, "fidelityPoints", 0,
                "lines", new JSONArray().put(j("lineId", "l9", "productId", "p1", "description", "Shampoo", "quantity", 2, "unitPrice", "3.00")))));
        nav("scontrini");
        assertTrue(tagged("sale-void:cs1").performClick()); idle();
        assertTrue(tagged("sale-void-confirm").performClick()); idle();
        assertEquals(0, count("sale.void"));
        ((android.widget.EditText) tagged("sale-void-reason")).setText("Cliente ha cambiato idea");
        assertTrue(tagged("sale-void-confirm").performClick());
        for (int i = 0; i < 50 && tagged("sale-void-confirm").isEnabled() == false; i++) { Thread.sleep(50); idle(); }
        Thread.sleep(300); idle();
        assertEquals("online: mai accodato", 0, count("sale.void"));
        assertTrue("non stornata senza conferma del server", engine.items("counterSales").get(0).isNull("voidedAt"));
    }

    /** 0.14.0: doppio tocco su "Registra" del magazzino e su "Aggiungi" dei prodotti: una sola operazione. */
    @Test public void doubleTapRegistersOnce() throws Exception {
        nav("magazzino");
        assertTrue(tagged("inv-load-p1").performClick()); idle();
        ((android.widget.EditText) tagged("inv-move-qty")).setText("6"); idle();
        View save = tagged("inv-move-save");
        save.performClick(); save.performClick(); idle();
        assertEquals(1, count("stock.move"));
        engine.inventoryItems("products").get(0).put("stock", 5);
        ApptSheet.addProduct(m, "a1", null); idle();
        assertTrue(tagged("prod-plus-p1").performClick()); idle();
        View ok = tagged("product-confirm");
        ok.performClick(); ok.performClick(); idle();
        assertEquals(1, count("appointment.product.add"));
    }

    /** 0.14.0: Chiusura Z con riepilogo per metodo e avvisi; menu raggruppato con cambio operatore; login con ultimo operatore. */
    @Test public void closingSummaryMenuAndLogin() throws Exception {
        nav("chiusura");
        assertNotNull(tagged("closing-summary"));
        assertNotNull(tagged("closing-warnings"));
        engine.enqueue("appointment.note", new JSONObject().put("appointmentId", "a1").put("note", "x"));
        nav("chiusura");
        boolean warned = false;
        for (android.widget.TextView t : PortraitPhoneTest.texts(tagged("closing-warnings"))) if (t.getText().toString().contains("in coda")) warned = true;
        assertTrue(warned);
        nav("richieste");
        assertNotNull(tagged("request-approve"));
        assertNotNull(tagged("waitlist-book"));
        nav("fiscale");
        assertNotNull(tagged("fiscal-state"));
        assertTrue(tagged("nav-switch-operator").performClick()); idle();
        assertNotNull("schermata operatori", tagged("operator:Titolare"));
    }
}
