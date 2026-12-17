package it.alphaprenota.postazione;

/**
 * Protocollo comandi Axon-Micrelec (pacchetti "X/", ":/", "{/", "3/S/...", "5/..."), condiviso da
 * Dado RT G100 (HTTP) e DCR13/C80 (Fiscal Core Android). Portato da AlphaMenu Axon.java e Dcr13Core.java
 * e ridotto a scontrino di una riga + un pagamento.
 */
public final class AxonProtocol {
    /** Canale comandi: una richiesta, una risposta, nessun reinvio automatico. */
    public interface Wire { String request(String packet) throws Exception; }

    private AxonProtocol() {}

    static String[] response(String raw) throws Exception {
        if (raw == null || raw.length() > 65536) throw new Exception("Risposta registratore assente o troppo grande");
        String[] f = raw.split("/", -1);
        if (f.length < 4) throw new Exception("Risposta registratore incompleta");
        for (int i = 0; i < 3; i++) if (!f[i].matches("[0-9A-Fa-f]{2}")) throw new Exception("Formato risposta registratore non valido");
        if (Integer.parseInt(f[0], 16) != 0) throw new Exception("Registratore errore " + f[0] + " · nessun reinvio automatico");
        return f;
    }

    static String[] read(Wire w, String packet) throws Exception { return response(w.request(packet)); }

    static String stateProblem(String[] f, boolean dcr13) {
        if (f.length < 5) return "Stato registratore incompleto";
        if (dcr13 && (Integer.parseInt(f[2], 16) & 8) != 0) return "Registratore in periodo inattivo: esegui la chiusura dal programma fiscale";
        if (!f[3].equals("0") || (Integer.parseInt(f[1], 16) & 0xB7) != 0 || (Integer.parseInt(f[2], 16) & 0xFC) != 0)
            return "Registratore occupato, documento aperto o errore hardware";
        return "";
    }

    static String[] idle(Wire w, boolean dcr13) throws Exception {
        String[] f = read(w, "X/");
        String issue = stateProblem(f, dcr13);
        if (!issue.isEmpty()) throw new Exception(issue);
        Integer.parseInt(f[4]);
        return f;
    }

    static boolean department(String[] f) { return f.length >= 11 && f[9].startsWith("110") && f[9].endsWith("0"); }

    static boolean tender(String[] f, boolean cash) { return f.length >= 14 && f[7].equals(cash ? "0" : "1") && f[6].equals("0") && f[9].startsWith("10") && f[12].equals("0"); }

    public static String salePacket(FiscalSale s) throws Exception {
        return "3/S/" + FiscalSale.text(s.description, 30) + "//1/" + s.total().toPlainString() + "/" + s.department + "/////";
    }

    public static String paymentPacket(FiscalSale s, boolean dcr13) {
        String base = "5/" + s.tenderIndex() + "/" + s.amount.toPlainString() + "////";
        return dcr13 ? base : base + (s.cash() ? "PC" : "PE") + "///";
    }

    /** Pagamento elettronico della parte prepagata online (totalizzatore carta/POS, tipo PE). */
    public static String prepaidPacket(FiscalSale s, boolean dcr13) {
        String base = "5/" + s.cardIndex + "/" + s.prepaid.toPlainString() + "////";
        return dcr13 ? base : base + "PE///";
    }

    /** Pacchetti di pagamento nell'ordine di invio: prima l'elettronico prepagato, poi l'incasso in cassa (chiude lo scontrino). */
    public static java.util.List<String> paymentPackets(FiscalSale s, boolean dcr13) {
        java.util.List<String> out = new java.util.ArrayList<>();
        if (s.hasPrepaid()) out.add(prepaidPacket(s, dcr13));
        if (s.hasCollected()) out.add(paymentPacket(s, dcr13));
        return out;
    }

    /** Stato leggibile per "Test connessione": nessuna scrittura. */
    public static String health(Wire w, boolean dcr13) throws Exception {
        String[] f = read(w, "X/");
        String issue = stateProblem(f, dcr13);
        return issue.isEmpty() ? "Registratore raggiungibile e pronto (ultimo documento " + f[4] + ")" : issue;
    }

    /**
     * Emette lo scontrino. Tutti i controlli prima della prima riga di vendita lanciano NotSent.
     * {@code firstWrite} viene invocato (e deve persistere lo stato "avviata") subito prima del primo pacchetto di vendita.
     * Dopo quel punto qualsiasi errore è un esito INCERTO: il chiamante non deve reinviare.
     */
    public static FiscalProof emit(Wire w, FiscalSale sale, boolean dcr13, Runnable firstWrite) throws Exception {
        String[] before;
        int completedZ = 0;
        String serial = "";
        try {
            sale.validate(dcr13 ? 60 : 99);
            before = idle(w, dcr13);
            if (dcr13) completedZ = zCompleted(w);
            if (sale.hasCollected()) {
                String[] t = read(w, "{/" + sale.tenderIndex() + "/");
                if (!tender(t, sale.cash())) throw new Exception("Totalizzatore pagamento incompatibile: nessuna vendita inviata");
            }
            if (sale.hasPrepaid() && (!sale.hasCollected() || sale.cash())) {
                String[] t = read(w, "{/" + sale.cardIndex + "/");
                if (!tender(t, false)) throw new Exception("Totalizzatore pagamento elettronico incompatibile: nessuna vendita inviata");
            }
            String[] d = read(w, ":/" + sale.department + "/");
            if (!department(d)) throw new Exception("Reparto " + sale.department + " incompatibile: nessuna vendita inviata");
            if (dcr13) {
                String[] id = read(w, "a/");
                if (id.length >= 5) serial = id[3].trim();
                String[] check = idle(w, true);
                if (!before[4].equals(check[4]) || completedZ != zCompleted(w)) throw new Exception("Altra operazione fiscale in corso: nessun invio");
            }
        } catch (Exception e) {
            throw new FiscalErrors.NotSent(e);
        }
        firstWrite.run();
        read(w, salePacket(sale));
        for (String packet : paymentPackets(sale, dcr13)) read(w, packet);
        String[] after = idle(w, dcr13);
        int old = Integer.parseInt(before[4]), number = Integer.parseInt(after[4]);
        if (number != old + 1) throw new Exception("Numero documento non confermato (" + old + " → " + number + "). Non reinviare: verifica il registratore");
        int z = dcr13 ? zCompleted(w) + 1 : 0;
        return new FiscalProof(number, z, serial, dcr13 ? "DCR13" : "AXON_DADO");
    }

    static int zCompleted(Wire w) throws Exception {
        String[] f = read(w, "i/");
        if (f.length < 13 || !f[5].matches("[0-9]{1,4}")) throw new Exception("Contatore chiusure Z non verificabile");
        return Integer.parseInt(f[5]);
    }
}
