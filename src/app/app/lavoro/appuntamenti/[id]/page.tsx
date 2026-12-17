import { and, desc, eq, sql } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/db/client";
import { appointmentEvents, appointments, customerRelations, staffMembers } from "@/db/schema";
import { ACTION_LABEL, dayLabel, dayOf, requireStaffApp, scopeCondition, STATUS_LABEL, timeIn, whatsappNumber } from "@/lib/staff-app";
import type { AppointmentStatus } from "@/modules/appointments/domain/status";
import { availableStaffActions } from "@/modules/staff/domain/permissions";
import { AppNav } from "../../../app-nav";
import { ensureReminderSchema } from "@/lib/reminders/schema";
import { NoteForm, StatusActions } from "./work-forms";
import { onlinePaymentInfo, onlinePaymentLabel } from "@/lib/online-payments/settings";
import { refundAppointmentOnline } from "@/app/app/settings/pagamenti/actions";

export default async function WorkAppointmentPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ rimborso?: string }> }) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const app = await requireStaffApp();
  const tz = app.context.timezone;
  const [row] = await db.select({
    id: appointments.id, startsAt: appointments.startsAt, endsAt: appointments.endsAt, status: appointments.status, serviceName: appointments.serviceName, notes: appointments.notes,
    staffId: appointments.staffId, staffName: staffMembers.name, customerId: customerRelations.id, customerName: customerRelations.name, customerPhone: customerRelations.phone, customerNotes: customerRelations.notes,
  }).from(appointments).innerJoin(customerRelations, eq(customerRelations.id, appointments.customerRelationId)).innerJoin(staffMembers, eq(staffMembers.id, appointments.staffId))
    .where(and(eq(appointments.id, id), eq(appointments.businessId, app.context.businessId), scopeCondition(app))).limit(1);
  if (!row) notFound();
  const events = await db.select({ type: appointmentEvents.type, toStatus: appointmentEvents.toStatus, note: appointmentEvents.note, createdAt: appointmentEvents.createdAt }).from(appointmentEvents).where(eq(appointmentEvents.appointmentId, row.id)).orderBy(desc(appointmentEvents.createdAt)).limit(12);
  await ensureReminderSchema();
  const reminders = (await db.execute(sql`select kind, channel, status, coalesce(sent_at, created_at) as at from reminder_log where appointment_id = ${row.id} and appointment_starts_at = ${row.startsAt.toISOString()} order by created_at`)).rows as Array<{ kind: string; channel: string; status: string; at: Date | string }>;
  const online = (await onlinePaymentInfo(app.context.businessId, [row.id])).get(row.id);
  const refundable = online ? online.paidCents - online.refundedCents : 0;
  const actions = availableStaffActions(app.actor, { staffId: row.staffId, status: row.status as AppointmentStatus }).map(status => ({ status, label: ACTION_LABEL[status] }));
  return <main className="dashboard-shell work-shell"><AppNav businessName={app.context.businessName} role={app.context.role} agendaAccess/>
    <p style={{ margin: "0 0 8px" }}><Link href="/app/lavoro">← Torna a oggi</Link></p>
    <div className="work-detail">
      <section className="dash-card">
        <div className="work-head"><div><h1>{row.customerName}</h1><p>{row.serviceName}</p></div><span className={`work-status s-${row.status}`}>{STATUS_LABEL[row.status] ?? row.status}</span></div>
        <dl className="work-meta"><dt>Quando</dt><dd>{dayLabel(dayOf(row.startsAt, tz))} · {timeIn(row.startsAt, tz)}–{timeIn(row.endsAt, tz)}</dd><dt>Operatore</dt><dd>{row.staffName}</dd>{row.customerPhone ? <><dt>Telefono</dt><dd>{row.customerPhone}</dd></> : null}</dl>
        {row.customerPhone ? <div className="work-contact"><a className="primary-button link-button" href={`tel:${row.customerPhone.replace(/\s/g, "")}`}>Chiama</a><a className="ghost-button link-button" href={`https://wa.me/${whatsappNumber(row.customerPhone)}`} target="_blank" rel="noreferrer">WhatsApp</a></div> : null}
      </section>
      {online ? <section className="dash-card" data-testid="online-payment-card"><h2>Pagamento online</h2><p><span className={`agenda-online-badge ${online.status === "PENDING" ? "pending" : ""}`}>{onlinePaymentLabel(online)}</span></p>
        {query.rimborso === "ok" ? <p className="success-message">Rimborso inviato a Stripe.</p> : query.rimborso ? <p className="error-message">{query.rimborso}</p> : null}
        {app.context.role === "OWNER" && refundable > 0 ? <form action={refundAppointmentOnline} className="compact-form form-row"><input type="hidden" name="appointmentId" value={row.id}/><input type="hidden" name="returnTo" value={`/app/lavoro/appuntamenti/${row.id}`}/><label>Rimborsa €<input name="amount" inputMode="decimal" defaultValue={(refundable / 100).toFixed(2).replace(".", ",")} style={{ maxWidth: 110 }}/></label><button className="ghost-button">Rimborsa al cliente</button></form> : null}
      </section> : null}
      {actions.length ? <section className="dash-card"><h2>Aggiorna</h2><p>L’incasso resta alla postazione.</p><StatusActions id={row.id} actions={actions}/></section> : null}
      <section className="dash-card"><h2>Note</h2>{row.notes ? <p className="work-notes">{row.notes}</p> : <p className="muted">Nessuna nota.</p>}{row.customerNotes ? <p className="muted work-notes">Scheda cliente: {row.customerNotes}</p> : null}{actions.length || row.status === "COMPLETED" ? <NoteForm id={row.id}/> : null}</section>
      <section className="dash-card"><h2>Cliente</h2><p><Link href={`/app/lavoro/clienti/${row.customerId}`}>Storico di {row.customerName} →</Link></p></section>
      {reminders.length ? <section className="dash-card"><h2>Promemoria</h2><ul className="dash-list">{reminders.map((item, index) => <li key={index}><span>{({ EMAIL: "Email", PUSH: "Notifica app", WHATSAPP: "WhatsApp", SMS: "SMS" } as Record<string, string>)[item.channel] ?? item.channel}{item.kind === "SHORT" ? " (breve)" : ""}<small>{({ SENT: "Inviato", FAILED: "Non riuscito", ERROR: "Esito incerto", SENDING: "In invio" } as Record<string, string>)[item.status] ?? item.status}</small></span><em>{new Date(item.at).toLocaleString("it-IT", { dateStyle: "short", timeStyle: "short", timeZone: tz })}</em></li>)}</ul></section> : null}
      {events.length ? <section className="dash-card"><h2>Storico</h2><ul className="dash-list">{events.map((event, index) => <li key={index}><span>{event.type === "NOTE_ADDED" ? "Nota" : event.toStatus ? STATUS_LABEL[event.toStatus] ?? event.toStatus : event.type}<small>{event.note}</small></span><em>{event.createdAt.toLocaleString("it-IT", { dateStyle: "short", timeStyle: "short", timeZone: tz })}</em></li>)}</ul></section> : null}
    </div>
  </main>;
}
