package it.alphaprenota.postazione;

import java.math.BigDecimal;
import java.text.Normalizer;

/** Una vendita fiscale a riga singola (servizio del salone). */
public final class FiscalSale {
    public final String operationId, appointmentId, description, method; // method: CASH | CARD
    public final BigDecimal amount;
    public final int department, cashIndex, cardIndex;

    public FiscalSale(String operationId, String appointmentId, String description, BigDecimal amount, String method,
                      int department, int cashIndex, int cardIndex) {
        this.operationId = operationId; this.appointmentId = appointmentId; this.description = description;
        this.amount = amount.setScale(2, java.math.RoundingMode.UNNECESSARY); this.method = method;
        this.department = department; this.cashIndex = cashIndex; this.cardIndex = cardIndex;
    }

    public boolean cash() { return "CASH".equals(method); }
    public int tenderIndex() { return cash() ? cashIndex : cardIndex; }

    public void validate(int maxDepartment) throws Exception {
        if (!"CASH".equals(method) && !"CARD".equals(method)) throw new Exception("Scontrino solo per contanti o carta");
        if (amount.signum() <= 0) throw new Exception("Importo non valido");
        if (department < 1 || department > maxDepartment) throw new Exception("Reparto fiscale non valido: verifica il codice IVA/reparto in dashboard");
        if (tenderIndex() < 1 || tenderIndex() > 20) throw new Exception("Configura il totalizzatore " + (cash() ? "contanti" : "carta") + " nelle impostazioni fiscali");
    }

    /** Testo per il registratore: ASCII stampabile, senza '/', max width. */
    public static String text(String name, int width) throws Exception {
        String value = Normalizer.normalize(name == null ? "" : name, Normalizer.Form.NFKD).replaceAll("[^\\x20-\\x7E]", "").replace('/', '-').trim();
        if (value.isEmpty()) value = "SERVIZIO";
        return value.substring(0, Math.min(width, value.length()));
    }
}
