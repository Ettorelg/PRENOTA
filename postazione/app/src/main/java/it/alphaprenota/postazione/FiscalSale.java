package it.alphaprenota.postazione;

import java.math.BigDecimal;
import java.text.Normalizer;

/**
 * Una vendita fiscale a riga singola (servizio del salone). {@code amount} = incassato ora con {@code method};
 * {@code prepaid} (app 0.12.0) = parte già pagata online (Stripe), registrata come pagamento elettronico.
 * Il totale dello scontrino è {@code amount + prepaid}.
 */
public final class FiscalSale {
    public final String operationId, appointmentId, description, method; // method: CASH | CARD
    public final BigDecimal amount, prepaid;
    public final int department, cashIndex, cardIndex;

    public FiscalSale(String operationId, String appointmentId, String description, BigDecimal amount, String method,
                      int department, int cashIndex, int cardIndex) {
        this(operationId, appointmentId, description, amount, BigDecimal.ZERO, method, department, cashIndex, cardIndex);
    }

    public FiscalSale(String operationId, String appointmentId, String description, BigDecimal amount, BigDecimal prepaid, String method,
                      int department, int cashIndex, int cardIndex) {
        this.operationId = operationId; this.appointmentId = appointmentId; this.description = description;
        this.amount = amount.setScale(2, java.math.RoundingMode.UNNECESSARY); this.method = method;
        this.prepaid = (prepaid == null ? BigDecimal.ZERO : prepaid).setScale(2, java.math.RoundingMode.UNNECESSARY);
        this.department = department; this.cashIndex = cashIndex; this.cardIndex = cardIndex;
    }

    public boolean cash() { return "CASH".equals(method); }
    public int tenderIndex() { return cash() ? cashIndex : cardIndex; }
    /** Totale dello scontrino (riga di vendita). */
    public BigDecimal total() { return amount.add(prepaid); }
    public boolean hasPrepaid() { return prepaid.signum() > 0; }
    public boolean hasCollected() { return amount.signum() > 0; }

    public void validate(int maxDepartment) throws Exception {
        if (hasCollected() && !"CASH".equals(method) && !"CARD".equals(method)) throw new Exception("Scontrino solo per contanti o carta");
        if (amount.signum() < 0 || prepaid.signum() < 0 || total().signum() <= 0) throw new Exception("Importo non valido");
        if (hasPrepaid() && (cardIndex < 1 || cardIndex > 20)) throw new Exception("Configura il totalizzatore carta/POS (pagamento elettronico) nelle impostazioni fiscali");
        if (department < 1 || department > maxDepartment) throw new Exception("Reparto fiscale non valido: verifica il codice IVA/reparto in dashboard");
        if (hasCollected() && (tenderIndex() < 1 || tenderIndex() > 20)) throw new Exception("Configura il totalizzatore " + (cash() ? "contanti" : "carta") + " nelle impostazioni fiscali");
    }

    /**
     * Parte online da includere nello scontrino: {@code onlineToFiscalize} dal server, ma 0 se questa postazione ha già
     * avviato/emesso (o ha in verifica) uno scontrino con prepagato per lo stesso appuntamento (sync non ancora arrivato).
     */
    public static BigDecimal prepaidToInclude(BigDecimal onlineToFiscalize, java.util.List<FiscalJournal.Entry> journal, String appointmentId) {
        if (onlineToFiscalize == null || onlineToFiscalize.signum() <= 0 || appointmentId == null) return BigDecimal.ZERO;
        if (journal != null) for (FiscalJournal.Entry e : journal) {
            if (!appointmentId.equals(e.appointmentId) || e.prepaid == null || Money.of(e.prepaid).signum() <= 0) continue;
            if (FiscalJournal.NOT_SENT.equals(e.state) || FiscalJournal.VERIFIED_NOT_EMITTED.equals(e.state)) continue;
            if (voided(journal, e.id)) continue; // (v12) scontrino acconto annullato dopo un rimborso: il trattenuto si riemette
            return BigDecimal.ZERO;
        }
        return onlineToFiscalize.setScale(2, java.math.RoundingMode.HALF_UP);
    }

    private static boolean voided(java.util.List<FiscalJournal.Entry> journal, String id) {
        for (FiscalJournal.Entry v : journal) if (v.isVoid() && id.equals(v.originalId) && v.emitted()) return true;
        return false;
    }

    /** Testo per il registratore: ASCII stampabile, senza '/', max width. */
    public static String text(String name, int width) throws Exception {
        String value = Normalizer.normalize(name == null ? "" : name, Normalizer.Form.NFKD).replaceAll("[^\\x20-\\x7E]", "").replace('/', '-').trim();
        if (value.isEmpty()) value = "SERVIZIO";
        return value.substring(0, Math.min(width, value.length()));
    }
}
