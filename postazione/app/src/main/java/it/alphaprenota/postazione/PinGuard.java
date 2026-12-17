package it.alphaprenota.postazione;

/**
 * Attesa crescente dopo PIN errati sul dispositivo (per tutti gli operatori, persistita): i primi 4 errori sono liberi,
 * dal 5° si attende 30 s, poi il doppio a ogni errore, fino a 15 minuti. Un PIN corretto azzera il contatore.
 */
final class PinGuard {
    private PinGuard() {}
    static final int FREE_ATTEMPTS = 4;
    static final long BASE_MS = 30_000L, MAX_MS = 15 * 60_000L;

    /** Attesa imposta dopo `failures` errori consecutivi. */
    static long lockMillis(int failures) {
        if (failures <= FREE_ATTEMPTS) return 0;
        int exp = Math.min(failures - FREE_ATTEMPTS - 1, 10);
        return Math.min(MAX_MS, BASE_MS << exp);
    }

    /** Secondi di attesa residui (0 = si può provare). */
    static long waitSeconds(long lockedUntil, long now) { return lockedUntil > now ? (lockedUntil - now + 999) / 1000 : 0; }
}
