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
    public static final String VOID = "VOID";
    /** (app 0.14.1, API v12) scontrino acconto: documenta il pagamento online alla prima occasione (amount 0, prepaid = importo, elettronico). */
    public static final String ACCONTO = "ACCONTO";

    public static final class Entry {
        public String id, appointmentId, model, state, detail, documentNumber, amount, method;
        /** (app 0.12.0) parte prepagata online registrata come pagamento elettronico; null/"0.00" se assente. */
        public String prepaid;
        public long createdAt;
        /** (app 0.14.0) vendita al banco dello scontrino; kind VOID = annullo dell'originale `originalId`; data del documento (yyyy-MM-dd, dal registratore se nota). */
        public String saleId, kind, originalId, docDate;
        public boolean isVoid() { return VOID.equals(kind); }
        public boolean isAcconto() { return ACCONTO.equals(kind); }
        public boolean emitted() { return EMITTED.equals(state) || VERIFIED_EMITTED.equals(state); }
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

    /** Annullo (emesso, incerto o in corso) già presente per l'originale: un secondo annullo non si invia mai. */
    public static Entry voidOf(Store store, String originalId) {
        for (Entry e : store.all()) if (e.isVoid() && originalId.equals(e.originalId) && !NOT_SENT.equals(e.state) && !VERIFIED_NOT_EMITTED.equals(e.state)) return e;
        return null;
    }

    /** Scontrino (non annullo) emesso per la vendita al banco. */
    public static Entry ofSale(Store store, String saleId) {
        if (saleId == null) return null;
        for (Entry e : store.all()) if (!e.isVoid() && saleId.equals(e.saleId) && (e.emitted() || needsReview(e))) return e;
        return null;
    }

    /**
     * Motivo per cui l'annullo automatico sul registratore non è possibile (null = possibile). Come AlphaMenu AxonReferencedVoid:
     * solo Axon Dado (G100, rete), originale emesso con numero "ZZZZ-NNNN", data e matricola noti; mai due annulli dello stesso documento.
     */
    public static String voidBlocker(Store store, Entry original, String currentModel) {
        if (original == null || original.isVoid()) return "Documento non annullabile";
        if (!original.emitted()) return "Lo scontrino non risulta emesso";
        if (voidOf(store, original.id) != null) return "Annullo già eseguito o da verificare per questo scontrino";
        if (!"AXON_DADO".equals(original.model) || !"AXON_DADO".equals(currentModel)) return "Annullo automatico disponibile solo con Axon Dado RT: esegui l'annullo dal registratore";
        int[] zn = zAndNumber(original.documentNumber);
        if (zn == null) return "Numero di chiusura Z dello scontrino non noto: esegui l'annullo dal registratore";
        if (original.docDate == null || original.docDate.isEmpty() || original.detail == null || !original.detail.matches("[A-Za-z0-9-]{5,32}")) return "Data o matricola dello scontrino non note: esegui l'annullo dal registratore";
        return null;
    }

    /** "ZZZZ-NNNN" → {z, n}; null se il numero Z manca. */
    public static int[] zAndNumber(String documentNumber) {
        if (documentNumber == null || !documentNumber.matches("[0-9]{1,4}-[0-9]{1,4}")) return null;
        String[] p = documentNumber.split("-");
        int z = Integer.parseInt(p[0]), n = Integer.parseInt(p[1]);
        return z < 1 || n < 1 ? null : new int[]{z, n};
    }

    public static void review(Store store, String id, boolean emitted, String documentNumber) throws Exception {
        Entry e = store.entry(id);
        if (e == null || !needsReview(e)) throw new Exception("Operazione già conclusa");
        e.state = emitted ? VERIFIED_EMITTED : VERIFIED_NOT_EMITTED;
        if (documentNumber != null && !documentNumber.isEmpty()) e.documentNumber = documentNumber;
        store.save(e);
    }
}
