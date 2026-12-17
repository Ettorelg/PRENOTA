import { sql } from "drizzle-orm";
import { db } from "@/db/client";
import type { Tx } from "@/modules/shared/application/actor";
import { DEFAULT_COMMISSION_BPS, effectiveRule, type DepositType, type PaymentMode, type PaymentRule } from "./fees";
import { ensureOnlinePaymentSchema } from "./schema";

export type OnlinePaymentSettings = PaymentRule & {
  businessId: string;
  stripeAccountId: string | null;
  livemode: boolean | null;
  cardPaymentsStatus: string | null;
  payoutsStatus: string | null;
  statusCheckedAt: Date | null;
  refundHours: number;
  commissionBps: number;
};

/** Pagamenti abilitati sulla piattaforma: chiave Stripe e segreto del webhook Connect. Senza, l'opzione è nascosta. */
export function connectConfigured() {
  return Boolean(process.env.STRIPE_SECRET_KEY && process.env.STRIPE_CONNECT_WEBHOOK_SECRET);
}

export function platformLivemode() {
  return /^(sk|rk)_live_/.test(process.env.STRIPE_SECRET_KEY ?? "");
}

type Runner = Pick<Tx, "execute"> | typeof db;

function map(businessId: string, r: Record<string, unknown> | undefined): OnlinePaymentSettings {
  return {
    businessId,
    stripeAccountId: (r?.stripe_account_id as string | null) ?? null,
    livemode: (r?.livemode as boolean | null) ?? null,
    cardPaymentsStatus: (r?.card_payments_status as string | null) ?? null,
    payoutsStatus: (r?.payouts_status as string | null) ?? null,
    statusCheckedAt: r?.status_checked_at ? new Date(r.status_checked_at as string) : null,
    mode: ((r?.mode as PaymentMode) ?? "NONE"),
    depositType: ((r?.deposit_type as DepositType) ?? "PERCENT"),
    depositValue: Number(r?.deposit_value ?? 3000),
    refundHours: Number(r?.refund_hours ?? 24),
    commissionBps: Number(r?.commission_bps ?? DEFAULT_COMMISSION_BPS),
  };
}

export async function loadOnlinePaymentSettings(businessId: string, runner: Runner = db): Promise<OnlinePaymentSettings> {
  await ensureOnlinePaymentSchema();
  const [row] = (await runner.execute(sql`select * from business_online_payments where business_id=${businessId}`)).rows as Record<string, unknown>[];
  return map(businessId, row);
}

/** L'account del salone può incassare: carte e bonifici attivi, stesso ambiente (test/live) della piattaforma. */
export function accountReady(settings: Pick<OnlinePaymentSettings, "stripeAccountId" | "cardPaymentsStatus" | "payoutsStatus" | "livemode">) {
  return Boolean(settings.stripeAccountId && settings.cardPaymentsStatus === "active" && settings.payoutsStatus === "active" && settings.livemode === platformLivemode());
}

/** Il salone accetta pagamenti online adesso (piattaforma configurata + account pronto + modalità diversa da NONE per almeno un servizio). */
export function onlinePaymentsAvailable(settings: OnlinePaymentSettings) {
  return connectConfigured() && accountReady(settings);
}

export async function ensureSettingsRow(businessId: string, runner: Runner = db) {
  await ensureOnlinePaymentSchema();
  await runner.execute(sql`insert into business_online_payments(business_id) values(${businessId}) on conflict (business_id) do nothing`);
}

/** Regola di pagamento online per un servizio (null = nessun pagamento online per quel servizio). */
export async function onlinePaymentRuleFor(businessId: string, serviceId: string) {
  const settings = await loadOnlinePaymentSettings(businessId);
  if (!onlinePaymentsAvailable(settings)) return null;
  const [service] = (await db.execute(sql`select online_payment_mode from services where id=${serviceId} and business_id=${businessId}`)).rows as { online_payment_mode: PaymentMode | null }[];
  const rule = effectiveRule(settings, service?.online_payment_mode);
  return rule.mode === "NONE" ? null : { rule, settings };
}

export type OnlinePaymentInfo = { status: string; kind: string | null; paidCents: number; refundedCents: number; dueCents: number; holdExpiresAt: string | null };

/** Pagamento online di più appuntamenti in una query (agenda, app staff, area cliente). Solo appuntamenti con pagamento online. */
export async function onlinePaymentInfo(businessId: string | null, appointmentIds: string[]): Promise<Map<string, OnlinePaymentInfo>> {
  const map = new Map<string, OnlinePaymentInfo>();
  if (!appointmentIds.length) return map;
  await ensureOnlinePaymentSchema();
  const rows = (await db.execute(sql`select a.id, a.online_payment_status, a.online_payment_kind, a.online_paid_cents, a.online_refunded_cents, a.amount_paid, a.online_hold_expires_at,
      (a.price::numeric + coalesce((select sum(x.price::numeric) from appointment_additional_services x where x.appointment_id=a.id),0)
       + coalesce((select sum(p.quantity*p.unit_price) from appointment_products p where p.appointment_id=a.id),0)) as total
    from appointments a where a.id in (${sql.join(appointmentIds.map(id => sql`${id}`), sql`,`)}) and a.online_payment_status is not null ${businessId ? sql`and a.business_id=${businessId}` : sql``}`)).rows as Record<string, unknown>[];
  for (const r of rows) {
    map.set(String(r.id), {
      status: String(r.online_payment_status), kind: (r.online_payment_kind as string | null) ?? null,
      paidCents: Number(r.online_paid_cents ?? 0), refundedCents: Number(r.online_refunded_cents ?? 0),
      dueCents: Math.max(0, Math.round(Number(r.total ?? 0) * 100) - Math.round(Number(r.amount_paid ?? 0) * 100)),
      holdExpiresAt: r.online_hold_expires_at ? new Date(r.online_hold_expires_at as string).toISOString() : null,
    });
  }
  return map;
}

/** "Pagato online € X · Da saldare € Y" (o stato dell'attesa / rimborso). */
export function onlinePaymentLabel(info: OnlinePaymentInfo) {
  const fmt = (c: number) => `€ ${(c / 100).toFixed(2).replace(".", ",")}`;
  if (info.status === "PENDING") return "In attesa di pagamento online";
  if (info.status === "EXPIRED") return "Pagamento online non completato";
  const net = info.paidCents - info.refundedCents;
  const refund = info.refundedCents ? ` · Rimborsato ${fmt(info.refundedCents)}` : "";
  return `Pagato online ${fmt(net)} · Da saldare ${fmt(info.dueCents)}${refund}`;
}
