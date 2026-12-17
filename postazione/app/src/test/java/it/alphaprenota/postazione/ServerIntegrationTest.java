package it.alphaprenota.postazione;

import android.app.Application;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.After;
import org.junit.Assume;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;

import java.security.MessageDigest;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;

import static org.junit.Assert.*;

/**
 * Integrazione reale Engine/Db/Api contro il server locale (opt-in):
 * POSTAZIONE_IT_URL=http://localhost:3178 ./gradlew testDebugUnitTest
 * Prepara codice di attivazione e operatori direttamente in Postgres (POSTAZIONE_IT_DB).
 */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = 34)
public class ServerIntegrationTest {
    static final String PIN = "246810";
    String url;
    Connection pg;
    String businessId, adminId, limitedId, tag;
    Engine engine;
    FakeSealer sealer;

    static String prop(String k) { String v = System.getProperty(k); return v == null || v.isEmpty() ? System.getenv(k) : v; }

    @Before public void setUp() throws Exception {
        url = prop("POSTAZIONE_IT_URL");
        Assume.assumeTrue("POSTAZIONE_IT_URL non impostato: test di integrazione saltato", url != null && !url.isEmpty());
        String dbUrl = prop("POSTAZIONE_IT_DB");
        if (dbUrl == null || dbUrl.isEmpty()) dbUrl = "postgresql://beauty@localhost:5432/beauty";
        // postgresql://user@host:port/db → jdbc
        java.net.URI u = new java.net.URI(dbUrl);
        String user = u.getUserInfo() == null ? "beauty" : u.getUserInfo().split(":")[0];
        pg = DriverManager.getConnection("jdbc:postgresql://" + u.getHost() + ":" + (u.getPort() < 0 ? 5432 : u.getPort()) + u.getPath(), user, "");
        try (ResultSet r = pg.createStatement().executeQuery("select id from businesses where slug='demo'")) { assertTrue("business demo", r.next()); businessId = r.getString(1); }
        tag = Long.toHexString(System.nanoTime()).substring(4);
        adminId = operator("IT Admin " + tag, "[]", true);
        limitedId = operator("IT Limitato " + tag, "[\"agenda.view\",\"agenda.edit\"]", false);
        sealer = new FakeSealer();
        SecureStore.impl = sealer;
        Engine.resetForTests();
        engine = Engine.get((Application) RuntimeEnvironment.getApplication());
        engine.autoFlush = false;
    }

    @After public void tearDown() throws Exception {
        if (pg != null) {
            try (PreparedStatement s = pg.prepareStatement("update station_operators set active=false where name like ?")) { s.setString(1, "IT % " + tag); s.executeUpdate(); }
            try (PreparedStatement s = pg.prepareStatement("update station_devices set revoked_at=now() where name=? and revoked_at is null")) { s.setString(1, "Robolectric IT " + tag); s.executeUpdate(); }
            pg.close();
        }
        Engine.resetForTests();
    }

    String operator(String name, String perms, boolean admin) throws Exception { return operator(name, perms, admin, null); }

    String operator(String name, String perms, boolean admin, String staffId) throws Exception {
        byte[] salt = Crypto.random(16);
        String hash = java.util.Base64.getEncoder().encodeToString(Crypto.pbkdf2(PIN, salt, 210000));
        pg.createStatement().execute("alter table station_operators add column if not exists staff_member_id uuid references staff_members(id) on delete set null");
        try (PreparedStatement s = pg.prepareStatement("insert into station_operators(business_id,name,pin_salt,pin_hash,iterations,permissions,admin,staff_member_id) values(?::uuid,?,?,?,210000,?,?,?::uuid) returning id")) {
            s.setString(1, businessId); s.setString(2, name); s.setString(3, java.util.Base64.getEncoder().encodeToString(salt)); s.setString(4, hash); s.setString(5, perms); s.setBoolean(6, admin); s.setString(7, staffId);
            try (ResultSet r = s.executeQuery()) { r.next(); return r.getString(1); }
        }
    }

    String activationCode() throws Exception {
        String code = "IT" + tag.toUpperCase(java.util.Locale.ROOT).substring(0, 4) + "-" + Long.toString(System.nanoTime() % 10000);
        String normalized = code.replace("-", "").toUpperCase(java.util.Locale.ROOT);
        String hash = Crypto.hex(MessageDigest.getInstance("SHA-256").digest(normalized.getBytes("UTF-8")));
        try (PreparedStatement s = pg.prepareStatement("insert into station_activation_codes(business_id,code_hash,expires_at) values(?::uuid,?,now()+interval '10 minutes')")) {
            s.setString(1, businessId); s.setString(2, hash); s.executeUpdate();
        }
        return code;
    }

    JSONObject j(Object... kv) throws Exception { JSONObject o = new JSONObject(); for (int i = 0; i < kv.length; i += 2) o.put((String) kv[i], kv[i + 1]); return o; }

    void activateAndLogin(String operatorId) throws Exception {
        engine.activateBlocking(url, activationCode(), "Robolectric IT " + tag);
        assertTrue(engine.activated());
        assertTrue("lease verificato", engine.leaseValid());
        assertNull("sync", engine.syncBlocking());
        JSONObject op = engine.find("operators", operatorId);
        assertNotNull("operatore sincronizzato", op);
        assertEquals(210000, op.getInt("iterations"));
        assertFalse("PIN errato", Crypto.verifyPin("000000", op.getString("pinSalt"), op.getString("pinHash"), op.getInt("iterations")));
        assertTrue("PIN corretto", Crypto.verifyPin(PIN, op.getString("pinSalt"), op.getString("pinHash"), op.getInt("iterations")));
        engine.login(op);
    }

    /** Invia la coda e verifica che ogni operazione indicata sia stata accettata. */
    void flushOk(String... ids) throws Exception {
        Outbox.Result r = engine.flushBlocking();
        for (String id : ids) {
            JSONObject x = engine.opResult(id);
            assertNotNull("esito per " + id, x);
            assertTrue("operazione rifiutata: " + x, x.optBoolean("ok"));
        }
        assertEquals("errori: " + r.errors, 0, r.failed);
    }

    String rome(LocalDate d, String hhmm) { return d.atTime(java.time.LocalTime.parse(hhmm)).atZone(engine.zone()).toInstant().toString(); }

