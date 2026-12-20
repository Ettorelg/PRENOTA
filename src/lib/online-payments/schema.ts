import { sql } from "drizzle-orm";
import { db } from "@/db/client";
import { ensurePaymentSchema } from "@/lib/ensure-payment-schema";
import { ONLINE_FISCAL_DDL } from "./fiscal";

/** Pagamenti online dei clienti (Stripe Connect, addebiti diretti sull'account del salone). Schema creato a runtime. */
export const ONLINE_PAYMENT_DDL = [
  `CREATE TABLE IF NOT EXISTS business_online_payments (
    business_id uuid PRIMARY KEY REFERENCES businesses(id) ON DELETE CASCADE,
    stripe_account_id text UNIQUE, livemode boolean, card_payments_status text, payouts_status text,
    status_checked_at timestamptz, terms_accepted_at timestamptz,
    mode text NOT NULL DEFAULT 'NONE' CHECK (mode IN ('NONE','DEPOSIT','FULL','CHOICE')),
    deposit_type text NOT NULL DEFAULT 'PERCENT' CHECK (deposit_type IN ('FIXED','PERCENT')),
    deposit_value integer NOT NULL DEFAULT 3000 CHECK (deposit_value >= 0),
    refund_hours integer NOT NULL DEFAULT 24 CHECK (refund_hours BETWEEN 0 AND 720),
    commission_bps integer NOT NULL DEFAULT 350 CHECK (commission_bps >= 0 AND commission_bps < 10000),
    created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now())`,
  `CREATE TABLE IF NOT EXISTS business_commission_events (
    id bigserial PRIMARY KEY, business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE, admin_user_id uuid,
    previous_bps integer NOT NULL, new_bps integer NOT NULL, created_at timestamptz NOT NULL DEFAULT now())`,
  `ALTER TABLE business_online_payments ALTER COLUMN commission_bps SET DEFAULT 350`,
  // 2026-12-20: il vecchio predefinito 5% passa a 3,5% (quota Alpha 2%) per i saloni mai modificati a mano dal Superadmin.
  `WITH changed AS (UPDATE business_online_payments p SET commission_bps=350, updated_at=now()
     WHERE p.commission_bps=500 AND NOT EXISTS (SELECT 1 FROM business_commission_events e WHERE e.business_id=p.business_id)
     RETURNING p.business_id)
   INSERT INTO business_commission_events(business_id, admin_user_id, previous_bps, new_bps) SELECT business_id, NULL, 500, 350 FROM changed`,
  // null = segue l'impostazione del salone
  `ALTER TABLE services ADD COLUMN IF NOT EXISTS online_payment_mode text`,
  `ALTER TABLE appointments ADD COLUMN IF NOT EXISTS online_payment_status text`,
  `ALTER TABLE appointments ADD COLUMN IF NOT EXISTS online_payment_kind text`,
  `ALTER TABLE appointments ADD COLUMN IF NOT EXISTS online_amount_cents integer NOT NULL DEFAULT 0`,
  `ALTER TABLE appointments ADD COLUMN IF NOT EXISTS online_paid_cents integer NOT NULL DEFAULT 0`,
  `ALTER TABLE appointments ADD COLUMN IF NOT EXISTS online_refunded_cents integer NOT NULL DEFAULT 0`,
  `ALTER TABLE appointments ADD COLUMN IF NOT EXISTS online_fee_cents integer NOT NULL DEFAULT 0`,
  `ALTER TABLE appointments ADD COLUMN IF NOT EXISTS online_hold_expires_at timestamptz`,
  `ALTER TABLE appointments ADD COLUMN IF NOT EXISTS online_fiscalized_at timestamptz`,
  `ALTER TABLE appointments ADD COLUMN IF NOT EXISTS stripe_account_id text`,
  `ALTER TABLE appointments ADD COLUMN IF NOT EXISTS stripe_checkout_session_id text`,
  `ALTER TABLE appointments ADD COLUMN IF NOT EXISTS stripe_payment_intent_id text`,
  `ALTER TABLE appointments ADD COLUMN IF NOT EXISTS stripe_charge_id text`,
  `ALTER TABLE appointments ADD COLUMN IF NOT EXISTS online_refund_error text`,
  `CREATE UNIQUE INDEX IF NOT EXISTS appointments_stripe_session_unique ON appointments(stripe_checkout_session_id) WHERE stripe_checkout_session_id IS NOT NULL`,
  `CREATE INDEX IF NOT EXISTS appointments_online_pending_idx ON appointments(online_hold_expires_at) WHERE online_payment_status = 'PENDING'`,
  `CREATE INDEX IF NOT EXISTS appointments_stripe_intent_idx ON appointments(stripe_payment_intent_id) WHERE stripe_payment_intent_id IS NOT NULL`,
] as const;

let ready: Promise<void> | undefined;

export function ensureOnlinePaymentSchema() {
  ready ??= (async () => {
    await ensurePaymentSchema();
    for (const statement of [...ONLINE_PAYMENT_DDL, ...ONLINE_FISCAL_DDL]) await db.execute(sql.raw(statement));
  })().catch(error => { ready = undefined; throw error; });
  return ready;
}
