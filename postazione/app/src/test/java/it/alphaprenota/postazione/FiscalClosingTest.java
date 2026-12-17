package it.alphaprenota.postazione;

import org.junit.Test;

import java.io.InputStream;
import java.io.OutputStream;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

import static org.junit.Assert.*;

/** Chiusura Z / lettura X: comandi come AlphaMenu, journal prima dell'invio, esito incerto mai reinviato. */
public class FiscalClosingTest {
    static final class Mem implements FiscalClosing.Store {
        final List<FiscalClosing.Entry> list = new ArrayList<>();
        public List<FiscalClosing.Entry> closings() { return new ArrayList<>(list); }
        public void saveClosing(FiscalClosing.Entry e) { list.removeIf(x -> x.id.equals(e.id)); list.add(FiscalClosing.Entry.of(e.json())); }
    }

    static final class FakeRt implements AxonProtocol.Wire {
        String state = "00/00/00/0/17/0/"; boolean dropOnZ; int completed = 7;
        final List<String> sent = new ArrayList<>(), log;
        FakeRt(List<String> log) { this.log = log; }
        public String request(String p) throws Exception {
            sent.add(p); log.add("cmd:" + p);
            if (p.equals("X/")) return state;
            if (p.equals("i/")) return "00/00/00/a/b/" + completed + "/c/d/e/f/g/h/i/";
            if (p.startsWith("x/")) { if (dropOnZ) throw new java.net.SocketTimeoutException("timeout"); return "00/00/00//"; }
            throw new Exception("comando inatteso " + p);
        }
    }

    @Test public void packetsMatchAlphaMenu() throws Exception {
        assertEquals("x/7//////", FiscalClosing.packet(FiscalClosing.Z));
        assertEquals("x/1//////", FiscalClosing.packet(FiscalClosing.X));
        try { FiscalClosing.packet("Q"); fail(); } catch (Exception expected) {}
    }

    @Test public void zSentAfterJournal() throws Exception {
        List<String> log = new ArrayList<>(); FakeRt rt = new FakeRt(log);
        int before = FiscalClosing.sendDado(rt, FiscalClosing.Z, () -> log.add("journal"));
        assertEquals(17, before);
        assertEquals(java.util.Arrays.asList("X/", "x/7//////"), rt.sent);
        assertTrue(log.indexOf("journal") < log.indexOf("cmd:x/7//////"));
    }

    @Test public void busyRegisterNeverSends() {
        List<String> log = new ArrayList<>(); FakeRt rt = new FakeRt(log); rt.state = "00/00/00/1/17/0/";
        try { FiscalClosing.sendDado(rt, FiscalClosing.Z, () -> log.add("journal")); fail(); }
        catch (Exception e) { assertTrue(e instanceof FiscalErrors.NotSent); }
        assertFalse(log.contains("journal"));
        for (String s : rt.sent) assertFalse(s.startsWith("x/"));
    }

    @Test public void errorCodeOrTimeoutAfterSendIsUncertain() {
        List<String> log = new ArrayList<>(); FakeRt rt = new FakeRt(log); rt.dropOnZ = true;
        try { FiscalClosing.sendDado(rt, FiscalClosing.Z, () -> log.add("journal")); fail(); }
        catch (Exception e) { assertFalse(e instanceof FiscalErrors.NotSent); }
        assertTrue(log.contains("journal"));
        assertEquals(1, Collections.frequency(rt.sent, "x/7//////"));
    }

    @Test public void dcr13CounterRead() throws Exception {
        assertEquals(7, FiscalClosing.dcr13Completed(new FakeRt(new ArrayList<>())));
    }

    FiscalClosing.Entry entry(String kind, String state, String day, int z) {
        FiscalClosing.Entry e = new FiscalClosing.Entry();
        e.id = Crypto.uuid(); e.kind = kind; e.state = state; e.day = day; e.zNumber = z; e.createdAt = System.currentTimeMillis(); e.total = "10.00";
        return e;
    }

