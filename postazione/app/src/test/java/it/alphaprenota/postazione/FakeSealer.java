package it.alphaprenota.postazione;

import java.nio.charset.StandardCharsets;

/** SecureStore per test: Android Keystore non esiste in Robolectric. Non cifra davvero. */
final class FakeSealer implements SecureStore.Sealer {
    boolean destroyed;
    public String seal(String plain) { return "fake." + Crypto.b64url(plain.getBytes(StandardCharsets.UTF_8)); }
    public String open(String sealed) throws Exception {
        if (!sealed.startsWith("fake.")) throw new Exception("not sealed by fake");
        return new String(Crypto.unb64(sealed.substring(5)), StandardCharsets.UTF_8);
    }
    public void destroy() { destroyed = true; }
}
