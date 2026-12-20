/**
 * Logica pura dei pagamenti online (importi sempre in centesimi interi, percentuali in punti base).
 * Modello ripreso da AlphaMenu (stripe_license_fees.py + stripe_split.py): addebito diretto sull'account
 * Stripe del salone, il Superadmin fissa una percentuale "di riferimento" per salone che include un costo Stripe
 * indicativo (1,5%); Alpha trattiene come application_fee la differenza, arrotondata al centesimo (ROUND_HALF_UP).
 */

export const DEFAULT_COMMISSION_BPS = 350; // 2% Alpha + 1,5% costo Stripe indicativo (decisione del titolare 2026-12-20)
export const STRIPE_REFERENCE_BPS = 150;
export const STRIPE_REFERENCE_FIXED_CENTS = 25;
/** Minuti per cui uno slot resta bloccato in attesa del pagamento (Stripe Checkout accetta minimo 30 minuti). */
export const PAYMENT_HOLD_MINUTES = 30;
export const DEFAULT_REFUND_HOURS = 24;

export const PAYMENT_MODES = ["NONE", "DEPOSIT", "FULL", "CHOICE"] as const;
export type PaymentMode = (typeof PAYMENT_MODES)[number];
export const PAYMENT_MODE_LABELS: Record<PaymentMode, string> = {
  NONE: "Nessun pagamento online",
  DEPOSIT: "Acconto obbligatorio",
  FULL: "Pagamento completo obbligatorio",
  CHOICE: "Il cliente sceglie (acconto o intero)",
};
export type DepositType = "FIXED" | "PERCENT";
export type PaymentChoice = "DEPOSIT" | "FULL";

const PERCENT_ERROR = "Indica una percentuale tra 0 e 99,99, con massimo due decimali.";

export function percentage(bps: number) {
  return bps ? (bps / 100).toFixed(2).replace(/\.?0+$/, "").replace(".", ",") : "0";
}

/** "5", "4,5", "4.25" → punti base. Rifiuta valori fuori [0,100) o con più di due decimali. */
export function parsePercentage(value: unknown): number {
  if (typeof value !== "string" && typeof value !== "number") throw new Error(PERCENT_ERROR);
  const text = String(value).trim().replace(",", ".");
  if (!/^\d{1,2}(\.\d{1,2})?$/.test(text)) throw new Error(PERCENT_ERROR);
  const [whole, decimals = ""] = text.split(".");
  return Number(whole) * 100 + Number(decimals.padEnd(2, "0"));
}

/** Arrotondamento al centesimo ROUND_HALF_UP su interi (nessun errore in virgola mobile). */
export function bpsAmount(cents: number, bps: number) {
  if (!Number.isInteger(cents) || cents <= 0 || !Number.isInteger(bps) || bps < 0 || bps >= 10_000) throw new Error("Importo o percentuale della commissione non validi.");
  return Math.floor((cents * bps + 5_000) / 10_000);
}

export function alphaBps(totalBps: number) {
  if (!Number.isInteger(totalBps) || totalBps < STRIPE_REFERENCE_BPS || totalBps >= 10_000) throw new Error("Imposta dal Superadmin una percentuale di riferimento di almeno 1,5%.");
  return totalBps - STRIPE_REFERENCE_BPS;
}

/** application_fee_amount (centesimi) trattenuta da Alpha su un pagamento di `cents`. */
export function applicationFee(cents: number, totalBps: number) {
  return bpsAmount(cents, alphaBps(totalBps));
}

export function pricing(totalBps: number) {
  const valid = Number.isInteger(totalBps) && totalBps >= STRIPE_REFERENCE_BPS && totalBps < 10_000;
  return {
    commissionBps: totalBps, commissionPercent: percentage(totalBps), valid,
    alphaBps: valid ? alphaBps(totalBps) : null, alphaPercent: valid ? percentage(alphaBps(totalBps)) : null,
    stripeReferencePercent: percentage(STRIPE_REFERENCE_BPS), stripeReferenceFixedCents: STRIPE_REFERENCE_FIXED_CENTS,
  };
}

export type PaymentRule = { mode: PaymentMode; depositType: DepositType; depositValue: number };

/** Regola effettiva: l'eventuale impostazione del servizio prevale su quella del salone. */
export function effectiveRule(salon: PaymentRule, serviceMode: PaymentMode | null | undefined): PaymentRule {
  return serviceMode ? { ...salon, mode: serviceMode } : salon;
}

/** Acconto in centesimi per un servizio da `priceCents`: mai superiore al prezzo, minimo 50 centesimi (limite Stripe EUR). */
export function depositCents(priceCents: number, rule: Pick<PaymentRule, "depositType" | "depositValue">) {
  const raw = rule.depositType === "PERCENT" ? Math.floor((priceCents * rule.depositValue + 5_000) / 10_000) : rule.depositValue;
  return Math.min(priceCents, Math.max(0, raw));
}

export const MIN_CHARGE_CENTS = 50;

/**
 * Quanto incassare online. `choice` è considerata solo in modalità CHOICE (default: acconto).
 * null = nessun pagamento online (modalità NONE, prezzo zero o importo sotto il minimo Stripe).
 */
export function amountDue(priceCents: number, rule: PaymentRule, choice?: PaymentChoice | null): { kind: PaymentChoice; cents: number } | null {
  if (rule.mode === "NONE" || priceCents < MIN_CHARGE_CENTS) return null;
  const kind: PaymentChoice = rule.mode === "FULL" ? "FULL" : rule.mode === "DEPOSIT" ? "DEPOSIT" : choice === "FULL" ? "FULL" : "DEPOSIT";
  const cents = kind === "FULL" ? priceCents : depositCents(priceCents, rule);
  if (cents < MIN_CHARGE_CENTS) return null;
  return { kind: cents >= priceCents ? "FULL" : kind, cents };
}

/**
 * Rimborso secondo la politica del salone: rimborso completo se l'annullamento avviene almeno `hours` ore prima
 * dell'inizio, altrimenti l'importo è trattenuto. `alreadyRefunded` evita doppi rimborsi.
 */
export function policyRefundCents(input: { paidCents: number; alreadyRefundedCents: number; startsAt: Date; now: Date; hours: number }) {
  const remaining = Math.max(0, input.paidCents - input.alreadyRefundedCents);
  const early = input.startsAt.getTime() - input.now.getTime() >= input.hours * 3_600_000;
  return early ? remaining : 0;
}

/** Quota della commissione Alpha da restituire (cumulativa) per un rimborso di `refundedCents` su `amountCents`. */
export function feeRefundTarget(feeCents: number, refundedCents: number, amountCents: number) {
  if (amountCents <= 0 || refundedCents <= 0) return 0;
  if (refundedCents >= amountCents) return feeCents;
  return Math.floor((feeCents * refundedCents * 2 + amountCents) / (amountCents * 2));
}

export const euro = (cents: number) => `€ ${(cents / 100).toFixed(2).replace(".", ",")}`;
