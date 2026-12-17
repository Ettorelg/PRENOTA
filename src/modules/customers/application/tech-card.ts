import { sql } from "drizzle-orm";
import { db } from "@/db/client";
import { DEFAULT_TECH_TYPES, ensureCustomerExtrasSchema } from "@/lib/ensure-customer-extras-schema";
import { ensurePetSchema } from "@/lib/pets/schema";
import { DomainError, runUnit, type ActorContext, type UnitOptions } from "@/modules/shared/application/actor";

type Row = Record<string, unknown>;
const iso = (value: unknown) => (value instanceof Date ? value.toISOString() : value ? new Date(String(value)).toISOString() : null);
const day = (value: unknown) => (value instanceof Date ? value.toISOString().slice(0, 10) : String(value ?? "").slice(0, 10));

/** Tipi di voce della scheda tecnica: quelli configurati, altrimenti i predefiniti. */
export async function techTypes(businessId: string) {
  await ensureCustomerExtrasSchema();
  const rows = (await db.execute(sql`select name from customer_tech_types where business_id=${businessId} and active order by sort_order, name`)).rows as Row[];
  return rows.length ? rows.map(r => String(r.name)) : [...DEFAULT_TECH_TYPES];
}

/** Sostituisce l'elenco dei tipi (ordine = ordine dato). Le voci già scritte restano col loro tipo. */
export async function saveTechTypes(actor: ActorContext, input: { names: string[] }, options?: UnitOptions) {
  await ensureCustomerExtrasSchema();
  const names = [...new Set(input.names.map(n => n.trim()).filter(Boolean))];
  if (!names.length) throw new DomainError("Serve almeno un tipo di voce.");
  return runUnit(options, async tx => {
    await tx.execute(sql`update customer_tech_types set active=false where business_id=${actor.businessId}`);
    for (const [index, name] of names.entries())
      await tx.execute(sql`insert into customer_tech_types(business_id,name,sort_order,active) values(${actor.businessId},${name},${index},true) on conflict(business_id,name) do update set sort_order=excluded.sort_order, active=true`);
    return { types: names };
  });
}

export async function saveTechEntry(actor: ActorContext, input: { entryId?: string; customerId: string; petId?: string | null; type: string; date: string; text: string }, options?: UnitOptions) {
  await Promise.all([ensureCustomerExtrasSchema(), ensurePetSchema()]);
  return runUnit(options, async tx => {
    const [customer] = (await tx.execute(sql`select id from customer_relations where id=${input.customerId} and business_id=${actor.businessId}`)).rows;
    if (!customer) throw new DomainError("Cliente non trovato.");
    // Categorie animali: la voce appartiene all'animale (che deve essere del cliente).
    if (input.petId && !(await tx.execute(sql`select id from pets where id=${input.petId} and business_id=${actor.businessId} and customer_relation_id=${input.customerId}`)).rows.length) throw new DomainError("Animale non trovato.");
    const id = input.entryId ?? crypto.randomUUID();
    const result = await tx.execute(sql`insert into customer_tech_entries(id,business_id,customer_relation_id,pet_id,type_name,entry_date,body,author) values(${id},${actor.businessId},${input.customerId},${input.petId ?? null},${input.type},${input.date}::date,${input.text},${actor.actorLabel})
      on conflict(id) do update set pet_id=excluded.pet_id, type_name=excluded.type_name, entry_date=excluded.entry_date, body=excluded.body, author=excluded.author, updated_at=now()
      where customer_tech_entries.business_id=excluded.business_id and customer_tech_entries.customer_relation_id=excluded.customer_relation_id returning id`);
    if (!result.rows.length) throw new DomainError("Voce non trovata.");
    return { entryId: id };
  });
}

export async function deleteTechEntry(actor: ActorContext, input: { entryId: string }, options?: UnitOptions) {
  await ensureCustomerExtrasSchema();
  return runUnit(options, async tx => {
    const result = await tx.execute(sql`delete from customer_tech_entries where id=${input.entryId} and business_id=${actor.businessId} returning id`);
    if (!result.rows.length) throw new DomainError("Voce non trovata.");
  });
}

export async function techEntries(businessId: string, customerId: string, petId?: string | null) {
  await Promise.all([ensureCustomerExtrasSchema(), ensurePetSchema()]);
  const rows = (await db.execute(sql`select id, pet_id, type_name, entry_date, body, author, updated_at from customer_tech_entries where business_id=${businessId} and customer_relation_id=${customerId} ${petId === undefined ? sql`` : petId ? sql`and pet_id=${petId}` : sql`and pet_id is null`} order by type_name, entry_date desc, created_at desc`)).rows as Row[];
  return rows.map(r => ({ id: String(r.id), petId: (r.pet_id as string | null) ?? null, type: String(r.type_name), date: day(r.entry_date), text: String(r.body), author: (r.author as string | null) ?? null, updatedAt: iso(r.updated_at) }));
}

/** Documento HTML stampabile della scheda tecnica (usato da dashboard; l'app ne genera uno equivalente). */
export function techCardHtml(input: { businessName: string; customerName: string; types: string[]; entries: { type: string; date: string; text: string }[] }) {
  const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
  const fmt = (d: string) => d.split("-").reverse().join("/");
  const types = [...input.types, ...[...new Set(input.entries.map(e => e.type))].filter(t => !input.types.includes(t))];
  const sections = types.map(type => {
    const list = input.entries.filter(e => e.type === type);
    return `<h2>${esc(type)}</h2>` + (list.length ? `<table>${list.map(e => `<tr><td class="d">${fmt(e.date)}</td><td>${esc(e.text).replace(/\n/g, "<br>")}</td></tr>`).join("")}</table>` : `<p class="m">Nessuna voce.</p>`);
  }).join("");
  return `<!doctype html><html lang="it"><head><meta charset="utf-8"><title>Scheda tecnica · ${esc(input.customerName)}</title><style>body{font-family:sans-serif;margin:24px;color:#222}h1{font-size:20px;margin:0}h2{font-size:15px;border-bottom:1px solid #999;margin:18px 0 6px}table{width:100%;border-collapse:collapse}td{padding:4px;vertical-align:top;border-bottom:1px solid #eee;font-size:13px}td.d{width:90px;white-space:nowrap}.m{color:#777;font-size:13px}</style></head><body><h1>Scheda tecnica · ${esc(input.customerName)}</h1><p class="m">${esc(input.businessName)}</p>${sections}</body></html>`;
}
