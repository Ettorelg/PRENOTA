package it.alphaprenota.postazione;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.annotation.Config;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;

import static it.alphaprenota.postazione.UiSmokeTest.j;
import static org.junit.Assert.*;
import static org.robolectric.Shadows.shadowOf;

/**
 * 0.14.1 / API v12: scontrino acconto dei pagamenti online alla prima occasione (decisione del commercialista 2026-12-19).
 * Registratore Dado simulato e server simulato (presa in carico exactly-once).
 */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = 34)
public class OnlineAccontoTest {
    Engine engine;
    final List<String> log = new ArrayList<>();
    ReceiptVoidTest.FakeDado dado;
    final List<JSONObject> serverOps = new ArrayList<>();
    String claimError; boolean offline;

    static JSONObject acconto(String id, String amount) throws Exception {
        return j("appointmentId", id, "customerName", "Anna Rossi", "serviceName", "Piega", "appointmentStatus", "BOOKED", "amount", amount,
                "description", "Acconto prenotazione Piega del 24/12/2026", "paidAt", java.time.Instant.now().toString(), "claimedBy", JSONObject.NULL, "claimedByName", JSONObject.NULL);
    }

    @Before public void setUp() throws Exception {
        JSONObject snap = UiSmokeTest.snapshot().put("apiVersion", 12)
                .put("fiscal", j("model", "AXON_DADO", "host", "192.168.1.50", "port", 80, "vatCode", "1", "verified", true))
                .put("onlineAcconti", new JSONArray().put(acconto("a1", "15.00")))
                .put("onlineVoidTasks", new JSONArray());
        JSONObject a1 = snap.getJSONArray("appointments").getJSONObject(0);
        a1.put("onlinePaymentStatus", "PAID").put("onlinePaid", "15.00").put("onlineToFiscalize", "15.00").put("amountPaid", "15.00");
        engine = UiSmokeTest.seed(snap);
        dado = new ReceiptVoidTest.FakeDado(log);
        Engine.testWire = dado;
        Api.testTransport = (method, path, body) -> {
            if (offline) throw new java.io.IOException("offline");
            JSONArray results = new JSONArray();
            JSONArray ops = body == null ? new JSONArray() : body.optJSONArray("operations");
            for (int i = 0; ops != null && i < ops.length(); i++) {
                JSONObject op = ops.getJSONObject(i);
                synchronized (serverOps) { serverOps.add(op); }
                log.add("op:" + op.getString("type"));
                if ("online.fiscal.claim".equals(op.getString("type"))) {
                    if (claimError != null) results.put(j("id", op.get("id"), "ok", false, "error", claimError, "retry", false));
                    else results.put(j("id", op.get("id"), "ok", true, "result", j("appointmentId", op.getJSONObject("data").getString("appointmentId"), "claimed", true,
                            "amount", "15.00", "description", "Acconto prenotazione Piega del 24/12/2026", "receiptText", "Acconto 24/12/26 Piega")));
                } else results.put(j("id", op.get("id"), "ok", true));
            }
            return j("results", results);
        };
    }

    @After public void tearDown() { Engine.testWire = null; Api.testTransport = null; Engine.resetForTests(); }

    void idle() { shadowOf(android.os.Looper.getMainLooper()).idle(); }

    /** Attende la fine delle operazioni fiscali (thread dedicato) e consegna i callback. */
    void settle() throws Exception {
        java.lang.reflect.Field f = Engine.class.getDeclaredField("fiscalRunning"); f.setAccessible(true);
        java.util.concurrent.atomic.AtomicInteger running = (java.util.concurrent.atomic.AtomicInteger) f.get(engine);
        for (int i = 0; i < 500; i++) {
            idle();
            if (running.get() == 0) { Thread.sleep(5); idle(); return; }
            Thread.sleep(10);
        }
        fail("operazione fiscale non terminata");
    }

