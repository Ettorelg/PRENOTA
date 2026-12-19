package it.alphaprenota.postazione;

import org.junit.After;
import org.junit.Before;
import org.junit.Test;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.ConnectException;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.Assert.*;

/** 0.14.2 (prova reale Axon Dado): si ritenta SOLO l'apertura della connessione, mai dopo aver scritto il comando. */
public class AxonHttpWireRetryTest {
    ServerSocket server;
    final AtomicInteger connectCalls = new AtomicInteger(), accepted = new AtomicInteger(), requests = new AtomicInteger();
    volatile boolean respond = true;

    @Before public void setUp() throws Exception {
        server = new ServerSocket(0, 10, java.net.InetAddress.getLoopbackAddress());
        Thread t = new Thread(() -> {
            while (!server.isClosed()) {
                try (Socket s = server.accept()) {
                    accepted.incrementAndGet();
                    InputStream in = s.getInputStream();
                    StringBuilder sb = new StringBuilder();
                    int b; while (!sb.toString().endsWith("\r\n\r\n") && (b = in.read()) >= 0) sb.append((char) b);
                    if (sb.toString().startsWith("GET /_io?")) requests.incrementAndGet();
                    if (!respond) { Thread.sleep(1500); continue; } // nessuna risposta: timeout di lettura dopo la scrittura
                    String body = "{\"response\":\"00/00/00/ok/\"}";
                    OutputStream out = s.getOutputStream();
                    out.write(("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: " + body.length() + "\r\nConnection: close\r\n\r\n" + body).getBytes(StandardCharsets.US_ASCII));
                    out.flush();
                } catch (Exception ignored) { }
            }
        });
        t.setDaemon(true); t.start();
        AxonHttpWire.CONNECT_RETRY_PAUSE_MS = 10;
        AxonHttpWire.CONNECT_TIMEOUT_MS = 1000;
        AxonHttpWire.READ_TIMEOUT_MS = 300;
    }

    @After public void tearDown() throws Exception {
        server.close();
        AxonHttpWire.CONNECTOR = AxonHttpWire.DEFAULT_CONNECTOR;
        AxonHttpWire.CONNECT_ATTEMPTS = 3; AxonHttpWire.CONNECT_TIMEOUT_MS = 5000; AxonHttpWire.CONNECT_RETRY_PAUSE_MS = 800; AxonHttpWire.READ_TIMEOUT_MS = 35000;
    }

    /** I primi {@code failures} tentativi falliscono come il Dado dopo un periodo fermo, poi connessione reale. */
    void failFirst(int failures) {
        AxonHttpWire.CONNECTOR = (s, a, timeout) -> {
            if (connectCalls.incrementAndGet() <= failures) throw new ConnectException("failed to connect to " + a + " after " + timeout + "ms");
            s.connect(a, timeout);
        };
    }

    AxonHttpWire wire() throws Exception { return new AxonHttpWire("127.0.0.1", server.getLocalPort()); }

    @Test public void retriesConnectThenSendsOnce() throws Exception {
        failFirst(2);
        assertEquals("00/00/00/ok/", wire().request("X/"));
        assertEquals(3, connectCalls.get());
        assertEquals(1, accepted.get());
        assertEquals(1, requests.get());
    }

    @Test public void allConnectAttemptsFailNothingSent() throws Exception {
        failFirst(10);
        try { wire().request("X/"); fail(); }
        catch (IOException e) { assertTrue(e instanceof ConnectException); }
        assertEquals(AxonHttpWire.CONNECT_ATTEMPTS, connectCalls.get());
        assertEquals(0, accepted.get());
        assertEquals(0, requests.get());
    }

    @Test public void noRetryAfterWrite() throws Exception {
        failFirst(0);
        respond = false;
        try { wire().request("3/S/Vendita//1/10.00/1/////"); fail(); }
        catch (java.net.SocketTimeoutException expected) { }
        Thread.sleep(200);
        assertEquals("una sola connessione", 1, connectCalls.get());
        assertEquals("un solo comando scritto", 1, requests.get());
    }

    @Test public void interruptedDuringPauseStopsRetrying() throws Exception {
        failFirst(10);
        AxonHttpWire.CONNECT_RETRY_PAUSE_MS = 5000;
        Thread.currentThread().interrupt();
        try { wire().request("X/"); fail(); }
        catch (ConnectException expected) { }
        finally { assertTrue(Thread.interrupted()); }
        assertEquals(1, connectCalls.get());
        assertEquals(0, requests.get());
    }
}
