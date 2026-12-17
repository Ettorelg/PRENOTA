import Link from "next/link";
import { customerSummary } from "@/lib/customer-app/summary";
import { requireCustomer, when } from "../session";

export const dynamic = "force-dynamic";
const labels: Record<string, string> = { BOOKED: "Prenotato", CONFIRMED: "Confermato", ARRIVED: "Arrivato", COMPLETED: "Eseguito", CANCELLED: "Cancellato", NO_SHOW: "Non presentato" };

export default async function Prenotazioni() {
  const session = await requireCustomer("/clienti/prenotazioni");
  const data = await customerSummary(session.user.id);
  return <>
    <header><p className="eyebrow">Tutti i saloni</p><h1>Le mie prenotazioni</h1></header>
    <section className="client-card" aria-label="Prossimi appuntamenti">
      <strong>Prossimi</strong>
      {data.upcoming.length === 0 ? <p className="client-empty">Nessun appuntamento in programma. <Link href="/clienti">Prenota da un salone</Link></p>
        : data.upcoming.map(a => <Link key={a.id} href={`/account/appointments/${a.id}`} className="client-row" style={{ color: "inherit" }}><span><strong>{a.serviceName}</strong><br /><small>{a.businessName} · {when(a.startsAt, a.timezone)}</small></span><span className="client-badge">{labels[a.status] ?? a.status}</span></Link>)}
    </section>
    {data.past.length ? <section className="client-card" aria-label="Storico">
      <strong>Storico</strong>
      {data.past.map(a => <div key={a.id} className="client-row"><span>{a.serviceName}<br /><small>{a.businessName} · {when(a.startsAt, a.timezone)}</small></span><span className="client-badge">{labels[a.status] ?? a.status}</span></div>)}
    </section> : null}
  </>;
}
