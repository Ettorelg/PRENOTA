import { sql, type SQL } from "drizzle-orm";
import type Stripe from "stripe";
import { db } from "@/db/client";
import { MODULE_LABELS, OPTIONAL_MODULES, parseModules, serializeModules, type BusinessModule } from "@/lib/business-settings";
import { notifyOwners } from "./notify";
import { ensureBillingSchema } from "./schema";
import {
  assertModulesAllowed, assertWhatsappAllowed, assertWithinLimit, licenceFor, normalizeStatus, parsePlanModules,
  SUSPENSION_MESSAGES, UNLIMITED, type AdminOverride, type LicenceState, type PlanLimits, type SubscriptionStatus,
} from "./state";

type Executor = { execute: (query: SQL) => Promise<{ rows: unknown[] }> };

export type BillingPlan = {
  id: string; code: string; name: string; description: string | null; monthlyPriceCents: number | null; yearlyPriceCents: number | null;
  stripePriceMonthly: string | null; stripePriceYearly: string | null; maxStations: number | null; maxStaff: number | null;
  modules: BusinessModule[]; whatsappReminders: boolean; trialDays: number; active: boolean; sortOrder: number;
};

export type BusinessSubscription = {
  businessId: string; planId: string | null; status: SubscriptionStatus; source: string; adminOverride: AdminOverride;
  trialEndsAt: Date | null; currentPeriodEnd: Date | null; cancelAtPeriodEnd: boolean; pastDueSince: Date | null; billingInterval: string | null;
  stripeCustomerId: string | null; stripeSubscriptionId: string | null; stripePriceId: string | null;
  billingName: string | null; vatNumber: string | null; taxCode: string | null; sdiCode: string | null; pec: string | null;
  billingAddress: string | null; billingCity: string | null; billingPostalCode: string | null; billingCountry: string;
};

const date = (value: unknown) => value ? new Date(value as string) : null;

type PlanRow = Record<string, unknown>;
export function mapPlan(row: PlanRow): BillingPlan {
  return {
    id: String(row.id), code: String(row.code), name: String(row.name), description: (row.description as string | null) ?? null,
    monthlyPriceCents: row.monthly_price_cents == null ? null : Number(row.monthly_price_cents), yearlyPriceCents: row.yearly_price_cents == null ? null : Number(row.yearly_price_cents),
    stripePriceMonthly: (row.stripe_price_monthly as string | null) || null, stripePriceYearly: (row.stripe_price_yearly as string | null) || null,
    maxStations: row.max_stations == null ? null : Number(row.max_stations), maxStaff: row.max_staff == null ? null : Number(row.max_staff),
    modules: parsePlanModules(row.modules as string), whatsappReminders: Boolean(row.whatsapp_reminders), trialDays: Number(row.trial_days ?? 14),
    active: Boolean(row.active), sortOrder: Number(row.sort_order ?? 0),
  };
}

function mapSubscription(row: Record<string, unknown>): BusinessSubscription {
  return {
    businessId: String(row.business_id), planId: (row.plan_id as string | null) ?? null, status: normalizeStatus(row.status), source: String(row.source ?? "trial"),
    adminOverride: row.admin_override === "SUSPENDED" ? "SUSPENDED" : null, trialEndsAt: date(row.trial_ends_at), currentPeriodEnd: date(row.current_period_end),
    cancelAtPeriodEnd: Boolean(row.cancel_at_period_end), pastDueSince: date(row.past_due_since), billingInterval: (row.billing_interval as string | null) ?? null,
    stripeCustomerId: (row.stripe_customer_id as string | null) ?? null, stripeSubscriptionId: (row.stripe_subscription_id as string | null) ?? null, stripePriceId: (row.stripe_price_id as string | null) ?? null,
    billingName: (row.billing_name as string | null) ?? null, vatNumber: (row.vat_number as string | null) ?? null, taxCode: (row.tax_code as string | null) ?? null,
    sdiCode: (row.sdi_code as string | null) ?? null, pec: (row.pec as string | null) ?? null, billingAddress: (row.billing_address as string | null) ?? null,
    billingCity: (row.billing_city as string | null) ?? null, billingPostalCode: (row.billing_postal_code as string | null) ?? null, billingCountry: String(row.billing_country ?? "IT"),
  };
}

