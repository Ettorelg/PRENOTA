package it.alphaprenota.postazione;

import org.json.JSONArray;
import org.json.JSONObject;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.LinkedHashSet;
import java.util.Set;

/**
 * Verifica del lease firmato (porting di AlphaMenu LeaseVerifier/Crypto.lease).
 * La firma Ed25519 copre i byte UTF-8 del JSON ottenuto decodificando {@code payload} (base64url).
 * Controlli: firma con chiave fissata all'attivazione, deviceId/businessId, scadenza,
 * emissione non nel futuro (+60s) e protezione contro l'orologio riportato indietro.
 */
public final class LeaseVerifier {
    /** Tolleranza per piccoli aggiustamenti NTP. */
    public static final long ROLLBACK_TOLERANCE_MS = 5 * 60_000L;
    public static final long FUTURE_TOLERANCE_MS = 60_000L;

    public static final class Lease {
        public final String deviceId, businessId;
        public final long issuedAt, expiresAt;
        public final Set<String> permissions;
        Lease(String d, String b, long i, long e, Set<String> p) { deviceId = d; businessId = b; issuedAt = i; expiresAt = e; permissions = p; }
    }

    public static final class LeaseException extends Exception {
        public LeaseException(String m) { super(m); }
    }

    private LeaseVerifier() {}

    /**
     * @param lastTrustedMs massimo istante già osservato (persistito); 0 se sconosciuto.
     */
    public static Lease verify(JSONObject lease, String pinnedKeyB64, String deviceId, String businessId,
                               long nowMs, long lastTrustedMs) throws LeaseException {
        if (lease == null || pinnedKeyB64 == null || pinnedKeyB64.isEmpty()) throw new LeaseException("Licenza assente: collega la postazione a Internet");
        JSONObject claims;
        try {
            byte[] payload = Crypto.unb64(lease.getString("payload"));
            byte[] signature = Crypto.unb64(lease.getString("signature"));
            if (!Crypto.ed25519Verify(Crypto.unb64(pinnedKeyB64), payload, signature)) throw new LeaseException("Firma licenza non valida");
            claims = new JSONObject(new String(payload, StandardCharsets.UTF_8));
        } catch (LeaseException e) {
            throw e;
        } catch (Exception e) {
            throw new LeaseException("Licenza non leggibile");
        }
        if (lastTrustedMs > 0 && nowMs + ROLLBACK_TOLERANCE_MS < lastTrustedMs)
            throw new LeaseException("Orologio del dispositivo spostato indietro: correggi data e ora e collega a Internet");
        long issued, expires;
        try {
            issued = Instant.parse(claims.getString("issuedAt")).toEpochMilli();
            expires = Instant.parse(claims.getString("expiresAt")).toEpochMilli();
        } catch (Exception e) {
            throw new LeaseException("Date licenza non valide");
        }
        if (!deviceId.equals(claims.optString("deviceId")) || !businessId.equals(claims.optString("businessId")))
            throw new LeaseException("Licenza di un altro dispositivo o salone");
        if (issued > nowMs + FUTURE_TOLERANCE_MS) throw new LeaseException("Licenza emessa nel futuro: verifica data e ora del dispositivo");
        if (expires <= nowMs) throw new LeaseException("Licenza scaduta: collega la postazione a Internet");
        Set<String> perms = new LinkedHashSet<>();
        JSONArray arr = claims.optJSONArray("permissions");
        if (arr != null) for (int i = 0; i < arr.length(); i++) perms.add(arr.optString(i));
        return new Lease(claims.optString("deviceId"), claims.optString("businessId"), issued, expires, perms);
    }
}
