package it.alphaprenota.postazione;

import org.junit.Test;
import org.robolectric.annotation.Config;

/** Tablet orizzontale (1280x800dp): menu fisso, barra alta; stessi controlli e screenshot dei telefoni. */
@Config(sdk = 34, qualifiers = "w1280dp-h800dp-land-mdpi")
public class TabletTest extends PortraitPhoneTest {
    @Override String prefix() { return "tablet-"; }
    @Override @Test public void drawerOpensAndClosesOnPhone() {}
    @Override @Test public void compactTopBarAndAgendaToolbar() {}
}
