import { sql } from "drizzle-orm";
import { db } from "@/db/client";

let ready: Promise<void> | undefined;

/**
 * Anagrafica animali (toelettatura e pensione), prezzi per taglia, richiami e soggiorni in pensione.
 * Creazione idempotente come gli altri ensure-*: in caso di errore la promessa viene azzerata e si ritenta.
 */
export function ensurePetSchema() {
  ready ??= (async () => {
    for (const statement of [
      `CREATE TABLE IF NOT EXISTS pets (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE, customer_relation_id uuid NOT NULL REFERENCES customer_relations(id) ON DELETE CASCADE,
        name text NOT NULL, species text NOT NULL DEFAULT 'DOG', breed text, size text NOT NULL DEFAULT 'MEDIUM', weight_kg numeric(5,1), sex text, birth_date date, coat_type text, microchip text,
        behaviour_notes text, alert text, photo_key text, vaccination_date date, antiparasitic_date date, recall_weeks integer, active boolean NOT NULL DEFAULT true,
        created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
        CHECK (species IN ('DOG','CAT','OTHER')), CHECK (size IN ('TOY','SMALL','MEDIUM','LARGE','GIANT')), CHECK (recall_weeks IS NULL OR recall_weeks BETWEEN 1 AND 104))`,
      `CREATE INDEX IF NOT EXISTS pets_owner_idx ON pets(business_id, customer_relation_id, active)`,
      `ALTER TABLE appointments ADD COLUMN IF NOT EXISTS pet_id uuid REFERENCES pets(id) ON DELETE SET NULL`,
      `CREATE INDEX IF NOT EXISTS appointments_pet_idx ON appointments(pet_id) WHERE pet_id IS NOT NULL`,
      `ALTER TABLE customer_tech_entries ADD COLUMN IF NOT EXISTS pet_id uuid REFERENCES pets(id) ON DELETE CASCADE`,
      `CREATE TABLE IF NOT EXISTS service_size_prices (business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE, service_id uuid NOT NULL REFERENCES services(id) ON DELETE CASCADE, size text NOT NULL, duration_minutes integer NOT NULL CHECK (duration_minutes BETWEEN 5 AND 480), price numeric(10,2) NOT NULL CHECK (price >= 0), PRIMARY KEY (service_id, size), CHECK (size IN ('TOY','SMALL','MEDIUM','LARGE','GIANT')))`,
      `CREATE TABLE IF NOT EXISTS pet_recall_log (pet_id uuid NOT NULL REFERENCES pets(id) ON DELETE CASCADE, business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE, due_date date NOT NULL, channel text NOT NULL, status text NOT NULL, detail text, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (pet_id, due_date, channel))`,
      `CREATE TABLE IF NOT EXISTS boarding_settings (business_id uuid PRIMARY KEY REFERENCES businesses(id) ON DELETE CASCADE, places integer NOT NULL DEFAULT 10 CHECK (places BETWEEN 0 AND 500), daily_price numeric(10,2) NOT NULL DEFAULT 25 CHECK (daily_price >= 0), online_requests boolean NOT NULL DEFAULT true, updated_at timestamptz NOT NULL DEFAULT now())`,
      `CREATE TABLE IF NOT EXISTS boarding_stays (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE, customer_relation_id uuid NOT NULL REFERENCES customer_relations(id) ON DELETE CASCADE, pet_id uuid NOT NULL REFERENCES pets(id) ON DELETE CASCADE,
        check_in date NOT NULL, check_out date NOT NULL, status text NOT NULL DEFAULT 'REQUESTED', daily_price numeric(10,2) NOT NULL, total numeric(10,2) NOT NULL, notes text, source text NOT NULL DEFAULT 'DASHBOARD', created_by text,
        created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
        CHECK (check_out > check_in), CHECK (status IN ('REQUESTED','CONFIRMED','CHECKED_IN','COMPLETED','CANCELLED','REJECTED')))`,
      `CREATE INDEX IF NOT EXISTS boarding_stays_dates_idx ON boarding_stays(business_id, check_in, check_out)`,
    ]) await db.execute(sql.raw(statement));
  })().catch(error => { ready = undefined; throw error; });
  return ready;
}
