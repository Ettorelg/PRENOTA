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
        HttpURLConnection c = (HttpURLConnection) new URL(baseUrl.replaceAll("/+$", "") + path).openConnection();
        c.setConnectTimeout(10000);
        c.setReadTimeout(30000);
        c.setRequestMethod(method);
        c.setRequestProperty("Accept", "application/json");
        c.setRequestProperty("User-Agent", "AlphaPrenotaPostazione/" + BuildConfig.VERSION_NAME + " Android");
        if (bearer != null) c.setRequestProperty("Authorization", "Bearer " + bearer);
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

    static String read(InputStream in) throws Exception {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[8192]; int n;
        while ((n = in.read(buf)) != -1) { out.write(buf, 0, n); if (out.size() > 32 * 1024 * 1024) throw new Exception("Risposta troppo grande"); }
        return new String(out.toByteArray(), StandardCharsets.UTF_8);
    }
}
