package it.alphaprenota.postazione;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;

import static org.junit.Assert.*;

/** 0.14.0: annullo con riferimento sul Dado (porting AlphaMenu AxonReferencedVoid), storno vendita al banco, riepilogo chiusura. */
public class ReceiptVoidTest {
    /** Dado G100 simulato con istantanea cmd=0 (matricola, data, ultimo documento). */
    static final class FakeDado implements AxonProtocol.Wire, AxonProtocol.Snapshot {
        int doc = 41, z = 7; String serial = "99MEX012345", date = "19/12/2026"; boolean leaveOpen, noIncrement, originalMissing;
        final List<String> sent = new ArrayList<>(), log;
        FakeDado(List<String> log) { this.log = log; }
        public String request(String p) throws Exception {
            sent.add(p); log.add("cmd:" + p);
            if (p.equals("X/")) return "00/00/00/" + (leaveOpen && sent.stream().anyMatch(s -> s.startsWith("+/")) ? "5" : "0") + "/" + doc + "/0/";
            if (p.startsWith("0/4/")) { if (originalMissing) return "0A/00/00//"; return "00/00/00/2500/0/"; }
            if (p.startsWith("+/1/")) { if (!noIncrement && !leaveOpen) doc++; return "00/00/00//"; }
            if (p.startsWith("{/2/")) return "00/00/00/CARTA/x/x/0/1/x/1000/x/x/0/x/";
            if (p.startsWith("{/")) return "00/00/00/CONTANTI/x/x/0/0/x/1000/x/x/0/x/";
            if (p.startsWith(":/")) return "00/00/00/SERVIZI/1/x/x/x/x/1100/x/";
            if (p.startsWith("3/S/")) return "00/00/00//";
            if (p.startsWith("5/")) { doc++; return "00/00/00//"; }
            throw new Exception("comando inatteso " + p);
        }
        public JSONObject snapshot() throws Exception {
            return new JSONObject().put("device", new JSONObject().put("serial", serial)).put("rtc", new JSONObject().put("date", date))
                    .put("ej", new JSONObject().put("lastdoc", new JSONObject().put("zno", z).put("docno", doc)));
        }
    }

    @Test public void voidPacketAndDates() throws Exception {
        assertEquals("+/1/18122026/7/41////", AxonProtocol.voidPacket(java.time.LocalDate.of(2026, 12, 18), 7, 41));
        assertEquals("2026-12-19", AxonProtocol.date("19/12/2026").toString());
        assertEquals("2026-12-19", AxonProtocol.date("20261219").toString());
        assertEquals("2026-12-19", AxonProtocol.date("191226").toString());
        try { AxonProtocol.voidPacket(java.time.LocalDate.of(2026, 1, 1), 0, 4); fail(); } catch (Exception expected) {}
    }

    @Test public void dadoReceiptKeepsReferenceForVoid() throws Exception {
        List<String> log = new ArrayList<>(); FakeDado rt = new FakeDado(log);
        FiscalProof p = AxonProtocol.emit(rt, new FiscalSale("id", null, "Vendita prodotti", new BigDecimal("25.00"), "CASH", 1, 1, 2), false, () -> {});
        assertEquals("0007-0042", p.documentNumber());
        assertEquals("99MEX012345", p.serial);
        assertEquals("2026-12-19", p.date);
    }

    @Test public void referencedVoidSendsOneCommandAfterJournal() throws Exception {
        List<String> log = new ArrayList<>(); FakeDado rt = new FakeDado(log);
        FiscalProof p = AxonProtocol.voidReceipt(rt, "2026-12-19", 7, 40, "99MEX012345", () -> log.add("journal"));
        assertEquals(42, p.number);
        assertEquals(1, rt.sent.stream().filter(s -> s.startsWith("+/")).count());
        assertTrue(rt.sent.contains("+/1/19122026/7/40////"));
        assertTrue("intento salvato prima dell'annullo", log.indexOf("journal") < log.indexOf("cmd:+/1/19122026/7/40////"));
        assertTrue("originale letto dal giornale prima", log.indexOf("cmd:0/4/7/40/") < log.indexOf("journal"));
    }

