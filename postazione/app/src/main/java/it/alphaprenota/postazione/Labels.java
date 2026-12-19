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
            case "PENDING": case "BOOKED": return 0xFFB26A00; // ambra scuro: testo bianco leggibile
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
            case "PACKAGE": return "Seduta pacchetto";
            case "GIFT_CARD": return "Gift card";
            case "PREPAID": return "Prepagata";
            default: return "Altro";
        }
    }

    public static String opType(String t) {
        if (t == null) return "Operazione";
        switch (t) {
            case "appointment.status": return "Stato appuntamento";
            case "appointment.create": return "Nuovo appuntamento";
            case "payment.record": return "Incasso";
            case "sale.quick": return "Vendita al banco";
            case "sale.void": return "Storno vendita al banco";
            case "customer.tech.save": return "Scheda tecnica";
            case "consent.sign": return "Consenso firmato";
            case "customer.tech.delete": return "Eliminazione voce scheda tecnica";
            case "package.sell": return "Vendita pacchetto";
            case "package.consume": return "Seduta da pacchetto";
            case "giftcard.sell": return "Vendita gift card/prepagata";
            case "payment.reverse": return "Storno incasso";
            case "giftcard.pay": return "Pagamento con gift card/prepagata";
            case "fiscal.receipt": return "Esito scontrino";
            case "online.fiscal.claim": return "Presa in carico acconto online";
            case "online.fiscal.release": return "Rilascio acconto online";
            case "online.void.done": return "Annullo acconto fatto";
            case "appointment.reschedule": return "Spostamento appuntamento";
            case "appointment.service": return "Cambio servizio";
            case "appointment.extra.add": return "Servizio aggiuntivo";
            case "appointment.extra.remove": return "Rimozione servizio aggiuntivo";
            case "appointment.product.add": return "Articolo su appuntamento";
            case "appointment.product.remove": return "Rimozione articolo";
            case "appointment.price": return "Modifica prezzo";
            case "appointment.series.create": return "Nuova serie";
            case "appointment.series.cancel": return "Annullamento sessione";
            case "reschedule.approve": return "Approvazione spostamento";
            case "reschedule.reject": return "Rifiuto spostamento";
            case "waitlist.remove": return "Lista d'attesa";
            case "staff.absence.add": return "Assenza";
            case "customer.update": return "Modifica cliente";
            case "customer.merge": return "Unione clienti";
            case "fidelity.redeem": return "Riscatto premio";
            case "stock.move": return "Movimento magazzino";
            case "product.create": return "Nuovo articolo";
            case "product.category.create": return "Nuova categoria articoli";
            case "category.create": return "Nuova categoria servizi";
            case "service.create": return "Nuovo servizio";
            case "service.update": return "Modifica servizio";
            case "service.delete": return "Disattivazione servizio";
            case "staff.create": return "Nuovo collaboratore";
            case "staff.update": return "Modifica collaboratore";
            case "staff.delete": return "Eliminazione collaboratore";
            case "staff.service.assign": case "staff.service.remove": return "Servizi collaboratore";
            case "hours.set": return "Orari di lavoro";
            case "appointment.note": return "Nota appuntamento";
            case "customer.reminders": return "Promemoria cliente";
            case "reminders.settings": return "Impostazioni promemoria";
            case "fidelity.settings": return "Impostazioni fidelity";
            case "fidelity.rule.create": case "fidelity.rule.delete": return "Premi fidelity";
            case "promotion.create": case "promotion.delete": return "Promozioni";
            case "promotion.send": return "Invio promozione";
            case "inventory.link.product": case "inventory.link.category": return "Collegamento magazzino";
            case "appointment.reschedule.propose": return "Proposta spostamento";
            case "fiscal.closing": return "Chiusura fiscale";
            default: return t;
        }
    }

    public static String paymentStatus(String s) {
        if (s == null) return "";
        switch (s) {
            case "NOT_DUE": return "Non dovuto";
            case "UNPAID": return "Da incassare";
            case "PARTIALLY_PAID": return "Acconto";
            case "PAID": return "Pagato";
            default: return s;
        }
    }

    public static String stockReason(String s) {
        switch (s) {
            case "CARICO": return "Carico";
            case "SCARICO": return "Scarico";
            case "VENDITA": return "Vendita";
            case "RETTIFICA": return "Rettifica (giacenza contata)";
            default: return s;
        }
    }

    public static String reward(String type, String value) {
        if ("DISCOUNT_EUR".equals(type)) { try { return "Sconto " + Money.fmt(new java.math.BigDecimal(value).movePointLeft(2)); } catch (Exception e) { return "Sconto " + value; } }
        if ("DISCOUNT_PERCENT".equals(type)) return "Sconto " + value + "%";
        if ("FREE_SERVICE".equals(type)) return "Servizio omaggio";
        return type + (value == null || value.isEmpty() ? "" : " " + value);
    }

    public static final String[] WEEKDAYS = {"Domenica", "Lunedì", "Martedì", "Mercoledì", "Giovedì", "Venerdì", "Sabato"};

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

    public static String source(String s) {
        if (s == null) return "";
        switch (s) {
            case "PUBLIC": return "Prenotazione online";
            case "STATION": return "Postazione";
            case "WAITLIST": return "Lista d'attesa";
            case "BACKOFFICE": return "Gestionale";
            default: return s;
        }
    }

    public static String channel(String c) {
        if (c == null) return "";
        switch (c) {
            case "EMAIL": return "Email";
            case "PUSH": return "Notifica app";
            case "WHATSAPP": return "WhatsApp";
            case "SMS": return "SMS";
            default: return c;
        }
    }

    public static String reminderStatus(String s) {
        if (s == null) return "";
        switch (s) {
            case "SENT": return "inviato";
            case "FAILED": return "non riuscito";
            case "ERROR": return "esito incerto";
            case "SENDING": return "in invio";
            default: return s;
        }
    }

    /** v9: "Pagato online € X · Da saldare € Y" (null se l'appuntamento non ha pagamenti online). */
    public static String onlinePayment(org.json.JSONObject a) {
        String status = a.optString("onlinePaymentStatus", "");
        if (status.isEmpty() || "null".equals(status)) return null;
        if ("PENDING".equals(status)) return "In attesa di pagamento online";
        if ("EXPIRED".equals(status)) return "Pagamento online non completato";
        java.math.BigDecimal due = Money.of(a.optString("total")).subtract(Money.of(a.optString("amountPaid")));
        if (due.signum() < 0) due = java.math.BigDecimal.ZERO;
        String out = "Pagato online " + Money.fmt(a.optString("onlinePaid")) + " · Da saldare " + Money.fmt(due);
        return "REFUNDED".equals(status) ? out + " · rimborsato" : "PARTIALLY_REFUNDED".equals(status) ? out + " · rimborso parziale" : out;
    }
}