export async function listPlans(onlyActive = false): Promise<BillingPlan[]> {
  await ensureBillingSchema();
  const rows = await db.execute(sql`select * from billing_plans ${onlyActive ? sql`where active` : sql``} order by sort_order, name`);
  return (rows.rows as PlanRow[]).map(mapPlan);
}

export async function getPlan(id: string, executor: Executor = db) {
  const [row] = (await executor.execute(sql`select * from billing_plans where id=${id}`)).rows as PlanRow[];
  return row ? mapPlan(row) : null;
}

export async function getSubscription(businessId: string, executor: Executor = db): Promise<BusinessSubscription | null> {
  await ensureBillingSchema();
  const [row] = (await executor.execute(sql`select * from business_subscriptions where business_id=${businessId}`)).rows as Record<string, unknown>[];
  return row ? mapSubscription(row) : null;
}

export function trialDefaultDays() {
  const value = Number(process.env.BILLING_TRIAL_DAYS ?? 14);
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : 14;
}

/** Nuovo salone: prova automatica senza carta. Va chiamata nella transazione che crea l'attività (dopo ensureBillingSchema). */
export async function startTrial(executor: Executor, businessId: string, days = trialDefaultDays(), status: "trialing" | "comped" = "trialing") {
  const trialEndsAt = status === "trialing" ? new Date(Date.now() + days * 86_400_000) : null;
  await executor.execute(sql`insert into business_subscriptions(business_id,status,source,trial_ends_at) values(${businessId},${status},${status === "trialing" ? "trial" : "manual"},${trialEndsAt}) on conflict (business_id) do nothing`);
}

export function licenceOf(sub: BusinessSubscription | null, now = new Date()): LicenceState {
  return licenceFor(sub && { status: sub.status, trialEndsAt: sub.trialEndsAt, pastDueSince: sub.pastDueSince, adminOverride: sub.adminOverride }, now);
}

/** Limiti effettivi: quelli del piano associato; senza piano (prova, omaggio, legacy) nessun limite. */
export async function planLimits(businessId: string, executor: Executor = db): Promise<PlanLimits> {
  await ensureBillingSchema();
  const [row] = (await executor.execute(sql`select s.status, p.* from business_subscriptions s left join billing_plans p on p.id=s.plan_id where s.business_id=${businessId}`)).rows as PlanRow[];
  if (!row || !row.id) return UNLIMITED;
  const plan = mapPlan(row);
  return { maxStations: plan.maxStations, maxStaff: plan.maxStaff, modules: plan.modules, whatsappReminders: plan.whatsappReminders };
}

/** Riallinea businesses.active alla licenza derivata dall'abbonamento. Restituisce lo stato e se è cambiato. */
export async function syncLicence(businessId: string, executor: Executor = db, now = new Date()) {
  const sub = await getSubscription(businessId, executor);
  if (!sub) {
    // Nessuna riga (attività creata fuori dai flussi standard): si rispetta businesses.active così com'è.
    const [row] = (await executor.execute(sql`select active from businesses where id=${businessId}`)).rows as { active: boolean }[];
    const state: LicenceState = row?.active === false ? { active: false, kind: "suspended", reason: "admin" } : { active: true, kind: "free" };
    return { state, changed: false, subscription: null };
  }
  const state = licenceOf(sub, now);
  const rows = (await executor.execute(sql`update businesses set active=${state.active}, updated_at=now() where id=${businessId} and active<>${state.active} returning id`)).rows;
  return { state, changed: rows.length > 0, subscription: sub };
}

