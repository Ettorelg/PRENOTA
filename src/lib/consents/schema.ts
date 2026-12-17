import { sql } from "drizzle-orm";
import { db } from "@/db/client";

let ready: Promise<void> | undefined;

/**
 * Consensi informati (tatuaggi/piercing): modelli versionati per attività e registrazioni firmate.
 * Le registrazioni sono immutabili: un trigger rifiuta modifiche (eccetto lo spostamento su un altro
 * cliente durante l'unione dei duplicati) e cancellazioni dirette.
 */
export function ensureConsentSchema() {
  ready ??= (async () => {
    for (const statement of [
      `ALTER TABLE services ADD COLUMN IF NOT EXISTS requires_consent boolean NOT NULL DEFAULT false`,
      `ALTER TABLE services ADD COLUMN IF NOT EXISTS consent_kind text`,
      `CREATE TABLE IF NOT EXISTS consent_templates (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE, kind text NOT NULL, version integer NOT NULL, title text NOT NULL, body text NOT NULL, questions jsonb NOT NULL DEFAULT '[]', privacy_notice text NOT NULL, created_by text, created_at timestamptz NOT NULL DEFAULT now())`,
      `CREATE UNIQUE INDEX IF NOT EXISTS consent_templates_version_unique ON consent_templates(business_id, kind, version)`,
      `CREATE TABLE IF NOT EXISTS consent_records (id uuid PRIMARY KEY, business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE, customer_relation_id uuid NOT NULL, customer_name text NOT NULL, appointment_id uuid, template_id uuid NOT NULL, kind text NOT NULL, template_version integer NOT NULL, title text NOT NULL, body text NOT NULL, answers jsonb NOT NULL DEFAULT '[]', privacy_notice text NOT NULL, signer_name text NOT NULL, guardian_name text, signature_key text NOT NULL, signature_sha256 text NOT NULL, signed_at timestamptz NOT NULL, recorded_by text NOT NULL, device_id uuid, created_at timestamptz NOT NULL DEFAULT now())`,
      `CREATE INDEX IF NOT EXISTS consent_records_customer_idx ON consent_records(business_id, customer_relation_id, signed_at)`,
      `CREATE INDEX IF NOT EXISTS consent_records_appointment_idx ON consent_records(business_id, appointment_id)`,
      `CREATE OR REPLACE FUNCTION consent_records_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          IF TG_OP = 'DELETE' THEN
            -- Consentita solo la cancellazione a cascata dell'intera attività.
            IF EXISTS (SELECT 1 FROM businesses WHERE id = OLD.business_id) THEN RAISE EXCEPTION 'consent_records: registrazione immutabile'; END IF;
            RETURN OLD;
          END IF;
          IF (to_jsonb(NEW) - 'customer_relation_id') IS DISTINCT FROM (to_jsonb(OLD) - 'customer_relation_id') THEN
            RAISE EXCEPTION 'consent_records: registrazione immutabile';
          END IF;
          RETURN NEW;
        END $$`,
      `DROP TRIGGER IF EXISTS consent_records_immutable ON consent_records`,
      `CREATE TRIGGER consent_records_immutable BEFORE UPDATE OR DELETE ON consent_records FOR EACH ROW EXECUTE FUNCTION consent_records_immutable()`,
    ]) await db.execute(sql.raw(statement));
  })().catch(error => { ready = undefined; throw error; });
  return ready;
}
