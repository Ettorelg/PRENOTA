package it.alphaprenota.postazione;

import org.bouncycastle.crypto.AsymmetricCipherKeyPair;
import org.bouncycastle.crypto.generators.Ed25519KeyPairGenerator;
import org.bouncycastle.crypto.params.Ed25519KeyGenerationParameters;
import org.bouncycastle.crypto.params.Ed25519PrivateKeyParameters;
import org.bouncycastle.crypto.params.Ed25519PublicKeyParameters;
import org.bouncycastle.crypto.signers.Ed25519Signer;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Before;
import org.junit.Test;

import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.time.Instant;

import static org.junit.Assert.*;

public class LeaseVerifierTest {
    Ed25519PrivateKeyParameters priv;
    String pub;
    final long now = Instant.parse("2026-12-16T10:00:00Z").toEpochMilli();

    @Before public void keys() {
        Ed25519KeyPairGenerator g = new Ed25519KeyPairGenerator();
        g.init(new Ed25519KeyGenerationParameters(new SecureRandom()));
        AsymmetricCipherKeyPair kp = g.generateKeyPair();
        priv = (Ed25519PrivateKeyParameters) kp.getPrivate();
        pub = Crypto.b64url(((Ed25519PublicKeyParameters) kp.getPublic()).getEncoded());
    }

    JSONObject lease(Ed25519PrivateKeyParameters key, String device, String business, long issued, long expires) throws Exception {
        byte[] payload = new JSONObject().put("deviceId", device).put("businessId", business)
                .put("issuedAt", Instant.ofEpochMilli(issued).toString()).put("expiresAt", Instant.ofEpochMilli(expires).toString())
                .put("permissions", new JSONArray().put("agenda.view")).toString().getBytes(StandardCharsets.UTF_8);
        Ed25519Signer s = new Ed25519Signer();
        s.init(true, key);
        s.update(payload, 0, payload.length);
        return new JSONObject().put("payload", Crypto.b64url(payload)).put("signature", Crypto.b64url(s.generateSignature()));
    }

    long h(int hours) { return hours * 3600_000L; }

    @Test public void validLease() throws Exception {
        LeaseVerifier.Lease l = LeaseVerifier.verify(lease(priv, "dev", "biz", now - h(1), now + h(71)), pub, "dev", "biz", now, now - 1000);
        assertEquals("dev", l.deviceId);
        assertTrue(l.permissions.contains("agenda.view"));
    }

    @Test(expected = LeaseVerifier.LeaseException.class) public void wrongKey() throws Exception {
        Ed25519PrivateKeyParameters other = new Ed25519PrivateKeyParameters(new SecureRandom());
        LeaseVerifier.verify(lease(other, "dev", "biz", now - h(1), now + h(71)), pub, "dev", "biz", now, 0);
    }

    @Test(expected = LeaseVerifier.LeaseException.class) public void tamperedPayload() throws Exception {
        JSONObject l = lease(priv, "dev", "biz", now - h(1), now + h(71));
        String forged = Crypto.b64url(new String(Crypto.unb64(l.getString("payload")), StandardCharsets.UTF_8).replace("agenda.view", "chiusure").getBytes(StandardCharsets.UTF_8));
        l.put("payload", forged);
        LeaseVerifier.verify(l, pub, "dev", "biz", now, 0);
    }

    @Test(expected = LeaseVerifier.LeaseException.class) public void expired() throws Exception {
        LeaseVerifier.verify(lease(priv, "dev", "biz", now - h(73), now - 1), pub, "dev", "biz", now, 0);
    }

    @Test(expected = LeaseVerifier.LeaseException.class) public void otherDevice() throws Exception {
        LeaseVerifier.verify(lease(priv, "other", "biz", now - h(1), now + h(71)), pub, "dev", "biz", now, 0);
    }

    @Test(expected = LeaseVerifier.LeaseException.class) public void otherBusiness() throws Exception {
        LeaseVerifier.verify(lease(priv, "dev", "x", now - h(1), now + h(71)), pub, "dev", "biz", now, 0);
    }

    @Test(expected = LeaseVerifier.LeaseException.class) public void issuedInFuture() throws Exception {
        LeaseVerifier.verify(lease(priv, "dev", "biz", now + h(2), now + h(74)), pub, "dev", "biz", now, 0);
    }

    @Test public void clockRollbackRejected() throws Exception {
        JSONObject l = lease(priv, "dev", "biz", now - h(1), now + h(71));
        try {
            // l'orologio è stato visto 1 giorno più avanti: qualcuno l'ha riportato indietro
            LeaseVerifier.verify(l, pub, "dev", "biz", now, now + h(24));
            fail();
        } catch (LeaseVerifier.LeaseException e) { assertTrue(e.getMessage().contains("indietro")); }
        // piccola correzione NTP tollerata
        LeaseVerifier.verify(l, pub, "dev", "biz", now, now + 60_000);
    }
}
