import { sql } from "drizzle-orm";
import { db } from "@/db/client";
import { ensureCustomerAppSchema } from "./schema";
import { themeColorFor } from "./pwa";

export type SalonCard = { slug: string; name: string; city: string | null; address: string | null; color: string; icon: string };

const toCard = (row: Record<string, unknown>): SalonCard => ({
  slug: String(row.slug), name: String(row.name), city: (row.city as string | null) ?? null, address: (row.address as string | null) ?? null,
  color: themeColorFor(row.business_category), icon: `/s/${row.slug}/icon/192`,
});

/** Ricerca pubblica per nome o città: solo saloni con licenza attiva che non hanno disattivato "visibile nella ricerca". */
export async function searchSalons(query: string, limit = 20): Promise<SalonCard[]> {
  const q = query.trim().replace(/\s+/g, " ").slice(0, 60);
  if (q.length < 2) return [];
  await ensureCustomerAppSchema();
  const like = `%${q.replace(/[\\%_]/g, c => `\\${c}`)}%`;
  const rows = await db.execute(sql`select slug, name, city, address, business_category from businesses
    where active and listed_in_search and (name ilike ${like} or city ilike ${like} or (name || ' ' || coalesce(city,'')) ilike ${like})
    order by (name ilike ${q + "%"}) desc, name asc limit ${Math.min(Math.max(limit, 1), 50)}`);
  return (rows.rows as Record<string, unknown>[]).map(toCard);
}

/** Schede dei saloni richiesti per slug (anche non elencati nella ricerca: il cliente li ha già, via QR o link), solo se attivi. */
export async function salonsBySlug(slugs: string[]): Promise<SalonCard[]> {
  const list = [...new Set(slugs.filter(s => /^[a-z0-9-]{1,80}$/.test(s)))].slice(0, 50);
  if (!list.length) return [];
  await ensureCustomerAppSchema();
  const rows = await db.execute(sql`select slug, name, city, address, business_category from businesses where active and slug in (${sql.join(list.map(s => sql`${s}`), sql`, `)}) order by name`);
  return (rows.rows as Record<string, unknown>[]).map(toCard);
}

export async function setListedInSearch(businessId: string, listed: boolean) {
  await ensureCustomerAppSchema();
  await db.execute(sql`update businesses set listed_in_search=${listed}, updated_at=now() where id=${businessId}`);
}

export async function isListedInSearch(businessId: string) {
  await ensureCustomerAppSchema();
  const [row] = (await db.execute(sql`select listed_in_search from businesses where id=${businessId}`)).rows as { listed_in_search: boolean }[];
  return row?.listed_in_search ?? true;
}
