import { OPTIONAL_MODULES, type BusinessModule } from "@/lib/business-settings";

/**
 * Stato dell'abbonamento del salone e regole (pure, senza DB) che ne derivano la licenza.
 * Le righe locali sono aggiornate dal webhook Stripe; la licenza (businesses.active) è una conseguenza.
 */
export const SUBSCRIPTION_STATUSES = [
  "trialing", "active", "past_due", "canceled", "unpaid", "incomplete", "incomplete_expired", "paused",
  // Stati locali (non Stripe): licenza gratuita concessa dal super-admin e saloni esistenti prima degli abbonamenti.
  "comped", "legacy",
] as const;
export type SubscriptionStatus = typeof SUBSCRIPTION_STATUSES[number];

export type AdminOverride = "SUSPENDED" | null;

export type SubscriptionSnapshot = {
  status: SubscriptionStatus;
  trialEndsAt: Date | null;
  pastDueSince: Date | null;
  adminOverride: AdminOverride;
};

export type LicenceState =
  | { active: true; kind: "trial"; daysLeft: number }
  | { active: true; kind: "paid" }
  | { active: true; kind: "free" }
  | { active: true; kind: "grace"; graceEndsAt: Date }
  | { active: false; kind: "suspended"; reason: "admin" | "trial_expired" | "payment" | "canceled" | "incomplete" };

const DAY = 86_400_000;

export function graceDays() {
  const value = Number(process.env.BILLING_GRACE_DAYS ?? 7);
  return Number.isFinite(value) && value >= 0 ? Math.floor(value) : 7;
}

export function normalizeStatus(value: unknown): SubscriptionStatus {
  return SUBSCRIPTION_STATUSES.includes(value as SubscriptionStatus) ? value as SubscriptionStatus : "incomplete";
}

/** Stato abbonamento → licenza. Ordine: sospensione manuale > omaggio/legacy > stati Stripe. */
export function licenceFor(sub: SubscriptionSnapshot | null, now = new Date(), grace = graceDays()): LicenceState {
  // Nessuna riga: salone precedente agli abbonamenti non ancora migrato → mai sospeso per questo.
  if (!sub) return { active: true, kind: "free" };
  if (sub.adminOverride === "SUSPENDED") return { active: false, kind: "suspended", reason: "admin" };
  switch (sub.status) {
    case "comped": case "legacy": return { active: true, kind: "free" };
    case "active": return { active: true, kind: "paid" };
    case "trialing": {
      if (!sub.trialEndsAt) return { active: true, kind: "trial", daysLeft: 0 };
      const left = sub.trialEndsAt.getTime() - now.getTime();
      return left > 0 ? { active: true, kind: "trial", daysLeft: Math.ceil(left / DAY) } : { active: false, kind: "suspended", reason: "trial_expired" };
    }
    case "past_due": {
      const since = sub.pastDueSince ?? now;
      const graceEndsAt = new Date(since.getTime() + grace * DAY);
      return graceEndsAt > now ? { active: true, kind: "grace", graceEndsAt } : { active: false, kind: "suspended", reason: "payment" };
    }
    case "unpaid": return { active: false, kind: "suspended", reason: "payment" };
    case "canceled": case "paused": return { active: false, kind: "suspended", reason: "canceled" };
    case "incomplete": case "incomplete_expired": return { active: false, kind: "suspended", reason: "incomplete" };
  }
}

export const SUSPENSION_MESSAGES: Record<Extract<LicenceState, { active: false }>["reason"], string> = {
  admin: "La licenza è stata sospesa dall’amministrazione Alpha Prenota.",
  trial_expired: "Il periodo di prova è terminato: scegli un piano per riattivare il salone.",
  payment: "Il pagamento dell’abbonamento non è andato a buon fine: aggiorna il metodo di pagamento per riattivare il salone.",
  canceled: "L’abbonamento è stato annullato: scegli un piano per riattivare il salone.",
  incomplete: "L’attivazione dell’abbonamento non è stata completata: riprova dalla pagina Abbonamento.",
};

/** Limiti di un piano. null = illimitato. */
export type PlanLimits = { maxStations: number | null; maxStaff: number | null; modules: BusinessModule[]; whatsappReminders: boolean };
export const UNLIMITED: PlanLimits = { maxStations: null, maxStaff: null, modules: [...OPTIONAL_MODULES], whatsappReminders: true };

export function parsePlanModules(value: string | null | undefined): BusinessModule[] {
  const values = (value ?? "").split(",");
  return OPTIONAL_MODULES.filter(module => values.includes(module));
}

export class PlanLimitError extends Error {}

export function assertWithinLimit(kind: "stations" | "staff", current: number, limits: PlanLimits) {
  const max = kind === "stations" ? limits.maxStations : limits.maxStaff;
  if (max === null || current < max) return;
  throw new PlanLimitError(kind === "stations"
    ? `Il tuo piano consente al massimo ${max} postazion${max === 1 ? "e" : "i"} attiv${max === 1 ? "a" : "e"}: revocane una o passa a un piano superiore dalla pagina Abbonamento.`
    : `Il tuo piano consente al massimo ${max} membr${max === 1 ? "o" : "i"} dello staff: passa a un piano superiore dalla pagina Abbonamento.`);
}

export function disallowedModules(requested: readonly BusinessModule[], limits: PlanLimits) {
  return requested.filter(module => !limits.modules.includes(module));
}

export function assertModulesAllowed(requested: readonly BusinessModule[], limits: PlanLimits, labels: Record<BusinessModule, string>) {
  const blocked = disallowedModules(requested, limits);
  if (blocked.length) throw new PlanLimitError(`Non incluso nel tuo piano: ${blocked.map(module => labels[module]).join(", ")}. Passa a un piano superiore dalla pagina Abbonamento.`);
}

export function assertWhatsappAllowed(enabled: boolean, limits: PlanLimits) {
  if (enabled && !limits.whatsappReminders) throw new PlanLimitError("I promemoria WhatsApp non sono inclusi nel tuo piano: passa a un piano superiore dalla pagina Abbonamento.");
}