    @Test public void fullStationFlow() throws Exception {
        activateAndLogin(adminId);

        // ---- sync v2: tutti i campi
        JSONObject snap = engine.snapshot();
        assertEquals(8, snap.getInt("apiVersion"));
        assertTrue("bookingUrl", snap.getJSONObject("business").getString("bookingUrl").endsWith("/s/demo"));
        assertEquals(engine.bookingUrl(), snap.getJSONObject("business").getString("bookingUrl"));
        for (String k : new String[]{"services", "serviceCategories", "staff", "staffServices", "workingHours", "absences", "serviceOccurrences", "operators", "customers", "appointments", "rescheduleRequests", "waitlist"})
            assertNotNull("sync." + k, snap.optJSONArray(k));
        assertNotNull(snap.getJSONObject("inventory").optJSONArray("products"));
        assertNotNull(snap.getJSONObject("fidelity").optJSONArray("rules"));
        assertTrue(snap.has("fiscal"));
        assertNotNull(snap.getJSONObject("business").getString("timezone"));
        assertTrue(engine.can("magazzino") && engine.can("report.view") && engine.can("chiusure") && engine.can("clienti.edit"));

        // ---- admin: catalogo, staff, turni, magazzino (accodati offline-first, poi inviati in ordine)
        String C = Crypto.uuid(), S1 = Crypto.uuid(), S2 = Crypto.uuid(), T = Crypto.uuid(), IC = Crypto.uuid(), P = Crypto.uuid();
        String[] ids = {
                engine.enqueue("category.create", j("categoryId", C, "name", "IT " + tag)),
                engine.enqueue("service.create", j("serviceId", S1, "categoryId", C, "name", "IT Piega " + tag, "durationMinutes", 30, "price", "20.00")),
                engine.enqueue("service.create", j("serviceId", S2, "categoryId", C, "name", "IT Maschera " + tag, "durationMinutes", 15, "price", "10.00")),
                engine.enqueue("staff.create", j("staffId", T, "name", "IT Operatore " + tag, "title", "Stilista")),
                engine.enqueue("staff.service.assign", j("staffId", T, "serviceId", S1)),
                engine.enqueue("staff.service.assign", j("staffId", T, "serviceId", S2)),
                engine.enqueue("product.category.create", j("categoryId", IC, "name", "IT Cat " + tag)),
                engine.enqueue("product.create", j("productId", P, "categoryId", IC, "name", "IT Shampoo " + tag, "sku", "IT-" + tag, "price", "12.50", "stock", 5, "minimum", 1)),
        };
        String[] hoursIds = new String[7];
        for (int wd = 0; wd < 7; wd++) hoursIds[wd] = engine.enqueue("hours.set", j("staffId", T, "weekday", wd, "shifts", new JSONArray().put(j("start", "08:00", "end", "13:00")).put(j("start", "13:00", "end", "20:00"))));
        assertEquals(15, engine.pendingOps());
        assertNotNull("anteprima locale staff", engine.find("staff", T));
        assertTrue(engine.staffDoes(T, S1));
        flushOk(ids);
        flushOk(hoursIds);
        assertEquals(0, engine.pendingOps());
        assertNull(engine.syncBlocking());
        assertEquals("IT Piega " + tag, engine.find("services", S1).getString("name"));
        assertEquals(14, countHours(T));

        // ---- appuntamento + aggiuntivo + articoli
        LocalDate day = LocalDate.now(engine.zone()).plusDays(8);
        String A1 = Crypto.uuid(), phone = "39" + (100000000 + (long) (Math.random() * 899999999));
        String create = engine.enqueue("appointment.create", j("appointmentId", A1, "staffId", T, "serviceId", S1, "startsAt", rome(day, "10:00"),
                "customer", j("name", "IT Cliente " + tag, "phone", phone, "email", "it-" + tag + "@example.test")));
        assertTrue("anteprima locale", engine.find("appointments", A1).optBoolean("local"));
        flushOk(create);
        String customerId = engine.opResult(create).getJSONObject("result").getString("customerId");
        String X = Crypto.uuid(), L1 = Crypto.uuid();
        String e1 = engine.enqueue("appointment.extra.add", j("appointmentId", A1, "extraId", X, "serviceId", S2, "durationMinutes", 15, "price", "10.00"));
        String p1 = engine.enqueue("appointment.product.add", j("appointmentId", A1, "lineId", L1, "productId", P, "quantity", 2));
        String p2 = engine.enqueue("appointment.product.add", j("appointmentId", A1, "lineId", Crypto.uuid(), "description", "Fiala", "quantity", 1, "unitPrice", "3.50"));
        assertEquals("totale locale", "58.50", engine.find("appointments", A1).getString("total"));
        flushOk(e1, p1, p2);
        assertNull(engine.syncBlocking());
        JSONObject a1 = engine.find("appointments", A1);
        assertEquals("totale server = prezzo+aggiuntivi+articoli", "58.50", Money.str(Money.of(a1.getString("total"))));
        assertEquals(1, a1.getJSONArray("extras").length());
        assertEquals(2, a1.getJSONArray("products").length());
        assertEquals(45, a1.getInt("durationMinutes"));
        assertFalse(a1.optBoolean("local"));
        assertEquals(3, LocalApply.findProduct(engine.snapshot(), P).getInt("stock"));

        // ---- disponibilità + spostamento con expectedVersion + conflitto di versione
        JSONObject avail = engine.getBlocking("/api/postazioni/disponibilita?serviceId=" + S1 + "&date=" + day + "&staffId=" + T + "&durationMinutes=45");
        assertTrue("orari liberi", avail.getJSONArray("slots").length() > 0);
        String r1 = engine.enqueue("appointment.reschedule", j("appointmentId", A1, "startsAt", rome(day, "11:00"), "staffId", T, "expectedVersion", a1.getInt("version")));
        flushOk(r1);
        assertNull(engine.syncBlocking());
        assertEquals(Instant.parse(rome(day, "11:00")), Instant.parse(engine.find("appointments", A1).getString("startsAt")));
        engine.takeOperationErrors();
        engine.enqueue("appointment.price", j("appointmentId", A1, "price", "25", "expectedVersion", 0));
        Outbox.Result conflict = engine.flushBlocking();
        assertEquals(1, conflict.failed);
        List<String> errors = engine.takeOperationErrors();
        assertTrue("errore versione: " + errors, errors.get(0).contains("modificato"));

        // ---- incasso (completa) e stati
        String pay = engine.enqueue("payment.record", j("appointmentId", A1, "amount", "20.00", "method", "CASH"));
        flushOk(pay);
        JSONObject payRes = engine.opResult(pay).getJSONObject("result");
        assertEquals("PARTIALLY_PAID", payRes.getString("paymentStatus"));
        String A2 = Crypto.uuid();
        String c2 = engine.enqueue("appointment.create", j("appointmentId", A2, "staffId", T, "serviceId", S1, "startsAt", rome(day, "14:00"), "customerId", customerId));
        String st = engine.enqueue("appointment.status", j("appointmentId", A2, "status", "ARRIVED"));
        flushOk(c2, st);
        assertNull(engine.syncBlocking());
        assertEquals("COMPLETED", engine.find("appointments", A1).getString("status"));
        assertEquals("20.00", Money.str(Money.of(engine.find("appointments", A1).getString("amountPaid"))));
        assertEquals("ARRIVED", engine.find("appointments", A2).getString("status"));
        long from = LocalDate.now(engine.zone()).atStartOfDay(engine.zone()).toInstant().toEpochMilli();
        assertEquals("incasso nel registro della postazione", 1, engine.db.payments(from, from + 86_400_000L).size());

        // ---- assenza con conflitti → conferma → nuovo invio con force:true (nuovo id operazione)
        JSONObject abs = j("absenceId", Crypto.uuid(), "staffId", T, "startsAt", rome(day, "13:30"), "endsAt", rome(day, "16:00"), "force", false, "reason", "IT");
        JSONObject res = engine.submitBlocking("staff.absence.add", abs);
        assertFalse(res.optBoolean("ok"));
        assertFalse(res.optBoolean("retry"));
        JSONArray conflicts = res.getJSONObject("result").getJSONArray("conflicts");
        assertEquals(A2, conflicts.getJSONObject(0).getString("appointmentId"));
        JSONObject forced = engine.submitBlocking("staff.absence.add", new JSONObject(abs.toString()).put("force", true));
        assertTrue("assenza forzata: " + forced, forced.optBoolean("ok"));
        assertNull(engine.syncBlocking());
        assertNotNull(engine.find("absences", abs.getString("absenceId")));

        // ---- magazzino
        String m1 = engine.enqueue("stock.move", j("productId", P, "reason", "CARICO", "quantity", 4));
        String m2 = engine.enqueue("stock.move", j("productId", P, "reason", "RETTIFICA", "quantity", 2, "note", "inventario IT"));
        flushOk(m1, m2);
        assertEquals(7, engine.opResult(m1).getJSONObject("result").getInt("stock"));
        assertEquals(2, engine.opResult(m2).getJSONObject("result").getInt("stock"));

        // ---- offline: la coda resta ordinata e si svuota al ritorno della rete
        String good = engine.baseUrl();
        engine.db.put("base_url", "http://127.0.0.1:9");
        String u1 = engine.enqueue("customer.update", j("customerId", customerId, "name", "IT Cliente Rinominato " + tag));
        String u2 = engine.enqueue("customer.update", j("customerId", customerId, "notes", "nota IT"));
        Outbox.Result offline = engine.flushBlocking();
        assertTrue(offline.stopped);
        assertEquals(2, engine.pendingOps());
        assertEquals("IT Cliente Rinominato " + tag, engine.find("customers", customerId).getString("name"));
        assertNotNull("sync offline segnala errore", engine.syncBlocking());
        assertFalse(engine.online);
        engine.db.put("base_url", good);
        assertNull(engine.syncBlocking()); // invia la coda prima di scaricare
        assertNotNull(engine.opResult(u1)); assertNotNull(engine.opResult(u2));
        assertEquals(0, engine.pendingOps());
        JSONObject cust = engine.find("customers", customerId);
        assertEquals("IT Cliente Rinominato " + tag, cust.getString("name"));
        assertEquals("nota IT", cust.getString("notes"));

        // ---- v4: nota appuntamento, promemoria clienti
        flushOk(engine.enqueue("appointment.note", j("appointmentId", A2, "note", "Nota IT 1")), engine.enqueue("appointment.note", j("appointmentId", A2, "note", "Nota IT 2")));
        flushOk(engine.enqueue("customer.reminders", j("customerId", customerId, "optOut", true)));
        flushOk(engine.enqueue("reminders.settings", j("enabled", true, "mode", "DAY_BEFORE_AT", "hoursBefore", 24, "dayBeforeTime", "19:30", "shortEnabled", true, "shortHoursBefore", 3,
                "channels", j("EMAIL", true, "PUSH", false, "WHATSAPP", false))));
        try (PreparedStatement s = pg.prepareStatement("insert into reminder_log(appointment_id,business_id,kind,channel,appointment_starts_at,status,detail,sent_at) select id,business_id,'MAIN','EMAIL',starts_at,'FAILED','IT errore',now() from appointments where id=?::uuid")) { s.setString(1, A2); assertEquals(1, s.executeUpdate()); }
        assertNull(engine.syncBlocking());
        assertEquals(8, engine.snapshot().getInt("apiVersion"));
        assertEquals("Nota IT 1\nNota IT 2", engine.find("appointments", A2).getString("notes"));
        assertTrue(engine.find("customers", customerId).getBoolean("remindersOptOut"));
        JSONObject rs = engine.snapshot().getJSONObject("reminders").getJSONObject("settings");
        assertTrue(rs.getBoolean("enabled")); assertEquals("DAY_BEFORE_AT", rs.getString("mode")); assertEquals("19:30", rs.getString("dayBeforeTime")); assertEquals(3, rs.getInt("shortHoursBefore"));
        assertTrue(engine.snapshot().getJSONObject("reminders").getJSONObject("available").has("EMAIL"));
        JSONObject rem = engine.find("appointments", A2).getJSONArray("reminders").getJSONObject(0);
        assertEquals("FAILED", rem.getString("status")); assertEquals("EMAIL", rem.getString("channel")); assertEquals("IT errore", rem.getString("detail"));
        engine.login(engine.find("operators", limitedId));
        engine.enqueue("reminders.settings", j("enabled", false, "mode", "HOURS_BEFORE", "hoursBefore", 24, "dayBeforeTime", "18:00", "shortEnabled", false, "shortHoursBefore", 2, "channels", j("EMAIL", true, "PUSH", true, "WHATSAPP", false)));
        assertEquals(1, engine.flushBlocking().failed);
        assertTrue(engine.takeOperationErrors().get(0).contains("amministratori"));
        engine.login(engine.find("operators", adminId));
        flushOk(engine.enqueue("customer.reminders", j("customerId", customerId, "optOut", false)),
                engine.enqueue("reminders.settings", j("enabled", false, "mode", "HOURS_BEFORE", "hoursBefore", 24, "dayBeforeTime", "18:00", "shortEnabled", false, "shortHoursBefore", 2, "channels", j("EMAIL", true, "PUSH", true, "WHATSAPP", false))));
        assertNull(engine.syncBlocking());
        assertFalse(engine.find("customers", customerId).getBoolean("remindersOptOut"));
        assertFalse(engine.snapshot().getJSONObject("reminders").getJSONObject("settings").getBoolean("enabled"));

        // ---- letture v2
        JSONObject detail = engine.getBlocking("/api/postazioni/clienti/" + customerId);
        assertEquals(2, detail.getJSONObject("summary").getInt("appointments"));
        assertEquals(1, detail.getJSONArray("payments").length());
        String today = LocalDate.now(engine.zone()).toString();
        JSONObject report = engine.getBlocking("/api/postazioni/report?from=" + today + "&to=" + today);
        boolean cash = false;
        JSONArray pm = report.getJSONArray("paymentsByMethod");
        for (int i = 0; i < pm.length(); i++) if ("CASH".equals(pm.getJSONObject(i).getString("method"))) cash = true;
        assertTrue("incasso di oggi nel report", cash);

        // ---- v3: fidelity (admin)
        String FR = Crypto.uuid(), PR = Crypto.uuid();
        String f1 = engine.enqueue("fidelity.settings", j("awardMode", "BY_SPEND", "spendEuros", "10.00", "pointsAward", 1, "pointsValidityMonths", 12, "allowRewardStacking", false));
        String f2 = engine.enqueue("fidelity.rule.create", j("ruleId", FR, "points", 30, "type", "DISCOUNT_PERCENT", "value", "15"));
        String f3 = engine.enqueue("promotion.create", j("promotionId", PR, "serviceId", S1, "discountPercent", 10, "startsAt", Instant.now().toString(), "endsAt", Instant.now().plusSeconds(86400 * 3).toString()));
        assertNotNull("anteprima regola", LocalApply.find(engine.fidelity().getJSONArray("rules"), FR));
        flushOk(f1, f2, f3);
        JSONObject sent = engine.submitBlocking("promotion.send", j("promotionId", PR));
        assertTrue("invio promozione: " + sent, sent.optBoolean("ok"));
        assertTrue(sent.getJSONObject("result").getInt("recipients") >= 1);
        assertNull(engine.syncBlocking());
        assertEquals(15, LocalApply.find(engine.fidelity().getJSONArray("rules"), FR).getInt("value"));
        assertNotNull(LocalApply.find(engine.fidelity().getJSONArray("promotions"), PR));
        assertTrue(engine.fidelity().getJSONArray("broadcasts").length() > 0);
        flushOk(engine.enqueue("fidelity.rule.delete", j("ruleId", FR)), engine.enqueue("promotion.delete", j("promotionId", PR)));

        // ---- v3: collegamenti magazzino
        flushOk(engine.enqueue("inventory.link.product", j("productId", P, "serviceId", S1, "quantity", 2)),
                engine.enqueue("inventory.link.category", j("inventoryCategoryId", IC, "serviceId", S2)),
                engine.enqueue("inventory.link.category", j("inventoryCategoryId", IC, "serviceCategoryId", C)));
        assertNull(engine.syncBlocking());
        assertEquals(1, engine.inventoryItems("productServices").stream().filter(l -> P.equals(l.optString("productId"))).count());
        assertTrue(engine.inventoryItems("movements").stream().anyMatch(mv -> P.equals(mv.optString("productId"))));

        // ---- v3: proposta di spostamento al cliente (A1 completato → nuovo appuntamento con email)
        String A3 = Crypto.uuid();
        flushOk(engine.enqueue("appointment.create", j("appointmentId", A3, "staffId", T, "serviceId", S1, "startsAt", rome(day.plusDays(1), "10:00"), "customerId", customerId)));
        JSONObject prop = engine.submitBlocking("appointment.reschedule.propose", j("appointmentId", A3, "startsAt", rome(day.plusDays(1), "12:00")));
        assertTrue("proposta: " + prop, prop.optBoolean("ok"));
        assertNull(engine.syncBlocking());
        boolean pending = false;
        for (JSONObject r : engine.items("rescheduleRequests")) if (A3.equals(r.optString("appointmentId")) && "STAFF".equals(r.optString("proposerType"))) pending = true;
        assertTrue("richiesta STAFF pendente", pending);

        // ---- v3: operatore collegato a un membro dello staff (senza agenda.all)
        String T2 = Crypto.uuid();
        flushOk(engine.enqueue("staff.create", j("staffId", T2, "name", "IT Collega " + tag)), engine.enqueue("staff.service.assign", j("staffId", T2, "serviceId", S1)));
        String linkedId = operator("IT Collegato " + tag, "[\"agenda.view\",\"agenda.edit\"]", false, T2);
        assertNull(engine.syncBlocking());
        engine.login(engine.find("operators", linkedId));
        assertEquals(T2, engine.restrictedStaffId());
        assertFalse(engine.canEditFor(T));
        engine.takeOperationErrors();
        engine.enqueue("appointment.status", j("appointmentId", A3, "status", "CONFIRMED"));
        Outbox.Result scoped = engine.flushBlocking();
        assertEquals(1, scoped.failed);
        assertTrue(engine.takeOperationErrors().get(0).contains("non disponibile"));
        String A4 = Crypto.uuid();
        flushOk(engine.enqueue("appointment.create", j("appointmentId", A4, "staffId", T2, "serviceId", S1, "startsAt", rome(day.plusDays(1), "15:00"), "customerId", customerId)),
                engine.enqueue("appointment.status", j("appointmentId", A4, "status", "CONFIRMED")));
        JSONObject otherAbsence = engine.submitBlocking("staff.absence.add", j("staffId", T, "startsAt", rome(day.plusDays(2), "09:00"), "endsAt", rome(day.plusDays(2), "10:00")));
        assertFalse(otherAbsence.optBoolean("ok"));
        assertTrue(otherAbsence.optString("error").contains("tue assenze"));
        engine.login(engine.find("operators", adminId));
        flushOk(engine.enqueue("appointment.status", j("appointmentId", A3, "status", "CANCELLED")), engine.enqueue("appointment.status", j("appointmentId", A4, "status", "CANCELLED")),
                engine.enqueue("staff.delete", j("staffId", T2)));
        assertNull(engine.syncBlocking());

        // ---- permessi verificati dal server
        engine.login(engine.find("operators", limitedId));
        assertFalse(engine.can("magazzino"));
        engine.enqueue("stock.move", j("productId", P, "reason", "CARICO", "quantity", 1));
        Outbox.Result denied = engine.flushBlocking();
        assertEquals(1, denied.failed);
        assertTrue(engine.takeOperationErrors().get(0).contains("Permesso negato"));

        // ---- pulizia agenda di prova
        engine.login(engine.find("operators", adminId));
        flushOk(engine.enqueue("appointment.status", j("appointmentId", A2, "status", "CANCELLED")),
                engine.enqueue("staff.delete", j("staffId", T)), engine.enqueue("service.delete", j("serviceId", S1)), engine.enqueue("service.delete", j("serviceId", S2)));

        // ---- revoca → cancellazione dati locali
        String device = engine.deviceId();
        try (PreparedStatement s = pg.prepareStatement("update station_devices set revoked_at=now() where id=?::uuid")) { s.setString(1, device); assertEquals(1, s.executeUpdate()); }
        Exception err = engine.syncBlocking();
        assertTrue("revocata: " + err, err instanceof Api.HttpError && ((Api.HttpError) err).revoked());
        assertFalse(engine.activated());
        assertNull(engine.snapshot());
        assertNull(engine.operator());
        assertTrue(sealer.destroyed);
    }

