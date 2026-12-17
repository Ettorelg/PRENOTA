package it.alphaprenota.postazione;

import android.graphics.Bitmap;
import android.view.View;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.RadioButton;
import android.widget.Spinner;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.android.controller.ActivityController;
import org.robolectric.annotation.Config;
import org.robolectric.annotation.GraphicsMode;

import java.io.File;
import java.io.FileOutputStream;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;

import static org.junit.Assert.*;
import static org.robolectric.Shadows.shadowOf;

/** v8: toelettatura (animale obbligatorio, prezzo per taglia, scheda con animale in evidenza) e pensione, su tablet e telefoni. */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = 34, qualifiers = "w1280dp-h800dp-land")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
public class PetTest {
    Engine engine;
    ActivityController<MainActivity> controller;
    MainActivity m;

    static JSONObject groomingSnapshot(boolean boarding) throws Exception {
        JSONObject s = UiSmokeTest.snapshot();
        LocalDate today = LocalDate.now(ZoneId.of("Europe/Rome"));
        s.put("apiVersion", 8);
        s.put("category", UiSmokeTest.j("key", boarding ? "PET_BOARDING" : "GROOMING", "label", boarding ? "Pensione per animali" : "Toelettatura", "color", "#3d7a6b", "consentKinds", new JSONArray().put("GROOMING")));
        s.put("labels", UiSmokeTest.j("customer", "Proprietario", "customers", "Proprietari", "service", "Trattamento", "services", "Trattamenti", "staffMember", "Toelettatore", "staff", "Toelettatori",
                "appointment", "Appuntamento", "appointments", "Appuntamenti", "techCard", "Scheda animale", "bookCta", "Prenota"));
        s.put("petMode", UiSmokeTest.j("kind", boarding ? "BOARDING" : "GROOMING", "requirePet", !boarding, "defaultRecallWeeks", boarding ? JSONObject.NULL : 6));
        s.getJSONArray("services").getJSONObject(0).put("name", "Tosatura completa");
        s.put("serviceSizes", new JSONArray()
                .put(UiSmokeTest.j("serviceId", "s1", "size", "TOY", "durationMinutes", 45, "price", "30.00"))
                .put(UiSmokeTest.j("serviceId", "s1", "size", "MEDIUM", "durationMinutes", 75, "price", "50.00"))
                .put(UiSmokeTest.j("serviceId", "s1", "size", "GIANT", "durationMinutes", 120, "price", "80.00")));
        s.put("pets", new JSONArray()
                .put(UiSmokeTest.j("id", "p1", "customerId", "c1", "name", "Fido", "species", "DOG", "breed", "Barboncino", "size", "TOY", "alert", "Morde se gli si toccano le zampe", "active", true, "recallWeeks", 6, "lastVisit", today.minusDays(40).toString(), "nextRecall", today.plusDays(2).toString()))
                .put(UiSmokeTest.j("id", "p2", "customerId", "c1", "name", "Bruno", "species", "DOG", "breed", "Terranova", "size", "GIANT", "alert", JSONObject.NULL, "active", true))
                .put(UiSmokeTest.j("id", "p3", "customerId", "c1", "name", "Micia", "species", "CAT", "size", "SMALL", "active", true)));
        s.getJSONArray("appointments").getJSONObject(0).put("petId", "p1").put("serviceName", "Tosatura completa");
        if (boarding) s.put("boarding", UiSmokeTest.j("settings", UiSmokeTest.j("places", 2, "dailyPrice", 25, "onlineRequests", true), "stays", new JSONArray()
                .put(UiSmokeTest.j("id", "st1", "customerId", "c1", "ownerName", "Anna Rossi", "petId", "p2", "petName", "Bruno", "species", "DOG", "size", "GIANT", "checkIn", today.toString(), "checkOut", today.plusDays(3).toString(), "nights", 3, "status", "CONFIRMED", "total", "75.00", "dailyPrice", "25.00"))
                .put(UiSmokeTest.j("id", "st2", "customerId", "c1", "ownerName", "Anna Rossi", "petId", "p3", "petName", "Micia", "species", "CAT", "size", "SMALL", "checkIn", today.plusDays(1).toString(), "checkOut", today.plusDays(2).toString(), "nights", 1, "status", "REQUESTED", "total", "25.00", "dailyPrice", "25.00"))));
        return s;
    }

