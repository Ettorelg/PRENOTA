import { sql } from "drizzle-orm";
import { db } from "@/db/client";

let ready: Promise<void> | undefined;

/** Tabelle dei promemoria (creazione idempotente). Nessuna riga in reminder_settings = promemoria disattivati. */
export function ensureReminderSchema() {
  ready ??= (async () => {
    for (const statement of [
      `CREATE TABLE IF NOT EXISTS reminder_settings (business_id uuid PRIMARY KEY REFERENCES businesses(id) ON DELETE CASCADE, enabled boolean NOT NULL DEFAULT false, mode text NOT NULL DEFAULT 'HOURS_BEFORE', hours_before integer NOT NULL DEFAULT 24, day_before_time text NOT NULL DEFAULT '18:00', short_enabled boolean NOT NULL DEFAULT false, short_hours_before integer NOT NULL DEFAULT 2, channel_email boolean NOT NULL DEFAULT true, channel_push boolean NOT NULL DEFAULT true, channel_whatsapp boolean NOT NULL DEFAULT false, channel_sms boolean NOT NULL DEFAULT false, updated_at timestamptz NOT NULL DEFAULT now())`,
      // Una riga per appuntamento+tipo+canale+orario: lo spostamento dell'appuntamento genera un nuovo promemoria.
      `CREATE TABLE IF NOT EXISTS reminder_log (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), appointment_id uuid NOT NULL REFERENCES appointments(id) ON DELETE CASCADE, business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE, kind text NOT NULL, channel text NOT NULL, appointment_starts_at timestamptz NOT NULL, status text NOT NULL DEFAULT 'SENDING', attempts integer NOT NULL DEFAULT 1, detail text, created_at timestamptz NOT NULL DEFAULT now(), sent_at timestamptz)`,
      `CREATE UNIQUE INDEX IF NOT EXISTS reminder_log_unique ON reminder_log(appointment_id, kind, channel, appointment_starts_at)`,
      `CREATE INDEX IF NOT EXISTS reminder_log_business_idx ON reminder_log(business_id, created_at)`,
      `ALTER TABLE customer_relations ADD COLUMN IF NOT EXISTS reminders_opt_out_at timestamptz`,
    ]) await db.execute(sql.raw(statement));
  })().catch(error => { ready = undefined; throw error; });
  return ready;
}