    /** fiscal.closing: permesso "chiusure", upsert per closingId (incerta → verificata), visibile in sync. */
    @Test public void fiscalClosingFlow() throws Exception {
        activateAndLogin(adminId);
        String closing = Crypto.uuid(), day = LocalDate.now(engine.zone()).toString();
        engine.login(engine.find("operators", limitedId));
        engine.enqueue("fiscal.closing", j("closingId", closing, "kind", "Z", "outcome", "DONE", "closingDate", day, "total", "10.00", "receiptsCount", 1));
        assertEquals(1, engine.flushBlocking().failed);
        assertTrue(engine.takeOperationErrors().get(0).contains("Permesso negato"));
        engine.login(engine.find("operators", adminId));
        flushOk(engine.enqueue("fiscal.closing", j("closingId", closing, "kind", "Z", "outcome", "UNCERTAIN", "model", "AXON_DADO", "closingDate", day, "total", "123.40", "receiptsCount", 5, "detail", "timeout")));
        flushOk(engine.enqueue("fiscal.closing", j("closingId", closing, "kind", "Z", "outcome", "DONE", "model", "AXON_DADO", "closingDate", day, "total", "123.40", "receiptsCount", 5, "zNumber", 42, "detail", "verificata")));
        try (PreparedStatement s = pg.prepareStatement("select count(*), max(outcome), max(z_number), max(total::text), max(receipts_count) from fiscal_closings where id=?::uuid")) {
            s.setString(1, closing);
            try (ResultSet r = s.executeQuery()) { r.next(); assertEquals(1, r.getInt(1)); assertEquals("DONE", r.getString(2)); assertEquals(42, r.getInt(3)); assertEquals("123.40", r.getString(4)); assertEquals(5, r.getInt(5)); }
        }
        assertNull(engine.syncBlocking());
        JSONArray cl = engine.fiscalConfig().getJSONArray("closings");
        boolean found = false;
        for (int i = 0; i < cl.length(); i++) if (closing.equals(cl.getJSONObject(i).optString("id"))) { found = true; assertEquals(42, cl.getJSONObject(i).getInt("zNumber")); assertEquals(day, cl.getJSONObject(i).getString("closingDate")); }
        assertTrue("chiusura in sync", found);
        assertNotNull("Z di oggi vista da altre postazioni", ClosingScreen.serverZ(engine, day));
        try (PreparedStatement s = pg.prepareStatement("delete from fiscal_closings where id=?::uuid")) { s.setString(1, closing); s.executeUpdate(); }
    }

