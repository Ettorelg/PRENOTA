import { sql } from "drizzle-orm";
import Link from "next/link";
import { redirect } from "next/navigation";
import { db } from "@/db/client";
import { requireBusinessContext } from "@/lib/business-context";
import { categoryProfile } from "@/lib/categories/catalogue";
import { SIZE_LABELS, SIZE_SHORT, SPECIES_ICONS, SPECIES_LABELS, type PetSpecies } from "@/lib/pets/domain";
import { listPets } from "@/lib/pets/service";
import { AppNav } from "../app-nav";
import { PetForm } from "./pet-form";
import "./pets.css";

const fmt = (d: string | null) => d ? d.split("-").reverse().join("/") : "—";

export default async function PetsPage({ searchParams }: { searchParams: Promise<{ q?: string; cliente?: string; errore?: string; archiviati?: string }> }) {
  const context = await requireBusinessContext();
  if (context.role === "STAFF") redirect("/app/lavoro");
  const query = await searchParams;
  const customerId = /^[0-9a-f-]{36}$/i.test(query.cliente ?? "") ? query.cliente : undefined;
  const [pets, customers] = await Promise.all([
    listPets(context.businessId, { search: query.q, customerId, includeInactive: query.archiviati === "1" }),
    db.execute(sql`select id, name, phone from customer_relations where business_id=${context.businessId} order by name limit 2000`).then(r => r.rows as { id: string; name: string; phone: string | null }[]),
  ]);
  const today = new Date().toISOString().slice(0, 10);
  const profile = categoryProfile(context.category);
  return <main className="dashboard-shell"><AppNav businessName={context.businessName} role={context.role}/>
    <section className="page-heading"><div><p className="eyebrow">{context.vocabulary.customers}</p><h1>Animali</h1></div><p className="muted">Anagrafica degli animali dei {context.vocabulary.customers.toLowerCase()}: taglia, comportamento, vaccinazioni e richiamo della prossima toelettatura. <Link href="/app/animali/richiami">Richiami in scadenza →</Link></p></section>
    {query.errore ? <p className="error-message">{query.errore}</p> : null}
    <section className="panel">
      <form className="compact-form" method="get"><input name="q" defaultValue={query.q ?? ""} placeholder="Cerca per nome, razza o proprietario"/>{customerId ? <input type="hidden" name="cliente" value={customerId}/> : null}<label><input type="checkbox" name="archiviati" value="1" defaultChecked={query.archiviati === "1"}/> anche archiviati</label><button className="ghost-button">Cerca</button></form>
      {pets.length ? <table className="data-table"><thead><tr><th>Animale</th><th>Taglia</th><th>Razza</th><th>{context.vocabulary.customer}</th><th>Ultima visita</th><th>Prossima toelettatura</th><th></th></tr></thead><tbody>
        {pets.map(p => <tr key={p.id}><td><span className="pet-badge">{SPECIES_ICONS[p.species as PetSpecies] ?? "🐾"} <Link href={`/app/animali/${p.id}`}>{p.name}</Link></span>{p.alert ? <> <span className="pet-alert">⚠ {p.alert}</span></> : null}{p.active ? null : <span className="muted"> · archiviato</span>}</td>
          <td><span className="pet-size" title={SIZE_LABELS[p.size]}>{SIZE_SHORT[p.size]}</span> {SIZE_LABELS[p.size]}</td><td>{p.breed ?? SPECIES_LABELS[p.species as PetSpecies]}</td>
          <td><Link href={`/app/customers/${p.customerId}`}>{p.ownerName}</Link></td><td>{fmt(p.lastVisit)}</td><td className={p.nextRecall && p.nextRecall < today ? "overdue" : ""}>{fmt(p.nextRecall)}</td><td><Link className="ghost-button link-button" href={`/app/animali/${p.id}`}>Apri</Link></td></tr>)}
      </tbody></table> : <p className="empty-state">Nessun animale registrato{query.q ? " per la ricerca" : ""}.</p>}
    </section>
    <details className="panel action-disclosure" open={Boolean(customerId) || !pets.length}><summary><h2>Nuovo animale</h2></summary>
      <PetForm customers={customers} customerId={customerId} defaultRecallWeeks={profile?.pet?.recallWeeks ?? null}/>
    </details>
  </main>;
}