/** Dopo un cambio piano: disattiva moduli e promemoria WhatsApp non inclusi (i dati restano). */
export async function clampToPlan(businessId: string, executor: Executor = db) {
  const limits = await planLimits(businessId, executor);
  const [row] = (await executor.execute(sql`select enabled_modules, whatsapp_reminders_enabled from businesses where id=${businessId}`)).rows as { enabled_modules: string | null; whatsapp_reminders_enabled: boolean }[];
  if (!row) return;
  const allowed = parseModules(row.enabled_modules).filter(module => limits.modules.includes(module));
  const whatsapp = row.whatsapp_reminders_enabled && limits.whatsappReminders;
  if (serializeModules(allowed) !== row.enabled_modules || whatsapp !== row.whatsapp_reminders_enabled)
    await executor.execute(sql`update businesses set enabled_modules=${serializeModules(allowed)}, whatsapp_reminders_enabled=${whatsapp}, updated_at=now() where id=${businessId}`);
}

// ---- Controlli dei limiti (dashboard e postazioni) ----
export async function assertStaffLimit(businessId: string, executor: Executor = db) {
  const limits = await planLimits(businessId, executor);
  if (limits.maxStaff === null) return;
  const [{ count }] = (await executor.execute(sql`select count(*)::int as count from staff_members where business_id=${businessId} and active`)).rows as { count: number }[];
  assertWithinLimit("staff", count, limits);
}

export async function assertStationLimit(businessId: string, executor: Executor = db) {
  const limits = await planLimits(businessId, executor);
  if (limits.maxStations === null) return;
  const [{ count }] = (await executor.execute(sql`select count(*)::int as count from station_devices where business_id=${businessId} and revoked_at is null`)).rows as { count: number }[];
  assertWithinLimit("stations", count, limits);
}

export async function assertPlanModules(businessId: string, modules: readonly BusinessModule[], whatsapp?: boolean, executor: Executor = db) {
  const limits = await planLimits(businessId, executor);
  assertModulesAllowed(modules, limits, MODULE_LABELS);
  if (whatsapp !== undefined) assertWhatsappAllowed(whatsapp, limits);
}

export const ALL_MODULES = OPTIONAL_MODULES;

// ---- Stripe → stato locale ----
const STRIPE_STATUSES: SubscriptionStatus[] = ["trialing", "active", "past_due", "canceled", "unpaid", "incomplete", "incomplete_expired", "paused"];
const customerId = (value: string | { id: string } | null | undefined) => typeof value === "string" ? value : value?.id ?? null;

export async function findPlanByPrice(priceId: string | null, executor: Executor = db) {
  if (!priceId) return null;
  const [row] = (await executor.execute(sql`select * from billing_plans where stripe_price_monthly=${priceId} or stripe_price_yearly=${priceId} limit 1`)).rows as PlanRow[];
  if (row) return { plan: mapPlan(row), interval: row.stripe_price_yearly === priceId ? "year" : "month" };
  return null;
}

async function businessForStripe(subscription: { metadata?: Record<string, string> | null; customer: string | { id: string } }, executor: Executor) {
  const metadataId = subscription.metadata?.business_id;
  if (metadataId) {
    const [row] = (await executor.execute(sql`select business_id from business_subscriptions where business_id=${metadataId}`)).rows as { business_id: string }[];
    if (row) return row.business_id;
  }
  const customer = customerId(subscription.customer);
  if (!customer) return null;
  const [row] = (await executor.execute(sql`select business_id from business_subscriptions where stripe_customer_id=${customer}`)).rows as { business_id: string }[];
  return row?.business_id ?? null;
}