    int countHours(String staffId) {
        int n = 0;
        for (JSONObject w : engine.items("workingHours")) if (staffId.equals(w.optString("staffId"))) n++;
        return n;
    }

    /** v5: registratore, moduli, profilo e caricamento immagini (bucket S3 locale finto se configurato sul server). */
    @Test public void configurationFlowV5() throws Exception {
        java.util.Map<String, Object> saved = new java.util.HashMap<>();
        try (ResultSet r = pg.createStatement().executeQuery("select name,address,city,postal_code,phone,email,description,website,instagram,logo_key,cover_key,gallery_keys,enabled_modules,business_type from businesses where slug='demo'")) {
            r.next(); for (int i = 1; i <= r.getMetaData().getColumnCount(); i++) saved.put(r.getMetaData().getColumnName(i), r.getObject(i));
        }
        String fiscalBefore = null;
        try (ResultSet r = pg.createStatement().executeQuery("select row_to_json(f)::text from station_fiscal_settings f where business_id='" + businessId + "'")) { if (r.next()) fiscalBefore = r.getString(1); }
        try {
            activateAndLogin(adminId);
            JSONObject snap = engine.snapshot();
            assertEquals(8, snap.getInt("apiVersion"));
            assertNotNull(snap.getJSONObject("profile"));
            assertNotNull(snap.getJSONObject("modules").getJSONArray("enabled"));

            // registratore: subito usato dal motore, poi confermato dal server
            String f = engine.enqueue("fiscal.settings", j("model", "AXON_DADO", "host", "192.168.1.88", "port", 9100, "vatCode", "2", "verified", false));
            assertEquals("AXON_DADO", engine.fiscalModel());
            flushOk(f);
            assertNull(engine.syncBlocking());
            assertEquals("192.168.1.88", engine.fiscalConfig().getString("host"));
            assertEquals(9100, engine.fiscalConfig().getInt("port"));
            assertEquals(2, engine.department());

            // moduli
            String mo = engine.enqueue("business.modules", j("modules", new JSONArray().put("STAFF").put("STATISTICS"), "businessType", "CONSULTING"));
            flushOk(mo);
            assertNull(engine.syncBlocking());
            assertFalse(engine.inventory().getBoolean("enabled"));
            assertEquals("CONSULTING", engine.modules().getString("businessType"));

            // immagine: caricamento autenticato (solo admin)
            byte[] jpeg = new byte[30_000]; jpeg[0] = (byte) 0xFF; jpeg[1] = (byte) 0xD8; jpeg[2] = (byte) 0xFF;
            String key = null;
            boolean uploads = engine.profile().optBoolean("mediaUploads");
            if (uploads) {
                final long[] progress = {0};
                java.util.HashMap<String, String> h = new java.util.HashMap<>();
                h.put("X-Operator-Id", adminId);
                JSONObject up = Api.upload(url, "/api/postazioni/media", deviceBearer(), h, "foto.jpg", "image/jpeg", jpeg, (sent, total) -> progress[0] = sent);
                key = up.getString("key");
                assertTrue(key, key.startsWith("businesses/" + businessId + "/"));
                assertTrue(progress[0] >= jpeg.length);
                JSONObject signed = engine.getBlocking("/api/postazioni/media?key=" + Engine.q(key));
                byte[] back = Api.download(signed.getString("url"), 1_000_000);
                assertEquals(jpeg.length, back.length);
                // operatore non admin: rifiutato
                h.put("X-Operator-Id", limitedId);
                try { Api.upload(url, "/api/postazioni/media", deviceBearer(), h, "foto.jpg", "image/jpeg", jpeg, null); fail("non admin"); } catch (Api.HttpError e) { assertEquals(403, e.status); }
                // formato non ammesso
                h.put("X-Operator-Id", adminId);
                try { Api.upload(url, "/api/postazioni/media", deviceBearer(), h, "a.gif", "image/gif", jpeg, null); fail("gif"); } catch (Api.HttpError e) { assertEquals(400, e.status); }
                // oltre 5 MB
                try { Api.upload(url, "/api/postazioni/media", deviceBearer(), h, "big.jpg", "image/jpeg", new byte[5 * 1024 * 1024 + 10], null); fail("5MB"); } catch (Api.HttpError e) { assertTrue(e.status == 400 || e.status == 413); }
                // chiave di un'altra attività: non firmata
                try { engine.getBlocking("/api/postazioni/media?key=" + Engine.q("businesses/00000000-0000-4000-8000-000000000000/x.jpg")); fail(); } catch (Api.HttpError e) { assertEquals(404, e.status); }
            }

            // profilo con galleria
            JSONArray gal = new JSONArray(); if (key != null) gal.put(key);
            String pr = engine.enqueue("business.profile", ProfileScreen.data(engine.profile(), j("name", "Demo IT " + tag, "city", "Milano", "email", "it@example.test"), key, "", toList(gal)));
            flushOk(pr);
            assertNull(engine.syncBlocking());
            assertEquals("Demo IT " + tag, engine.profile().getString("name"));
            assertEquals("Milano", engine.profile().getString("city"));
            assertEquals(gal.length(), engine.profile().getJSONArray("galleryKeys").length());
            // chiave estranea rifiutata
            String bad = engine.enqueue("business.profile", ProfileScreen.data(engine.profile(), null, "businesses/00000000-0000-4000-8000-000000000000/x.jpg", "", new java.util.ArrayList<>()));
            engine.flushBlocking();
            assertFalse(engine.opResult(bad).optBoolean("ok"));

            // operatore non admin: rifiutato
            engine.login(engine.find("operators", limitedId));
            String denied = engine.enqueue("business.modules", j("modules", new JSONArray()));
            engine.flushBlocking();
            assertEquals("Operazione riservata agli operatori amministratori.", engine.opResult(denied).optString("error"));
            System.out.println("IT v5: upload immagini " + (uploads ? "verificato (bucket locale)" : "NON verificato (bucket non configurato)"));
        } finally {
            try (PreparedStatement s = pg.prepareStatement("update businesses set name=?,address=?,city=?,postal_code=?,phone=?,email=?,description=?,website=?,instagram=?,logo_key=?,cover_key=?,gallery_keys=?,enabled_modules=?,business_type=? where slug='demo'")) {
                String[] cols = {"name", "address", "city", "postal_code", "phone", "email", "description", "website", "instagram", "logo_key", "cover_key", "gallery_keys", "enabled_modules", "business_type"};
                for (int i = 0; i < cols.length; i++) s.setObject(i + 1, saved.get(cols[i]));
                s.executeUpdate();
            }
            if (fiscalBefore == null) pg.createStatement().execute("delete from station_fiscal_settings where business_id='" + businessId + "'");
            else try (PreparedStatement s = pg.prepareStatement("update station_fiscal_settings f set model=j.model, host=j.host, port=j.port, vat_code=j.vat_code, verified=j.verified from json_populate_record(null::station_fiscal_settings, ?::json) j where f.business_id=j.business_id")) { s.setString(1, fiscalBefore); s.executeUpdate(); }
        }
    }

