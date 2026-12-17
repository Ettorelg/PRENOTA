import { licenceFor, normalizeStatus, type LicenceState } from "@/lib/billing/state";

/** Riga aggregata di un salone per la dashboard super-admin (una query, nessun N+1). */
export type AdminBusinessRow = {
  id: string; name: string; slug: string; businessType: string; createdAt: string;
  status: string | null; adminOverride: string | null; trialEndsAt: string | null; currentPeriodEnd: string | null; pastDueSince: string | null;
  cancelAtPeriodEnd: boolean; billingInterval: string | null; stripeCustomerId: string | null; stripeSubscriptionId: string | null; planId: string | null;
  owners: string | null; stationsActive: number; stationsTotal: number; staff: number; appointments30: number; lastActivity: string | null;
  /** Pagamenti online clienti (Stripe Connect): percentuale in punti base e stato dell'account del salone. */
  commissionBps?: number; connectAccountId?: string | null; connectStatus?: string | null;
};

export type AdminPlanPrice = { id: string; name: string; monthlyPriceCents: number | null; yearlyPriceCents: number | null; maxStations: number | null };

/** Stato sintetico mostrato nel badge. */
export type LicenceBadge = "paid" | "trial" | "grace" | "free" | "suspended";

export function licenceOfRow(row: AdminBusinessRow, now = new Date()): LicenceState {
  if (!row.status) return licenceFor(null, now);
  return licenceFor({
    status: normalizeStatus(row.status), trialEndsAt: row.trialEndsAt ? new Date(row.trialEndsAt) : null,
    pastDueSince: row.pastDueSince ? new Date(row.pastDueSince) : null, adminOverride: row.adminOverride === "SUSPENDED" ? "SUSPENDED" : null,
  }, now);
}

export function badgeOf(state: LicenceState): LicenceBadge {
  return state.active ? state.kind : "suspended";
}

/** Contributo mensile (centesimi) di un salone: solo abbonamenti Stripe paganti (active o past_due in tolleranza) con piano. */
export function monthlyRevenueCents(row: AdminBusinessRow, plan: AdminPlanPrice | undefined, state: LicenceState) {
  if (!plan || !state.active || (state.kind !== "paid" && state.kind !== "grace")) return 0;
  if (row.billingInterval === "year") return plan.yearlyPriceCents != null ? Math.round(plan.yearlyPriceCents / 12) : (plan.monthlyPriceCents ?? 0);
  return plan.monthlyPriceCents ?? (plan.yearlyPriceCents != null ? Math.round(plan.yearlyPriceCents / 12) : 0);
}

export type AdminKpis = {
  total: number; active: number; trial: number; suspended: number; free: number; paid: number;
  mrrCents: number; arrCents: number; new30: number; stationsOnline: number; stationsTotal: number;
  trialsEnding7: number; pastDue: number;
};

const DAY = 86_400_000;

export function computeKpis(rows: AdminBusinessRow[], plans: AdminPlanPrice[], now = new Date()): AdminKpis {
  const byId = new Map(plans.map(plan => [plan.id, plan]));
  const k: AdminKpis = { total: rows.length, active: 0, trial: 0, suspended: 0, free: 0, paid: 0, mrrCents: 0, arrCents: 0, new30: 0, stationsOnline: 0, stationsTotal: 0, trialsEnding7: 0, pastDue: 0 };
  for (const row of rows) {
    const state = licenceOfRow(row, now);
    if (state.active) k.active++; else k.suspended++;
    if (state.active && state.kind === "trial") { k.trial++; if (state.daysLeft <= 7) k.trialsEnding7++; }
    if (state.active && state.kind === "free") k.free++;
    if (state.active && (state.kind === "paid" || state.kind === "grace")) k.paid++;
    if (row.status === "past_due") k.pastDue++;
    k.mrrCents += monthlyRevenueCents(row, row.planId ? byId.get(row.planId) : undefined, state);
    if (now.getTime() - new Date(row.createdAt).getTime() <= 30 * DAY) k.new30++;
    k.stationsOnline += row.stationsActive;
    k.stationsTotal += row.stationsTotal;
  }
  k.arrCents = k.mrrCents * 12;
  return k;
}

export const euro = (cents: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: cents % 100 ? 2 : 0 }).format(cents / 100);
