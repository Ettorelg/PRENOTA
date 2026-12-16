package it.alphaprenota.postazione;

import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;

import java.nio.charset.StandardCharsets;
import java.security.KeyStore;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/** Cifratura AES-GCM con chiave non esportabile in Android Keystore (credenziale della postazione). */
public final class SecureStore {
    /** Implementazione sostituibile (test JVM/Robolectric: Android Keystore non disponibile). */
    public interface Sealer {
        String seal(String plain) throws Exception;
        String open(String sealed) throws Exception;
        void destroy();
    }

    public static volatile Sealer impl = new Sealer() {
        public String seal(String plain) throws Exception { return keystoreSeal(plain); }
        public String open(String sealed) throws Exception { return keystoreOpen(sealed); }
        public void destroy() { keystoreDestroy(); }
    };

    public static String seal(String plain) throws Exception { return impl.seal(plain); }
    public static String open(String sealed) throws Exception { return impl.open(sealed); }
    public static void destroy() { impl.destroy(); }

    private static final String ALIAS = "alphaprenota-postazione-v1";
    private static final byte[] AAD = "AlphaPrenota-Postazione-v1".getBytes(StandardCharsets.UTF_8);

    private SecureStore() {}

    private static SecretKey key() throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        if (ks.containsAlias(ALIAS)) return ((KeyStore.SecretKeyEntry) ks.getEntry(ALIAS, null)).getSecretKey();
        KeyGenerator g = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        g.init(new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256).build());
        return g.generateKey();
    }

    static String keystoreSeal(String plain) throws Exception {
        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.ENCRYPT_MODE, key());
        c.updateAAD(AAD);
        byte[] ct = c.doFinal(plain.getBytes(StandardCharsets.UTF_8));
        return Crypto.b64url(c.getIV()) + "." + Crypto.b64url(ct);
    }

    static String keystoreOpen(String sealed) throws Exception {
        String[] p = sealed.split("\\.");
        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, Crypto.unb64(p[0])));
        c.updateAAD(AAD);
        return new String(c.doFinal(Crypto.unb64(p[1])), StandardCharsets.UTF_8);
    }

    static void keystoreDestroy() {
        try { KeyStore ks = KeyStore.getInstance("AndroidKeyStore"); ks.load(null); ks.deleteEntry(ALIAS); } catch (Exception ignored) {}
    }
}
