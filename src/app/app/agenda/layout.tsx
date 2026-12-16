import { requireBusinessContext } from "@/lib/business-context";
import { AppNav } from "../app-nav";
import { StationNotice } from "../station-notice";
import { AgendaCalendar } from "./agenda-calendar";
import "./agenda.css";

export default async function AgendaLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const context = await requireBusinessContext();
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: context.timezone }).format(new Date());
  // L'agenda online è in sola consultazione: appuntamenti, check-in e chiusure si gestiscono dall'app Postazione.
  return <main className="dashboard-shell agenda-shell agenda-readonly"><AppNav businessName={context.businessName} role={context.role} agendaAccess/><div className="agenda-page-heading"><h1>Agenda</h1><span className="readonly-badge">Sola consultazione</span></div><StationNotice owner={context.role === "OWNER"}>Nuovi appuntamenti, check-in, chiusure e incassi si fanno dalla postazione. Qui vedi l’agenda sincronizzata.</StationNotice><AgendaCalendar today={today} readOnly/><div className="legacy-agenda" aria-hidden="true">{children}</div></main>;
}