    /** v6: appuntamento con più servizi in una transazione, avviso cliente, scheda tecnica, pacchetto e gift card. */
    @Test public void walletAndMultiServiceFlowV6() throws Exception {
        activateAndLogin(adminId);
        JSONObject snap = engine.snapshot();
        assertNotNull(snap.getJSONObject("wallet"));
        assertTrue(snap.getJSONArray("techTypes").length() > 0);
        // operatore con almeno due servizi abilitati
        JSONArray ss = snap.getJSONArray("staffServices");
        String staffId = null, main = null, extra = null;
        for (int i = 0; i < ss.length() && extra == null; i++) {
            JSONObject a = ss.getJSONObject(i);
            for (int k = 0; k < ss.length(); k++) {
                JSONObject b = ss.getJSONObject(k);
                if (k != i && a.getString("staffId").equals(b.getString("staffId"))) { staffId = a.getString("staffId"); main = a.getString("serviceId"); extra = b.getString("serviceId"); break; }
            }
        }
        Assume.assumeTrue("serve un operatore con due servizi", extra != null);
        JSONObject sMain = engine.find("services", main), sExtra = engine.find("services", extra);
        String appointmentId = Crypto.uuid();
        int hv = Math.abs(tag.hashCode());
        // entro la finestra della sync (+31 giorni), orario insolito per non urtare altri appuntamenti
        String start = java.time.LocalDate.now(engine.zone()).plusDays(18 + hv % 10).atTime(5, 0).plusMinutes(15L * (hv % 12)).atZone(engine.zone()).toInstant().toString();
        String c = engine.enqueue("appointment.create", j("appointmentId", appointmentId, "staffId", staffId, "serviceId", main, "startsAt", start,
                "customer", j("name", "IT Cliente " + tag, "phone", "33300" + tag.substring(0, 4)),
                "extras", new JSONArray().put(j("extraId", Crypto.uuid(), "serviceId", extra, "durationMinutes", sExtra.getInt("durationMinutes"), "price", sExtra.getString("price")))));
        JSONObject local = engine.find("appointments", appointmentId);
        assertEquals(sMain.getInt("durationMinutes") + sExtra.getInt("durationMinutes"), local.getInt("durationMinutes"));
        flushOk(c);
        String customerId = engine.opResult(c).getJSONObject("result").getString("customerId");
        try {
            assertNull(engine.syncBlocking());
            JSONObject a = engine.find("appointments", appointmentId);
            assertEquals(sMain.getInt("durationMinutes") + sExtra.getInt("durationMinutes"), a.getInt("durationMinutes"));
            assertEquals(1, a.getJSONArray("extras").length());
            // disponibilità sulla durata totale
            JSONObject av = engine.getBlocking("/api/postazioni/disponibilita?serviceId=" + main + "&date=" + start.substring(0, 10) + "&staffId=" + staffId + "&durationMinutes=" + a.getInt("durationMinutes"));
            assertEquals(a.getInt("durationMinutes"), av.getInt("durationMinutes"));

            // avviso e scheda tecnica
            flushOk(engine.enqueue("customer.update", j("customerId", customerId, "alert", "IT avviso allergia")));
            JSONObject t = engine.submitBlocking("customer.tech.save", j("entryId", Crypto.uuid(), "customerId", customerId, "type", "Colore", "date", "2026-12-01", "text", "IT 7.1"));
            assertTrue(t.toString(), t.optBoolean("ok"));
            JSONObject h = engine.getBlocking("/api/postazioni/clienti/" + customerId);
            assertEquals("IT avviso allergia", h.getJSONObject("customer").getString("alert"));
            assertEquals("IT 7.1", h.getJSONArray("techEntries").getJSONObject(0).getString("text"));

            // pacchetto: modello, vendita, seduta
            String templateId = Crypto.uuid();
            assertTrue(engine.submitBlocking("package.template.save", j("templateId", templateId, "name", "IT pacchetto " + tag, "serviceId", main, "sessions", 3, "price", "50.00", "validityDays", 90)).optBoolean("ok"));
            assertTrue(engine.submitBlocking("package.sell", j("customerId", customerId, "templateId", templateId, "method", "CASH")).optBoolean("ok"));
            JSONObject used = engine.submitBlocking("package.consume", j("appointmentId", appointmentId));
            assertTrue(used.toString(), used.optBoolean("ok"));
            assertEquals(1, used.getJSONObject("result").getInt("sessionsUsed"));
            // conto con acconto: gift card rifiutata
            JSONObject gift = engine.submitBlocking("giftcard.sell", j("kind", "GIFT", "amount", "100.00", "method", "CARD", "beneficiary", "IT " + tag));
            assertTrue(gift.optBoolean("ok"));
            JSONObject refused = engine.submitBlocking("giftcard.pay", j("appointmentId", appointmentId, "code", gift.getJSONObject("result").getString("code"), "amount", sExtra.getString("price")));
            assertFalse(refused.optBoolean("ok"));
            assertNull(engine.syncBlocking());
            assertEquals("IT avviso allergia", engine.find("customers", customerId).getString("alert"));
            assertTrue(WalletScreens.summary(engine, customerId).startsWith("2 sedute residue"));
        } finally {
            pg.createStatement().execute("delete from gift_cards where beneficiary='IT " + tag + "'");
            pg.createStatement().execute("delete from customer_packages where customer_relation_id='" + customerId + "'");
            pg.createStatement().execute("delete from package_templates where name='IT pacchetto " + tag + "'");
            pg.createStatement().execute("delete from appointments where customer_relation_id='" + customerId + "'");
            pg.createStatement().execute("delete from customer_relations where id='" + customerId + "'");
        }
    }

