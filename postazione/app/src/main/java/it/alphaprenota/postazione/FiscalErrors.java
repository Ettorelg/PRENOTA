package it.alphaprenota.postazione;

/** Errori fiscali: NotSent = nessun comando di vendita inviato (si può riprovare). Ogni altro errore dopo l'invio è INCERTO. */
public final class FiscalErrors {
    public static final class NotSent extends Exception {
        public NotSent(String m) { super(m); }
        public NotSent(Throwable cause) { super(cause.getMessage(), cause); }
    }
    private FiscalErrors() {}
}