    @Test public void voidChecksFailBeforeAnyCommand() {
        for (int k = 0; k < 4; k++) {
            List<String> log = new ArrayList<>(); FakeDado rt = new FakeDado(log);
            String serial = "99MEX012345", date = "2026-12-19"; int z = 7, n = 40;
            if (k == 0) serial = "ALTRA12345";
            if (k == 1) date = "2026-12-20";             // successiva al registratore
            if (k == 2) n = 45;                         // successivo ai contatori
            if (k == 3) rt.originalMissing = true;      // originale non nel giornale
            try { AxonProtocol.voidReceipt(rt, date, z, n, serial, () -> log.add("journal")); fail("caso " + k); }
            catch (Exception e) { assertTrue("caso " + k + ": " + e, e instanceof FiscalErrors.NotSent); }
            assertFalse(log.contains("journal"));
            for (String s : rt.sent) assertFalse(s.startsWith("+/"));
        }
    }

    @Test public void unconfirmedVoidIsUncertain() {
        for (int k = 0; k < 2; k++) {
            List<String> log = new ArrayList<>(); FakeDado rt = new FakeDado(log);
            if (k == 0) rt.noIncrement = true; else rt.leaveOpen = true;
            try { AxonProtocol.voidReceipt(rt, "2026-12-19", 7, 40, "99MEX012345", () -> log.add("journal")); fail(); }
            catch (Exception e) { assertFalse(e instanceof FiscalErrors.NotSent); }
            assertTrue(log.contains("journal"));
        }
    }

    static final class MemStore implements FiscalJournal.Store {
        final List<FiscalJournal.Entry> list = new ArrayList<>();
        public FiscalJournal.Entry entry(String id) { for (FiscalJournal.Entry e : list) if (e.id.equals(id)) return e; return null; }
        public List<FiscalJournal.Entry> all() { return list; }
        public void save(FiscalJournal.Entry e) { list.remove(entry(e.id)); list.add(e); }
    }

    static FiscalJournal.Entry entry(String id, String state, String number) {
        FiscalJournal.Entry e = new FiscalJournal.Entry();
        e.id = id; e.state = state; e.documentNumber = number; e.model = "AXON_DADO"; e.amount = "25.00"; e.method = "CASH"; e.docDate = "2026-12-19"; e.detail = "99MEX012345"; e.saleId = "s1";
        return e;
    }

    @Test public void voidBlockerRules() {
        MemStore s = new MemStore();
        FiscalJournal.Entry o = entry("o", FiscalJournal.EMITTED, "0007-0040");
        s.save(o);
        assertNull(FiscalJournal.voidBlocker(s, o, "AXON_DADO"));
        assertNotNull("DCR13: annullo manuale", FiscalJournal.voidBlocker(s, o, "AXON_DCR13"));
        assertNotNull("numero senza Z", FiscalJournal.voidBlocker(s, entry("x", FiscalJournal.EMITTED, "40"), "AXON_DADO"));
        assertNotNull("non emesso", FiscalJournal.voidBlocker(s, entry("y", FiscalJournal.NOT_SENT, "0007-0040"), "AXON_DADO"));
        assertSame(o, FiscalJournal.ofSale(s, "s1"));
        FiscalJournal.Entry v = entry("v", FiscalJournal.UNCERTAIN, null); v.kind = FiscalJournal.VOID; v.originalId = "o";
        s.save(v);
        assertNotNull("annullo incerto: mai un secondo annullo", FiscalJournal.voidBlocker(s, o, "AXON_DADO"));
        v.state = FiscalJournal.VERIFIED_NOT_EMITTED; s.save(v);
        assertNull("annullo verificato non emesso: si può riprovare", FiscalJournal.voidBlocker(s, o, "AXON_DADO"));
        assertSame("l'annullo non è lo scontrino della vendita", o, FiscalJournal.ofSale(s, "s1"));
    }

