package it.alphaprenota.postazione;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Before;
import org.junit.Test;

import java.util.ArrayList;
import java.util.List;

import static org.junit.Assert.*;

public class LocalApplyTest {
    JSONObject snap;

    @Before public void setUp() throws Exception {
        snap = new JSONObject()
                .put("services", new JSONArray()
                        .put(new JSONObject().put("id", "s1").put("name", "Piega").put("durationMinutes", 30).put("price", "20.00").put("active", true))
                        .put(new JSONObject().put("id", "s2").put("name", "Maschera").put("durationMinutes", 15).put("price", "10.00").put("active", true)))
                .put("customers", new JSONArray().put(new JSONObject().put("id", "c1").put("name", "Anna").put("phone", "333").put("points", 10)))
                .put("appointments", new JSONArray().put(new JSONObject().put("id", "a1").put("staffId", "t1").put("serviceId", "s1").put("serviceName", "Piega")
                        .put("customerId", "c1").put("customerName", "Anna").put("startsAt", "2026-12-20T09:00:00Z").put("endsAt", "2026-12-20T09:30:00Z")
                        .put("status", "CONFIRMED").put("price", "20.00").put("total", "20.00").put("amountPaid", "0.00").put("paymentStatus", "UNPAID")
                        .put("version", 3).put("durationMinutes", 30).put("extras", new JSONArray()).put("products", new JSONArray())))
                .put("inventory", new JSONObject().put("enabled", true).put("categories", new JSONArray())
                        .put("products", new JSONArray().put(new JSONObject().put("id", "p1").put("name", "Shampoo").put("salePrice", "12.50").put("stock", 5).put("minimumStock", 1))))
                .put("rescheduleRequests", new JSONArray().put(new JSONObject().put("id", "r1").put("appointmentId", "a1").put("proposedStaffId", "t2")
                        .put("proposedStartsAt", "2026-12-21T10:00:00Z").put("proposedEndsAt", "2026-12-21T10:30:00Z").put("proposerType", "CUSTOMER")))
                .put("fidelity", new JSONObject().put("rules", new JSONArray().put(new JSONObject().put("id", "rule").put("points", 4).put("type", "DISCOUNT_EUR").put("value", 500))));
    }

    JSONObject a1() { return LocalApply.find(snap.optJSONArray("appointments"), "a1"); }
    JSONObject d(Object... kv) throws Exception { JSONObject o = new JSONObject(); for (int i = 0; i < kv.length; i += 2) o.put((String) kv[i], kv[i + 1]); return o; }

    @Test public void totalsFollowExtrasAndProducts() throws Exception {
        LocalApply.apply(snap, "appointment.extra.add", d("appointmentId", "a1", "extraId", "x1", "serviceId", "s2", "durationMinutes", 15, "price", "10"), null);
        assertEquals("30.00", a1().getString("total"));
        assertEquals("2026-12-20T09:45:00Z", a1().getString("endsAt"));
        LocalApply.apply(snap, "appointment.product.add", d("appointmentId", "a1", "lineId", "l1", "productId", "p1", "quantity", 2), null);
        assertEquals("55.00", a1().getString("total"));
        assertEquals(3, LocalApply.findProduct(snap, "p1").getInt("stock"));
        LocalApply.apply(snap, "appointment.product.add", d("appointmentId", "a1", "lineId", "l2", "description", "Fiala", "quantity", 1, "unitPrice", "3.5"), null);
        assertEquals("58.50", a1().getString("total"));
        LocalApply.apply(snap, "appointment.price", d("appointmentId", "a1", "price", "15"), null);
        assertEquals("53.50", a1().getString("total"));
        LocalApply.apply(snap, "appointment.product.remove", d("lineId", "l1"), null);
        assertEquals(5, LocalApply.findProduct(snap, "p1").getInt("stock"));
        LocalApply.apply(snap, "appointment.extra.remove", d("extraId", "x1"), null);
        assertEquals("18.50", a1().getString("total"));
        assertEquals("2026-12-20T09:30:00Z", a1().getString("endsAt"));
        // la version del server non viene toccata: serve come expectedVersion solo senza modifiche in coda
        assertEquals(3, a1().getInt("version"));
        assertTrue(a1().getBoolean("local"));
    }