    void start(boolean boarding) throws Exception {
        engine = UiSmokeTest.seed(groomingSnapshot(boarding));
        controller = Robolectric.buildActivity(MainActivity.class).setup();
        m = controller.get();
        idle();
    }

    @Before public void setUp() throws Exception { start(false); }
    @After public void tearDown() { if (controller != null) controller.pause().stop().destroy(); Engine.resetForTests(); }

    void idle() { shadowOf(android.os.Looper.getMainLooper()).idle(); }
    View inDialog(String tag) { return m.dialogs.get(m.dialogs.size() - 1).getWindow().getDecorView().findViewWithTag(tag); }

    Outbox.Op last(String type) { Outbox.Op op = null; for (Outbox.Op o : engine.db.pending(100)) if (type.equals(o.type)) op = o; return op; }

    void pickOwnerAnna() {
        EditText search = null;
        for (TextView t : PortraitPhoneTest.texts(m.dialogs.get(m.dialogs.size() - 1).getWindow().getDecorView()))
            if (t instanceof EditText && "Cerca cliente (nome o telefono)".equals(String.valueOf(t.getHint()))) search = (EditText) t;
        assertNotNull(search);
        search.setText("Anna"); idle();
        for (TextView t : PortraitPhoneTest.texts(m.dialogs.get(m.dialogs.size() - 1).getWindow().getDecorView()))
            if (t.getText().toString().startsWith("Anna Rossi")) { t.performClick(); break; }
        idle();
    }

    @Test public void sizedPriceFollowsServerRule() throws Exception {
        JSONObject svc = engine.find("services", "s1");
        assertEquals("30.00", Pets.sized(engine, svc, "TOY").getString("price"));
        assertEquals(75, Pets.sized(engine, svc, "SMALL").getInt("durationMinutes")); // più vicina verso l'alto
        assertEquals("80.00", Pets.sized(engine, svc, "LARGE").getString("price"));
        assertEquals("10.00", Pets.sized(engine, engine.find("services", "s2"), "TOY").getString("price"));
        assertEquals("🐕 Fido · XS", Pets.label(engine.find("pets", "p1")));
    }

    @Test public void newAppointmentPicksOwnerThenPetWithSizePrice() throws Exception {
        m.newAppointment("t1", LocalTime.of(10, 0)); idle();
        ((CheckBox) inDialog("svc-s1")).setChecked(true); idle();
        pickOwnerAnna();
        assertNotNull("selettore animale", inDialog("pet-picker"));
        // tre animali: nessuno preselezionato, salvare senza animale dà errore
        for (TextView t : PortraitPhoneTest.texts(m.dialogs.get(m.dialogs.size() - 1).getWindow().getDecorView())) if ("Salva appuntamento".equals(t.getText().toString())) t.performClick();
        idle();
        boolean err = false;
        for (TextView t : PortraitPhoneTest.texts(m.dialogs.get(m.dialogs.size() - 1).getWindow().getDecorView())) if ("Scegli l'animale".equals(t.getText().toString())) err = true;
        assertTrue("animale obbligatorio", err);
        ((RadioButton) inDialog("pet-p2")).setChecked(true); idle();
        String total = ((TextView) inDialog("services-total")).getText().toString();
        assertTrue(total, total.contains("120 min") && total.contains("80") && total.contains("gigante"));
        ((RadioButton) inDialog("pet-p1")).setChecked(true); idle();
        total = ((TextView) inDialog("services-total")).getText().toString();
        assertTrue(total, total.contains("45 min") && total.contains("30"));
        shot("new-appointment-pet");
        for (TextView t : PortraitPhoneTest.texts(m.dialogs.get(m.dialogs.size() - 1).getWindow().getDecorView())) if ("Salva appuntamento".equals(t.getText().toString())) t.performClick();
        idle();
        Outbox.Op op = last("appointment.create");
        assertNotNull(op);
        assertEquals("p1", op.data.getString("petId"));
        assertEquals("c1", op.data.getString("customerId"));
        JSONObject local = engine.find("appointments", op.data.getString("appointmentId"));
        assertEquals("30.00", local.getString("price"));
        assertEquals(45, local.getInt("durationMinutes"));
        assertEquals("p1", local.getString("petId"));
    }

