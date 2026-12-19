package it.alphaprenota.postazione;

/**
 * Protocollo comandi Axon-Micrelec (pacchetti "X/", ":/", "{/", "3/S/...", "5/..."), condiviso da
 * Dado RT G100 (HTTP) e DCR13/C80 (Fiscal Core Android). Portato da AlphaMenu Axon.java e Dcr13Core.java
 * e ridotto a scontrino di una riga + un pagamento.
 */
public final class AxonProtocol {
    /** Canale comandi: una richiesta, una risposta, nessun reinvio automatico. */
    public interface Wire { String request(String packet) throws Exception; }

    /** Istantanea in sola lettura del Dado G100 (GET /_io?cmd=0): device.serial, rtc.date, ej.lastdoc.{zno,docno}. */
    public interface Snapshot { org.json.JSONObject snapshot() throws Exception; }

    /** Data Axon (yyyy-MM-dd, dd/MM/yyyy, dd-MM-yyyy, yyyyMMdd, ddMMyyyy, ddMMyy) → yyyy-MM-dd (porting di AlphaMenu AxonDigitalReceipt.documentDate). */
    static java.time.LocalDate date(String value) throws Exception {
        String t = value == null ? "" : value.trim();
        java.time.format.DateTimeFormatter[] formats;
        if (t.matches("[0-9]{4}-[0-9]{2}-[0-9]{2}")) formats = new java.time.format.DateTimeFormatter[]{java.time.format.DateTimeFormatter.ofPattern("uuuu-MM-dd")};
        else if (t.matches("[0-9]{2}[-/][0-9]{2}[-/][0-9]{4}")) { t = t.replace('-', '/'); formats = new java.time.format.DateTimeFormatter[]{java.time.format.DateTimeFormatter.ofPattern("dd/MM/uuuu")}; }
        else if (t.matches("[0-9]{8}")) formats = new java.time.format.DateTimeFormatter[]{java.time.format.DateTimeFormatter.ofPattern("uuuuMMdd"), java.time.format.DateTimeFormatter.ofPattern("ddMMuuuu")};
        else if (t.matches("[0-9]{6}")) formats = new java.time.format.DateTimeFormatter[]{new java.time.format.DateTimeFormatterBuilder().appendPattern("ddMM").appendValueReduced(java.time.temporal.ChronoField.YEAR, 2, 2, 2000).toFormatter()};
        else throw new Exception("Data del registratore non valida");
        for (java.time.format.DateTimeFormatter f : formats)
            try { return java.time.LocalDate.parse(t, f.withResolverStyle(java.time.format.ResolverStyle.STRICT)); } catch (java.time.DateTimeException ignored) {}
        throw new Exception("Data del registratore non valida");
    }