    /** v7: vocabolario, modelli di consenso, firma in coda offline → server (S3 locale finto), consenso legato all'appuntamento. */
    @Test public void consentFlowV7() throws Exception {
        activateAndLogin(adminId);
        JSONObject snap = engine.snapshot();
        assertEquals(8, snap.getInt("apiVersion"));
        assertFalse(snap.getJSONObject("labels").getString("customers").isEmpty());
        JSONObject tpl = Consents.template(engine, "TATTOO");
        assertNotNull("modello tatuaggio", tpl);
        JSONArray ss = snap.getJSONArray("staffServices");
        Assume.assumeTrue("serve almeno un servizio assegnato", ss.length() > 0);
        String staffId = ss.getJSONObject(0).getString("staffId"), serviceId = ss.getJSONObject(0).getString("serviceId");
        boolean before = engine.find("services", serviceId).optBoolean("requiresConsent");
        String appointmentId = Crypto.uuid(), customerId = null;
        try {
            assertTrue(engine.submitBlocking("service.consent", j("serviceId", serviceId, "kind", "TATTOO")).optBoolean("ok"));
            int hv = Math.abs(tag.hashCode());
            String start = java.time.LocalDate.now(engine.zone()).plusDays(5 + hv % 10).atTime(4, 0).plusMinutes(15L * (hv % 12)).atZone(engine.zone()).toInstant().toString();
            String c = engine.enqueue("appointment.create", j("appointmentId", appointmentId, "staffId", staffId, "serviceId", serviceId, "startsAt", start, "customer", j("name", "IT Consenso " + tag, "phone", "33311" + tag.substring(0, 4))));
            flushOk(c);
            customerId = engine.opResult(c).getJSONObject("result").getString("customerId");
            assertNull(engine.syncBlocking());
            JSONObject a = engine.find("appointments", appointmentId);
            assertTrue("servizio con consenso", Consents.missing(engine, a));
            android.graphics.Bitmap bmp = android.graphics.Bitmap.createBitmap(300, 120, android.graphics.Bitmap.Config.ARGB_8888);
            bmp.eraseColor(0xFFFFFFFF);
            java.io.ByteArrayOutputStream png = new java.io.ByteArrayOutputStream();
            bmp.compress(android.graphics.Bitmap.CompressFormat.PNG, 100, png);
            String recordId = Crypto.uuid();
            String sig = engine.enqueue("consent.sign", j("recordId", recordId, "customerId", customerId, "appointmentId", appointmentId, "templateId", tpl.getString("id"), "templateVersion", tpl.getInt("version"),
                    "answers", new JSONArray().put(j("question", "Allergie?", "answer", false)), "signerName", "IT Consenso " + tag, "minor", false,
                    "signedAt", java.time.Instant.now().toString(), "signaturePng", android.util.Base64.encodeToString(png.toByteArray(), android.util.Base64.NO_WRAP)));
            assertTrue("anteprima locale", engine.find("appointments", appointmentId).optBoolean("consentSigned"));
            flushOk(sig);
            assertNull(engine.syncBlocking());
            assertTrue("firmato sul server", engine.find("appointments", appointmentId).optBoolean("consentSigned"));
            JSONObject h = engine.getBlocking("/api/postazioni/clienti/" + customerId);
            assertEquals(1, h.getJSONArray("consents").length());
            JSONObject doc = engine.getBlocking("/api/postazioni/consensi/" + recordId);
            assertTrue(doc.getString("html").contains(tpl.getString("title")));
            assertFalse("chiave non esposta", doc.getJSONObject("consent").has("signatureKey"));
            // operatore senza clienti.edit: firma rifiutata
            engine.login(engine.find("operators", limitedId));
            JSONObject refused = engine.submitBlocking("consent.sign", j("recordId", Crypto.uuid(), "customerId", customerId, "templateId", tpl.getString("id"), "templateVersion", tpl.getInt("version"), "signerName", "X Y", "signaturePng", android.util.Base64.encodeToString(png.toByteArray(), android.util.Base64.NO_WRAP)));
            assertFalse(refused.optBoolean("ok"));
            // immutabile
            try { pg.createStatement().execute("update consent_records set signer_name='x' where id='" + recordId + "'"); fail("modificabile"); } catch (java.sql.SQLException expected) {}
        } finally {
            pg.createStatement().execute("update services set requires_consent=" + before + ", consent_kind=" + (before ? "consent_kind" : "null") + " where id='" + serviceId + "'");
            pg.createStatement().execute("delete from appointments where id='" + appointmentId + "'");
            // i consensi sono immutabili: il cliente di prova resta collegato alla registrazione firmata
        }
    }

