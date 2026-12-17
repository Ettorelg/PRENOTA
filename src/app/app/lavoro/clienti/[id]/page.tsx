import { and, desc, eq, sql } from "drizzle-orm";
import { ensureCustomerExtrasSchema } from "@/lib/ensure-customer-extras-schema";
import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/db/client";
import { appointments, customerRelations, staffMembers } from "@/db/schema";
import { requireStaffApp, scopeCondition, STATUS_LABEL, whatsappNumber } from "@/lib/staff-app";
import { AppNav } from "../../../app-nav";

export default async function WorkCustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const app = await requireStaffApp();
  const tz = app.context.timezone;
  const [customer] = await db.select({ id: customerRelations.id, name: customerRelations.name, phone: customerRelations.phone, email: customerRelations.email, notes: customerRelations.notes }).from(customerRelations).where(and(eq(customerRelations.id, id), eq(customerRelations.businessId, app.context.businessId))).limit(1);
  if (!customer) notFound();
  // Operatore: solo la storia con sé; se non lo ha mai servito il cliente non è visibile.
  const history = await db.select({ id: appointments.id, startsAt: appointments.startsAt, status: appointments.status, serviceName: appointments.serviceName, notes: appointments.notes, staffName: staffMembers.name })
    .from(appointments).innerJoin(staffMembers, eq(staffMembers.id, appointments.staffId))
    .where(and(eq(appointments.customerRelationId, customer.id), eq(appointments.businessId, app.context.businessId), scopeCondition(app))).orderBy(desc(appointments.startsAt)).limit(50);
  if (!app.isOwner && !history.length) notFound();
  await ensureCustomerExtrasSchema();
  const alert = ((await db.execute(sql`select alert from customer_relations where id=${customer.id}`)).rows[0] as { alert: string | null } | undefined)?.alert;
  return <main className="dashboard-shell work-shell"><AppNav businessName={app.context.businessName} role={app.context.role} agendaAccess/>
    <p style={{ margin: "0 0 8px" }}><Link href="/app/lavoro/clienti">← Clienti</Link></p>
    <div className="work-detail">
      <section className="dash-card"><div className="work-head"><div><h1>{customer.name}</h1><p>{customer.phone ?? ""}{app.isOwner && customer.email ? ` · ${customer.email}` : ""}</p></div></div>
        {alert ? <p className="work-notes" role="alert" style={{ background: "#fdecea", color: "#8a1c1c", fontWeight: 600 }}>⚠ {alert}</p> : null}
        {customer.notes ? <p className="work-notes">{customer.notes}</p> : null}
        {customer.phone ? <div className="work-contact"><a className="primary-button link-button" href={`tel:${customer.phone.replace(/\s/g, "")}`}>Chiama</a><a className="ghost-button link-button" href={`https://wa.me/${whatsappNumber(customer.phone)}`} target="_blank" rel="noreferrer">WhatsApp</a></div> : null}
      </section>
      <section className="dash-card"><h2>{app.isOwner ? "Storico appuntamenti" : "I tuoi appuntamenti con questo cliente"}</h2>
        {history.length ? <ul className="dash-list">{history.map(item => <li key={item.id}><time>{item.startsAt.toLocaleDateString("it-IT", { day: "2-digit", month: "2-digit", year: "2-digit", timeZone: tz })}</time><span><Link href={`/app/lavoro/appuntamenti/${item.id}`}>{item.serviceName}</Link><small>{app.isOwner ? `${item.staffName} · ` : ""}{item.notes ?? ""}</small></span><em>{STATUS_LABEL[item.status] ?? item.status}</em></li>)}</ul> : <p className="muted">Nessun appuntamento.</p>}
      </section>
    </div>
  </main>;
}