    @Test public void newOwnerWithNewPetQueuesPetThenAppointment() throws Exception {
        m.newAppointment("t1", LocalTime.of(11, 0)); idle();
        ((CheckBox) inDialog("svc-s1")).setChecked(true);
        for (TextView t : PortraitPhoneTest.texts(m.dialogs.get(m.dialogs.size() - 1).getWindow().getDecorView())) if (t instanceof CheckBox && "Nuovo cliente".equals(t.getText().toString())) ((CheckBox) t).setChecked(true);
        idle();
        for (TextView t : PortraitPhoneTest.texts(m.dialogs.get(m.dialogs.size() - 1).getWindow().getDecorView())) if (t instanceof EditText) {
            String h = String.valueOf(t.getHint());
            if ("Nome e cognome".equals(h)) t.setText("Luca Neri");
            if ("Telefono".equals(h)) t.setText("3335556666");
        }
        assertTrue(((RadioButton) inDialog("pet-new")).isChecked());
        ((EditText) inDialog("pet-new-name")).setText("Rocky");
        ((Spinner) inDialog("pet-new-size")).setSelection(4); idle();
        for (TextView t : PortraitPhoneTest.texts(m.dialogs.get(m.dialogs.size() - 1).getWindow().getDecorView())) if ("Salva appuntamento".equals(t.getText().toString())) t.performClick();
        idle();
        Outbox.Op pet = last("pet.save"), appt = last("appointment.create");
        assertNotNull(pet); assertNotNull(appt);
        assertTrue("prima l'animale", pet.seq < appt.seq);
        assertEquals("Luca Neri", pet.data.getJSONObject("newCustomer").getString("name"));
        assertEquals("GIANT", pet.data.getString("size"));
        assertEquals(6, pet.data.getInt("recallWeeks"));
        assertEquals(pet.data.getJSONObject("newCustomer").getString("id"), appt.data.getString("customerId"));
        assertEquals(pet.data.getString("petId"), appt.data.getString("petId"));
        assertFalse(appt.data.has("customer"));
        JSONObject local = engine.find("appointments", appt.data.getString("appointmentId"));
        assertEquals("80.00", local.getString("price"));
        assertEquals("Luca Neri", local.getString("customerName"));
    }

    @Test public void sheetShowsPetProminently() throws Exception {
        m.appointmentSheet("a1"); idle();
        TextView badge = (TextView) inDialog("pet-badge");
        assertNotNull(badge);
        assertEquals("🐕 Fido · XS", badge.getText().toString());
        assertNotNull("scheda dell'animale", inDialog("pet-techcard"));
        shot("sheet-tablet");
    }

    @Test public void localSizesAndPetSave() throws Exception {
        engine.enqueue("service.sizes", new JSONObject().put("serviceId", "s2").put("sizes", new JSONArray().put(UiSmokeTest.j("size", "TOY", "durationMinutes", 10, "price", "6.00"))));
        assertEquals("6.00", Pets.sized(engine, engine.find("services", "s2"), "TOY").getString("price"));
        engine.enqueue("pet.save", new JSONObject().put("petId", "p9").put("customerId", "c1").put("name", "Nuvola").put("species", "CAT").put("size", "SMALL"));
        assertEquals(4, Pets.of(engine, "c1").size());
        engine.enqueue("pet.active", new JSONObject().put("petId", "p9").put("active", false));
        assertEquals(3, Pets.of(engine, "c1").size());
    }

    @Test @Config(qualifiers = "w360dp-h800dp-port-xhdpi") public void phonePortraitSheet() throws Exception { sheetFits("phone-portrait"); }
    @Test @Config(qualifiers = "w800dp-h360dp-land-xhdpi") public void phoneLandscapeSheet() throws Exception { sheetFits("phone-landscape"); }
    @Test @Config(qualifiers = "w800dp-h1280dp-port") public void tabletPortraitSheet() throws Exception { sheetFits("tablet-portrait"); }

