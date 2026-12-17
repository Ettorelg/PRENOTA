package it.alphaprenota.postazione;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.os.SystemClock;
import android.util.Base64;
import android.view.MotionEvent;
import android.view.View;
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

import static org.junit.Assert.*;
import static org.robolectric.Shadows.shadowOf;

/** v7: vocabolario della categoria (tatuatore) e firma del consenso informato, su tablet e telefoni. */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = 34, qualifiers = "w1280dp-h800dp-land")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
public class CategoryConsentTest {
    Engine engine;
    ActivityController<MainActivity> controller;
    MainActivity m;

    static JSONObject tattooSnapshot() throws Exception {
        JSONObject s = UiSmokeTest.snapshot();
        s.put("apiVersion", 7);
        s.put("category", UiSmokeTest.j("key", "TATTOO", "label", "Tatuatore e piercing", "color", "#222222", "consentKinds", new JSONArray().put("TATTOO").put("PIERCING")));
        s.put("labels", UiSmokeTest.j("customer", "Cliente", "customers", "Clienti", "service", "Lavoro", "services", "Lavori", "staffMember", "Artista", "staff", "Artisti",
                "appointment", "Seduta", "appointments", "Sedute", "techCard", "Scheda tecnica", "bookCta", "Prenota"));
        s.getJSONArray("services").getJSONObject(0).put("requiresConsent", true).put("consentKind", "TATTOO");
        s.put("consentTemplates", new JSONArray()
                .put(UiSmokeTest.j("id", "11111111-1111-1111-1111-111111111111", "kind", "TATTOO", "version", 3, "title", "Consenso informato al tatuaggio",
                        "body", "Dichiaro di essere maggiorenne.\n\nSono stato informato dei rischi.", "questions", new JSONArray().put("Soffre di malattie cardiache?").put("Ha allergie note?"),
                        "privacyNotice", "Informativa privacy (art. 13 Reg. UE 2016/679): dati trattati dal titolare."))
                .put(UiSmokeTest.j("id", "22222222-2222-2222-2222-222222222222", "kind", "PIERCING", "version", 1, "title", "Consenso informato al piercing",
                        "body", "Testo piercing.", "questions", new JSONArray(), "privacyNotice", "Informativa privacy.")));
        return s;
    }

    @Before public void setUp() throws Exception {
        engine = UiSmokeTest.seed(tattooSnapshot());
        controller = Robolectric.buildActivity(MainActivity.class).setup();
        m = controller.get();
        idle();
    }

    @After public void tearDown() { if (controller != null) controller.pause().stop().destroy(); Engine.resetForTests(); }

    void idle() { shadowOf(android.os.Looper.getMainLooper()).idle(); }
    View find(String tag) { return m.getWindow().getDecorView().findViewWithTag(tag); }
    View inDialog(String tag) { return m.dialogs.get(m.dialogs.size() - 1).getWindow().getDecorView().findViewWithTag(tag); }

    static void draw(SignaturePad pad) {
        long t = SystemClock.uptimeMillis();
        int w = pad.getWidth(), h = pad.getHeight();
        pad.dispatchTouchEvent(MotionEvent.obtain(t, t, MotionEvent.ACTION_DOWN, w * 0.1f, h * 0.6f, 0));
        for (int i = 1; i <= 20; i++) pad.dispatchTouchEvent(MotionEvent.obtain(t, t + i * 10, MotionEvent.ACTION_MOVE, w * (0.1f + i * 0.04f), h * (0.6f - (i % 5) * 0.08f), 0));
        pad.dispatchTouchEvent(MotionEvent.obtain(t, t + 300, MotionEvent.ACTION_UP, w * 0.9f, h * 0.5f, 0));
    }

    @Test public void labelsFromCategory() {
        assertEquals("Artisti", engine.label("staff", "Staff"));
        assertEquals("Prenota", engine.label("bookCta", "x"));
        assertEquals("Predefinito se manca", "Boh", engine.label("inesistente", "Boh"));
        assertNotNull("voce di menu con vocabolario", find("nav:servizi"));
        boolean found = false;
        for (TextView t : PortraitPhoneTest.texts(m.getWindow().getDecorView())) if ("Lavori".equals(t.getText().toString())) found = true;
        assertTrue("etichetta Lavori nel menu", found);
    }

    @Test public void labelsDefaultWithoutV7() throws Exception {
        engine.snapshot().remove("labels");
        assertEquals("Clienti", engine.label("customers", "Clienti"));
    }

