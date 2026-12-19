import { sql } from "drizzle-orm";
import { db } from "@/db/client";
import { ensurePaymentSchema } from "@/lib/ensure-payment-schema";

let ready: Promise<void> | undefined;

/** Tabelle delle postazioni (creazione idempotente, come gli altri ensure-*). */
export function ensureStationSchema() {
  ready ??= (async () => {
    await ensurePaymentSchema();
    for (const statement of [
      `CREATE TABLE IF NOT EXISTS station_keys (id text PRIMARY KEY, private_key text NOT NULL, public_key text NOT NULL, created_at timestamptz NOT NULL DEFAULT now())`,
      `CREATE TABLE IF NOT EXISTS station_activation_codes (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE, code_hash text NOT NULL UNIQUE, expires_at timestamptz NOT NULL, used_at timestamptz, used_by_device uuid, created_by uuid REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now())`,
      `CREATE TABLE IF NOT EXISTS station_devices (id uuid PRIMARY KEY, business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE, name text NOT NULL, platform text NOT NULL, credential_hash text NOT NULL, revoked_at timestamptz, last_seen_at timestamptz, created_at timestamptz NOT NULL DEFAULT now())`,
      `CREATE INDEX IF NOT EXISTS station_devices_business_idx ON station_devices(business_id)`,
      `CREATE TABLE IF NOT EXISTS station_operators (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE, name text NOT NULL, pin_salt text NOT NULL, pin_hash text NOT NULL, iterations integer NOT NULL, permissions text NOT NULL DEFAULT '[]', admin boolean NOT NULL DEFAULT false, active boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now())`,
      `CREATE INDEX IF NOT EXISTS station_operators_business_idx ON station_operators(business_id)`,
      `CREATE TABLE IF NOT EXISTS station_operations (id uuid PRIMARY KEY, business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE, device_id uuid NOT NULL, operator_id uuid, type text NOT NULL, ok boolean NOT NULL, error text, created_at timestamptz NOT NULL DEFAULT now())`,
      `CREATE TABLE IF NOT EXISTS station_fiscal_settings (business_id uuid PRIMARY KEY REFERENCES businesses(id) ON DELETE CASCADE, model text, host text, port integer NOT NULL DEFAULT 80, vat_code text NOT NULL DEFAULT '1', verified boolean NOT NULL DEFAULT false, updated_at timestamptz NOT NULL DEFAULT now())`,
      `CREATE TABLE IF NOT EXISTS fiscal_receipts (id uuid PRIMARY KEY, business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE, device_id uuid NOT NULL, operator_id uuid, appointment_id uuid REFERENCES appointments(id) ON DELETE SET NULL, amount numeric(10,2) NOT NULL, outcome text NOT NULL, model text, document_number text, document_date text, detail text, created_at timestamptz NOT NULL DEFAULT now())`,
      `CREATE INDEX IF NOT EXISTS fiscal_receipts_business_idx ON fiscal_receipts(business_id, created_at)`,
      `ALTER TABLE station_operations ADD COLUMN IF NOT EXISTS result text`,
      `CREATE TABLE IF NOT EXISTS fiscal_closings (id uuid PRIMARY KEY, business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE, device_id uuid NOT NULL, operator_id uuid, kind text NOT NULL DEFAULT 'Z', outcome text NOT NULL, model text, z_number integer, closing_date date NOT NULL, total numeric(12,2) NOT NULL, receipts_count integer NOT NULL DEFAULT 0, detail text, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now())`,
      `CREATE INDEX IF NOT EXISTS fiscal_closings_business_idx ON fiscal_closings(business_id, closing_date)`,
      `ALTER TABLE station_operators ADD COLUMN IF NOT EXISTS staff_member_id uuid REFERENCES staff_members(id) ON DELETE SET NULL`,
      // Tentativi falliti di ricerca codice gift card per dispositivo (limite anti-enumerazione).
      `CREATE TABLE IF NOT EXISTS station_code_failures (id bigserial PRIMARY KEY, business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE, device_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now())`,
      `CREATE INDEX IF NOT EXISTS station_code_failures_device_idx ON station_code_failures(device_id, created_at)`,
      // v11: scontrino di una vendita al banco e annullo (documento che annulla l'originale)
      `ALTER TABLE fiscal_receipts ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'SALE', ADD COLUMN IF NOT EXISTS sale_id uuid, ADD COLUMN IF NOT EXISTS original_document text`,
    ]) await db.execute(sql.raw(statement));
  })().catch(error => { ready = undefined; throw error; });
  return ready;
}

export const STATION_PERMISSIONS = [
  ["agenda.view", "Vedere l'agenda"],
  ["agenda.edit", "Creare e modificare appuntamenti"],
  ["agenda.all", "Agenda di tutto lo staff (senza: solo il proprio membro dello staff collegato)"],
  ["cassa.incassa", "Incassare"],
  ["cassa.fiscale", "Emettere scontrini"],
  ["cassa.storno", "Stornare incassi, sedute di pacchetto e pagamenti con gift card/prepagata"],
  ["clienti.view", "Vedere i clienti"],
  ["clienti.edit", "Modificare e unire i clienti"],
  ["magazzino", "Magazzino (carico/scarico, nuovi articoli)"],
  ["report.view", "Vedere statistiche e incassi"],
  ["chiusure", "Chiusure di cassa"],
] as const;
export type StationPermission = (typeof STATION_PERMISSIONS)[number][0];
export const FISCAL_MODELS = [["AXON_DADO", "Axon-Micrelec Dado RT / RT30 (rete)"], ["AXON_DCR13", "Axon DCR13 / C80 (Android integrato)"]] as const;