    void sheetFits(String name) throws Exception {
        m.appointmentSheet("a1"); idle();
        View root = m.dialogs.get(m.dialogs.size() - 1).getWindow().getDecorView();
        root.measure(View.MeasureSpec.makeMeasureSpec(m.getWindow().getDecorView().getWidth(), View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(m.getWindow().getDecorView().getHeight(), View.MeasureSpec.AT_MOST));
        root.layout(0, 0, root.getMeasuredWidth(), root.getMeasuredHeight());
        TextView badge = (TextView) inDialog("pet-badge");
        assertTrue("badge visibile", badge.getWidth() > 0);
        assertEquals("badge su una riga", 1, badge.getLineCount());
        shot("sheet-" + name);
        m.closeDialogs();
        m.newAppointment("t1", LocalTime.of(10, 0)); idle();
        ((CheckBox) inDialog("svc-s1")).setChecked(true);
        pickOwnerAnna();
        ((RadioButton) inDialog("pet-p2")).setChecked(true); idle();
        shot("new-appointment-" + name);
    }

    @Test public void boardingScreenShowsOccupancyAndCreatesStay() throws Exception {
        tearDown(); start(true);
        boolean nav = false;
        for (String[] x : m.sections()) if ("pensione".equals(x[0])) nav = true;
        assertTrue("sezione Pensione nel menu", nav);
        m.go("pensione"); idle();
        assertNotNull(m.getWindow().getDecorView().findViewWithTag("boarding-calendar"));
        LocalDate today = LocalDate.now(engine.zone());
        assertEquals(2, Pets.occupancy(Pets.stays(engine), today.plusDays(1)));
        assertEquals(0, Pets.occupancy(Pets.stays(engine), today.plusDays(3)));
        shotActivity("boarding-tablet");
        engine.enqueue("boarding.stay.create", new JSONObject().put("stayId", "st9").put("customerId", "c1").put("petId", "p1").put("checkIn", today.plusDays(3).toString()).put("checkOut", today.plusDays(5).toString()).put("status", "CONFIRMED"));
        JSONObject st = null; for (JSONObject x : Pets.stays(engine)) if ("st9".equals(x.optString("id"))) st = x;
        assertNotNull(st);
        assertEquals("50.00", st.getString("total"));
        engine.enqueue("boarding.stay.status", new JSONObject().put("stayId", "st2").put("status", "REJECTED"));
        assertEquals(1, Pets.occupancy(Pets.stays(engine), today.plusDays(1)));
    }

    @Test @Config(qualifiers = "w360dp-h800dp-port-xhdpi") public void boardingPhone() throws Exception {
        tearDown(); start(true);
        m.go("pensione"); idle();
        shotActivity("boarding-phone");
    }

    void shot(String name) {
        String dir = System.getProperty("postazione.screenshots", System.getenv("POSTAZIONE_SCREENSHOTS"));
        if (dir == null || dir.isEmpty()) return;
        android.app.Dialog d = m.dialogs.get(m.dialogs.size() - 1);
        save(dir, name, d.getWindow().getDecorView(), true);
    }

    void shotActivity(String name) {
        String dir = System.getProperty("postazione.screenshots", System.getenv("POSTAZIONE_SCREENSHOTS"));
        if (dir == null || dir.isEmpty()) return;
        save(dir, name, m.getWindow().getDecorView(), false);
    }

    void save(String dir, String name, View v, boolean dialog) {
        try {
            int w = m.getWindow().getDecorView().getWidth(), h = m.getWindow().getDecorView().getHeight();
            v.measure(View.MeasureSpec.makeMeasureSpec(w, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(h, dialog ? View.MeasureSpec.AT_MOST : View.MeasureSpec.EXACTLY));
            v.layout(0, 0, v.getMeasuredWidth(), v.getMeasuredHeight());
            Bitmap b = Bitmap.createBitmap(w, Math.max(1, v.getMeasuredHeight()), Bitmap.Config.ARGB_8888);
            b.eraseColor(0xFF888888);
            v.draw(new android.graphics.Canvas(b));
            new File(dir).mkdirs();
            try (FileOutputStream f = new FileOutputStream(new File(dir, "v8-" + name + ".png"))) { b.compress(Bitmap.CompressFormat.PNG, 100, f); }
        } catch (Exception e) { throw new RuntimeException(e); }
    }
}
