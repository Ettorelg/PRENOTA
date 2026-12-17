import { sql } from "drizzle-orm";
import { db } from "@/db/client";

let ready: Promise<void> | undefined;

/**
 * Avviso cliente, scheda tecnica, pacchetti a sedute, prepagate e gift card (creazione idempotente, come gli altri ensure-*).
 * Importi in numeric(10,2); i saldi delle carte sono sempre >= 0 (vincolo CHECK).
 */
export function ensureCustomerExtrasSchema() {
  ready ??= (async () => {
    for (const statement of [
      `ALTER TABLE customer_relations ADD COLUMN IF NOT EXISTS alert text`,
      `CREATE TABLE IF NOT EXISTS customer_tech_types (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE, name text NOT NULL, sort_order integer NOT NULL DEFAULT 0, active boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(business_id,name))`,
      `CREATE TABLE IF NOT EXISTS customer_tech_entries (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE, customer_relation_id uuid NOT NULL REFERENCES customer_relations(id) ON DELETE CASCADE, type_name text NOT NULL, entry_date date NOT NULL, body text NOT NULL, author text, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now())`,
      `CREATE INDEX IF NOT EXISTS customer_tech_entries_customer_idx ON customer_tech_entries(business_id, customer_relation_id, type_name, entry_date DESC)`,
      `CREATE TABLE IF NOT EXISTS wallet_settings (business_id uuid PRIMARY KEY REFERENCES businesses(id) ON DELETE CASCADE, package_receipt_at_sale boolean NOT NULL DEFAULT true, updated_at timestamptz NOT NULL DEFAULT now())`,
      `CREATE TABLE IF NOT EXISTS package_templates (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE, name text NOT NULL, service_id uuid NOT NULL REFERENCES services(id) ON DELETE CASCADE, sessions integer NOT NULL CHECK (sessions BETWEEN 1 AND 100), price numeric(10,2) NOT NULL CHECK (price >= 0), validity_days integer NOT NULL DEFAULT 365 CHECK (validity_days BETWEEN 1 AND 3650), active boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now())`,
      `CREATE TABLE IF NOT EXISTS customer_packages (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE, customer_relation_id uuid NOT NULL REFERENCES customer_relations(id) ON DELETE CASCADE, template_id uuid REFERENCES package_templates(id) ON DELETE SET NULL, name text NOT NULL, service_id uuid NOT NULL REFERENCES services(id) ON DELETE RESTRICT, sessions_total integer NOT NULL, sessions_used integer NOT NULL DEFAULT 0, price numeric(10,2) NOT NULL, payment_method text NOT NULL, expires_at timestamptz NOT NULL, sold_by text, created_at timestamptz NOT NULL DEFAULT now(), CHECK (sessions_used BETWEEN 0 AND sessions_total))`,
      `CREATE INDEX IF NOT EXISTS customer_packages_customer_idx ON customer_packages(business_id, customer_relation_id)`,
      `CREATE TABLE IF NOT EXISTS package_usages (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE, package_id uuid NOT NULL REFERENCES customer_packages(id) ON DELETE CASCADE, appointment_id uuid REFERENCES appointments(id) ON DELETE SET NULL, value numeric(10,2) NOT NULL DEFAULT 0, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(package_id, appointment_id))`,
      `CREATE TABLE IF NOT EXISTS gift_cards (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE, kind text NOT NULL CHECK (kind IN ('GIFT','PREPAID')), code text NOT NULL, customer_relation_id uuid REFERENCES customer_relations(id) ON DELETE SET NULL, beneficiary text, initial_amount numeric(10,2) NOT NULL CHECK (initial_amount > 0), balance numeric(10,2) NOT NULL CHECK (balance >= 0), payment_method text NOT NULL, expires_at timestamptz, active boolean NOT NULL DEFAULT true, sold_by text, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), UNIQUE(business_id, code))`,
      `CREATE TABLE IF NOT EXISTS gift_card_movements (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE, card_id uuid NOT NULL REFERENCES gift_cards(id) ON DELETE CASCADE, amount numeric(10,2) NOT NULL, kind text NOT NULL, appointment_id uuid REFERENCES appointments(id) ON DELETE SET NULL, note text, created_at timestamptz NOT NULL DEFAULT now())`,
      `CREATE INDEX IF NOT EXISTS gift_card_movements_card_idx ON gift_card_movements(card_id)`,
      // Storno di un utilizzo: movimento REFUND collegato al REDEEM originale (al massimo uno).
      `ALTER TABLE gift_card_movements ADD COLUMN IF NOT EXISTS reversal_of uuid REFERENCES gift_card_movements(id) ON DELETE SET NULL`,
      `CREATE UNIQUE INDEX IF NOT EXISTS gift_card_movements_reversal_unique ON gift_card_movements(reversal_of) WHERE reversal_of IS NOT NULL`,
    ]) await db.execute(sql.raw(statement));
  })().catch(error => { ready = undefined; throw error; });
  return ready;
}

export const DEFAULT_TECH_TYPES = ["Allergie e sensibilità", "Colore", "Mantenimento", "Prodotti utilizzati", "Struttura/stato capello", "Tecnica eseguita"] as const;