    /** Annullo con riferimento (G100 1.12, come AlphaMenu AxonReferencedVoid): "+/1/ddMMyyyy/Z/N////". */
    public static String voidPacket(java.time.LocalDate date, int z, int number) throws Exception {
        if (z < 1 || z > 9999 || number < 1 || number > 9999) throw new Exception("Numero documento o chiusura Z mancante");
        return "+/1/" + date.format(java.time.format.DateTimeFormatter.ofPattern("ddMMuuuu")) + "/" + z + "/" + number + "////";
    }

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
        String date = null;
        if (!dcr13 && w instanceof Snapshot) {
            // Riferimento per un eventuale annullo (Z, matricola, data): solo lettura, il documento è già confermato.
            try {
                org.json.JSONObject snap = ((Snapshot) w).snapshot(), last = snap.getJSONObject("ej").getJSONObject("lastdoc");
                if (last.getInt("docno") == number) {
                    z = last.getInt("zno");
                    serial = snap.getJSONObject("device").getString("serial").trim();
                    date = date(snap.getJSONObject("rtc").getString("date")).toString();
                }
            } catch (Exception ignored) { /* senza riferimento l'annullo resterà manuale */ }
        }
        return new FiscalProof(number, z, serial, dcr13 ? "DCR13" : "AXON_DADO", date);
    }

    /**
     * Annullo dello scontrino originale (Z, numero, data, matricola) sul Dado G100, porting di AlphaMenu AxonReferencedVoid:
     * stato libero, stessa matricola, data e contatori coerenti, originale non successivo ai contatori, documento originale
     * leggibile ("0/4/Z/N/"); poi {@code firstWrite} (intento durevole) e UN solo "+/1/…". Dopo l'invio nessun reinvio:
     * un annullo lasciato aperto (stato 5) o un numero non incrementato di 1 è un esito INCERTO.
     */
    public static FiscalProof voidReceipt(Wire w, String originalDate, int z, int number, String serial, Runnable firstWrite) throws Exception {
        String command; int previous, zNow; String today;
        if (!(w instanceof Snapshot)) throw new FiscalErrors.NotSent(new Exception("Annullo automatico disponibile solo con Axon Dado RT"));
        Snapshot sw = (Snapshot) w;
        try {
            java.time.LocalDate day = date(originalDate);
            String[] state = idle(w, false);
            org.json.JSONObject before = sw.snapshot(), last = before.getJSONObject("ej").getJSONObject("lastdoc");
            if (serial == null || !before.getJSONObject("device").getString("serial").trim().equals(serial.trim())) throw new Exception("Matricola diversa dallo scontrino originale");
            java.time.LocalDate rtc = date(before.getJSONObject("rtc").getString("date"));
            if (day.isAfter(rtc)) throw new Exception("Data originale successiva alla data del registratore");
            previous = last.getInt("docno"); zNow = last.getInt("zno"); today = rtc.toString();
            if (previous != Integer.parseInt(state[4]) || z > zNow || (z == zNow && number > previous)) throw new Exception("Riferimento originale successivo ai contatori del registratore");
            read(w, "0/4/" + z + "/" + number + "/"); // l'originale deve esistere nel giornale (errore = nessun annullo)
            String[] check = idle(w, false);
            org.json.JSONObject again = sw.snapshot(), l2 = again.getJSONObject("ej").getJSONObject("lastdoc");
            if (!again.getJSONObject("device").getString("serial").trim().equals(serial.trim()) || l2.getInt("docno") != previous || l2.getInt("zno") != zNow
                    || Integer.parseInt(check[4]) != previous || !date(again.getJSONObject("rtc").getString("date")).toString().equals(today))
                throw new Exception("Contatori, data o registratore cambiati durante la verifica: nessun annullo inviato");
            command = voidPacket(day, z, number);
        } catch (FiscalErrors.NotSent e) { throw e; }
        catch (Exception e) { throw new FiscalErrors.NotSent(e); }
        firstWrite.run();
        read(w, command);
        String[] st = read(w, "X/");
        if (st.length > 4 && "5".equals(st[3])) throw new Exception("Il registratore ha aperto un annullo da completare. Annullo non confermato: completa la procedura sul registratore senza ripetere il comando");
        String[] after = idle(w, false);
        org.json.JSONObject confirmed = sw.snapshot(), last = confirmed.getJSONObject("ej").getJSONObject("lastdoc");
        if (Integer.parseInt(after[4]) != previous + 1 || last.getInt("docno") != previous + 1 || last.getInt("zno") != zNow
                || !confirmed.getJSONObject("device").getString("serial").trim().equals(serial.trim()))
            throw new Exception("Annullo inviato ma non confermato: verifica sul registratore senza reinviarlo");
        return new FiscalProof(previous + 1, zNow, serial.trim(), "AXON_DADO", today);
    }

    static int zCompleted(Wire w) throws Exception {
        String[] f = read(w, "i/");
        if (f.length < 13 || !f[5].matches("[0-9]{1,4}")) throw new Exception("Contatore chiusure Z non verificabile");
        return Integer.parseInt(f[5]);
    }
}
