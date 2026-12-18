/** Metodi che rappresentano denaro realmente incassato. */
export const MONEY_METHODS = ["CASH", "CARD", "TRANSFER", "OTHER"] as const;
/** Metodi che consumano un valore già incassato alla vendita (pacchetto, gift card, prepagata): non sono incasso. */
export const VOUCHER_METHODS = ["PACKAGE", "GIFT_CARD", "PREPAID"] as const;

export type CashRow = { source: "APPOINTMENT" | "PACKAGE_SALE" | "GIFTCARD_SALE" | "PREPAID_SALE" | "COUNTER_SALE"; method: string; count: number; amount: number; reversals?: number };
export type MethodLine = { method: string; count: number; amount: string };

const fixed = (value: number) => (Math.round(value * 100) / 100).toFixed(2);

/**
 * Separa l'incassato (denaro: appuntamenti + vendite di pacchetti/gift card/prepagate, al netto degli storni)
 * (+ vendite al banco v10) dal consumo di buoni (sedute di pacchetto e pagamenti con gift card/prepagata, già incassati alla vendita).
 */
export function splitCash(rows: CashRow[]) {
  const byMethod = (list: CashRow[]) => {
    const map = new Map<string, { count: number; amount: number }>();
    for (const row of list) { const m = map.get(row.method) ?? { count: 0, amount: 0 }; m.count += row.count; m.amount += row.amount; map.set(row.method, m); }
    return [...map].sort(([a], [b]) => a.localeCompare(b)).map(([method, v]): MethodLine => ({ method, count: v.count, amount: fixed(v.amount) }));
  };
  const money = rows.filter(r => r.source !== "APPOINTMENT" || (MONEY_METHODS as readonly string[]).includes(r.method));
  const vouchers = rows.filter(r => r.source === "APPOINTMENT" && (VOUCHER_METHODS as readonly string[]).includes(r.method));
  const sum = (list: CashRow[]) => list.reduce((total, r) => total + r.amount, 0);
  const sales = (source: CashRow["source"]) => { const list = rows.filter(r => r.source === source); return { count: list.reduce((n, r) => n + r.count, 0), amount: fixed(sum(list)) }; };
  return {
    collected: { total: fixed(sum(money)), byMethod: byMethod(money), services: fixed(sum(money.filter(r => r.source === "APPOINTMENT"))), packageSales: sales("PACKAGE_SALE"), giftCardSales: sales("GIFTCARD_SALE"), prepaidSales: sales("PREPAID_SALE"), counterSales: sales("COUNTER_SALE"), reversals: fixed(money.reduce((n, r) => n + (r.reversals ?? 0), 0)) },
    voucherUsage: { total: fixed(sum(vouchers)), byMethod: byMethod(vouchers), reversals: fixed(vouchers.reduce((n, r) => n + (r.reversals ?? 0), 0)) },
  };
}
