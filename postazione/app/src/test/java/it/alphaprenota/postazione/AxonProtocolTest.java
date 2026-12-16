package it.alphaprenota.postazione;

import org.junit.Test;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;

import static org.junit.Assert.*;

/** Registratore simulato: verifica che nessuna vendita parta se i controlli falliscono e che il journal venga scritto prima. */
public class AxonProtocolTest {
    static final class FakeRt implements AxonProtocol.Wire {
        int doc = 41; boolean badTender, dropAfterSale; final List<String> sent = new ArrayList<>(); final List<String> log;
        FakeRt(List<String> log) { this.log = log; }
        public String request(String p) throws Exception {
            sent.add(p); log.add("cmd:" + p.substring(0, Math.min(3, p.length())));
            if (p.equals("X/")) return "00/00/00/0/" + doc + "/0/";
            if (p.startsWith("{/")) return badTender ? "00/00/00/X/x/x/0/9/x/00/x/x/0/x/" : "00/00/00/CONTANTI/x/x/0/0/x/1000/x/x/0/x/";
            if (p.startsWith(":/")) return "00/00/00/SERVIZI/1/x/x/x/x/1100/x/";
            if (p.startsWith("3/S/")) { if (dropAfterSale) throw new java.io.IOException("timeout"); return "00/00/00//"; }
            if (p.startsWith("5/")) { doc++; return "00/00/00//"; }
            throw new Exception("comando inatteso " + p);
        }
    }

    FiscalSale sale() { return new FiscalSale("id", "app", "Taglio donna è/bello", new BigDecimal("25.00"), "CASH", 1, 1, 2); }

    @Test public void emitsAndConfirmsNumber() throws Exception {
        List<String> log = new ArrayList<>(); FakeRt rt = new FakeRt(log);
        FiscalProof p = AxonProtocol.emit(rt, sale(), false, () -> log.add("journal"));
        assertEquals(42, p.number);
        assertTrue(rt.sent.contains("3/S/Taglio donna e-bello//1/25.00/1/////"));
        assertTrue(rt.sent.contains("5/1/25.00////PC///"));
        assertTrue("journal prima della vendita", log.indexOf("journal") < log.indexOf("cmd:3/S"));
    }

    @Test public void incompatibleTenderNeverSends() {
        List<String> log = new ArrayList<>(); FakeRt rt = new FakeRt(log); rt.badTender = true;
        try { AxonProtocol.emit(rt, sale(), false, () -> log.add("journal")); fail(); }
        catch (Exception e) { assertTrue(e instanceof FiscalErrors.NotSent); }
        assertFalse(log.contains("journal"));
        for (String s : rt.sent) assertFalse(s.startsWith("3/"));
    }

    @Test public void failureAfterSaleIsUncertain() {
        List<String> log = new ArrayList<>(); FakeRt rt = new FakeRt(log); rt.dropAfterSale = true;
        try { AxonProtocol.emit(rt, sale(), false, () -> log.add("journal")); fail(); }
        catch (Exception e) { assertFalse(e instanceof FiscalErrors.NotSent); }
        assertTrue(log.contains("journal"));
    }

    @Test public void dcr13PaymentPacketHasNoSuffix() throws Exception {
        assertEquals("5/2/25.00////", AxonProtocol.paymentPacket(new FiscalSale("i", "a", "x", new BigDecimal("25"), "CARD", 1, 1, 2), true));
    }
}