    @Test public void idempotentReplay() throws Exception {
        JSONObject x = d("appointmentId", "a1", "extraId", "x1", "serviceId", "s2", "durationMinutes", 0, "price", "10");
        LocalApply.apply(snap, "appointment.extra.add", x, null);
        LocalApply.apply(snap, "appointment.extra.add", x, null);
        assertEquals(1, a1().getJSONArray("extras").length());
        assertEquals("2026-12-20T09:30:00Z", a1().getString("endsAt")); // 0 minuti = in parallelo
    }

    @Test public void paymentAndStatus() throws Exception {
        LocalApply.apply(snap, "payment.record", d("appointmentId", "a1", "amount", "5.00", "method", "CASH"), null);
        assertEquals("COMPLETED", a1().getString("status"));
        assertEquals("PARTIALLY_PAID", a1().getString("paymentStatus"));
        LocalApply.apply(snap, "payment.record", d("appointmentId", "a1", "amount", "15.00", "method", "CARD"), null);
        assertEquals("PAID", a1().getString("paymentStatus"));
    }

    @Test public void rescheduleKeepsDurationAndClearsRequests() throws Exception {
        LocalApply.apply(snap, "appointment.reschedule", d("appointmentId", "a1", "startsAt", "2026-12-22T14:00:00Z", "staffId", "t3"), null);
        assertEquals("2026-12-22T14:30:00Z", a1().getString("endsAt"));
        assertEquals("t3", a1().getString("staffId"));
        assertEquals(0, snap.getJSONArray("rescheduleRequests").length());
    }

    @Test public void approveRequestMovesAppointment() throws Exception {
        LocalApply.apply(snap, "reschedule.approve", d("requestId", "r1"), null);
        assertEquals("2026-12-21T10:00:00Z", a1().getString("startsAt"));
        assertEquals("t2", a1().getString("staffId"));
        assertEquals(0, snap.getJSONArray("rescheduleRequests").length());
    }

    @Test public void serviceChangeUsesServerResult() throws Exception {
        LocalApply.apply(snap, "appointment.service", d("appointmentId", "a1", "serviceId", "s2"), d("price", "9.00", "durationMinutes", 15, "endsAt", "2026-12-20T09:15:00Z"));
        assertEquals("Maschera", a1().getString("serviceName"));
        assertEquals("9.00", a1().getString("total"));
        assertEquals("2026-12-20T09:15:00Z", a1().getString("endsAt"));
    }

    @Test public void stockMoves() throws Exception {
        LocalApply.apply(snap, "stock.move", d("productId", "p1", "reason", "CARICO", "quantity", 3), null);
        assertEquals(8, LocalApply.findProduct(snap, "p1").getInt("stock"));
        LocalApply.apply(snap, "stock.move", d("productId", "p1", "reason", "RETTIFICA", "quantity", 2), null);
        assertEquals(2, LocalApply.findProduct(snap, "p1").getInt("stock"));
        LocalApply.apply(snap, "stock.move", d("productId", "p1", "reason", "SCARICO", "quantity", 1), d("stock", 7));
        assertEquals(7, LocalApply.findProduct(snap, "p1").getInt("stock")); // il dato del server vince
    }

    @Test public void customerAndFidelity() throws Exception {
        LocalApply.apply(snap, "customer.update", d("customerId", "c1", "name", "Anna B", "email", "ANNA@X.IT", "phone", JSONObject.NULL), null);
        JSONObject c = LocalApply.find(snap.getJSONArray("customers"), "c1");
        assertEquals("anna@x.it", c.getString("email"));
        assertEquals("", c.getString("phone"));
        assertEquals("Anna B", a1().getString("customerName"));
        LocalApply.apply(snap, "fidelity.redeem", d("customerId", "c1", "ruleId", "rule"), null);
        assertEquals(6, c.getInt("points"));
    }

