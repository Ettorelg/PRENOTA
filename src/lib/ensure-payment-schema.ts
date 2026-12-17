import { sql } from "drizzle-orm";
import { db } from "@/db/client";

/** Colonne aggiunte dalla revisione cassa (create a runtime come il resto di questo schema; la migrazione completa a Drizzle è fuori ambito). */
export const PAYMENT_LEDGER_DDL = [
  "ALTER TABLE appointment_payments ADD COLUMN IF NOT EXISTS reversal_of uuid REFERENCES appointment_payments(id) ON DELETE SET NULL",
  "ALTER TABLE appointment_payments ADD COLUMN IF NOT EXISTS reversed_at timestamptz",
  "ALTER TABLE appointment_payments ADD COLUMN IF NOT EXISTS reversal_reason text",
  "CREATE UNIQUE INDEX IF NOT EXISTS appointment_payments_reversal_unique ON appointment_payments(reversal_of) WHERE reversal_of IS NOT NULL",
  "CREATE INDEX IF NOT EXISTS appointment_payments_business_paid_idx ON appointment_payments(business_id, paid_at)",
  // Punti Fidelity accreditati per l'appuntamento (null = mai accreditati con il marcatore): evita doppi accrediti.
  "ALTER TABLE appointments ADD COLUMN IF NOT EXISTS fidelity_points_awarded integer",
] as const;

let ready: Promise<void> | undefined;

export function ensurePaymentSchema() {
  ready ??= (async () => {
    await db.execute(sql.raw("ALTER TABLE appointments ADD COLUMN IF NOT EXISTS payment_status text NOT NULL DEFAULT 'NOT_DUE'"));
    await db.execute(sql.raw("ALTER TABLE appointments ADD COLUMN IF NOT EXISTS paid_at timestamptz"));
    await db.execute(sql.raw("ALTER TABLE appointments ADD COLUMN IF NOT EXISTS amount_paid numeric(10,2) NOT NULL DEFAULT 0"));
    await db.execute(sql.raw(`CREATE TABLE IF NOT EXISTS appointment_payments (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      appointment_id uuid NOT NULL REFERENCES appointments(id) ON DELETE CASCADE, amount numeric(10,2) NOT NULL,
      method text NOT NULL DEFAULT 'CASH', note text, actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
      paid_at timestamptz NOT NULL DEFAULT now(), created_at timestamptz NOT NULL DEFAULT now()
    )`));
    await db.execute(sql.raw("CREATE INDEX IF NOT EXISTS appointment_payments_appointment_idx ON appointment_payments(appointment_id)"));
    await db.execute(sql.raw("CREATE INDEX IF NOT EXISTS appointments_customer_payment_idx ON appointments(business_id, customer_relation_id, payment_status)"));
    // Storno: riga negativa collegata all'incasso originale (reversal_of), che resta con reversed_at valorizzato.
    for (const statement of PAYMENT_LEDGER_DDL) await db.execute(sql.raw(statement));
  })().catch(error => { ready = undefined; throw error; });
  return ready;
}
