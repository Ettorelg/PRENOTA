package it.alphaprenota.postazione;

import org.robolectric.annotation.Config;

/** Telefono in orizzontale (800x360dp): cassetto a scomparsa, barra agenda su una riga. */
@Config(sdk = 34, qualifiers = "w800dp-h360dp-land-xhdpi")
public class LandscapePhoneTest extends PortraitPhoneTest {}
