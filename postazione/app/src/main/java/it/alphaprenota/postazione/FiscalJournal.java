package it.alphaprenota.postazione;

import java.util.List;

/**
 * Registro durevole delle emissioni (pattern AlphaMenu FiscalOperationJournal/Dcr13Journal):
 * l'intento viene salvato PRIMA del primo comando di vendita; un esito incerto o un'operazione
 * interrotta (STARTED dopo un riavvio) blocca nuove emissioni finché l'operatore non verifica
 * manualmente sul registratore. Nessun reinvio automatico.
 */
public final class FiscalJournal {
    public static final String STARTED = "STARTED", EMITTED = "EMITTED", UNCERTAIN = "UNCERTAIN", NOT_SENT = "NOT_SENT",
            VERIFIED_EMITTED = "VERIFIED_EMITTED", VERIFIED_NOT_EMITTED = "VERIFIED_NOT_EMITTED";

    public static final class Entry {
        public String id, appointmentId, model, state, detail, documentNumber, amount, method;
        /** (app 0.12.0) parte prepagata online registrata come pagamento elettronico; null/"0.00" se assente. */
        public String prepaid;
        public long createdAt;
    }

    public interface Store {
        Entry entry(String id);
        List<Entry> all();
        void save(Entry e); // deve essere durevole (commit) al ritorno
    }

    private FiscalJournal() {}

    public static boolean needsReview(Entry e) { return STARTED.equals(e.state) || UNCERTAIN.equals(e.state); }

    public static Entry blocking(Store store) {
        for (Entry e : store.all()) if (needsReview(e)) return e;
        return null;
    }

    /** Verifica che si possa iniziare una nuova emissione. */
    public static void requireClear(Store store) throws Exception {
        Entry b = blocking(store);
        if (b != null) throw new Exception("Scontrino precedente con esito da verificare sul registratore (" + b.amount + " €). Risolvilo in Cassa › Registro fiscale prima di emetterne un altro.");
    }

    public static void review(Store store, String id, boolean emitted, String documentNumber) throws Exception {
        Entry e = store.entry(id);
        if (e == null || !needsReview(e)) throw new Exception("Operazione già conclusa");
        e.state = emitted ? VERIFIED_EMITTED : VERIFIED_NOT_EMITTED;
        if (documentNumber != null && !documentNumber.isEmpty()) e.documentNumber = documentNumber;
        store.save(e);
    }
}
