package it.alphaprenota.postazione;

/** Riscontro di un documento confermato dal registratore. */
public final class FiscalProof {
    public final int number, zNumber;
    public final String serial, detail;
    /** Data del documento letta dal registratore (yyyy-MM-dd) o null se non disponibile. */
    public final String date;
    public FiscalProof(int number, int zNumber, String serial, String detail) { this(number, zNumber, serial, detail, null); }
    public FiscalProof(int number, int zNumber, String serial, String detail, String date) { this.number = number; this.zNumber = zNumber; this.serial = serial; this.detail = detail; this.date = date; }
    /** Formato "ZZZZ-NNNN" (come stampato sullo scontrino RT). */
    public String documentNumber() {
        return zNumber > 0 ? String.format(java.util.Locale.ROOT, "%04d-%04d", zNumber, number) : String.valueOf(number);
    }
}
