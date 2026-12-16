package it.alphaprenota.postazione;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.text.NumberFormat;
import java.util.Locale;

/** Importi come stringhe decimali "25.00" (contratto API). */
public final class Money {
    private Money() {}
    public static BigDecimal of(String s) {
        if (s == null || s.trim().isEmpty() || "null".equals(s)) return BigDecimal.ZERO.setScale(2);
        try { return new BigDecimal(s.trim().replace(',', '.')).setScale(2, RoundingMode.HALF_UP); } catch (Exception e) { return BigDecimal.ZERO.setScale(2); }
    }
    public static String str(BigDecimal v) { return v.setScale(2, RoundingMode.HALF_UP).toPlainString(); }
    public static String fmt(String s) { return fmt(of(s)); }
    public static String fmt(BigDecimal v) { NumberFormat f = NumberFormat.getCurrencyInstance(Locale.ITALY); return f.format(v); }
}
