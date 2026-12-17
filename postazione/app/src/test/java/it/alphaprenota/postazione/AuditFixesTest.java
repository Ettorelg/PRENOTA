package it.alphaprenota.postazione;

import org.json.JSONObject;
import org.junit.Test;

import java.util.ArrayList;
import java.util.List;

import static org.junit.Assert.*;

/** Cassa separata da consumo buoni, attesa PIN, storni, URL aggiornamenti solo https. */
public class AuditFixesTest {
    @Test public void cashSummarySeparatesCollectedFromVouchers() throws Exception {
        List<String[]> rows = new ArrayList<>();
        rows.add(new String[]{"30.00", "CASH", "op", "t", "a1", CashLog.INCASSO});
        rows.add(new String[]{"20.00", "CARD", "op", "t", null, CashLog.VENDITA});
        rows.add(new String[]{"15.00", "GIFT_CARD", "op", "t", "a2", CashLog.BUONO});
        rows.add(new String[]{"10.00", "PACKAGE", "op", "t", "a3", CashLog.BUONO});
        rows.add(new String[]{"-5.00", "CASH", "op", "t", null, CashLog.STORNO});
        CashLog.Summary s = CashLog.summarize(rows);
        assertEquals("45.00", s.collectedTotal.toPlainString());
        assertEquals("25.00", s.collected.get("CASH").toPlainString());
        assertEquals("25.00", s.voucherTotal.toPlainString());
        assertEquals("20.00", s.sales.toPlainString());
        assertEquals("5.00", s.reversals.toPlainString());
    }

    @Test public void cashEntriesByOperation() throws Exception {
        CashLog.Entry e = CashLog.entry("giftcard.pay", new JSONObject("{\"amount\":\"12.00\",\"appointmentId\":\"a\"}"), null, "PREPAID");
        assertEquals(CashLog.BUONO, e.kind); assertEquals("PREPAID", e.method);
        assertNull(CashLog.entry("package.consume", new JSONObject("{}"), new JSONObject("{\"covered\":\"0\"}"), null));
        CashLog.Entry r = CashLog.entry("payment.reverse", new JSONObject("{}"), new JSONObject("{\"method\":\"CASH\",\"amount\":\"8.00\"}"), null);
        assertEquals(CashLog.STORNO, r.kind); assertEquals("-8.00", r.amount);
    }

    @Test public void pinBackoffGrows() {
        assertEquals(0, PinGuard.lockMillis(4));
        assertEquals(30_000L, PinGuard.lockMillis(5));
        assertEquals(60_000L, PinGuard.lockMillis(6));
        assertEquals(15 * 60_000L, PinGuard.lockMillis(40));
        assertEquals(2, PinGuard.waitSeconds(1_500, 0));
        assertEquals(0, PinGuard.waitSeconds(0, 10));
    }

    @Test public void reversalRulesAndOutcome() throws Exception {
        assertTrue(ReversalScreens.reversible(new JSONObject("{\"amount\":\"10.00\",\"reversedAt\":null,\"reversalOf\":null}")));
        assertFalse(ReversalScreens.reversible(new JSONObject("{\"amount\":\"10.00\",\"reversedAt\":\"2026-01-01\"}")));
        assertFalse(ReversalScreens.reversible(new JSONObject("{\"amount\":\"-10.00\"}")));
        String o = ReversalScreens.outcome(new JSONObject("{\"refundToCustomer\":\"10.00\",\"amountPaid\":\"0.00\",\"fiscalAction\":\"VOID\"}"));
        assertTrue(o.contains("Restituisci")); assertTrue(o.contains("registratore"));
    }

    @Test public void updaterAcceptsOnlyHttps() {
        assertTrue(AppUpdate.isAllowedUrl("https://prenota.example.it/a.apk"));
        assertTrue(AppUpdate.isAllowedUrl("http://127.0.0.1:8080/a.apk"));
        assertFalse(AppUpdate.isAllowedUrl("http://prenota.example.it/a.apk"));
        assertFalse(AppUpdate.isAllowedUrl("ftp://x/a.apk"));
    }
}
