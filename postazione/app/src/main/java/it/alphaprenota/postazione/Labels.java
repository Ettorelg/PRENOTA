package it.alphaprenota.postazione;

/** Etichette italiane per stati, metodi, tipi operazione. */
public final class Labels {
    private Labels() {}

    public static String status(String s) {
        if (s == null) return "";
        switch (s) {
            case "PENDING": return "Da confermare";
            case "BOOKED": return "Prenotato";
            case "CONFIRMED": return "Confermato";
            case "ARRIVED": return "Arrivato";
            case "COMPLETED": return "Completato";
            case "NO_SHOW": return "Non presentato";
            case "CANCELLED": return "Annullato";
            default: return s;
        }
    }

    public static int statusColor(String s) {
        if (s == null) return 0xFF9AA0A6;
        switch (s) {
            case "PENDING": case "BOOKED": return 0xFFE0A100;
            case "CONFIRMED": return 0xFF6F5145;
            case "ARRIVED": return 0xFF1E88E5;
            case "COMPLETED": return 0xFF2E7D32;
            case "NO_SHOW": return 0xFFC62828;
            case "CANCELLED": return 0xFF9AA0A6;
            default: return 0xFF6F5145;
        }
    }

    public static String method(String m) {
        switch (m) {
            case "CASH": return "Contanti";
            case "CARD": return "Carta";
            case "TRANSFER": return "Bonifico";
            default: return "Altro";
        }
    }

    public static String opType(String t) {
        if (t == null) return "Operazione";
        switch (t) {
            case "appointment.status": return "Stato appuntamento";
            case "appointment.create": return "Nuovo appuntamento";
            case "payment.record": return "Incasso";
            case "fiscal.receipt": return "Esito scontrino";
            default: return t;
        }
    }

    public static String fiscalState(String s) {
        switch (s) {
            case FiscalJournal.STARTED: return "Interrotta: da verificare";
            case FiscalJournal.UNCERTAIN: return "Esito incerto: da verificare";
            case FiscalJournal.EMITTED: return "Emesso";
            case FiscalJournal.NOT_SENT: return "Non inviato";
            case FiscalJournal.VERIFIED_EMITTED: return "Verificato: emesso";
            case FiscalJournal.VERIFIED_NOT_EMITTED: return "Verificato: non emesso";
            default: return s;
        }
    }
}
