package it.alphaprenota.postazione;

import org.json.JSONObject;
import org.junit.Test;

import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;

import static org.junit.Assert.*;

/** Orari liberi della griglia "Nuova prenotazione". */
public class SlotsTest {
    static final ZoneId Z = ZoneId.of("Europe/Rome");
    static final LocalDate MON = LocalDate.of(2031, 1, 6);

    static JSONObject j(Object... kv) throws Exception { return UiSmokeTest.j(kv); }
    static String at(int h, int m) { return MON.atTime(h, m).atZone(Z).toInstant().toString(); }

    @Test public void shiftMinusAppointmentsAndAbsences() throws Exception {
        List<JSONObject> wh = Arrays.asList(j("staffId", "t1", "weekday", 1, "startMinutes", 540, "endMinutes", 660));
        List<JSONObject> appts = Arrays.asList(j("staffId", "t1", "status", "BOOKED", "startsAt", at(9, 30), "endsAt", at(10, 0)),
                j("staffId", "t1", "status", "CANCELLED", "startsAt", at(10, 0), "endsAt", at(10, 30)));
        List<JSONObject> abs = Arrays.asList(j("staffId", "t1", "startsAt", at(10, 30), "endsAt", at(10, 45)));
        assertEquals("passo 15 min, annullati non bloccano", Arrays.asList(540, 600), Slots.free(wh, abs, appts, "t1", MON, Z, 30, 0));
        assertTrue("non lavora la domenica", Slots.free(wh, abs, appts, "t1", MON.minusDays(1), Z, 30, 0).isEmpty());
        assertEquals("nessun turno configurato = 9-19", 9 * 60, (int) Slots.free(wh, Collections.emptyList(), Collections.emptyList(), "t2", MON, Z, 60, 0).get(0));
        long now = MON.atTime(10, 0).atZone(Z).toInstant().toEpochMilli();
        assertEquals("orari passati esclusi", Arrays.asList(600), Slots.free(wh, abs, appts, "t1", MON, Z, 30, now));
    }

    @Test public void firstFreePrefersOrder() throws Exception {
        List<JSONObject> wh = Arrays.asList(j("staffId", "a", "weekday", 1, "startMinutes", 540, "endMinutes", 600), j("staffId", "b", "weekday", 1, "startMinutes", 540, "endMinutes", 630));
        List<Slots.Free> f = Slots.firstFree(Arrays.asList("a", "b"), wh, new ArrayList<>(), new ArrayList<>(), MON, Z, 30, 0);
        assertEquals(5, f.size());
        assertEquals("a", f.get(0).staffId);
        assertEquals("a", f.get(2).staffId);
        assertEquals("b", f.get(4).staffId);
        assertEquals("10:00", Slots.hm(f.get(4).minute));
    }

    /** Giorno del cambio ora (29/03/2026, 23 ore): 10:00 locale deve restare 10:00, non 11:00. */
    @Test public void dstDayUsesLocalClock() throws Exception {
        LocalDate dst = LocalDate.of(2026, 3, 29);
        List<JSONObject> wh = Arrays.asList(j("staffId", "t1", "weekday", 0, "startMinutes", 540, "endMinutes", 660));
        String s = dst.atTime(10, 0).atZone(Z).toInstant().toString(), e = dst.atTime(10, 30).atZone(Z).toInstant().toString();
        List<JSONObject> appts = Arrays.asList(j("staffId", "t1", "status", "BOOKED", "startsAt", s, "endsAt", e));
        assertEquals(Arrays.asList(540, 555, 570, 630), Slots.free(wh, new ArrayList<>(), appts, "t1", dst, Z, 30, 0));
    }
}
