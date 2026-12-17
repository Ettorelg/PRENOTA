package it.alphaprenota.postazione;

import org.json.JSONObject;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;

import static org.junit.Assert.*;

/**
 * Scontrino con parte prepagata online (Stripe, app 0.12.0): totale = intero servizio, prima riga di pagamento
 * elettronica (totalizzatore carta, PE) per il prepagato, poi l'incasso in cassa.
 */
@RunWith(RobolectricTestRunner.class)
public class OnlinePrepaidReceiptTest {
    /** Registratore simulato: il documento si chiude (numero +1) solo quando i pagamenti coprono il totale. */
    static final class SplitRt implements AxonProtocol.Wire {
        int doc = 10; BigDecimal total = BigDecimal.ZERO, paid = BigDecimal.ZERO; final List<String> sent = new ArrayList<>();
        public String request(String p) throws Exception {
            sent.add(p);
            if (p.equals("X/")) return "00/00/00/0/" + doc + "/0/";
            if (p.startsWith("{/1/")) return "00/00/00/CONTANTI/x/x/0/0/x/1000/x/x/0/x/";
            if (p.startsWith("{/2/")) return "00/00/00/CARTA/x/x/0/1/x/1000/x/x/0/x/";
            if (p.startsWith(":/")) return "00/00/00/SERVIZI/1/x/x/x/x/1100/x/";
            if (p.startsWith("3/S/")) { total = new BigDecimal(p.split("/")[5]); return "00/00/00//"; }
            if (p.startsWith("5/")) { paid = paid.add(new BigDecimal(p.split("/")[2])); if (paid.compareTo(total) >= 0) doc++; return "00/00/00//"; }
            throw new Exception("comando inatteso " + p);
        }
    }

    static FiscalSale sale(String collected, String prepaid, String method) {
        return new FiscalSale("id", "app", "Colore", new BigDecimal(collected), new BigDecimal(prepaid), method, 1, 1, 2);
    }

    @Test public void depositPlusCashBalance() throws Exception {
        SplitRt rt = new SplitRt();
        FiscalProof proof = AxonProtocol.emit(rt, sale("40.00", "20.00", "CASH"), false, () -> {});
        assertEquals(11, proof.number);
        assertTrue("riga di vendita per l'intero servizio", rt.sent.contains("3/S/Colore//1/60.00/1/////"));
        int electronic = rt.sent.indexOf("5/2/20.00////PE///"), cash = rt.sent.indexOf("5/1/40.00////PC///");
        assertTrue(electronic > 0 && cash > electronic);
        assertTrue("verifica anche il totalizzatore elettronico", rt.sent.contains("{/2/"));
    }

    @Test public void fullyPrepaidIsAllElectronic() throws Exception {
        SplitRt rt = new SplitRt();
        AxonProtocol.emit(rt, sale("0.00", "60.00", "CASH"), false, () -> {});
        assertTrue(rt.sent.contains("3/S/Colore//1/60.00/1/////"));
        assertEquals(Collections.singletonList("5/2/60.00////PE///"), payments(rt));
        assertFalse("nessun totalizzatore contanti", rt.sent.contains("{/1/"));
    }

    @Test public void depositPlusCardDcr13() {
        assertEquals(Arrays.asList("5/2/15.00////", "5/2/35.00////"), AxonProtocol.paymentPackets(sale("35.00", "15.00", "CARD"), true));
    }

    @Test public void withoutPrepaidUnchanged() {
        assertEquals(Collections.singletonList("5/1/25.00////PC///"), AxonProtocol.paymentPackets(new FiscalSale("i", "a", "x", new BigDecimal("25"), "CASH", 1, 1, 2), false));
    }

    @Test public void zeroTotalRejected() {
        try { sale("0.00", "0.00", "CASH").validate(99); fail(); } catch (Exception e) { assertEquals("Importo non valido", e.getMessage()); }
    }

    @Test public void prepaidIncludedOnlyOnce() {
        BigDecimal online = new BigDecimal("20.00");
        assertEquals(new BigDecimal("20.00"), FiscalSale.prepaidToInclude(online, new ArrayList<>(), "app"));
        FiscalJournal.Entry notSent = entry("app", FiscalJournal.NOT_SENT, "20.00");
        assertEquals("un tentativo non inviato non conta", new BigDecimal("20.00"), FiscalSale.prepaidToInclude(online, Collections.singletonList(notSent), "app"));
        for (String state : new String[]{FiscalJournal.EMITTED, FiscalJournal.STARTED, FiscalJournal.UNCERTAIN, FiscalJournal.VERIFIED_EMITTED})
            assertEquals(state, BigDecimal.ZERO, FiscalSale.prepaidToInclude(online, Collections.singletonList(entry("app", state, "20.00")), "app"));
        assertEquals("altro appuntamento", new BigDecimal("20.00"), FiscalSale.prepaidToInclude(online, Collections.singletonList(entry("other", FiscalJournal.EMITTED, "20.00")), "app"));
        assertEquals("scontrino senza prepagato", new BigDecimal("20.00"), FiscalSale.prepaidToInclude(online, Collections.singletonList(entry("app", FiscalJournal.EMITTED, null)), "app"));
        assertEquals(BigDecimal.ZERO, FiscalSale.prepaidToInclude(BigDecimal.ZERO, new ArrayList<>(), "app"));
    }

    @Test public void onlineLabel() throws Exception {
        JSONObject a = new JSONObject().put("onlinePaymentStatus", "PAID").put("onlinePaid", "20.00").put("total", "60.00").put("amountPaid", "20.00");
        String label = Labels.onlinePayment(a);
        assertTrue(label, label.startsWith("Pagato online ") && label.contains("20,00") && label.contains("Da saldare") && label.contains("40,00"));
        assertNull(Labels.onlinePayment(new JSONObject().put("total", "10.00")));
        assertEquals("In attesa di pagamento online", Labels.onlinePayment(new JSONObject().put("onlinePaymentStatus", "PENDING")));
    }

    static List<String> payments(SplitRt rt) { List<String> out = new ArrayList<>(); for (String s : rt.sent) if (s.startsWith("5/")) out.add(s); return out; }

    static FiscalJournal.Entry entry(String appointmentId, String state, String prepaid) {
        FiscalJournal.Entry e = new FiscalJournal.Entry(); e.appointmentId = appointmentId; e.state = state; e.prepaid = prepaid; e.amount = "0.00"; return e;
    }
}
