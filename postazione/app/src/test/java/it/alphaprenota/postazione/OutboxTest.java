package it.alphaprenota.postazione;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static org.junit.Assert.*;

public class OutboxTest {
    static final class MemStore implements Outbox.Store {
        final Map<String, Outbox.Op> rows = new LinkedHashMap<>();
        final List<String> errors = new ArrayList<>();
        long seq;
        public boolean insert(String id, String type, String op, String at, JSONObject data) {
            if (rows.containsKey(id)) return false;
            rows.put(id, new Outbox.Op(++seq, id, type, op, at, data)); return true;
        }
        public List<Outbox.Op> pending(int limit) {
            List<Outbox.Op> l = new ArrayList<>(rows.values());
            l.sort((a, b) -> Long.compare(a.seq, b.seq));
            return l.subList(0, Math.min(limit, l.size()));
        }
        public void remove(String id) { rows.remove(id); }
        public void recordError(Outbox.Op op, String e) { errors.add(op.id + ":" + e); }
    }

    /** Server finto: idempotente sugli id, registra l'ordine di applicazione. */
    static final class FakeServer implements Outbox.Transport {
        final List<String> applied = new ArrayList<>();
        final Map<String, String> reject = new LinkedHashMap<>();
        String retryId; boolean down; int calls;
        public JSONObject post(JSONObject body) throws Exception {
            calls++;
            if (down) throw new java.io.IOException("offline");
            JSONArray ops = body.getJSONArray("operations"), res = new JSONArray();
            boolean halted = false;
            for (int i = 0; i < ops.length(); i++) {
                String id = ops.getJSONObject(i).getString("id");
                // comportamento richiesto al server: dopo un errore temporaneo non applica le successive del lotto
                if (halted || id.equals(retryId)) { halted = true; res.put(new JSONObject().put("id", id).put("ok", false).put("error", "busy").put("retry", true)); continue; }
                if (reject.containsKey(id)) { res.put(new JSONObject().put("id", id).put("ok", false).put("error", reject.get(id)).put("retry", false)); continue; }
                if (!applied.contains(id)) applied.add(id);
                res.put(new JSONObject().put("id", id).put("ok", true));
            }
            return new JSONObject().put("results", res);
        }
    }

    static void add(MemStore s, String id) { try { s.insert(id, "appointment.status", "op1", "2026-12-16T10:00:00Z", new JSONObject().put("appointmentId", "a").put("status", "ARRIVED")); } catch (Exception e) { throw new RuntimeException(e); } }

    @Test public void sentInOrderAndRemoved() {
        MemStore s = new MemStore(); FakeServer srv = new FakeServer();
        for (String id : new String[]{"c", "a", "b"}) add(s, id);
        Outbox.Result r = Outbox.flush(s, srv);
        assertEquals(java.util.Arrays.asList("c", "a", "b"), srv.applied);
        assertTrue(s.rows.isEmpty());
        assertEquals(3, r.removed);
    }

    @Test public void duplicateIdNotQueuedTwice() {
        MemStore s = new MemStore();
        add(s, "x");
        assertFalse(s.insert("x", "t", null, "now", new JSONObject()));
        assertEquals(1, s.rows.size());
    }

    @Test public void networkErrorKeepsEverything() {
        MemStore s = new MemStore(); FakeServer srv = new FakeServer(); srv.down = true;
        add(s, "1"); add(s, "2");
        Outbox.Result r = Outbox.flush(s, srv);
        assertTrue(r.stopped);
        assertEquals(2, s.rows.size());
        srv.down = false;
        Outbox.flush(s, srv);
        assertEquals(java.util.Arrays.asList("1", "2"), srv.applied);
    }

    @Test public void resendAfterLostResponseIsIdempotent() {
        MemStore s = new MemStore(); FakeServer srv = new FakeServer();
        add(s, "1");
        // il server applica ma la risposta si perde: simuliamo applicando e poi rinviando
        srv.applied.add("1");
        Outbox.flush(s, srv);
        assertEquals(1, srv.applied.size());
        assertTrue(s.rows.isEmpty());
    }

    @Test public void nonRetryErrorRemovedAndReported() {
        MemStore s = new MemStore(); FakeServer srv = new FakeServer();
        add(s, "1"); add(s, "2"); add(s, "3");
        srv.reject.put("2", "Appuntamento non trovato");
        Outbox.Result r = Outbox.flush(s, srv);
        assertTrue(s.rows.isEmpty());
        assertEquals(1, r.failed);
        assertEquals("Appuntamento non trovato", r.errors.get(0));
        assertEquals(java.util.Arrays.asList("1", "3"), srv.applied);
    }

    @Test public void retryErrorStopsAndPreservesOrder() {
        MemStore s = new MemStore(); FakeServer srv = new FakeServer();
        add(s, "1"); add(s, "2"); add(s, "3");
        srv.retryId = "2";
        Outbox.Result r = Outbox.flush(s, srv);
        assertTrue(r.stopped);
        assertEquals(java.util.Arrays.asList("2", "3"), new ArrayList<>(s.rows.keySet()));
        srv.retryId = null;
        Outbox.flush(s, srv);
        assertTrue(s.rows.isEmpty());
        assertEquals(java.util.Arrays.asList("1", "2", "3"), srv.applied);
    }

    @Test public void batchesLargeQueues() {
        MemStore s = new MemStore(); FakeServer srv = new FakeServer();
        for (int i = 0; i < 120; i++) add(s, String.format("%03d", i));
        Outbox.flush(s, srv);
        assertEquals(3, srv.calls);
        assertEquals("000", srv.applied.get(0));
        assertEquals("119", srv.applied.get(119));
    }
}
