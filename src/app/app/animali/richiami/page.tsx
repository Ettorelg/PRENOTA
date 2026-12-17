import Link from "next/link";
import { redirect } from "next/navigation";
import { requireBusinessContext } from "@/lib/business-context";
import { SIZE_SHORT, SPECIES_ICONS, type PetSpecies } from "@/lib/pets/domain";
import { dueRecalls } from "@/lib/pets/service";
import { AppNav } from "../../app-nav";
import "../pets.css";

const fmt = (d: string) => d.split("-").reverse().join("/");

export default async function RecallsPage() {
  const context = await requireBusinessContext();
  if (context.role === "STAFF") redirect("/app/lavoro");
  const recalls = await dueRecalls(context.businessId, new Date(), 14);
  return <main className="dashboard-shell"><AppNav businessName={context.businessName} role={context.role}/>
    <section className="page-heading"><div><p className="eyebrow"><Link href="/app/animali">Animali</Link></p><h1>Richiami in scadenza</h1></div>
      <p className="muted">Animali la cui prossima toelettatura consigliata è scaduta o cade nei prossimi 14 giorni. Se i promemoria clienti sono attivi, il proprietario riceve automaticamente email/notifica con il link di prenotazione il giorno della scadenza (<Link href="/app/settings/promemoria">impostazioni promemoria</Link>).</p></section>
    <section className="panel">{recalls.length ? <table className="data-table"><thead><tr><th>Animale</th><th>{context.vocabulary.customer}</th><th>Ultima visita</th><th>Consigliata</th><th>Stato</th></tr></thead><tbody>
      {recalls.map(r => <tr key={r.petId}><td><span className="pet-badge">{SPECIES_ICONS[r.species as PetSpecies] ?? "🐾"} <Link href={`/app/animali/${r.petId}`}>{r.petName}</Link> <span className="pet-size">{SIZE_SHORT[r.size]}</span></span></td>
        <td><Link href={`/app/customers/${r.customerId}`}>{r.ownerName}</Link><br/><span className="muted">{[r.phone, r.email].filter(Boolean).join(" · ")}</span></td><td>{fmt(r.lastVisit)}</td>
        <td className={r.overdueDays > 0 ? "overdue" : ""}>{fmt(r.nextRecall)}{r.overdueDays > 0 ? ` (da ${r.overdueDays} gg)` : ""}</td>
        <td>{r.futureAppointment ? "Già prenotato" : r.optedOut ? "Disiscritto dai promemoria" : "Da richiamare"}</td></tr>)}
    </tbody></table> : <p className="empty-state">Nessun richiamo in scadenza.</p>}</section>
  </main>;
}
