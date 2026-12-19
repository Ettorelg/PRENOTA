package it.alphaprenota.postazione;

import org.json.JSONObject;

import java.math.BigDecimal;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Registro cassa locale della postazione (chiusura giornaliera). Regole:
 * - una riga si conta solo dopo la conferma del server (stato OK): un incasso in coda è PENDING, se rifiutato viene cancellato;
 * - "incassato" = denaro (contanti, carta, bonifico, altro): incassi, vendite di pacchetti/gift card/prepagate, storni (negativi);
 * - "consumo buoni" = sedute di pacchetto e pagamenti con gift card/prepagata (già incassati alla vendita): mai nell'incassato.
 */
final class CashLog {
    private CashLog() {}

    static final String INCASSO = "INCASSO", VENDITA = "VENDITA", STORNO = "STORNO", BUONO = "BUONO";
    static final String PENDING = "PENDING", OK = "OK";
    static final String[] MONEY = {"CASH", "CARD", "TRANSFER", "OTHER"};

    /** Riga da registrare: {kind, method, amount, appointmentId}. */
    static final class Entry {
        final String kind, method, amount, appointmentId;
        Entry(String kind, String method, String amount, String appointmentId) { this.kind = kind; this.method = method; this.amount = amount; this.appointmentId = appointmentId; }
    }

    static boolean money(String method) { for (String m : MONEY) if (m.equals(method)) return true; return false; }

    /**
     * Movimento di cassa di un'operazione confermata dal server (null = nessuno). `cardKind` serve per giftcard.pay
     * (GIFT → GIFT_CARD, PREPAID → PREPAID), ricavato dalla cache locale; se ignoto vale GIFT_CARD.
     */
    static Entry entry(String type, JSONObject data, JSONObject result, String cardKind) {
        if (data == null) return null;
        JSONObject r = result == null ? new JSONObject() : result;
        switch (type) {
            case "payment.record":
                return new Entry(INCASSO, data.optString("method"), data.optString("amount"), data.optString("appointmentId"));
            case "package.sell":
                return new Entry(VENDITA, data.optString("method"), r.optString("price", "0"), null);
            case "giftcard.sell":
                return new Entry(VENDITA, data.optString("method"), data.optString("amount"), null);
            case "sale.quick": // v10 vendita al banco: totale calcolato dal server (prezzi di vendita attuali)
                return new Entry(VENDITA, data.optString("method"), r.optString("total", data.optString("total", "0")), null);
            case "package.consume": {
                String covered = r.optString("covered", "0");
                return Money.of(covered).signum() > 0 ? new Entry(BUONO, "PACKAGE", covered, data.optString("appointmentId")) : null;
            }
            case "giftcard.pay":
                return new Entry(BUONO, "PREPAID".equals(cardKind) ? "PREPAID" : "GIFT_CARD", data.optString("amount"), data.optString("appointmentId"));
            case "sale.void": { // v11 storno vendita al banco: denaro restituito (negativo) sul metodo della vendita
                String method = r.optString("method");
                if (method.isEmpty() || Money.of(r.optString("refundToCustomer", "0")).signum() <= 0) return null;
                return new Entry(STORNO, method, Money.str(Money.of(r.optString("refundToCustomer")).negate()), null);
            }
            case "payment.reverse": {
                String method = r.optString("method");
                if (method.isEmpty()) return null;
                return new Entry(money(method) ? STORNO : BUONO, method, Money.str(Money.of(r.optString("amount", "0")).negate()), null);
            }
            default: return null;
        }
    }

    /** Riepilogo: incassato per metodo (denaro), totale incassato, consumo buoni per metodo e totale. Righe: {amount, method, operator, at, appointmentId, kind}. */
    static final class Summary {
        final Map<String, BigDecimal> collected = new LinkedHashMap<>(), vouchers = new LinkedHashMap<>();
        BigDecimal collectedTotal = BigDecimal.ZERO.setScale(2), voucherTotal = BigDecimal.ZERO.setScale(2), sales = BigDecimal.ZERO.setScale(2), reversals = BigDecimal.ZERO.setScale(2);
        int collectedCount, voucherCount;
    }

    static Summary summarize(List<String[]> rows) {
        Summary s = new Summary();
        for (String code : MONEY) s.collected.put(code, BigDecimal.ZERO.setScale(2));
        for (String[] r : rows) {
            BigDecimal amount = Money.of(r[0]);
            String kind = r.length > 5 && r[5] != null ? r[5] : INCASSO;
            if (BUONO.equals(kind) || !money(r[1])) {
                s.vouchers.put(r[1], s.vouchers.containsKey(r[1]) ? s.vouchers.get(r[1]).add(amount) : amount);
                s.voucherTotal = s.voucherTotal.add(amount); s.voucherCount++;
                continue;
            }
            s.collected.put(r[1], s.collected.get(r[1]).add(amount));
            s.collectedTotal = s.collectedTotal.add(amount); s.collectedCount++;
            if (VENDITA.equals(kind)) s.sales = s.sales.add(amount);
            if (STORNO.equals(kind)) s.reversals = s.reversals.add(amount.negate());
        }
        return s;
    }
}
