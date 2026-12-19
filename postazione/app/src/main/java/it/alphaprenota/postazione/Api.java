package it.alphaprenota.postazione;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/** Client HTTP JSON verso il cloud (contratto docs/API_POSTAZIONE.md). */
public final class Api {
    public static final class HttpError extends Exception {
        public final int status; public final String error;
        HttpError(int status, String error) { super(message(status, error)); this.status = status; this.error = error; }
        public boolean revoked() { return status == 403 && "revoked".equals(error); }
        static String message(int s, String e) {
            if (s == 401) return "Credenziale postazione non valida";
            if (s == 403 && "revoked".equals(e)) return "Postazione revocata dal titolare";
            return e != null && !e.isEmpty() ? e : "Errore server (" + s + ")";
        }
    }

    private Api() {}

    public static JSONObject call(String baseUrl, String method, String path, String bearer, JSONObject body) throws Exception {
        return call(baseUrl, method, path, bearer, body, null);
    }

    /** Solo test: risponde al posto della rete (null = HTTP reale). */
    interface Transport { JSONObject call(String method, String path, JSONObject body) throws Exception; }
    static volatile Transport testTransport;

    public static JSONObject call(String baseUrl, String method, String path, String bearer, JSONObject body, java.util.Map<String, String> headers) throws Exception {
        Transport t = testTransport;
        if (t != null) return t.call(method, path, body);
        HttpURLConnection c = (HttpURLConnection) new URL(baseUrl.replaceAll("/+$", "") + path).openConnection();
        c.setConnectTimeout(10000);
        c.setReadTimeout(30000);
        c.setRequestMethod(method);
        c.setRequestProperty("Accept", "application/json");
        c.setRequestProperty("User-Agent", "AlphaPrenotaPostazione/" + BuildConfig.VERSION_NAME + " Android");
        if (bearer != null) c.setRequestProperty("Authorization", "Bearer " + bearer);
        if (headers != null) for (java.util.Map.Entry<String, String> h : headers.entrySet()) c.setRequestProperty(h.getKey(), h.getValue());
        try {
            if (body != null) {
                c.setDoOutput(true);
                c.setRequestProperty("Content-Type", "application/json; charset=utf-8");
                byte[] b = body.toString().getBytes(StandardCharsets.UTF_8);
                c.setFixedLengthStreamingMode(b.length);
                try (OutputStream o = c.getOutputStream()) { o.write(b); }
            }
            int status = c.getResponseCode();
            InputStream in = status >= 400 ? c.getErrorStream() : c.getInputStream();
            String text = in == null ? "" : read(in);
            JSONObject json;
            try { json = text.isEmpty() ? new JSONObject() : new JSONObject(text); } catch (Exception e) { json = new JSONObject(); }
            if (status >= 400) throw new HttpError(status, json.optString("error", null));
            return json;
        } finally {
            c.disconnect();
        }
    }

    public interface Progress { void update(long sent, long total); }

    /** Caricamento multipart di un file (campo "file") con avanzamento; intestazioni extra facoltative. */
    public static JSONObject upload(String baseUrl, String path, String bearer, java.util.Map<String, String> headers, String filename, String contentType, byte[] data, Progress progress) throws Exception {
        String boundary = "----AlphaPrenota" + Long.toHexString(System.nanoTime());
        byte[] head = ("--" + boundary + "\r\nContent-Disposition: form-data; name=\"file\"; filename=\"" + filename.replaceAll("[^A-Za-z0-9._-]", "-") + "\"\r\nContent-Type: " + contentType + "\r\n\r\n").getBytes(StandardCharsets.UTF_8);
        byte[] tail = ("\r\n--" + boundary + "--\r\n").getBytes(StandardCharsets.UTF_8);
        long total = head.length + (long) data.length + tail.length;
        HttpURLConnection c = (HttpURLConnection) new URL(baseUrl.replaceAll("/+$", "") + path).openConnection();
        c.setConnectTimeout(10000);
        c.setReadTimeout(60000);
        c.setRequestMethod("POST");
        c.setDoOutput(true);
        c.setRequestProperty("Accept", "application/json");
        c.setRequestProperty("User-Agent", "AlphaPrenotaPostazione/" + BuildConfig.VERSION_NAME + " Android");
        c.setRequestProperty("Content-Type", "multipart/form-data; boundary=" + boundary);
        if (bearer != null) c.setRequestProperty("Authorization", "Bearer " + bearer);
        if (headers != null) for (java.util.Map.Entry<String, String> h : headers.entrySet()) c.setRequestProperty(h.getKey(), h.getValue());
        c.setFixedLengthStreamingMode(total);
        try {
            try (OutputStream o = c.getOutputStream()) {
                o.write(head);
                long sent = head.length;
                for (int off = 0; off < data.length; off += 16 * 1024) {
                    int n = Math.min(16 * 1024, data.length - off);
                    o.write(data, off, n);
                    sent += n;
                    if (progress != null) progress.update(sent, total);
                }
                o.write(tail);
                if (progress != null) progress.update(total, total);
            }
            int status = c.getResponseCode();
            InputStream in = status >= 400 ? c.getErrorStream() : c.getInputStream();
            String text = in == null ? "" : read(in);
            JSONObject json;
            try { json = text.isEmpty() ? new JSONObject() : new JSONObject(text); } catch (Exception e) { json = new JSONObject(); }
            if (status >= 400) throw new HttpError(status, json.optString("error", null));
            return json;
        } finally {
            c.disconnect();
        }
    }

    /** Scarica byte grezzi (es. immagine da URL firmato), senza autenticazione. */
    public static byte[] download(String url, int maxBytes) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(10000);
        c.setReadTimeout(30000);
        try {
            int status = c.getResponseCode();
            if (status >= 400) throw new HttpError(status, null);
            try (InputStream in = c.getInputStream()) {
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                byte[] buf = new byte[16384]; int n;
                while ((n = in.read(buf)) != -1) { out.write(buf, 0, n); if (out.size() > maxBytes) throw new Exception("Immagine troppo grande"); }
                return out.toByteArray();
            }
        } finally { c.disconnect(); }
    }

    static String read(InputStream in) throws Exception {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[8192]; int n;
        while ((n = in.read(buf)) != -1) { out.write(buf, 0, n); if (out.size() > 32 * 1024 * 1024) throw new Exception("Risposta troppo grande"); }
        return new String(out.toByteArray(), StandardCharsets.UTF_8);
    }
}
