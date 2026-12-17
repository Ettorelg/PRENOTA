import { sql } from "drizzle-orm";
import { db } from "@/db/client";
import { ensureBillingSchema } from "@/lib/billing/schema";
import { ensureBusinessSettingsSchema } from "@/lib/ensure-business-settings-schema";
import { ensureReminderSchema } from "@/lib/reminders/schema";
import { ensureStationSchema } from "@/lib/stations/schema";
import { ensureOnlinePaymentSchema } from "@/lib/online-payments/schema";
import type { AdminBusinessRow } from "./kpis";

const iso = (value: unknown) => value == null ? null : new Date(value as string).toISOString();
const str = (value: unknown) => value == null ? null : String(value);

/** Tutti i saloni con abbonamento, titolari e contatori in UNA query aggregata (sottoquery raggruppate, nessun N+1). */
export const BUSINESS_OVERVIEW_SQL = sql`
  select b.id, b.name, b.slug, b.business_type, b.created_at,
    s.status, s.admin_override, s.trial_ends_at, s.current_period_end, s.past_due_since, coalesce(s.cancel_at_period_end,false) as cancel_at_period_end,
    s.billing_interval, s.stripe_customer_id, s.stripe_subscription_id, s.plan_id,
    o.owners, coalesce(st.active_stations,0)::int as stations_active, coalesce(st.total_stations,0)::int as stations_total,
    coalesce(sf.staff,0)::int as staff, coalesce(ap.recent,0)::int as appointments30,
    greatest(st.last_seen, ap.last_created, o.owner_seen) as last_activity,
    coalesce(op.commission_bps, 500) as commission_bps, op.stripe_account_id as connect_account_id, op.card_payments_status as connect_status
  from businesses b
  left join business_subscriptions s on s.business_id=b.id
  left join business_online_payments op on op.business_id=b.id
  left join (select m.business_id, string_agg(distinct u.email, ', ') as owners, max(se.updated_at) as owner_seen from business_memberships m join users u on u.id=m.user_id left join sessions se on se.user_id=u.id where m.role='OWNER' group by m.business_id) o on o.business_id=b.id
  left join (select business_id, count(*) filter (where revoked_at is null) as total_stations,
      count(*) filter (where revoked_at is null and last_seen_at > now()-interval '24 hours') as active_stations, max(last_seen_at) as last_seen
    from station_devices group by business_id) st on st.business_id=b.id
  left join (select business_id, count(*) filter (where active) as staff from staff_members group by business_id) sf on sf.business_id=b.id
  left join (select business_id, count(*) filter (where starts_at >= now()-interval '30 days' and starts_at < now()) as recent, max(created_at) as last_created
    from appointments group by business_id) ap on ap.business_id=b.id
  order by b.name`;

export function mapOverviewRow(r: Record<string, unknown>): AdminBusinessRow {
  return {
    id: String(r.id), name: String(r.name), slug: String(r.slug), businessType: String(r.business_type ?? "GENERAL"), createdAt: iso(r.created_at) ?? new Date(0).toISOString(),
    status: str(r.status), adminOverride: str(r.admin_override), trialEndsAt: iso(r.trial_ends_at), currentPeriodEnd: iso(r.current_period_end), pastDueSince: iso(r.past_due_since),
    cancelAtPeriodEnd: Boolean(r.cancel_at_period_end), billingInterval: str(r.billing_interval), stripeCustomerId: str(r.stripe_customer_id), stripeSubscriptionId: str(r.stripe_subscription_id),
    planId: str(r.plan_id), owners: str(r.owners), stationsActive: Number(r.stations_active ?? 0), stationsTotal: Number(r.stations_total ?? 0), staff: Number(r.staff ?? 0),
    appointments30: Number(r.appointments30 ?? 0), lastActivity: iso(r.last_activity),
    commissionBps: Number(r.commission_bps ?? 500), connectAccountId: str(r.connect_account_id), connectStatus: str(r.connect_status),
  };
}

export type WebhookError = { id: string; type: string; businessId: string | null; receivedAt: string; error: string };
export type AdminOverview = { rows: AdminBusinessRow[]; reminderFailures7d: number; webhookErrors7d: number; webhookErrors: WebhookError[]; users: number };

export async function loadAdminOverview(): Promise<AdminOverview> {
  await Promise.all([ensureBillingSchema(), ensureBusinessSettingsSchema(), ensureStationSchema(), ensureReminderSchema(), ensureOnlinePaymentSchema()]);
  const [rows, counters, errors] = await Promise.all([
    db.execute(BUSINESS_OVERVIEW_SQL),
    db.execute(sql`select
      (select count(*) from reminder_log where status in ('FAILED','ERROR') and created_at > now()-interval '7 days')::int as reminder_failures,
      (select count(*) from stripe_events where error is not null and received_at > now()-interval '7 days')::int as webhook_errors,
      (select count(*) from users)::int as users`),
    db.execute(sql`select id, type, business_id, received_at, error from stripe_events where error is not null and received_at > now()-interval '7 days' order by received_at desc limit 5`),
  ]);
  const c = counters.rows[0] as Record<string, unknown>;
  return {
    rows: (rows.rows as Record<string, unknown>[]).map(mapOverviewRow),
    reminderFailures7d: Number(c.reminder_failures ?? 0), webhookErrors7d: Number(c.webhook_errors ?? 0), users: Number(c.users ?? 0),
    webhookErrors: (errors.rows as Record<string, unknown>[]).map(e => ({ id: String(e.id), type: String(e.type), businessId: str(e.business_id), receivedAt: iso(e.received_at) ?? "", error: String(e.error).slice(0, 160) })),
  };
}
