package it.alphaprenota.postazione;

import java.util.List;

/** Controllo sovrapposizione per collaboratore. CANCELLED e NO_SHOW non occupano l'agenda. */
public final class Overlap {
    public static final class Slot {
        public final String id, staffId, status;
        public final long start, end;
        public Slot(String id, String staffId, long start, long end, String status) { this.id = id; this.staffId = staffId; this.start = start; this.end = end; this.status = status; }
    }

    private Overlap() {}

    public static boolean blocks(String status) { return !"CANCELLED".equals(status) && !"NO_SHOW".equals(status); }

    public static Slot find(List<Slot> slots, String staffId, long start, long end, String excludeId) {
        for (Slot s : slots) {
            if (s.id.equals(excludeId) || !s.staffId.equals(staffId) || !blocks(s.status)) continue;
            if (s.start < end && start < s.end) return s;
        }
        return null;
    }
}
