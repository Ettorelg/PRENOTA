import Link from "next/link";
import { addDays, dayLabel, dayOf, listWorkAppointments, requireStaffApp, todayIn } from "@/lib/staff-app";
import { AppNav } from "../../app-nav";
import { StaffFilter } from "../staff-filter";
import { activeStaff } from "../staff-list";
import { WorkList } from "../work-list";

export default async function WorkWeekPage({ searchParams }: { searchParams: Promise<{ from?: string; staff?: string }> }) {
  const app = await requireStaffApp();
  const params = await searchParams;
  const tz = app.context.timezone, today = todayIn(tz);
  const from = params.from && /^\d{4}-\d{2}-\d{2}$/.test(params.from) ? params.from : today;
  const staffFilter = app.isOwner && params.staff && /^[0-9a-f-]{36}$/.test(params.staff) ? params.staff : undefined;
  const rows = await listWorkAppointments(app, from, addDays(from, 7), staffFilter);
  const days = Array.from({ length: 7 }, (_, index) => addDays(from, index));
  const q = (day: string) => `/app/lavoro/agenda?from=${day}${staffFilter ? `&staff=${staffFilter}` : ""}`;
  return <main className="dashboard-shell work-shell"><AppNav businessName={app.context.businessName} role={app.context.role} agendaAccess/>
    <div className="work-head"><div><h1>{app.isOwner ? "Agenda" : "La mia agenda"}</h1><p>7 giorni dal {dayLabel(from)}</p></div></div>
    <nav className="work-filter" aria-label="Settimana"><Link href={q(addDays(from, -7))}>← Prec.</Link><Link href={q(today)} aria-current={from === today ? "true" : undefined}>Da oggi</Link><Link href={q(addDays(from, 7))}>Succ. →</Link></nav>
    {app.isOwner ? <StaffFilter staff={await activeStaff(app.context.businessId)} current={staffFilter} base={`/app/lavoro/agenda?from=${from}`}/> : null}
    {days.map(day => { const items = rows.filter(row => dayOf(row.startsAt, tz) === day); return <section className="work-day" key={day}><h2>{dayLabel(day)}{day === today ? " · oggi" : ""}</h2>{items.length ? <WorkList rows={items} timezone={tz} showStaff={app.isOwner}/> : <div className="work-empty">Nessun appuntamento.</div>}</section>; })}
  </main>;
}
