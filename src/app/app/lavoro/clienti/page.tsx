import { and, desc, eq, ilike, max, or, sql } from "drizzle-orm";
import Link from "next/link";
import { db } from "@/db/client";
import { appointments, customerRelations } from "@/db/schema";
import { requireStaffApp, scopeCondition } from "@/lib/staff-app";
import { AppNav } from "../../app-nav";

export default async function WorkCustomersPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const app = await requireStaffApp();
  const q = ((await searchParams).q ?? "").trim().slice(0, 60);
  const search = q ? or(ilike(customerRelations.name, `%${q}%`), ilike(customerRelations.phone, `%${q}%`)) : undefined;
  // Operatore: solo i clienti serviti (almeno un appuntamento con lui). Titolare: tutti quelli con appuntamenti.
  const rows = await db.select({ id: customerRelations.id, name: customerRelations.name, phone: customerRelations.phone, visits: sql<number>`count(${appointments.id})::int`, last: max(appointments.startsAt) })
    .from(customerRelations).innerJoin(appointments, eq(appointments.customerRelationId, customerRelations.id))
    .where(and(eq(customerRelations.businessId, app.context.businessId), scopeCondition(app), search))
    .groupBy(customerRelations.id).orderBy(desc(max(appointments.startsAt))).limit(100);
  return <main className="dashboard-shell work-shell"><AppNav businessName={app.context.businessName} role={app.context.role} agendaAccess/>
    <div className="work-head"><div><h1>{app.isOwner ? "Clienti" : "I miei clienti"}</h1><p>{app.isOwner ? "Clienti con appuntamenti" : "Clienti che hai servito"} · sola consultazione</p></div></div>
    <form className="work-search"><input name="q" defaultValue={q} placeholder="Cerca nome o telefono" type="search"/><button className="ghost-button">Cerca</button></form>
    {rows.length ? <ul className="work-list">{rows.map(row => <li key={row.id}><Link className="work-card" href={`/app/lavoro/clienti/${row.id}`}><div><strong>{row.name}</strong><p>{row.phone ?? "Nessun telefono"} · {row.visits} appuntament{row.visits === 1 ? "o" : "i"}</p></div><span className="work-status">{row.last ? new Date(row.last).toLocaleDateString("it-IT", { day: "2-digit", month: "short", timeZone: app.context.timezone }) : ""}</span></Link></li>)}</ul> : <div className="work-empty">{q ? "Nessun cliente trovato." : "Ancora nessun cliente."}</div>}
  </main>;
}
