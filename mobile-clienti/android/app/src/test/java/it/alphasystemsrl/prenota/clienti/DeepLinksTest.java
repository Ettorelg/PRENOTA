package it.alphasystemsrl.prenota.clienti;

import org.junit.Test;

import static org.junit.Assert.*;

public class DeepLinksTest {
    @Test public void appLinkHttps() {
        assertEquals("nails-lab", DeepLinks.salonSlug("https://prenota.alphasystemsrl.it/s/nails-lab?install=1"));
        assertEquals("barber", DeepLinks.salonSlug("https://prenota.alphasystemsrl.it/s/barber/conferma"));
    }

    @Test public void customScheme() {
        assertEquals("studio-anna", DeepLinks.salonSlug("it.alphasystemsrl.prenota.clienti://s/studio-anna"));
    }

    @Test public void rejectsOtherLinks() {
        assertNull(DeepLinks.salonSlug("https://evil.example.com/s/nails-lab"));
        assertNull(DeepLinks.salonSlug("http://prenota.alphasystemsrl.it/s/nails-lab"));
        assertNull(DeepLinks.salonSlug("https://prenota.alphasystemsrl.it/app"));
        assertNull(DeepLinks.salonSlug("it.alphasystemsrl.prenota.clienti://auth?token=x"));
        assertNull(DeepLinks.salonSlug("https://prenota.alphasystemsrl.it/s/UPPER"));
        assertNull(DeepLinks.salonSlug(null));
    }
}