    @Test public void adminCatalogAndHours() throws Exception {
        LocalApply.apply(snap, "category.create", d("categoryId", "k1", "name", "Capelli"), null);
        LocalApply.apply(snap, "service.create", d("serviceId", "s9", "categoryId", "k1", "name", "Taglio", "durationMinutes", 45, "price", 30), null);
        JSONObject s9 = LocalApply.find(snap.getJSONArray("services"), "s9");
        assertEquals("Capelli", s9.getString("category"));
        assertEquals("ALL", s9.getString("additionalServiceMode"));
        LocalApply.apply(snap, "staff.service.assign", d("staffId", "t1", "serviceId", "s9"), null);
        LocalApply.apply(snap, "staff.service.assign", d("staffId", "t1", "serviceId", "s9"), null);
        assertEquals(1, snap.getJSONArray("staffServices").length());
        LocalApply.apply(snap, "hours.set", d("staffId", "t1", "weekday", 1, "shifts", new JSONArray().put(d("start", "09:00", "end", "13:00")).put(d("start", "14:00", "end", "19:00"))), null);
        assertEquals(2, snap.getJSONArray("workingHours").length());
        LocalApply.apply(snap, "hours.set", d("staffId", "t1", "weekday", 1, "shifts", new JSONArray()), null);
        assertEquals(0, snap.getJSONArray("workingHours").length());
        LocalApply.apply(snap, "service.delete", d("serviceId", "s9"), null);
        assertFalse(s9.getBoolean("active"));
        assertEquals(0, snap.getJSONArray("staffServices").length());
    }

    @Test public void homeFigures() throws Exception {
        List<JSONObject> l = new ArrayList<>();
        l.add(d("status", "ARRIVED", "total", "30.00", "amountPaid", "10.00", "paymentStatus", "PARTIALLY_PAID"));
        l.add(d("status", "COMPLETED", "total", "20.00", "amountPaid", "20.00", "paymentStatus", "PAID"));
        l.add(d("status", "CANCELLED", "total", "50.00", "amountPaid", "0.00", "paymentStatus", "UNPAID"));
        HomeScreen.Today t = HomeScreen.today(l);
        assertEquals(2, t.appointments);
        assertEquals(1, t.arrived);
        assertEquals("20.00", Money.str(t.toCollect));
        assertEquals("30.00", Money.str(t.collected));
    }

    @Test public void timeParsing() {
        assertEquals("09:00", StaffScreen.normTime("9"));
        assertEquals("09:30", StaffScreen.normTime("9.30"));
        assertEquals("14:15", StaffScreen.normTime("1415"));
        assertNull(StaffScreen.normTime("25"));
        assertNull(StaffScreen.normTime("ab"));
    }

    @Test public void closingByMethod() {
        List<String[]> rows = new ArrayList<>();
        rows.add(new String[]{"10.00", "CASH"}); rows.add(new String[]{"5.50", "CASH"}); rows.add(new String[]{"20", "CARD"}); rows.add(new String[]{"1", "WEIRD"});
        java.util.Map<String, java.math.BigDecimal> m = ClosingScreen.byMethod(rows);
        assertEquals("15.50", Money.str(m.get("CASH")));
        assertEquals("20.00", Money.str(m.get("CARD")));
        assertEquals("1.00", Money.str(m.get("OTHER")));
    }