    /** v8: toelettatura (animale obbligatorio, prezzo per taglia, scheda per animale, foto privata) e pensione con capienza. */
    @Test public void petFlowV8() throws Exception {
        String prevCategory;
        try (ResultSet r = pg.createStatement().executeQuery("select coalesce(business_category,'') from businesses where id='" + businessId + "'")) { r.next(); prevCategory = r.getString(1); }
        pg.createStatement().execute("update businesses set business_category='GROOMING' where id='" + businessId + "'");
        String appointmentId = Crypto.uuid(), denied = Crypto.uuid(), customerId = Crypto.uuid(), petId = Crypto.uuid(), serviceId = null;
        try {
            activateAndLogin(adminId);
            JSONObject snap = engine.snapshot();
            assertEquals(8, snap.getInt("apiVersion"));
            assertTrue(snap.getJSONObject("petMode").getBoolean("requirePet"));
            JSONArray ss = snap.getJSONArray("staffServices");
            Assume.assumeTrue("serve almeno un servizio assegnato", ss.length() > 0);
            String staffId = ss.getJSONObject(0).getString("staffId");
            serviceId = ss.getJSONObject(0).getString("serviceId");
            String sizes = engine.enqueue("service.sizes", j("serviceId", serviceId, "sizes", new JSONArray().put(j("size", "TOY", "durationMinutes", 45, "price", "30.00")).put(j("size", "GIANT", "durationMinutes", 120, "price", "80.00"))));
            String pet = engine.enqueue("pet.save", j("petId", petId, "newCustomer", j("id", customerId, "name", "IT Animali " + tag, "phone", "33322" + tag.substring(0, 4)), "name", "Fido IT", "species", "DOG", "size", "GIANT", "recallWeeks", 6, "alert", "morde"));
            int hv = Math.abs(tag.hashCode());
            String start = LocalDate.now(engine.zone()).plusDays(6 + hv % 10).atTime(5, 0).plusMinutes(15L * (hv % 8)).atZone(engine.zone()).toInstant().toString();
            String noPet = engine.enqueue("appointment.create", j("appointmentId", denied, "staffId", staffId, "serviceId", serviceId, "startsAt", start, "customerId", customerId));
            String withPet = engine.enqueue("appointment.create", j("appointmentId", appointmentId, "staffId", staffId, "serviceId", serviceId, "startsAt", start, "customerId", customerId, "petId", petId));
            assertEquals("anteprima locale per taglia", "80.00", engine.find("appointments", appointmentId).getString("price"));
            engine.flushBlocking();
            assertTrue(engine.opResult(sizes).optBoolean("ok"));
            assertTrue(engine.opResult(pet).optBoolean("ok"));
            assertFalse("senza animale rifiutato", engine.opResult(noPet).optBoolean("ok"));
            assertTrue(engine.opResult(withPet).toString(), engine.opResult(withPet).optBoolean("ok"));
            assertNull(engine.syncBlocking());
            JSONObject a = engine.find("appointments", appointmentId);
            assertEquals(petId, a.getString("petId"));
            assertEquals("80.00", a.getString("price"));
            assertEquals(120, a.getInt("durationMinutes"));
            assertEquals("morde", engine.find("pets", petId).getString("alert"));
            // scheda per animale
            String tech = engine.enqueue("customer.tech.save", j("entryId", Crypto.uuid(), "customerId", customerId, "petId", petId, "type", "Note tosatura", "date", LocalDate.now().toString(), "text", "Lama 7 mm"));
            flushOk(tech);
            JSONObject h = engine.getBlocking("/api/postazioni/clienti/" + customerId);
            assertEquals(petId, h.getJSONArray("techEntries").getJSONObject(0).getString("petId"));
            // foto privata dell'animale
            android.graphics.Bitmap bmp = android.graphics.Bitmap.createBitmap(64, 64, android.graphics.Bitmap.Config.ARGB_8888);
            java.io.ByteArrayOutputStream jpg = new java.io.ByteArrayOutputStream();
            bmp.compress(android.graphics.Bitmap.CompressFormat.JPEG, 90, jpg);
            final String[] key = {null}; final Exception[] err = {null};
            java.util.concurrent.CountDownLatch latch = new java.util.concurrent.CountDownLatch(1);
            engine.uploadImage(jpg.toByteArray(), "pet.jpg", petId, null, (k, e) -> { key[0] = k; err[0] = e; latch.countDown(); });
            for (int i = 0; i < 200 && latch.getCount() > 0; i++) { org.robolectric.shadows.ShadowLooper.idleMainLooper(); Thread.sleep(50); }
            if (err[0] != null) throw err[0];
            assertTrue(key[0], key[0].startsWith("private/" + businessId + "/pets/" + petId + "/"));
            assertTrue(engine.getBlocking("/api/postazioni/media?key=" + Engine.q(key[0])).getString("url").startsWith("http"));
            // pensione: 1 posto, il secondo soggiorno sovrapposto è rifiutato
            pg.createStatement().execute("update businesses set business_category='PET_BOARDING' where id='" + businessId + "'");
            assertTrue(engine.submitBlocking("boarding.settings", j("places", 1, "dailyPrice", 20)).optBoolean("ok"));
            String in = LocalDate.now(engine.zone()).plusDays(200 + hv % 50).toString(), out = LocalDate.parse(in).plusDays(3).toString();
            JSONObject s1 = engine.submitBlocking("boarding.stay.create", j("stayId", Crypto.uuid(), "customerId", customerId, "petId", petId, "checkIn", in, "checkOut", out));
            assertTrue(s1.toString(), s1.optBoolean("ok"));
            JSONObject s2 = engine.submitBlocking("boarding.stay.create", j("stayId", Crypto.uuid(), "customerId", customerId, "petId", petId, "checkIn", LocalDate.parse(in).plusDays(1).toString(), "checkOut", out));
            assertFalse(s2.optBoolean("ok"));
            assertTrue(s2.optString("error").contains("Posti esauriti"));
            assertNull(engine.syncBlocking());
            assertEquals("BOARDING", engine.snapshot().getJSONObject("petMode").getString("kind"));
        } finally {
            pg.createStatement().execute("update businesses set business_category=" + (prevCategory.isEmpty() ? "null" : "'" + prevCategory + "'") + " where id='" + businessId + "'");
            pg.createStatement().execute("delete from appointments where id in ('" + appointmentId + "','" + denied + "')");
            if (serviceId != null) pg.createStatement().execute("delete from service_size_prices where service_id='" + serviceId + "'");
            pg.createStatement().execute("delete from boarding_stays where customer_relation_id='" + customerId + "'");
            pg.createStatement().execute("delete from pets where id='" + petId + "'");
        }
    }

    static java.util.List<String> toList(JSONArray a) { java.util.List<String> l = new java.util.ArrayList<>(); for (int i = 0; i < a.length(); i++) l.add(a.optString(i)); return l; }

    String deviceBearer() throws Exception { return engine.deviceId() + "." + SecureStore.open(engine.db.get("credential")); }
}
