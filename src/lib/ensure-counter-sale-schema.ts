import { sql } from "drizzle-orm";
import { db } from "@/db/client";
import { ensureInventorySchema } from "@/lib/ensure-inventory-schema";

let ready: Promise<void> | undefined;

/** Vendita al banco senza appuntamento (v10): testata + righe (articoli di magazzino o righe libere). */
export function ensureCounterSaleSchema() {
  ready ??= (async () => {
    await ensureInventorySchema();
    await db.execute(sql.raw(`CREATE TABLE IF NOT EXISTS counter_sales (
      id uuid PRIMARY KEY, business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
      customer_relation_id uuid REFERENCES customer_relations(id) ON DELETE SET NULL,
      total numeric(10,2) NOT NULL, method text NOT NULL, sold_by text, created_at timestamptz NOT NULL DEFAULT now()
    )`));
    await db.execute(sql.raw("CREATE INDEX IF NOT EXISTS counter_sales_business_created_idx ON counter_sales(business_id, created_at)"));
    await db.execute(sql.raw(`CREATE TABLE IF NOT EXISTS counter_sale_lines (
      id uuid PRIMARY KEY, sale_id uuid NOT NULL REFERENCES counter_sales(id) ON DELETE CASCADE,
      product_id uuid REFERENCES inventory_products(id) ON DELETE SET NULL, description text NOT NULL,
      quantity integer NOT NULL, unit_price numeric(10,2) NOT NULL
    )`));
  })().catch(error => { ready = undefined; throw error; });
  return ready;
}