    List<String> commands() { List<String> out = new ArrayList<>(); for (String s : dado.sent) out.add(s); return out; }

    FiscalJournal.Entry accontoEntry() { for (FiscalJournal.Entry e : engine.db.all()) if (e.isAcconto()) return e; return null; }

    JSONObject queued(String type) {
        for (Outbox.Op op : engine.db.pending(100)) if (op.type.equals(type)) return op.data;
        return null;
    }

    @Test public void autoEmitsAccontoOnceAsElectronicPayment() throws Exception {
        assertEquals(1, engine.accontiToFiscalize().size());
        assertNotNull(HomeScreen.fiscalBadge(engine));
        engine.autoFiscalizeAcconti();
        settle();
        FiscalJournal.Entry e = accontoEntry();
        assertNotNull(e);
        assertEquals(e.detail, FiscalJournal.EMITTED, e.state);
        assertEquals("0.00", e.amount); assertEquals("15.00", e.prepaid);
        assertTrue(commands().toString(), commands().contains("3/S/Acconto 24-12-26 Piega//1/15.00/1/////"));
        assertTrue(commands().contains("5/2/15.00////PE///"));
        assertTrue("presa in carico prima del primo comando", log.indexOf("op:online.fiscal.claim") < log.indexOf("cmd:3/S/Acconto 24-12-26 Piega//1/15.00/1/////"));
        JSONObject outcome = queued("fiscal.receipt");
        assertNotNull(outcome);
        assertEquals("ACCONTO", outcome.getString("kind"));
        assertEquals("15.00", outcome.getString("amount"));
        assertEquals("a1", outcome.getString("appointmentId"));
        assertFalse("non è un prepagato in cassa", outcome.has("prepaidOnline"));
        // istantanea non ancora aggiornata: il registro locale impedisce un secondo scontrino
        assertTrue(engine.accontiToFiscalize().isEmpty());
        int sent = dado.sent.size();
        engine.autoFiscalizeAcconti(); settle();
        assertEquals(sent, dado.sent.size());
        // in cassa: lo scontrino copre solo il resto, niente parte online
        assertEquals(BigDecimal.ZERO, engine.prepaidToFiscalize("a1"));
        assertEquals(new BigDecimal("15.00"), engine.accontoFiscalized(engine.find("appointments", "a1")));
        // riepilogo chiusura: acconto nel totale scontrini, come elettronico
        long now = System.currentTimeMillis();
        ClosingScreen.Receipts r = ClosingScreen.receipts(engine.db.all(), now - 60_000, now + 60_000);
        assertEquals(1, r.acconti); assertEquals(new BigDecimal("15.00"), r.accontiAmount); assertEquals(new BigDecimal("15.00"), r.emittedAmount);
    }

    @Test public void claimRefusedOrOfflineSendsNothing() throws Exception {
        claimError = "Scontrino dell'acconto in emissione su un'altra postazione.";
        engine.autoFiscalizeAcconti(); settle();
        assertTrue(dado.sent.isEmpty());
        assertNull(accontoEntry());
        claimError = null; offline = true;
        final Exception[] err = {null};
        engine.emitAcconto(engine.accontiToFiscalize().get(0), (x, ex) -> err[0] = ex);
        settle();
        assertTrue(dado.sent.isEmpty());
        assertNotNull(err[0]);
        assertTrue(err[0].getMessage(), err[0].getMessage().contains("connessione"));
    }

    @Test public void claimedElsewhereIsSkippedAndNeedsPermission() throws Exception {
        engine.items("onlineAcconti").get(0).put("claimedBy", "dev2").put("claimedByName", "Cassa 2");
        engine.autoFiscalizeAcconti(); settle();
        assertTrue(dado.sent.isEmpty());
        engine.items("onlineAcconti").get(0).put("claimedBy", JSONObject.NULL);
        engine.login(j("id", "op2", "name", "Agenda", "permissions", new JSONArray().put("agenda.edit"), "admin", false));
        engine.autoFiscalizeAcconti(); settle();
        assertTrue("senza cassa.fiscale nessuna emissione automatica", dado.sent.isEmpty());
    }