    @Test public void fidelityConfigurationPreview() throws Exception {
        LocalApply.apply(snap, "fidelity.settings", d("awardMode", "PER_SERVICE", "spendEuros", "12.50", "pointsAward", 2, "pointsValidityMonths", 6, "allowRewardStacking", true), null);
        JSONObject st = snap.getJSONObject("fidelity").getJSONObject("settings");
        assertEquals(1250, st.getInt("spendCents"));
        assertTrue(st.getBoolean("allowRewardStacking"));
        LocalApply.apply(snap, "fidelity.rule.create", d("ruleId", "r2", "points", 2, "type", "DISCOUNT_EUR", "value", "7.50"), null);
        LocalApply.apply(snap, "fidelity.rule.create", d("ruleId", "r3", "points", 9, "type", "FREE_SERVICE", "serviceId", "s1"), null);
        LocalApply.apply(snap, "fidelity.rule.create", d("ruleId", "r2", "points", 2, "type", "DISCOUNT_EUR", "value", "7.50"), null); // stesso id: nessun doppione
        JSONArray rules = snap.getJSONObject("fidelity").getJSONArray("rules");
        assertEquals(3, rules.length());
        assertEquals("r2", rules.getJSONObject(0).getString("id")); // ordinati per punti
        assertEquals(750, rules.getJSONObject(0).getInt("value"));
        assertEquals("s1", rules.getJSONObject(2).getString("serviceId"));
        LocalApply.apply(snap, "fidelity.rule.delete", d("ruleId", "r2"), null);
        assertEquals(2, rules.length());
        LocalApply.apply(snap, "promotion.create", d("promotionId", "pr", "serviceId", "s1", "discountPercent", 20, "startsAt", "2026-12-20T00:00:00Z", "endsAt", "2026-12-27T00:00:00Z"), null);
        assertEquals(1, snap.getJSONObject("fidelity").getJSONArray("promotions").length());
        LocalApply.apply(snap, "promotion.delete", d("promotionId", "pr"), null);
        assertEquals(0, snap.getJSONObject("fidelity").getJSONArray("promotions").length());
        LocalApply.apply(snap, "promotion.send", d("promotionId", "pr"), null); // nessuna anteprima
    }

    @Test public void inventoryLinksPreview() throws Exception {
        LocalApply.apply(snap, "inventory.link.product", d("productId", "p1", "serviceId", "s1", "quantity", 2), null);
        LocalApply.apply(snap, "inventory.link.product", d("productId", "p1", "serviceId", "s1", "quantity", 3), null);
        JSONArray ps = snap.getJSONObject("inventory").getJSONArray("productServices");
        assertEquals(1, ps.length());
        assertEquals(3, ps.getJSONObject(0).getInt("quantity"));
        LocalApply.apply(snap, "inventory.link.category", d("inventoryCategoryId", "ic", "serviceId", "s1"), null);
        LocalApply.apply(snap, "inventory.link.category", d("inventoryCategoryId", "ic", "serviceId", "s1"), null);
        LocalApply.apply(snap, "inventory.link.category", d("inventoryCategoryId", "ic", "serviceCategoryId", "k1"), null);
        assertEquals(1, snap.getJSONObject("inventory").getJSONArray("categoryServices").length());
        assertEquals(1, snap.getJSONObject("inventory").getJSONArray("categoryServiceCategories").length());
    }

    @Test public void bookingQrEncodesUrl() throws Exception {
        boolean[][] q = BookingQr.matrix("https://prenota.alphasystemsrl.it/s/salone-demo");
        assertEquals(q.length, q[0].length);
        assertTrue(q.length >= 21 + 8);
        // pattern di posizionamento in alto a sinistra (dopo il margine di 4 moduli): angolo scuro, anello chiaro, centro scuro
        assertTrue(q[4][4]); assertFalse(q[5][5]); assertTrue(q[7][7]);
        assertFalse(q[0][0]);
    }

