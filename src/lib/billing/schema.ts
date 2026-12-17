import { sql } from "drizzle-orm";
import { db } from "@/db/client";

/** Tabelle abbonamenti (create a runtime come il resto dello schema). */
export const BILLING_DDL = [
  `CREATE TABLE IF NOT EXISTS billing_plans (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code text NOT NULL UNIQUE, name text NOT NULL, description text,
    monthly_price_cents integer, yearly_price_cents integer, stripe_price_monthly text, stripe_price_yearly text,
    max_stations integer, max_staff integer, modules text NOT NULL DEFAULT 'STAFF,PAYMENTS,FIDELITY,STATISTICS,INVENTORY',
    whatsapp_reminders boolean NOT NULL DEFAULT true, trial_days integer NOT NULL DEFAULT 14, active boolean NOT NULL DEFAULT true,
    sort_order integer NOT NULL DEFAULT 0, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now())`,
  `CREATE TABLE IF NOT EXISTS business_subscriptions (
    business_id uuid PRIMARY KEY REFERENCES businesses(id) ON DELETE CASCADE, plan_id uuid REFERENCES billing_plans(id) ON DELETE SET NULL,
    status text NOT NULL, source text NOT NULL DEFAULT 'trial', admin_override text, trial_ends_at timestamptz, current_period_end timestamptz,
    cancel_at_period_end boolean NOT NULL DEFAULT false, past_due_since timestamptz, billing_interval text,
    stripe_customer_id text UNIQUE, stripe_subscription_id text UNIQUE, stripe_price_id text,
    billing_name text, vat_number text, tax_code text, sdi_code text, pec text, billing_address text, billing_city text, billing_postal_code text, billing_country text NOT NULL DEFAULT 'IT',
    trial_ending_notified_at timestamptz, payment_failed_notified_at timestamptz, suspension_notified_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now())`,
  `CREATE TABLE IF NOT EXISTS stripe_events (
    id text PRIMARY KEY, type text NOT NULL, business_id uuid, received_at timestamptz NOT NULL DEFAULT now(), processed_at timestamptz, error text)`,
] as const;

/**
 * Migrazione dei saloni esistenti: ogni attività senza riga abbonamento diventa "legacy" (licenza gratuita),
 * conservando la sospensione manuale. I nuovi saloni ricevono la riga (prova) nella stessa transazione di creazione,
 * quindi questa istruzione tocca solo i saloni creati prima degli abbonamenti.
 */
export const LEGACY_MIGRATION = `INSERT INTO business_subscriptions(business_id,status,source,admin_override)
  SELECT b.id,'legacy','legacy',CASE WHEN b.active THEN NULL ELSE 'SUSPENDED' END FROM businesses b
  WHERE NOT EXISTS (SELECT 1 FROM business_subscriptions s WHERE s.business_id=b.id) ON CONFLICT (business_id) DO NOTHING`;

let ready: Promise<void> | undefined;

export function ensureBillingSchema() {
  ready ??= (async () => {
    for (const statement of BILLING_DDL) await db.execute(sql.raw(statement));
    await db.execute(sql.raw(LEGACY_MIGRATION));
  })().catch(error => { ready = undefined; throw error; });
  return ready;
}