    @Test public void guards() throws Exception {
        Mem s = new Mem();
        FiscalClosing.requireCanSend(s, FiscalClosing.Z, "2026-12-17", false);
        s.saveClosing(entry(FiscalClosing.Z, FiscalClosing.DONE, "2026-12-17", 12));
        try { FiscalClosing.requireCanSend(s, FiscalClosing.Z, "2026-12-17", false); fail("doppia Z"); } catch (Exception expected) {}
        FiscalClosing.requireCanSend(s, FiscalClosing.Z, "2026-12-17", true);
        FiscalClosing.requireCanSend(s, FiscalClosing.X, "2026-12-17", false);
        FiscalClosing.requireCanSend(s, FiscalClosing.Z, "2026-12-18", false);
        assertEquals(12, FiscalClosing.lastZNumber(s));
        FiscalClosing.Entry u = entry(FiscalClosing.Z, FiscalClosing.UNCERTAIN, "2026-12-18", 0);
        s.saveClosing(u);
        try { FiscalClosing.requireCanSend(s, FiscalClosing.Z, "2026-12-18", true); fail("incerta blocca"); } catch (Exception expected) {}
        try { FiscalClosing.requireCanSend(s, FiscalClosing.X, "2026-12-18", true); fail("incerta blocca anche X"); } catch (Exception expected) {}
        FiscalClosing.review(s, u.id, true, 13, "Anna");
        assertEquals(FiscalClosing.VERIFIED_DONE, FiscalClosing.Entry.of(s.closings().get(1).json()).state);
        assertEquals(13, FiscalClosing.lastZNumber(s));
        try { FiscalClosing.review(s, u.id, false, 0, "Anna"); fail("già conclusa"); } catch (Exception expected) {}
        try { FiscalClosing.requireCanSend(s, FiscalClosing.Z, "2026-12-18", false); fail("doppia Z dopo verifica"); } catch (Exception expected) {}
    }

    @Test public void summaryWarnsButDoesNotBlockOnUncertainReceipts() {
        String t = ClosingScreen.summary(3, new java.math.BigDecimal("45.00"), 2);
        assertTrue(t.contains("Numero scontrini: 3"));
        assertTrue(t.contains("2 scontrini con esito incerto"));
        assertFalse(ClosingScreen.summary(1, new java.math.BigDecimal("5.00"), 0).contains("ATTENZIONE"));
    }

    /** Fake Axon Dado HTTP (/_io): verifica pacchetti reali via AxonHttpWire e lo snapshot cmd=0. */
    @Test public void overFakeHttpDado() throws Exception {
        List<String> queries = Collections.synchronizedList(new ArrayList<>());
        try (ServerSocket server = new ServerSocket(0)) {
            Thread t = new Thread(() -> {
                for (int i = 0; i < 3; i++) try (Socket c = server.accept()) {
                    InputStream in = c.getInputStream();
                    StringBuilder b = new StringBuilder(); int ch;
                    while ((ch = in.read()) != -1) { b.append((char) ch); if (b.toString().endsWith("\r\n\r\n")) break; }
                    String q = b.toString().split(" ")[1];
                    queries.add(URLDecoder.decode(q, "UTF-8"));
                    String body = q.contains("cmd=0") ? "{\"ej\":{\"lastdoc\":{\"zno\":42,\"docno\":17}}}"
                            : q.contains("pkt=X%2F") ? "{\"response\":\"00/00/00/0/17/0/\"}" : "{\"response\":\"00/00/00//\"}";
                    byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
                    OutputStream out = c.getOutputStream();
                    out.write(("HTTP/1.1 200 OK\r\nContent-Length: " + bytes.length + "\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
                    out.write(bytes); out.flush();
                } catch (Exception ignored) {}
            });
            t.start();
            AxonHttpWire w = new AxonHttpWire("127.0.0.1", server.getLocalPort());
            assertEquals(42, w.snapshot().getJSONObject("ej").getJSONObject("lastdoc").getInt("zno"));
            FiscalClosing.sendDado(w, FiscalClosing.Z, () -> {});
            t.join(5000);
        }
        assertEquals(3, queries.size());
        assertEquals("/_io?cmd=0", queries.get(0));
        assertEquals("/_io?cmd=4&js=1&pkt=X/", queries.get(1));
        assertEquals("/_io?cmd=4&js=1&pkt=x/7//////", queries.get(2));
    }
}
