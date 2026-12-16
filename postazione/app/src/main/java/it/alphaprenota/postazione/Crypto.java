package it.alphaprenota.postazione;

import org.bouncycastle.crypto.params.Ed25519PublicKeyParameters;
import org.bouncycastle.crypto.signers.Ed25519Signer;

import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.Locale;
import java.util.UUID;

import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.PBEKeySpec;

/** Primitive crittografiche (portate da AlphaMenu Crypto.java, Ed25519 via BouncyCastle per Android 9). */
public final class Crypto {
    public static final SecureRandom RANDOM = new SecureRandom();
    /** Stessi limiti di AlphaMenu: iterazioni fuori intervallo = PIN rifiutato. */
    public static final int MIN_ITERATIONS = 100_000, MAX_ITERATIONS = 1_000_000;

    private Crypto() {}

    public static byte[] random(int size) { byte[] b = new byte[size]; RANDOM.nextBytes(b); return b; }

    public static String b64url(byte[] b) { return Base64.getUrlEncoder().withoutPadding().encodeToString(b); }

    /** Accetta base64url o base64 standard, con o senza padding. */
    public static byte[] unb64(String s) {
        String v = s.trim().replace('-', '+').replace('_', '/');
        while (v.length() % 4 != 0) v += "=";
        return Base64.getDecoder().decode(v);
    }

    public static String newCredential() { return b64url(random(32)); }

    public static String uuid() { return UUID.randomUUID().toString(); }

    /** PBKDF2-HMAC-SHA256(pin, salt, iterations, 32 byte) == hash, confronto a tempo costante. */
    public static boolean verifyPin(String pin, String saltB64, String hashB64, int iterations) {
        try {
            if (pin == null || pin.isEmpty() || iterations < MIN_ITERATIONS || iterations > MAX_ITERATIONS) return false;
            byte[] expected = unb64(hashB64);
            if (expected.length != 32) return false;
            byte[] digest = pbkdf2(pin, unb64(saltB64), iterations);
            return MessageDigest.isEqual(digest, expected);
        } catch (Exception e) {
            return false;
        }
    }

    public static byte[] pbkdf2(String pin, byte[] salt, int iterations) throws Exception {
        return SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256")
                .generateSecret(new PBEKeySpec(pin.toCharArray(), salt, iterations, 256)).getEncoded();
    }

    /** Ed25519: chiave pubblica raw 32 byte. */
    public static boolean ed25519Verify(byte[] publicKey, byte[] message, byte[] signature) {
        if (publicKey == null || publicKey.length != 32 || signature == null || signature.length != 64) return false;
        try {
            Ed25519Signer v = new Ed25519Signer();
            v.init(false, new Ed25519PublicKeyParameters(publicKey, 0));
            v.update(message, 0, message.length);
            return v.verifySignature(signature);
        } catch (Exception e) {
            return false;
        }
    }

    public static String hex(byte[] bytes) {
        StringBuilder out = new StringBuilder();
        for (byte value : bytes) out.append(String.format(Locale.ROOT, "%02x", value & 255));
        return out.toString();
    }
}
