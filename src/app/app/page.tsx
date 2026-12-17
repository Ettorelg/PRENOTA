import { and, asc, count, eq, gte, lt, notInArray, sql } from "drizzle-orm";
import { headers } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { db } from "@/db/client";
import { appointments, customerRelations, staffMembers } from "@/db/schema";
import { requireBusinessContext } from "@/lib/business-context";
import { ensureStationSchema } from "@/lib/stations/schema";
import { isSuperAdminEmail } from "@/lib/super-admin";
import { computeBusinessReport } from "@/modules/reports/application/report";
import { zonedLocalToUtc } from "@/modules/availability/domain/timezone";
import { AppNav } from "./app-nav";
import { BookingLinkCard } from "./booking-link-card";
import { StationNotice } from "./station-notice";

const statusLabel: Record<string, string> = { BOOKED: "Prenotato", CONFIRMED: "Confermato", ARRIVED: "Arrivato", COMPLETED: "Eseguito" };
const money = (value: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" }).format(value);

export default async function AppPage() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (session && isSuperAdminEmail(session.user.email)) redirect("/admin/licenses");

  const context = await requireBusinessContext();
  if (context.role === "STAFF") redirect("/app/lavoro");
  await ensureStationSchema();

  const bookingUrl = `${process.env.APP_URL ?? "https://prenota.alphasystemsrl.it"}/s/${context.businessSlug}`;
  const now = new Date();
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: context.timezone }).format(now);
  const monthStart = `${today.slice(0, 7)}-01`;
  const tomorrowDate = new Date(`${today}T12:00:00Z`);
  tomorrowDate.setUTCDate(tomorrowDate.getUTCDate() + 1);
  const tomorrow = tomorrowDate.toISOString().slice(0, 10);
  const dayStart = zonedLocalToUtc(`${today}T00:00`, context.timezone);
  const dayEnd = zonedLocalToUtc(`${tomorrow}T00:00`, context.timezone);
  const monthStartUtc = zonedLocalToUtc(`${monthStart}T00:00`, context.timezone);

  const [todayAppointments, [newCustomers], todayReport, monthReport, stationRows] = await Promise.all([
    db.select({ id: appointments.id, startsAt: appointments.startsAt, customerName: customerRelations.name, serviceName: appointments.serviceName, staffName: staffMembers.name, status: appointments.status })
      .from(appointments)
      .innerJoin(customerRelations, eq(customerRelations.id, appointments.customerRelationId))
      .innerJoin(staffMembers, eq(staffMembers.id, appointments.staffId))
      .where(and(eq(appointments.businessId, context.businessId), gte(appointments.startsAt, dayStart), lt(appointments.startsAt, dayEnd), notInArray(appointments.status, ["CANCELLED", "NO_SHOW"])))
      .orderBy(asc(appointments.startsAt)),
    db.select({ value: count() }).from(customerRelations).where(and(eq(customerRelations.businessId, context.businessId), gte(customerRelations.createdAt, monthStartUtc))),
    computeBusinessReport({ businessId: context.businessId, timezone: context.timezone, from: today, to: today, now }),
    computeBusinessReport({ businessId: context.businessId, timezone: context.timezone, from: monthStart, to: today, now }),
    db.execute(sql`select count(*) filter (where revoked_at is null)::int as active, max(last_seen_at) filter (where revoked_at is null) as last_seen from station_devices where business_id=${context.businessId}`),
  ]);

  const stations = stationRows.rows[0] as { active: number; last_seen: Date | string | null } | undefined;
  const lastSync = stations?.last_seen ? new Date(stations.last_seen).toLocaleString("it-IT", { dateStyle: "short", timeStyle: "short", timeZone: context.timezone }) : "mai";
  const completed = todayAppointments.filter(item => item.status === "COMPLETED").length;
  const upcoming = todayAppointments.filter(item => item.startsAt >= now && item.status !== "COMPLETED");
  const time = new Intl.DateTimeFormat("it-IT", { timeZone: context.timezone, hour: "2-digit", minute: "2-digit" });
  const dateLabel = new Intl.DateTimeFormat("it-IT", { timeZone: context.timezone, weekday: "long", day: "numeric", month: "long" }).format(now);

  const quick = [
    ["/app/services", "✦", "Servizi e listino"],
    ["/app/staff", "♟", "Personale e turni"],
    ["/app/profile", "◈", "Profilo e orari"],
    ["/app/customers", "●", "Clienti"],
    ["/app/fidelity", "★", "Fidelity e promozioni"],
    ["/app/statistics", "↗", "Statistiche"],
    ["/app/dispositivi", "▣", "Postazioni"],
    ["/app/settings", "⚙", "Account"],
  ] as const;

  return <main className="dashboard-shell">
    <AppNav businessName={context.businessName} role={context.role}/>
    {context.role === "OWNER" && !context.category ? <section className="panel setup-banner"><h2>Completa la configurazione</h2><p className="muted">Scegli la categoria della tua attività: ti proponiamo servizi, scheda tecnica e funzioni adatti.</p><Link className="primary-button link-button" href="/onboarding/configura">Inizia la configurazione guidata</Link></section> : null}

    <header className="dash-home-head">
      <div><p className="eyebrow" style={{ margin: 0 }}>{context.locationName} · {dateLabel}</p><h1>Ciao, {context.user.name}</h1><p>Ecco l’andamento della tua attività.</p></div>
    </header>

    <StationNotice>Agenda, cassa, scontrini e movimenti di magazzino si gestiscono dalla postazione in negozio. Da qui configuri l’attività e consulti i report.</StationNotice>

    <section className="dash-kpis" aria-label="Indicatori principali">
      <Link className="dash-kpi" href={`/app/agenda?date=${today}&view=day`}><span>Appuntamenti oggi</span><strong>{todayAppointments.length}</strong><small>{completed} eseguiti · {upcoming.length} in arrivo</small></Link>
      <Link className="dash-kpi" href={`/app/statistics?from=${today}&to=${today}`}><span>Incasso oggi</span><strong>{money(todayReport.revenue)}</strong><small>{todayReport.completed} prestazioni chiuse</small></Link>
      <Link className="dash-kpi" href={`/app/statistics?from=${monthStart}&to=${today}`}><span>Incasso del mese</span><strong>{money(monthReport.revenue)}</strong><small>{monthReport.completed} prestazioni chiuse</small></Link>
      <Link className="dash-kpi" href="/app/customers"><span>Nuovi clienti del mese</span><strong>{newCustomers.value}</strong><small>Apri anagrafiche</small></Link>
      <Link className="dash-kpi" href="/app/dispositivi"><span>Postazioni attive</span><strong>{stations?.active ?? 0}</strong><small>Ultima sincronizzazione: {lastSync}</small></Link>
    </section>

    <section className="dash-grid">
      <article className="dash-card">
        <h2>Appuntamenti di oggi</h2>
        <p>Consultazione: le modifiche si fanno dalla postazione. <Link href={`/app/agenda?date=${today}&view=day`}>Apri agenda →</Link></p>
        {upcoming.length ? <ul className="dash-list">{upcoming.slice(0, 6).map(item => <li key={item.id}><time>{time.format(item.startsAt)}</time><span><strong>{item.customerName}</strong><small>{item.serviceName} · {item.staffName}</small></span><em>{statusLabel[item.status] ?? item.status}</em></li>)}</ul> : <div className="empty-state">Nessun altro appuntamento per oggi.</div>}
      </article>
      <article className="dash-card">
        <h2>Prenotazione online</h2>
        <p>Condividi il link o fai scansionare il QR ai clienti.</p>
        <BookingLinkCard url={bookingUrl}/>
      </article>
    </section>

    <section className="dash-card">
      <h2>Collegamenti rapidi</h2>
      <p>Configura la tua attività.</p>
      <nav className="dash-quick" aria-label="Collegamenti rapidi">{quick.map(([href, icon, label]) => <Link key={href} href={href}><span aria-hidden="true">{icon}</span>{label}</Link>)}</nav>
    </section>
  </main>;
}
