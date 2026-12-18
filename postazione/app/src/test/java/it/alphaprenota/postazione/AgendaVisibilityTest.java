package it.alphaprenota.postazione;

import org.json.JSONObject;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;

import java.util.Arrays;
import java.util.List;

import static org.junit.Assert.*;

@RunWith(RobolectricTestRunner.class)
public class AgendaVisibilityTest {
    static JSONObject a(String id, String status) throws Exception { return new JSONObject().put("id", id).put("status", status); }

    List<JSONObject> list() throws Exception {
        return Arrays.asList(a("active1245", "CONFIRMED"), a("cancelled1255", "CANCELLED"), a("noshow", "NO_SHOW"));
    }

    static String ids(List<JSONObject> l) { StringBuilder b = new StringBuilder(); for (JSONObject o : l) b.append(o.optString("id")).append(','); return b.toString(); }

    @Test public void hiddenByDefaultKeepsNoShow() throws Exception {
        assertEquals("active1245,noshow,", ids(AgendaVisibility.forGrid(list(), false)));
        assertEquals("active1245,noshow,", ids(AgendaVisibility.forList(list(), false)));
    }

    @Test public void shownCancelledDrawnFirstBehindActive() throws Exception {
        assertEquals("cancelled1255,active1245,noshow,", ids(AgendaVisibility.forGrid(list(), true)));
        assertEquals("active1245,cancelled1255,noshow,", ids(AgendaVisibility.forList(list(), true)));
    }
}
