package it.alphaprenota.postazione;

import org.junit.Test;

import java.util.Base64;

import static org.junit.Assert.*;

public class CryptoPinTest {
    static String[] make(String pin, int iterations) throws Exception {
        byte[] salt = Crypto.random(16);
        byte[] hash = Crypto.pbkdf2(pin, salt, iterations);
        return new String[]{Base64.getEncoder().encodeToString(salt), Base64.getEncoder().encodeToString(hash)};
    }

    @Test public void correctPinAccepted() throws Exception {
        String[] r = make("1234", 210000);
        assertTrue(Crypto.verifyPin("1234", r[0], r[1], 210000));
    }

    @Test public void wrongPinRejected() throws Exception {
        String[] r = make("1234", 210000);
        assertFalse(Crypto.verifyPin("1235", r[0], r[1], 210000));
        assertFalse(Crypto.verifyPin("", r[0], r[1], 210000));
    }

    @Test public void iterationsMustMatchAndBeInRange() throws Exception {
        String[] r = make("1234", 210000);
        assertFalse(Crypto.verifyPin("1234", r[0], r[1], 200000));
        String[] weak = make("1234", 1000);
        assertFalse("iterazioni troppo basse rifiutate", Crypto.verifyPin("1234", weak[0], weak[1], 1000));
    }

    @Test public void base64UrlAccepted() throws Exception {
        String[] r = make("9876", 100000);
        String saltUrl = r[0].replace('+', '-').replace('/', '_').replace("=", "");
        String hashUrl = r[1].replace('+', '-').replace('/', '_').replace("=", "");
        assertTrue(Crypto.verifyPin("9876", saltUrl, hashUrl, 100000));
    }

    @Test public void garbageNeverThrows() {
        assertFalse(Crypto.verifyPin("1234", "!!", "??", 210000));
    }
}
