import Link from "next/link";
import { addDays, nextAppointment, dayLabel, listWorkAppointments, requireStaffApp, todayIn } from "@/lib/staff-app";
import { AppNav } from "../app-nav";
import { StaffFilter } from "./staff-filter";
import { activeStaff } from "./staff-list";
import { WorkList } from "./work-list";

export default async function WorkTodayPage({ searchParams }: { searchParams: Promise<{ staff?: string }> }) {
  const app = await requireStaffApp();
  const { staff } = await searchParams;
  const tz = app.context.timezone, today = todayIn(tz);
  const staffFilter = app.isOwner && staff && /^[0-9a-f-]{36}$/.test(staff) ? staff : undefined;
  const rows = await listWorkAppointments(app, today, addDays(today, 1), staffFilter);
  const active = rows.filter(row => ["BOOKED", "CONFIRMED", "ARRIVED"].includes(row.status));
  const next = nextAppointment(active);
  return <main className="dashboard-shell work-shell"><AppNav businessName={app.context.businessName} role={app.context.role} agendaAccess/>
    <div className="work-head"><div><h1>{app.isOwner ? "Oggi in salone" : `Ciao ${app.profile?.name.split(" ")[0] ?? ""}`}</h1><p>{dayLabel(today)} · {active.length} da fare su {rows.length}</p></div></div>
    {!app.isOwner && !app.profile ? <div className="work-empty">Il tuo account non è ancora collegato a un profilo operatore. Chiedi al titolare di inviarti l’invito all’app.</div> : null}
    {app.isOwner ? <StaffFilter staff={await activeStaff(app.context.businessId)} current={staffFilter} base="/app/lavoro"/> : null}
    {next ? <section className="dash-card" style={{ marginBottom: 12 }}><h2>Prossimo</h2><WorkList rows={[next]} timezone={tz} showStaff={app.isOwner}/></section> : null}
    <section className="work-day"><h2>Appuntamenti di oggi</h2>{rows.length ? <WorkList rows={rows} timezone={tz} showStaff={app.isOwner}/> : <div className="work-empty">Nessun appuntamento oggi.</div>}</section>
    <p className="muted" style={{ fontSize: ".82rem" }}>Incassi, scontrini e nuovi appuntamenti si gestiscono dalla postazione. <Link href="/app/lavoro/agenda">Vedi la settimana →</Link></p>
  </main>;
}
