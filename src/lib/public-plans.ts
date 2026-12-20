import type { BillingPlan } from "@/lib/billing/service";

/** Piano "in vendita" sulla landing: attivo e con almeno un prezzo pubblico. */
export function isPlanOnSale(plan: Pick<BillingPlan, "active" | "monthlyPriceCents" | "yearlyPriceCents">) {
  return plan.active && (plan.monthlyPriceCents != null || plan.yearlyPriceCents != null);
}

/** Acquistabile online subito: serve il prezzo Stripe per l'intervallo scelto. */
export function canBuyOnline(plan: Pick<BillingPlan, "stripePriceMonthly" | "stripePriceYearly">, interval: BillingInterval) {
  return Boolean(interval === "year" ? plan.stripePriceYearly : plan.stripePriceMonthly);
}

export type BillingInterval = "month" | "year";
/** Intenzione di acquisto che sopravvive a registrazione/login: ?piano=<code>&intervallo=month|year */
export type SignupIntent = { plan: string; interval: BillingInterval };

const PLAN_CODE = /^[a-z0-9][a-z0-9_-]{0,39}$/i;

export function parseSignupIntent(params: { piano?: string | string[]; intervallo?: string | string[] }): SignupIntent | null {
  const plan = typeof params.piano === "string" ? params.piano.trim() : "";
  if (!PLAN_CODE.test(plan)) return null;
  return { plan, interval: params.intervallo === "year" ? "year" : "month" };
}

export function trialPath(intent: SignupIntent | null) {
  return intent ? `/prova-gratuita?${new URLSearchParams({ piano: intent.plan, intervallo: intent.interval })}` : "/prova-gratuita";
}

/** Destinazioni post-registrazione ammesse: percorso fisso o /prova-gratuita con intenzione valida. */
export function isAllowedTrialDestination(value: string) {
  if (value === "/prova-gratuita") return true;
  const match = /^\/prova-gratuita\?(.*)$/.exec(value);
  if (!match) return false;
  const params = Object.fromEntries(new URLSearchParams(match[1]));
  const intent = parseSignupIntent(params);
  return Boolean(intent) && trialPath(intent) === value;
}

export const formatEuro = (cents: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", minimumFractionDigits: cents % 100 ? 2 : 0 }).format(cents / 100);