    @Test public void configurationOperations() throws Exception {
        snap.put("business", new JSONObject().put("name", "Vecchio").put("address", "x"));
        LocalApply.apply(snap, "fiscal.settings", new JSONObject().put("model", "AXON_DCR13").put("host", JSONObject.NULL).put("port", 80).put("vatCode", " 3 ").put("verified", true), null);
        assertEquals("AXON_DCR13", snap.getJSONObject("fiscal").getString("model"));
        assertEquals("3", snap.getJSONObject("fiscal").getString("vatCode"));
        assertTrue(snap.getJSONObject("fiscal").getBoolean("verified"));
        LocalApply.apply(snap, "fiscal.settings", new JSONObject().put("model", JSONObject.NULL).put("port", 80).put("vatCode", "1"), null);
        assertTrue(snap.getJSONObject("fiscal").isNull("model"));

        LocalApply.apply(snap, "business.modules", new JSONObject().put("modules", new JSONArray().put("STAFF")).put("businessType", "GENERAL"), null);
        assertFalse(snap.getJSONObject("inventory").getBoolean("enabled"));
        assertEquals("GENERAL", snap.getJSONObject("modules").getString("businessType"));
        LocalApply.apply(snap, "business.modules", new JSONObject().put("modules", new JSONArray().put("INVENTORY")), null);
        assertTrue(snap.getJSONObject("inventory").getBoolean("enabled"));
        assertEquals("GENERAL", snap.getJSONObject("modules").getString("businessType"));

        LocalApply.apply(snap, "business.profile", new JSONObject().put("name", "Nuovo").put("address", "").put("phone", "0212").put("email", "a@b.it")
                .put("logoKey", "businesses/b/l.jpg").put("coverKey", JSONObject.NULL).put("galleryKeys", new JSONArray().put("businesses/b/1.jpg")), null);
        JSONObject p = snap.getJSONObject("profile");
        assertEquals("Nuovo", p.getString("name"));
        assertTrue(p.isNull("address"));
        assertTrue(p.isNull("coverKey"));
        assertEquals(1, p.getJSONArray("galleryKeys").length());
        assertEquals("Nuovo", snap.getJSONObject("business").getString("name"));
        assertEquals("0212", snap.getJSONObject("business").getString("phone"));
    }

    @Test public void imageSizing() {
        assertArrayEquals(new int[]{1920, 1440}, ImageTools.fit(4000, 3000, 1920));
        assertArrayEquals(new int[]{600, 800}, ImageTools.fit(600, 800, 1920));
        assertArrayEquals(new int[]{600, 800}, ImageTools.fit(1200, 1600, 800));
        assertEquals(2, ImageTools.sampleSize(4000, 3000, 1920));
        assertEquals(1, ImageTools.sampleSize(1000, 800, 1920));
        assertEquals(4, ImageTools.sampleSize(8000, 6000, 1920));
        assertEquals(800, ImageTools.maxSide("logo"));
    }

    @Test public void profileValidation() throws Exception {
        assertNull(ProfileScreen.validate(new JSONObject().put("name", "Salone").put("email", "")));
        assertEquals("name", ProfileScreen.validate(new JSONObject().put("name", "S"))[0]);
        assertEquals("email", ProfileScreen.validate(new JSONObject().put("name", "Salone").put("email", "x@"))[0]);
        assertEquals("description", ProfileScreen.validate(new JSONObject().put("name", "Salone").put("description", new String(new char[801]).replace('\0', 'a')))[0]);
        JSONObject saved = new JSONObject().put("name", "Salone").put("city", "Roma").put("logoKey", "k");
        JSONObject d = ProfileScreen.data(saved, null, "", "c", java.util.Arrays.asList("g1"));
        assertEquals("Roma", d.getString("city"));
        assertTrue(d.isNull("logoKey"));
        assertEquals("c", d.getString("coverKey"));
        assertNull(MainActivity.fiscalDraftError(new JSONObject().put("model", "AXON_DCR13").put("port", "80").put("vatCode", "1")));
        assertNotNull(MainActivity.fiscalDraftError(new JSONObject().put("model", "AXON_DADO").put("host", "").put("port", "80").put("vatCode", "1")));
        assertNotNull(MainActivity.fiscalDraftError(new JSONObject().put("model", "").put("port", "70000").put("vatCode", "1")));
        assertNotNull(MainActivity.fiscalDraftError(new JSONObject().put("model", "").put("port", "80").put("vatCode", "12345")));
    }
}