    @Test public void cassaFallbackWholeReceiptClaimsAndMarksAcconto() throws Exception {
        assertEquals(new BigDecimal("15.00"), engine.prepaidToFiscalize("a1"));
        engine.emitReceipt("a1", "Piega", new BigDecimal("18.00"), new BigDecimal("15.00"), "CASH", null);
        settle();
        assertTrue(log.contains("op:online.fiscal.claim"));
        assertTrue(commands().contains("3/S/Piega//1/33.00/1/////"));
        assertTrue(commands().contains("5/2/15.00////PE///"));
        JSONObject outcome = queued("fiscal.receipt");
        assertEquals("15.00", outcome.getString("prepaidOnline"));
        assertFalse(outcome.has("kind") && "ACCONTO".equals(outcome.getString("kind")));
        assertTrue("acconto documentato dallo scontrino in cassa: mai una seconda volta", engine.accontiToFiscalize().isEmpty());
    }

    @Test public void cassaFallbackRefusedWhenAccontoAlreadyFiscalized() throws Exception {
        claimError = "Pagamento online già scontrinato.";
        final Exception[] err = {null};
        engine.emitReceipt("a1", "Piega", new BigDecimal("18.00"), new BigDecimal("15.00"), "CASH", (x, ex) -> err[0] = ex);
        settle();
        assertTrue(dado.sent.isEmpty());
        assertTrue(err[0].getMessage(), err[0].getMessage().contains("solo il resto"));
    }

    @Test public void cassaFallbackOfflineStillEmits() throws Exception {
        offline = true;
        engine.emitReceipt("a1", "Piega", new BigDecimal("18.00"), new BigDecimal("15.00"), "CASH", null);
        settle();
        assertTrue(commands().contains("5/2/15.00////PE///"));
    }

    @Test public void serverFieldDrivesCassaRemainder() throws Exception {
        JSONObject a1 = engine.find("appointments", "a1");
        a1.put("onlineToFiscalize", "0.00").put("onlineAccontoFiscalized", "15.00").put("onlineAccontoDocument", "0012-0034");
        assertEquals(BigDecimal.ZERO.setScale(0), engine.prepaidToFiscalize("a1").setScale(0));
        assertEquals(new BigDecimal("15.00"), engine.accontoFiscalized(a1));
        assertEquals("0012-0034", engine.accontoDocument(a1));
    }

    @Test public void voidTaskAutomaticOnDadoThenRetainedReissued() throws Exception {
        engine.autoFiscalizeAcconti(); settle();
        FiscalJournal.Entry o = accontoEntry();
        assertNotNull(o.documentNumber);
        engine.snapshot().put("onlineAcconti", new JSONArray());
        engine.snapshot().put("onlineVoidTasks", new JSONArray().put(j("appointmentId", "a1", "customerName", "Anna Rossi", "document", o.documentNumber, "documentDate", o.docDate,
                "amount", "15.00", "retained", "5.00")));
        assertEquals(o.id, engine.accontoReceipt("a1", o.documentNumber).id);
        assertNull("Dado con riferimento: annullo automatico possibile", FiscalJournal.voidBlocker(engine.db, o, "AXON_DADO"));
        engine.voidReceipt(o.id, null); settle();
        FiscalJournal.Entry v = FiscalJournal.voidOf(engine.db, o.id);
        assertEquals(FiscalJournal.EMITTED, v.state);
        assertEquals("15.00", v.amount);
        JSONObject out = null;
        for (Outbox.Op op : engine.db.pending(100)) if (op.type.equals("fiscal.receipt") && "VOID".equals(op.data.optString("kind"))) out = op.data;
        assertNotNull(out);
        assertEquals("a1", out.getString("onlineAppointmentId"));
        assertEquals(o.documentNumber, out.getString("originalDocument"));
        // il server rimette in lista il trattenuto: il registro locale non lo blocca più (originale annullato)
        engine.snapshot().put("onlineAcconti", new JSONArray().put(acconto("a1", "5.00")));
        assertEquals(1, engine.accontiToFiscalize().size());
    }