/** Applica una Subscription Stripe alla riga locale (idempotente: stesso oggetto → stesso stato). */
export async function applyStripeSubscription(subscription: Stripe.Subscription, executor: Executor = db) {
  await ensureBillingSchema();
  const businessId = await businessForStripe(subscription, executor);
  if (!businessId) return null;
  const before = await getSubscription(businessId, executor);
  const status: SubscriptionStatus = STRIPE_STATUSES.includes(subscription.status as SubscriptionStatus) ? subscription.status as SubscriptionStatus : "incomplete";
  const item = subscription.items?.data?.[0] as (Stripe.SubscriptionItem & { current_period_end?: number }) | undefined;
  const priceId = item?.price?.id ?? null;
  const match = await findPlanByPrice(priceId, executor);
  const periodEnd = item?.current_period_end ?? (subscription as unknown as { current_period_end?: number }).current_period_end ?? null;
  const pastDueSince = status === "past_due" ? (before?.status === "past_due" && before.pastDueSince ? before.pastDueSince : new Date()) : null;
  await executor.execute(sql`update business_subscriptions set status=${status}, source='stripe', plan_id=coalesce(${match?.plan.id ?? null}::uuid, plan_id),
    stripe_customer_id=${customerId(subscription.customer)}, stripe_subscription_id=${subscription.id}, stripe_price_id=${priceId},
    billing_interval=${match?.interval ?? item?.price?.recurring?.interval ?? null}, trial_ends_at=${subscription.trial_end ? new Date(subscription.trial_end * 1000) : (status === "trialing" ? before?.trialEndsAt ?? null : null)},
    current_period_end=${periodEnd ? new Date(periodEnd * 1000) : null}, cancel_at_period_end=${Boolean(subscription.cancel_at_period_end)},
    past_due_since=${pastDueSince}, ${status === "past_due" ? sql`` : sql`payment_failed_notified_at=null, `}${status === "active" || status === "trialing" ? sql`suspension_notified_at=null, ` : sql``}updated_at=now()
    where business_id=${businessId}`);
  if (match) await clampToPlan(businessId, executor);
  const result = await syncLicence(businessId, executor);
  return { businessId, before, ...result };
}

/** Ultimo stato Stripe "terminale" (subscription.deleted): licenza sospesa salvo omaggio/override. */
export async function markStripeSubscriptionDeleted(subscription: Stripe.Subscription, executor: Executor = db) {
  return applyStripeSubscription({ ...subscription, status: "canceled" }, executor);
}

export function suspensionDetail(state: LicenceState) {
  return state.active ? undefined : SUSPENSION_MESSAGES[state.reason];
}

/**
 * Controllo periodico (worker): prova in scadenza tra 3 giorni → avviso; licenze scadute → sospensione e avviso.
 * Serve perché la fine della prova senza carta e la fine del periodo di grazia non generano eventi Stripe.
 */
export async function runBillingSweep(now = new Date()) {
  await ensureBillingSchema();
  const soon = new Date(now.getTime() + 3 * 86_400_000);
  const ending = (await db.execute(sql`select business_id, trial_ends_at from business_subscriptions where status='trialing' and stripe_subscription_id is null and admin_override is null
    and trial_ends_at > ${now} and trial_ends_at <= ${soon} and trial_ending_notified_at is null`)).rows as { business_id: string; trial_ends_at: string }[];
  for (const row of ending) {
    const claimed = (await db.execute(sql`update business_subscriptions set trial_ending_notified_at=now() where business_id=${row.business_id} and trial_ending_notified_at is null returning business_id`)).rows;
    if (claimed.length) await notifyOwners(row.business_id, "trial_ending", `il ${new Date(row.trial_ends_at).toLocaleDateString("it-IT", { timeZone: "Europe/Rome" })}`);
  }
  const candidates = (await db.execute(sql`select s.business_id from business_subscriptions s join businesses b on b.id=s.business_id
    where s.status not in ('comped','legacy') or s.admin_override is not null or b.active=false`)).rows as { business_id: string }[];
  let suspended = 0;
  for (const { business_id } of candidates) {
    const { state, changed } = await syncLicence(business_id, db, now);
    if (changed && !state.active) {
      suspended++;
      if (state.reason !== "admin") {
        const claimed = (await db.execute(sql`update business_subscriptions set suspension_notified_at=now() where business_id=${business_id} and suspension_notified_at is null returning business_id`)).rows;
        if (claimed.length) await notifyOwners(business_id, "suspended", suspensionDetail(state));
      }
    }
  }
  return { trialEnding: ending.length, suspended };
}
