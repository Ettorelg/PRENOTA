import { eq } from "drizzle-orm";
import Link from "next/link";
import { db } from "@/db/client";
import { appointments, businesses } from "@/db/schema";
import { customerCanReschedule } from "@/lib/customer-reschedule";
import { verifyReminderToken } from "@/lib/reminders/links";
import { formatWhen } from "@/lib/reminders/message";
import { getPublicAvailability } from "@/modules/availability/application/public-availability";
import { requestRescheduleFromReminder } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { robots: { index: false } };

/** "Chiedi di spostare" dal promemoria, senza account: il link firmato autorizza la sola richiesta (il salone deve accettare). */
export default async function ReminderReschedulePage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ date?: string; errore?: string; inviata?: string }> }) {
  const plainToken = decodeURIComponent((await params).token);
  const query = await searchParams;
  const id = verifyReminderToken(plainToken);
  if (!id) return <main className="customer-shell"><section className="panel"><h1>Collegamento non valido</h1><p>Il link del promemoria non è corretto.</p></section></main>;
  const [booking] = await db.select({ businessId: appointments.businessId, businessName: businesses.name, active: businesses.active, serviceId: appointments.serviceId, serviceName: appointments.serviceName, duration: appointments.durationMinutes, startsAt: appointments.startsAt, timezone: appointments.timezone, status: appointments.status, phone: businesses.phone })
    .from(appointments).innerJoin(businesses, eq(businesses.id, appointments.businessId)).where(eq(appointments.id, id)).limit(1);
  if (!booking) return <main className="customer-shell"><section className="panel"><h1>Appuntamento non trovato</h1></section></main>;
  const back = `/promemoria/${encodeURIComponent(plainToken)}`;
  const editable = booking.active && customerCanReschedule(booking.status, booking.startsAt);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: booking.timezone }).format(new Date());
  const date = /^\d{4}-\d{2}-\d{2}$/.test(query.date ?? "") && query.date! >= today ? query.date! : new Intl.DateTimeFormat("en-CA", { timeZone: booking.timezone }).format(booking.startsAt);
  const slots = editable && !query.inviata ? await getPublicAvailability({ businessId: booking.businessId, serviceId: booking.serviceId, date, durationMinutes: booking.duration, timezone: booking.timezone }) : [];
  return <main className="customer-shell"><section className="panel">
    <p className="eyebrow">{booking.businessName} · Spostamento appuntamento</p>
    <h1>{booking.serviceName}</h1>
    <p>Appuntamento attuale: <strong>{formatWhen(booking.startsAt, booking.timezone)}</strong></p>
    {query.inviata ? <p className="success-message">Richiesta inviata. Il salone ti risponderà: fino ad allora l’appuntamento attuale resta valido.</p> : null}
    {query.errore ? <p className="error-message">{query.errore}</p> : null}
    {!editable ? <p>Questo appuntamento non può più essere spostato online (è possibile fino a un’ora prima).{booking.phone ? ` Chiama ${booking.phone}.` : ""}</p>
      : query.inviata ? null : <>
        <form method="get" className="compact-form"><input name="date" type="date" defaultValue={date} min={today}/><button className="ghost-button">Mostra disponibilità</button></form>
        <h2>Orari disponibili</h2>
        {slots.length ? <div className="slot-grid">{slots.map(slot => <form action={requestRescheduleFromReminder} key={`${slot.staffId}-${slot.localStart}`}><input type="hidden" name="token" value={plainToken}/><input type="hidden" name="staffId" value={slot.staffId}/><input type="hidden" name="startsAt" value={slot.localStart}/><button className="ghost-button">{slot.label} · {slot.staffName}</button></form>)}</div> : <p className="muted">Nessuna disponibilità per questa data. Scegli un altro giorno.</p>}
        <p className="muted">La proposta va accettata dal salone; il vecchio orario resta valido fino ad allora.</p>
      </>}
    <p><Link href={back}>← Torna al promemoria</Link></p>
  </section></main>;
}
