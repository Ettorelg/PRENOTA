package it.alphaprenota.postazione;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.EOFException;
import java.io.IOException;
import java.io.InputStream;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.net.URLEncoder;
import java.nio.ByteBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

/**
 * Axon Dado RT G100 via HTTP (GET /_io?cmd=4&js=1&pkt=...). Porting di AlphaMenu AxonSingleRequest:
 * socket grezzo con UNA sola scrittura per comando (HttpURLConnection può ripetere in silenzio una GET).
 */
public final class AxonHttpWire implements AxonProtocol.Wire, AxonProtocol.Snapshot {
    static final int LIMIT = 65536;
    private final String host;
    private final int port;

    public AxonHttpWire(String host, int port) throws Exception {
        if (host == null || host.trim().isEmpty() || port < 1 || port > 65535) throw new FiscalErrors.NotSent(new Exception("Indirizzo registratore non valido"));
        InetAddress a = InetAddress.getByName(host.trim());
        if (!(a.isSiteLocalAddress() || a.isLinkLocalAddress() || a.isLoopbackAddress()))
            throw new FiscalErrors.NotSent(new Exception("Il registratore deve essere sulla rete locale"));
        this.host = host.trim();
        this.port = port;
    }

    @Override
    public String request(String packet) throws Exception {
        return get("cmd=4&js=1&pkt=" + URLEncoder.encode(packet, "UTF-8").replace("+", "%20")).getString("response");
    }

    /** Istantanea in sola lettura (GET /_io?cmd=0, come AlphaMenu Axon.request(config,null)): ej.lastdoc.{zno,docno}. */
    @Override
    public JSONObject snapshot() throws Exception { return get("cmd=0"); }

    private JSONObject get(String query) throws Exception {
        String h = host.contains(":") ? "[" + host + "]" : host;
        String req = "GET /_io?" + query + " HTTP/1.1\r\nHost: " + h + ":" + port
                + "\r\nAccept: application/json\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n";
        try (Socket socket = connectWithRetry()) {
            socket.setSoTimeout(READ_TIMEOUT_MS);
            socket.getOutputStream().write(req.getBytes(StandardCharsets.US_ASCII));
            socket.getOutputStream().flush();
            byte[] bytes = body(socket.getInputStream());
            String raw;
            try { raw = StandardCharsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(bytes)).toString(); }
            catch (CharacterCodingException legacy) { raw = new String(bytes, Charset.forName("windows-1252")); }
            return new JSONObject(raw.replace("\uFEFF", ""));
        }
    }

    /**
     * Ritenta SOLO l'apertura della connessione: se connect() fallisce nessun byte è stato inviato,
     * quindi ripetere è sicuro. Dopo la scrittura del comando non si ritenta mai.
     * (Prova reale: il Dado a volte non accetta la prima connessione dopo un periodo fermo.)
     */
    private Socket connectWithRetry() throws IOException {
        IOException last = null;
        for (int attempt = 0; attempt < CONNECT_ATTEMPTS; attempt++) {
            Socket socket = new Socket();
            try {
                CONNECTOR.connect(socket, new InetSocketAddress(host, port), CONNECT_TIMEOUT_MS);
                return socket;
            } catch (IOException e) {
                last = e;
                try { socket.close(); } catch (IOException ignored) { }
                if (attempt + 1 < CONNECT_ATTEMPTS) {
                    try { Thread.sleep(CONNECT_RETRY_PAUSE_MS); }
                    catch (InterruptedException ie) { Thread.currentThread().interrupt(); throw e; }
                }
            }
        }
        throw last;
    }

    /** Apertura connessione sostituibile nei test (default: Socket.connect). */
    interface Connector { void connect(Socket s, InetSocketAddress a, int timeoutMs) throws IOException; }
    static final Connector DEFAULT_CONNECTOR = Socket::connect;
    static Connector CONNECTOR = DEFAULT_CONNECTOR;
    static int READ_TIMEOUT_MS = 35000;
    static int CONNECT_ATTEMPTS = 3;
    static int CONNECT_TIMEOUT_MS = 5000;
    static long CONNECT_RETRY_PAUSE_MS = 800;

    static String line(InputStream in, int limit) throws IOException {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        int b; boolean cr = false;
        while ((b = in.read()) != -1) {
            if (cr) { if (b != 10) throw new IOException("Header HTTP Axon non valido"); return new String(bytes.toByteArray(), StandardCharsets.ISO_8859_1); }
            if (b == 13) { cr = true; continue; }
            if (b == 10 || bytes.size() >= limit) throw new IOException("Header HTTP Axon non valido");
            bytes.write(b);
        }
        throw new EOFException("Risposta HTTP Axon interrotta");
    }

    static void exact(InputStream in, ByteArrayOutputStream out, int length) throws IOException {
        if (length < 0 || length > LIMIT - out.size()) throw new IOException("Risposta Axon oltre il limite");
        byte[] buffer = new byte[Math.min(4096, Math.max(1, length))];
        for (int left = length; left > 0; ) {
            int n = in.read(buffer, 0, Math.min(left, buffer.length));
            if (n < 0) throw new EOFException("Risposta Axon troncata");
            out.write(buffer, 0, n); left -= n;
        }
    }

    static byte[] body(InputStream in) throws IOException {
        String status = line(in, 1024);
        if (!status.matches("HTTP/1\\.[01] 200(?: .*)?")) throw new IOException("Risposta HTTP Axon non valida: " + status);
        Map<String, String> headers = new HashMap<>();
        for (int count = 0; ; count++) {
            if (count >= 100) throw new IOException("Troppi header HTTP Axon");
            String hl = line(in, 8192);
            if (hl.isEmpty()) break;
            int colon = hl.indexOf(':');
            if (colon < 1) throw new IOException("Header Axon non valido");
            headers.put(hl.substring(0, colon).trim().toLowerCase(Locale.ROOT), hl.substring(colon + 1).trim());
        }
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        String transfer = headers.get("transfer-encoding"), length = headers.get("content-length");
        if (transfer != null) {
            if (!transfer.equalsIgnoreCase("chunked")) throw new IOException("Codifica HTTP Axon non supportata");
            for (int chunks = 0; chunks < 4096; chunks++) {
                String size = line(in, 1024).split(";", 2)[0].trim();
                if (!size.matches("[0-9a-fA-F]{1,8}")) throw new IOException("Chunk Axon non valido");
                int n = (int) Long.parseLong(size, 16);
                if (n == 0) { for (int t = 0; t < 100; t++) if (line(in, 8192).isEmpty()) return out.toByteArray(); throw new IOException("Trailer Axon"); }
                exact(in, out, n);
                if (!line(in, 2).isEmpty()) throw new IOException("Fine chunk Axon non valida");
            }
            throw new IOException("Troppi chunk Axon");
        }
        if (length != null) {
            if (!length.matches("[0-9]{1,6}")) throw new IOException("Lunghezza Axon non valida");
            exact(in, out, Integer.parseInt(length));
            return out.toByteArray();
        }
        byte[] buffer = new byte[4096]; int n;
        while ((n = in.read(buffer)) != -1) { if (n > LIMIT - out.size()) throw new IOException("Risposta Axon oltre il limite"); out.write(buffer, 0, n); }
        return out.toByteArray();
    }
}
