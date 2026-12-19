package it.alphaprenota.postazione;

import org.json.JSONObject;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.List;

/**
 * Orari liberi calcolati sulla postazione (anche offline) per la griglia di "Nuova prenotazione":
 * turni del collaboratore (weekday 0 = domenica), assenze e appuntamenti attivi. Passo 15 minuti.
 * Il server ricontrolla solo le sovrapposizioni alla creazione (regola walk-in): la griglia è un aiuto, non un vincolo.
 */
public final class Slots {
    private Slots() {}

    public static final int STEP = 15;
    /** Orario usato se il collaboratore non ha nessun turno configurato. */
    public static final int DEFAULT_START = 9 * 60, DEFAULT_END = 19 * 60;

    public static final class Free {
        public final String staffId; public final int minute;
        Free(String staffId, int minute) { this.staffId = staffId; this.minute = minute; }
    }

    /** Fasce di lavoro [inizio, fine) in minuti del giorno; vuoto = non lavora quel giorno. */
    public static List<int[]> shifts(List<JSONObject> workingHours, String staffId, LocalDate day) {
        List<int[]> out = new ArrayList<>();
        boolean any = false;
        int weekday = day.getDayOfWeek().getValue() % 7;
        for (JSONObject w : workingHours) {
            if (!staffId.equals(w.optString("staffId"))) continue;
            any = true;
            if (w.optInt("weekday", -1) == weekday) out.add(new int[]{w.optInt("startMinutes"), w.optInt("endMinutes")});
        }
        if (!any) out.add(new int[]{DEFAULT_START, DEFAULT_END});
        return out;
    }

    /** Minuti di inizio liberi per {@code minutes} di durata. {@code nowMillis} esclude gli orari già passati (0 = nessun limite). */
    public static List<Integer> free(List<JSONObject> workingHours, List<JSONObject> absences, List<JSONObject> appointments,
                                     String staffId, LocalDate day, ZoneId zone, int minutes, long nowMillis) {
        List<Integer> out = new ArrayList<>();
        List<long[]> busy = new ArrayList<>();
        for (JSONObject a : appointments) {
            if (!staffId.equals(a.optString("staffId")) || !Overlap.blocks(a.optString("status"))) continue;
            long[] r = range(a); if (r != null) busy.add(r);
        }
        for (JSONObject ab : absences) {
            if (!staffId.equals(ab.optString("staffId"))) continue;
            long[] r = range(ab); if (r != null) busy.add(r);
        }
        int duration = Math.max(STEP, minutes);
        for (int[] s : shifts(workingHours, staffId, day)) {
            int first = ((s[0] + STEP - 1) / STEP) * STEP;
            for (int m = first; m + duration <= s[1]; m += STEP) {
                // ora locale → istante (non "mezzanotte + minuti": nei giorni del cambio ora sarebbe sbagliato di un'ora)
                long start = day.atTime(m / 60, m % 60).atZone(zone).toInstant().toEpochMilli(), end = start + duration * 60_000L;
                if (nowMillis > 0 && start < nowMillis - 5 * 60_000L) continue;
                boolean clash = false;
                for (long[] b : busy) if (start < b[1] && b[0] < end) { clash = true; break; }
                if (!clash && !out.contains(m)) out.add(m);
            }
        }
        java.util.Collections.sort(out);
        return out;
    }

    /** "Primo libero": per ogni orario il primo collaboratore (nell'ordine dato) libero. */
    public static List<Free> firstFree(List<String> staffIds, List<JSONObject> workingHours, List<JSONObject> absences, List<JSONObject> appointments,
                                       LocalDate day, ZoneId zone, int minutes, long nowMillis) {
        java.util.TreeMap<Integer, String> byMinute = new java.util.TreeMap<>();
        for (String id : staffIds)
            for (int m : free(workingHours, absences, appointments, id, day, zone, minutes, nowMillis)) if (!byMinute.containsKey(m)) byMinute.put(m, id);
        List<Free> out = new ArrayList<>();
        for (java.util.Map.Entry<Integer, String> e : byMinute.entrySet()) out.add(new Free(e.getValue(), e.getKey()));
        return out;
    }

    static long[] range(JSONObject o) {
        try { return new long[]{Instant.parse(o.getString("startsAt")).toEpochMilli(), Instant.parse(o.getString("endsAt")).toEpochMilli()}; }
        catch (Exception e) { return null; }
    }

    public static String hm(int minute) { return String.format(java.util.Locale.ROOT, "%02d:%02d", minute / 60, minute % 60); }
}