    @Test public void completeRequiresConsentThenSignatureIsQueued() throws Exception {
        assertTrue(Consents.missing(engine, engine.find("appointments", "a1")));
        m.appointmentSheet("a1"); idle();
        View complete = inDialog("appt-complete");
        assertNotNull(complete);
        complete.performClick(); idle();
        // invece di completare si apre la firma
        assertEquals("BOOKED", engine.find("appointments", "a1").optString("status"));
        assertNotNull("scheda firma aperta", inDialog("consent-pad"));
        shot("consent-sign-empty");
        // senza firma: errore
        inDialog("consent-save").performClick(); idle();
        assertEquals("Manca la firma.", ((TextView) inDialog("consent-error")).getText().toString());
        // minorenne senza tutore: errore
        SignaturePad pad = (SignaturePad) inDialog("consent-pad");
        draw(pad); idle();
        assertFalse(pad.isEmpty());
        ((android.widget.CheckBox) inDialog("consent-minor")).setChecked(true);
        inDialog("consent-save").performClick(); idle();
        assertTrue(((TextView) inDialog("consent-error")).getText().toString().contains("tutore"));
        ((android.widget.CheckBox) inDialog("consent-minor")).setChecked(false);
        ((android.widget.Switch) inDialog("consent-q-1")).setChecked(true);
        shot("consent-sign-filled");
        inDialog("consent-save").performClick(); idle();
        // operazione in coda con PNG valido e risposte
        Outbox.Op op = null;
        for (Outbox.Op o : engine.db.pending(100)) if ("consent.sign".equals(o.type)) op = o;
        assertNotNull(op);
        JSONObject d = op.data;
        assertEquals("a1", d.getString("appointmentId"));
        assertEquals("c1", d.getString("customerId"));
        assertEquals(3, d.getInt("templateVersion"));
        assertEquals("Anna Rossi", d.getString("signerName"));
        assertTrue(d.getJSONArray("answers").getJSONObject(1).getBoolean("answer"));
        byte[] png = Base64.decode(d.getString("signaturePng"), Base64.DEFAULT);
        assertEquals((byte) 0x89, png[0]); assertEquals('P', png[1]);
        Bitmap b = BitmapFactory.decodeByteArray(png, 0, png.length);
        assertNotNull(b);
        assertTrue(b.getWidth() <= 900);
        assertTrue("PNG entro 512 KB", png.length < 512 * 1024);
        // anteprima locale: il consenso risulta firmato, ora si può completare
        assertTrue(engine.find("appointments", "a1").optBoolean("consentSigned"));
        assertFalse(Consents.missing(engine, engine.find("appointments", "a1")));
    }

    @Test public void clearEmptiesThePad() {
        Consents.sign(m, "c1", null, "PIERCING", null); idle();
        SignaturePad pad = (SignaturePad) inDialog("consent-pad");
        draw(pad); assertFalse(pad.isEmpty());
        inDialog("consent-clear").performClick();
        assertTrue(pad.isEmpty());
    }

    @Test @Config(qualifiers = "w360dp-h800dp-port-xhdpi") public void phonePortraitConsent() { fitsScreen("portrait"); }
    @Test @Config(qualifiers = "w800dp-h360dp-land-xhdpi") public void phoneLandscapeConsent() { fitsScreen("landscape"); }
    @Test @Config(qualifiers = "w800dp-h1280dp-port") public void tabletPortraitConsent() { fitsScreen("tablet-portrait"); }

    void fitsScreen(String name) {
        Consents.sign(m, "c1", "a1", "TATTOO", null); idle();
        SignaturePad pad = (SignaturePad) inDialog("consent-pad");
        View root = m.dialogs.get(m.dialogs.size() - 1).getWindow().getDecorView();
        root.measure(View.MeasureSpec.makeMeasureSpec(m.getWindow().getDecorView().getWidth(), View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(m.getWindow().getDecorView().getHeight(), View.MeasureSpec.AT_MOST));
        root.layout(0, 0, root.getMeasuredWidth(), root.getMeasuredHeight());
        float density = m.getResources().getDisplayMetrics().density;
        assertTrue("area firma larga " + pad.getWidth() / density, pad.getWidth() / density >= 250);
        assertTrue("area firma alta", pad.getHeight() / density >= 170);
        View save = inDialog("consent-save");
        assertTrue("pulsante visibile", save.getWidth() > 0 && save.getHeight() / density >= 40);
        shot("consent-" + name);
        // etichette principali su una riga anche sui telefoni
        for (TextView t : PortraitPhoneTest.texts(m.getWindow().getDecorView())) {
            String s = t.getText().toString();
            if (("Lavori".equals(s) || "Artisti".equals(s)) && t.getWidth() > 0) assertEquals(s, 1, t.getLineCount());
        }
    }

    void shot(String name) {
        String dir = System.getProperty("postazione.screenshots", System.getenv("POSTAZIONE_SCREENSHOTS"));
        if (dir == null || dir.isEmpty()) return;
        try {
            android.app.Dialog d = m.dialogs.get(m.dialogs.size() - 1);
            View v = d.getWindow().getDecorView();
            int w = m.getWindow().getDecorView().getWidth(), h = m.getWindow().getDecorView().getHeight();
            v.measure(View.MeasureSpec.makeMeasureSpec(w, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(h, View.MeasureSpec.AT_MOST));
            v.layout(0, 0, v.getMeasuredWidth(), v.getMeasuredHeight());
            Bitmap b = Bitmap.createBitmap(w, Math.max(1, v.getMeasuredHeight()), Bitmap.Config.ARGB_8888);
            b.eraseColor(0xFF888888);
            v.draw(new android.graphics.Canvas(b));
            new File(dir).mkdirs();
            try (FileOutputStream f = new FileOutputStream(new File(dir, "v7-" + name + ".png"))) { b.compress(Bitmap.CompressFormat.PNG, 100, f); }
        } catch (Exception e) { throw new RuntimeException(e); }
    }
}
