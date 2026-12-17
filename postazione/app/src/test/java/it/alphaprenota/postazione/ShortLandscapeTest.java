package it.alphaprenota.postazione;

import android.app.Dialog;
import android.view.View;

import org.junit.Test;
import org.robolectric.annotation.Config;

import static org.junit.Assert.*;

/** Telefono orizzontale basso (780x360dp): il tastierino PIN e le schede devono stare nello schermo. */
@Config(sdk = 34, qualifiers = "w780dp-h360dp-land-xhdpi")
public class ShortLandscapeTest extends PortraitPhoneTest {

    Dialog last() { return m.dialogs.get(m.dialogs.size() - 1); }

    void assertInside(Dialog d, View v) {
        d.getWindow().getDecorView();
        int[] loc = new int[2]; v.getLocationOnScreen(loc);
        int h = m.getResources().getDisplayMetrics().heightPixels, w = m.getResources().getDisplayMetrics().widthPixels;
        assertTrue("altezza " + v.getHeight(), v.getHeight() > 0);
        assertTrue("fondo " + (loc[1] + v.getHeight()) + " > " + h, loc[1] + v.getHeight() <= h);
        assertTrue("destra " + (loc[0] + v.getWidth()) + " > " + w, loc[0] + v.getWidth() <= w);
        assertTrue(loc[1] >= 0 && loc[0] >= 0);
    }

    @Test public void pinOkButtonIsFullyVisible() throws Exception {
        engine.lock(); idle();
        assertEquals("lock", m.screen);
        View opBtn = null;
        for (android.widget.TextView t : texts(m.root)) if (t.getText().toString().startsWith("Titolare")) opBtn = t;
        assertNotNull("operatore visibile nella griglia", opBtn);
        assertTrue(opBtn.getHeight() > 0 && opBtn.getWidth() > 0);
        String dir = System.getProperty("postazione.screenshots", System.getenv("POSTAZIONE_SCREENSHOTS"));
        shot(dir, "lock");
        m.pinPad(engine.find("operators", "op1")); idle();
        Dialog d = last();
        View ok = d.getWindow().getDecorView().findViewWithTag("pin-OK");
        assertNotNull(ok);
        assertInside(d, ok);
        assertInside(d, d.getWindow().getDecorView().findViewWithTag("pin-0"));
        for (String k : new String[]{"1", "2", "3", "4"}) d.getWindow().getDecorView().findViewWithTag("pin-" + k).performClick();
        sheetShot(dir, "pin", () -> {});
    }
}
