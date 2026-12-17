package it.alphaprenota.postazione;

import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/**
 * Chiusura fiscale giornaliera Z e lettura X (porting di AlphaMenu FiscalOperations/FiscalOperationJournal).
 * <ul>
 *   <li>Axon Dado RT (HTTP): preflight "X/" (registratore inattivo), poi UN solo pacchetto "x/7//////" (Z) o
 *       "x/1//////" (X), come AlphaMenu. Esito = risposta "00" del registratore.</li>
 *   <li>DCR13 Fiscal Core: AlphaMenu NON invia la chiusura Z ("usa Fiscal Core"). Qui uguale: nessun comando di
 *       chiusura; si esegue dal programma Fiscal Core e l'app registra la chiusura leggendo il contatore "i/".</li>
 * </ul>
 * L'intento è salvato prima dell'invio; un esito incerto non viene mai reinviato e blocca nuove chiusure e
 * nuovi scontrini finché l'operatore non verifica manualmente.
 */
public final class FiscalClosing {
    public static final String Z = "Z", X = "X";
    public static final String STARTED = "STARTED", DONE = "DONE", UNCERTAIN = "UNCERTAIN", NOT_SENT = "NOT_SENT",
            VERIFIED_DONE = "VERIFIED_DONE", VERIFIED_NOT_DONE = "VERIFIED_NOT_DONE";

    public static final class Entry {
        public String id, kind, model, state, detail, day, total, operator;
        public int zNumber, receipts, docBefore = -1;
        public long createdAt;

        public JSONObject json() {
            JSONObject o = new JSONObject();
            try {
                o.put("id", id).put("kind", kind).put("model", model).put("state", state).put("detail", detail).put("day", day)
                        .put("total", total).put("operator", operator).put("zNumber", zNumber).put("receipts", receipts)
                        .put("docBefore", docBefore).put("createdAt", createdAt);
            } catch (Exception ignored) {}
            return o;
        }

        public static Entry of(JSONObject o) {
            Entry e = new Entry();
            e.id = o.optString("id"); e.kind = o.optString("kind"); e.model = o.optString("model", null); e.state = o.optString("state");
            e.detail = o.isNull("detail") ? null : o.optString("detail"); e.day = o.optString("day"); e.total = o.optString("total", "0.00");
            e.operator = o.optString("operator", ""); e.zNumber = o.optInt("zNumber"); e.receipts = o.optInt("receipts");
            e.docBefore = o.optInt("docBefore", -1); e.createdAt = o.optLong("createdAt");
            return e;
        }

        public boolean done() { return DONE.equals(state) || VERIFIED_DONE.equals(state); }
    }

    public interface Store {
        List<Entry> closings();
        void saveClosing(Entry e); // durevole al ritorno
    }

    private FiscalClosing() {}

    public static String packet(String kind) throws Exception {
        if (Z.equals(kind)) return "x/7//////";
        if (X.equals(kind)) return "x/1//////";
        throw new Exception("Operazione di chiusura non valida");
    }

    public static boolean needsReview(Entry e) { return STARTED.equals(e.state) || UNCERTAIN.equals(e.state); }

    public static Entry blocking(Store s) {
        for (Entry e : s.closings()) if (needsReview(e)) return e;
        return null;
    }

    public static Entry doneZ(Store s, String day) {
        for (Entry e : s.closings()) if (Z.equals(e.kind) && day.equals(e.day) && e.done()) return e;
        return null;
    }

    /**
     * Controlli prima dell'invio. Gli scontrini con esito incerto NON bloccano (solo avviso nella conferma).
     * Una chiusura precedente incerta blocca sempre; una Z già eseguita oggi blocca salvo conferma esplicita.
     */
    public static void requireCanSend(Store s, String kind, String day, boolean confirmSecondZ) throws Exception {
        Entry b = blocking(s);
        if (b != null) throw new Exception("Chiusura " + b.kind + " precedente con esito da verificare: usa \"Verifica\" prima di riprovare. Nessun comando inviato.");
        if (Z.equals(kind) && !confirmSecondZ && doneZ(s, day) != null)
            throw new Exception("Chiusura Z già eseguita oggi: conferma esplicitamente per eseguirne un'altra.");
    }

    /** Lettura dello stato utile alla verifica manuale (nessuna scrittura). */
    public static String[] idle(AxonProtocol.Wire w) throws Exception { return AxonProtocol.idle(w, false); }

    /**
     * Invia Z o X sull'Axon Dado. Errori prima del pacchetto = NotSent. {@code firstWrite} deve persistere
     * STARTED. Qualsiasi errore dopo = incerto (il chiamante non reinvia). Ritorna il numero documento prima dell'invio.
     */
    public static int sendDado(AxonProtocol.Wire w, String kind, Runnable firstWrite) throws Exception {
        String packet;
        String[] before;
        try {
            packet = packet(kind);
            before = idle(w);
        } catch (Exception e) {
            throw new FiscalErrors.NotSent(e);
        }
        firstWrite.run();
        AxonProtocol.read(w, packet);
        return Integer.parseInt(before[4]);
    }

    /** DCR13: legge il numero di chiusure Z completate dal Fiscal Core ("i/"). */
    public static int dcr13Completed(AxonProtocol.Wire w) throws Exception { return AxonProtocol.zCompleted(w); }

    /** Ultima Z registrata (confermata) per il modello, 0 se nessuna. */
    public static int lastZNumber(Store s) {
        int max = 0;
        for (Entry e : s.closings()) if (Z.equals(e.kind) && e.done() && e.zNumber > max) max = e.zNumber;
        return max;
    }

    public static void review(Store s, String id, boolean done, int zNumber, String operator) throws Exception {
        Entry e = null;
        for (Entry x : s.closings()) if (x.id.equals(id)) e = x;
        if (e == null || !needsReview(e)) throw new Exception("Chiusura già conclusa");
        e.state = done ? VERIFIED_DONE : VERIFIED_NOT_DONE;
        if (done && zNumber > 0) e.zNumber = zNumber;
        e.detail = (e.detail == null ? "" : e.detail + " · ") + "Verifica manuale di " + operator;
        s.saveClosing(e);
    }

    public static List<Entry> of(Store s, String day) {
        List<Entry> out = new ArrayList<>();
        for (Entry e : s.closings()) if (day.equals(e.day)) out.add(e);
        return out;
    }
}