    @Test public void voidTaskManualRecordsLocalVoid() throws Exception {
        engine.autoFiscalizeAcconti(); settle();
        FiscalJournal.Entry o = accontoEntry();
        engine.snapshot().put("onlineVoidTasks", new JSONArray().put(j("appointmentId", "a1", "document", o.documentNumber, "documentDate", o.docDate, "amount", "15.00", "retained", "0.00")));
        final JSONObject[] res = {null};
        engine.markOnlineVoidDone("a1", null, (r, ex) -> res[0] = r);
        for (int i = 0; i < 200 && res[0] == null; i++) { Thread.sleep(10); idle(); }
        assertNotNull(res[0]);
        assertTrue(log.contains("op:online.void.done"));
        FiscalJournal.Entry v = FiscalJournal.voidOf(engine.db, o.id);
        assertNotNull(v);
        assertEquals(FiscalJournal.VERIFIED_EMITTED, v.state);
    }

    @Test public void prepaidToIncludeSkipsVoidedAcconto() {
        List<FiscalJournal.Entry> j = new ArrayList<>();
        FiscalJournal.Entry a = OnlinePrepaidReceiptTest.entry("app", FiscalJournal.EMITTED, "15.00"); a.id = "o"; a.kind = FiscalJournal.ACCONTO;
        j.add(a);
        assertEquals(BigDecimal.ZERO, FiscalSale.prepaidToInclude(new BigDecimal("5.00"), j, "app"));
        FiscalJournal.Entry v = OnlinePrepaidReceiptTest.entry("app", FiscalJournal.UNCERTAIN, null); v.id = "v"; v.kind = FiscalJournal.VOID; v.originalId = "o";
        j.add(v);
        assertEquals("annullo incerto: prudenza, nessuna riemissione", BigDecimal.ZERO, FiscalSale.prepaidToInclude(new BigDecimal("5.00"), j, "app"));
        v.state = FiscalJournal.EMITTED;
        assertEquals(new BigDecimal("5.00"), FiscalSale.prepaidToInclude(new BigDecimal("5.00"), j, "app"));
    }

    @Test public void closingWarnsAboutPendingAcconti() {
        List<String> w = ClosingScreen.warnings(0, 0, new ClosingScreen.Receipts(), null, 2, 1);
        assertEquals(2, w.size());
        assertTrue(w.get(0).contains("2 acconti online da scontrinare"));
        assertTrue(w.get(1).contains("annullo"));
    }

    /** 0.14.2: un tentativo automatico non riuscito conserva il motivo (registro e schermata Scontrini). */
    @Test public void autoAttemptFailureKeepsReason() throws Exception {
        claimError = "Presa in carico rifiutata dal server";
        engine.autoFiscalizeAcconti(); settle();
        assertNull(accontoEntry());
        assertTrue(engine.lastAccontoError("a1").contains("Presa in carico rifiutata"));
        claimError = null;
        Engine.testWire = p -> { throw new java.net.ConnectException("failed to connect to /192.168.1.50 (port 80) after 5000ms"); };
        engine.autoFiscalizeAcconti(); settle();
        FiscalJournal.Entry e = accontoEntry();
        assertEquals("connessione fallita = non inviato, mai incerto", FiscalJournal.NOT_SENT, e.state);
        assertTrue(e.detail, e.detail.contains("failed to connect"));
        assertTrue(engine.lastAccontoError("a1").contains("failed to connect"));
        Engine.testWire = dado;
        engine.autoFiscalizeAcconti(); settle();
        assertNull("emesso: motivo rimosso", engine.lastAccontoError("a1"));
    }
}
