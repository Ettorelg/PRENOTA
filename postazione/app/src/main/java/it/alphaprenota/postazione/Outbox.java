package it.alphaprenota.postazione;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/**
 * Coda operazioni verso il cloud. Regole:
 * - ogni operazione ha un UUID generato al momento dell'accodamento (idempotenza lato server);
 * - accodare due volte lo stesso id non duplica;
 * - invio in ordine di accodamento; ok o errore non ritentabile = rimossa (errore mostrato all'utente);
 * - retry=true o errore di rete = resta in coda e si interrompe il giro, così l'ordine è preservato.
 */
public final class Outbox {
    public static final int BATCH = 50;

    public static final class Op {
        public final long seq;
        public final String id, type, operatorId, at;
        public final JSONObject data;
        public Op(long seq, String id, String type, String operatorId, String at, JSONObject data) {
            this.seq = seq; this.id = id; this.type = type; this.operatorId = operatorId; this.at = at; this.data = data;
        }
        public JSONObject toJson() throws Exception {
            return new JSONObject().put("id", id).put("type", type).put("operatorId", operatorId).put("at", at).put("data", data);
        }
    }

    public interface Store {
        /** Inserisce se l'id non esiste; ritorna false se già presente. */
        boolean insert(String id, String type, String operatorId, String at, JSONObject data);
        /** Operazioni in ordine di accodamento (seq crescente). */
        List<Op> pending(int limit);
        void remove(String id);
        void recordError(Op op, String error);
    }

    public interface Transport {
        /** Invia il body e ritorna la risposta JSON; eccezione = errore di rete/HTTP (operazioni mantenute). */
        JSONObject post(JSONObject body) throws Exception;
    }

    public static final class Result {
        public int sent, removed, failed;
        public boolean stopped;
        public final List<String> errors = new ArrayList<>();
        /** Risposte del server per id operazione (ok o rifiuto definitivo). */
        public final java.util.Map<String, JSONObject> responses = new java.util.LinkedHashMap<>();
    }

    private Outbox() {}

    /** Svuota la coda finché possibile. */
    public static Result flush(Store store, Transport transport) {
        Result r = new Result();
        while (true) {
            List<Op> batch = store.pending(BATCH);
            if (batch.isEmpty()) return r;
            JSONObject response;
            try {
                JSONArray ops = new JSONArray();
                for (Op op : batch) ops.put(op.toJson());
                response = transport.post(new JSONObject().put("operations", ops));
                r.sent += batch.size();
            } catch (Exception network) {
                r.stopped = true;
                return r;
            }
            JSONArray results = response.optJSONArray("results");
            java.util.Map<String, JSONObject> byId = new java.util.HashMap<>();
            if (results != null) for (int i = 0; i < results.length(); i++) {
                JSONObject x = results.optJSONObject(i);
                if (x != null) byId.put(x.optString("id"), x);
            }
            boolean progress = false;
            for (Op op : batch) {
                JSONObject x = byId.get(op.id);
                if (x == null) { r.stopped = true; return r; } // risposta senza esito: manteniamo e ritentiamo dopo
                if (x.optBoolean("ok")) {
                    r.responses.put(op.id, x);
                    store.remove(op.id); r.removed++; progress = true;
                } else if (x.optBoolean("retry")) {
                    r.stopped = true; return r; // errore temporaneo: l'ordine resta invariato
                } else {
                    r.responses.put(op.id, x);
                    String err = x.optString("error", "Operazione rifiutata");
                    store.recordError(op, err); store.remove(op.id);
                    r.failed++; r.removed++; r.errors.add(err); progress = true;
                }
            }
            if (!progress) { r.stopped = true; return r; }
        }
    }
}
