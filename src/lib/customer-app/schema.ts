import { sql } from "drizzle-orm";
import { db } from "@/db/client";
import { ensurePushSchema } from "@/lib/push-notifications";

let ready: Promise<void> | undefined;

/** Colonne per l'app clienti: visibilità del salone nella ricerca e tipo di app dei token push nativi. */
export function ensureCustomerAppSchema() {
  ready ??= (async () => {
    await db.execute(sql`alter table businesses add column if not exists listed_in_search boolean not null default true`);
    await db.execute(sql`alter table businesses add column if not exists business_category text`);
    await ensurePushSchema();
  })().catch(error => { ready = undefined; throw error; });
  return ready;
}