    @Test public void closingCountsVoidsAndWarns() {
        List<FiscalJournal.Entry> all = new ArrayList<>();
        long now = System.currentTimeMillis();
        FiscalJournal.Entry a = entry("a", FiscalJournal.EMITTED, "0007-0040"); a.createdAt = now;
        FiscalJournal.Entry b = entry("b", FiscalJournal.EMITTED, "0007-0041"); b.createdAt = now; b.amount = "10.00";
        FiscalJournal.Entry v = entry("v", FiscalJournal.EMITTED, "0007-0042"); v.kind = FiscalJournal.VOID; v.originalId = "b"; v.amount = "10.00"; v.createdAt = now;
        FiscalJournal.Entry u = entry("u", FiscalJournal.UNCERTAIN, null); u.createdAt = now;
        all.add(a); all.add(b); all.add(v); all.add(u);
        ClosingScreen.Receipts r = ClosingScreen.receipts(all, now - 1000, now + 1000);
        assertEquals(2, r.emitted); assertEquals(1, r.voids); assertEquals(1, r.review);
        assertEquals(new BigDecimal("25.00"), r.net());
        List<String> w = ClosingScreen.warnings(3, 1, r, null);
        assertEquals(3, w.size());
        assertTrue(w.get(0).contains("da verificare"));
        assertTrue(ClosingScreen.warnings(0, 0, new ClosingScreen.Receipts(), null).isEmpty());
    }

    @Test public void saleVoidLocalAndCash() throws Exception {
        JSONObject snap = new JSONObject().put("customers", new JSONArray().put(new JSONObject().put("id", "c1").put("name", "Anna").put("points", 20)))
                .put("inventory", new JSONObject().put("products", new JSONArray().put(new JSONObject().put("id", "p1").put("stock", 3))));
        JSONArray lines = new JSONArray().put(new JSONObject().put("productId", "p1").put("quantity", 2).put("unitPrice", "3.00"));
        LocalApply.apply(snap, "sale.quick", new JSONObject().put("saleId", "s1").put("method", "CASH").put("customerId", "c1").put("total", "6.00").put("lines", lines), null);
        assertEquals(1, snap.getJSONObject("inventory").getJSONArray("products").getJSONObject(0).getInt("stock"));
        JSONObject sale = snap.getJSONArray("counterSales").getJSONObject(0);
        assertEquals("Anna", sale.getString("customerName"));
        assertTrue(sale.getBoolean("local"));
        // replay della stessa operazione: nessuna seconda riga nello storico
        LocalApply.apply(snap, "sale.quick", new JSONObject().put("saleId", "s1").put("method", "CASH").put("total", "6.00").put("lines", lines), null);
        assertEquals(1, snap.getJSONArray("counterSales").length());
        snap.getJSONObject("inventory").getJSONArray("products").getJSONObject(0).put("stock", 1); // il replay avviene su un'istantanea nuova
        sale.put("fidelityPoints", 6);
        LocalApply.apply(snap, "sale.void", new JSONObject().put("saleId", "s1").put("reason", "Reso"), null);
        assertEquals(3, snap.getJSONObject("inventory").getJSONArray("products").getJSONObject(0).getInt("stock"));
        assertFalse(sale.isNull("voidedAt"));
        assertEquals(14, snap.getJSONArray("customers").getJSONObject(0).getInt("points"));
        // secondo storno: nessun effetto
        LocalApply.apply(snap, "sale.void", new JSONObject().put("saleId", "s1").put("reason", "Reso"), null);
        assertEquals(3, snap.getJSONObject("inventory").getJSONArray("products").getJSONObject(0).getInt("stock"));
        CashLog.Entry c = CashLog.entry("sale.void", new JSONObject().put("saleId", "s1"), new JSONObject().put("method", "CARD").put("refundToCustomer", "6.00"), null);
        assertEquals(CashLog.STORNO, c.kind); assertEquals("CARD", c.method); assertEquals("-6.00", c.amount);
        assertTrue(ReceiptsScreen.outcome(new JSONObject().put("refundToCustomer", "6.00").put("method", "CASH").put("restocked", 2).put("pointsRemoved", 6)).contains("Punti Fidelity tolti: 6"));
    }
}
