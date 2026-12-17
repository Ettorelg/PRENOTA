import { sql } from "drizzle-orm";
import { db } from "@/db/client";
import { ensureCustomerExtrasSchema } from "@/lib/ensure-customer-extras-schema";
import { ensureFidelitySchema } from "@/lib/ensure-fidelity-schema";
import { ensureCustomerAppSchema } from "./schema";
import { themeColorFor } from "./pwa";
import { ensurePetSchema } from "@/lib/pets/schema";
import { nextRecallDay } from "@/lib/pets/domain";

const OPEN = ["BOOKED", "CONFIRMED", "ARRIVED"];

export type CustomerSummary = {
  salons: { slug: string; name: string; city: string | null; color: string; icon: string }[];
  upcoming: { id: string; slug: string; businessName: string; serviceName: string; startsAt: string; timezone: string; status: string }[];
  past: { id: string; slug: string; businessName: string; serviceName: string; startsAt: string; timezone: string; status: string }[];
  fidelity: { slug: string; businessName: string; points: number; expiresAt: string | null }[];
  giftCards: { slug: string; businessName: string; kind: string; code: string; balance: number; expiresAt: string | null }[];
  packages: { slug: string; businessName: string; name: string; remaining: number; total: number; expiresAt: string | null }[];
  /** Animali registrati presso toelettature/pensioni, con la prossima toelettatura consigliata. */
  pets: { id: string; slug: string; businessName: string; name: string; species: string; size: string; lastVisit: string | null; nextRecall: string | null }[];
};

const iso = (v: unknown) => (v == null ? null : new Date(v as string).toISOString());

/**
 * Riepilogo del cliente su tutti i saloni: SOLO i dati collegati al suo utente (customer_relations.user_id),
 * e solo per saloni con licenza attiva. Nessun parametro esterno può cambiare l'utente.
 */
export async function customerSummary(userId: string, now = new Date()): Promise<CustomerSummary> {
  await Promise.all([ensureCustomerAppSchema(), ensureFidelitySchema(), ensureCustomerExtrasSchema(), ensurePetSchema()]);
  const q = async (query: ReturnType<typeof sql>) => (await db.execute(query)).rows as Record<string, unknown>[];
  const [salons, appts, cards, gifts, packs, pets] = await Promise.all([
    q(sql`select distinct b.slug, b.name, b.city, b.business_category from customer_relations cr join businesses b on b.id=cr.business_id where cr.user_id=${userId} and b.active order by b.name`),
    q(sql`select a.id, b.slug, b.name business_name, a.service_name, a.starts_at, a.timezone, a.status from appointments a join customer_relations cr on cr.id=a.customer_relation_id join businesses b on b.id=a.business_id where cr.user_id=${userId} and b.active order by a.starts_at desc limit 200`),
    q(sql`select b.slug, b.name business_name, fc.points, fc.points_expires_at from fidelity_cards fc join customer_relations cr on cr.id=fc.customer_relation_id join businesses b on b.id=fc.business_id where cr.user_id=${userId} and b.active order by b.name`),
    q(sql`select b.slug, b.name business_name, g.kind, g.code, g.balance, g.expires_at from gift_cards g join customer_relations cr on cr.id=g.customer_relation_id join businesses b on b.id=g.business_id where cr.user_id=${userId} and b.active and g.active and g.balance > 0 and (g.expires_at is null or g.expires_at > ${now}) order by g.created_at desc`),
    q(sql`select b.slug, b.name business_name, p.name, p.sessions_total, p.sessions_used, p.expires_at from customer_packages p join customer_relations cr on cr.id=p.customer_relation_id join businesses b on b.id=p.business_id where cr.user_id=${userId} and b.active and p.sessions_used < p.sessions_total and p.expires_at > ${now} order by p.expires_at`),
    q(sql`select p.id, b.slug, b.name business_name, p.name, p.species, p.size, p.recall_weeks,
      (select max((a.starts_at at time zone a.timezone)::date) from appointments a where a.pet_id=p.id and a.status='COMPLETED') as last_visit
      from pets p join customer_relations cr on cr.id=p.customer_relation_id join businesses b on b.id=p.business_id where cr.user_id=${userId} and b.active and p.active order by p.name`),
  ]);
  const appt = (r: Record<string, unknown>) => ({ id: String(r.id), slug: String(r.slug), businessName: String(r.business_name), serviceName: String(r.service_name), startsAt: iso(r.starts_at)!, timezone: String(r.timezone), status: String(r.status) });
  const all = appts.map(appt);
  return {
    salons: salons.map(r => ({ slug: String(r.slug), name: String(r.name), city: (r.city as string | null) ?? null, color: themeColorFor(r.business_category), icon: `/s/${r.slug}/icon/192` })),
    upcoming: all.filter(a => OPEN.includes(a.status) && new Date(a.startsAt) >= now).reverse(),
    past: all.filter(a => !(OPEN.includes(a.status) && new Date(a.startsAt) >= now)).slice(0, 30),
    fidelity: cards.map(r => ({ slug: String(r.slug), businessName: String(r.business_name), points: Number(r.points), expiresAt: iso(r.points_expires_at) })),
    giftCards: gifts.map(r => ({ slug: String(r.slug), businessName: String(r.business_name), kind: String(r.kind), code: String(r.code), balance: Number(r.balance), expiresAt: iso(r.expires_at) })),
    pets: pets.map(r => { const lastVisit = r.last_visit == null ? null : r.last_visit instanceof Date ? r.last_visit.toISOString().slice(0, 10) : String(r.last_visit).slice(0, 10);
      return { id: String(r.id), slug: String(r.slug), businessName: String(r.business_name), name: String(r.name), species: String(r.species), size: String(r.size), lastVisit, nextRecall: nextRecallDay({ lastVisitDay: lastVisit, recallWeeks: r.recall_weeks == null ? null : Number(r.recall_weeks), hasFutureAppointment: false }) }; }),
    packages: packs.map(r => ({ slug: String(r.slug), businessName: String(r.business_name), name: String(r.name), remaining: Number(r.sessions_total) - Number(r.sessions_used), total: Number(r.sessions_total), expiresAt: iso(r.expires_at) })),
  };
}
