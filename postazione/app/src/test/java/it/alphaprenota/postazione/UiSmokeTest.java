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
        return j("apiVersion", 3, "serverTime", Instant.now().toString(),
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
                "customers", new JSONArray().put(j("id", "c1", "name", "Anna Rossi", "phone", "3331234567", "email", "anna@example.test", "points", 12, "notes", "", "remindersOptOut", false)),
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
                "fiscal", j("model", JSONObject.NULL, "host", "", "port", 80, "vatCode", "1", "verified", false));
    }

    @Before public void setUp() throws Exception {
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
        seed.db.put("snapshot", snapshot().toString());
        seed.db.put("device_id", "dev1");
        Engine.resetForTests();
        engine = Engine.get(app);
        engine.autoFlush = false;
        assertTrue(engine.leaseValid());
        engine.login(engine.find("operators", "op1"));
        controller = Robolectric.buildActivity(MainActivity.class).setup();
        m = controller.get();
        idle();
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
        for (String s : new String[]{"home", "agenda", "sospesi", "clienti", "staff", "servizi", "magazzino", "fidelity", "promemoria", "richieste", "report", "chiusura", "fiscale"}) nav(s);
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
        assertEquals(java.util.Arrays.asList("home", "agenda", "richieste", "sospesi", "staff"), ids);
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
}
