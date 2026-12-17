import { sql } from "drizzle-orm";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { db } from "@/db/client";
import { requireBusinessContext } from "@/lib/business-context";
import { SIZE_LABELS, SIZE_SHORT, SPECIES_ICONS, SPECIES_LABELS, type PetSpecies } from "@/lib/pets/domain";
import { getPet, petPhotoUrl } from "@/lib/pets/service";
import { techEntries, techTypes } from "@/modules/customers/application/tech-card";
import { AppNav } from "../../app-nav";
import { petActiveAction, petTechAction } from "../actions";
import { PetForm } from "../pet-form";
import "../pets.css";

const fmt = (d: string | null) => d ? d.split("-").reverse().join("/") : "—";

export default async function PetPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ salvato?: string; errore?: string }> }) {
  const context = await requireBusinessContext();
  if (context.role === "STAFF") redirect("/app/lavoro");
  const [{ id }, query] = await Promise.all([params, searchParams]);
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const pet = await getPet(context.businessId, id);
  if (!pet) notFound();
  const [photo, types, entries, customers, history] = await Promise.all([
    petPhotoUrl(context.businessId, pet.photoKey), techTypes(context.businessId), techEntries(context.businessId, pet.customerId, pet.id),
    db.execute(sql`select id, name, phone from customer_relations where business_id=${context.businessId} order by name limit 2000`).then(r => r.rows as { id: string; name: string; phone: string | null }[]),
    db.execute(sql`select a.id, a.service_name, a.starts_at, a.status, a.price, s.name as staff from appointments a join staff_members s on s.id=a.staff_id where a.business_id=${context.businessId} and a.pet_id=${pet.id} order by a.starts_at desc limit 50`).then(r => r.rows as { id: string; service_name: string; starts_at: Date | string; status: string; price: string; staff: string }[]),
  ]);
  const today = new Date().toISOString().slice(0, 10);
  return <main className="dashboard-shell"><AppNav businessName={context.businessName} role={context.role}/>
    <section className="page-heading"><div><p className="eyebrow"><Link href="/app/animali">Animali</Link> · <Link href={`/app/customers/${pet.customerId}`}>{pet.ownerName}</Link></p>
      <h1>{SPECIES_ICONS[pet.species as PetSpecies] ?? "🐾"} {pet.name} <span className="pet-size">{SIZE_SHORT[pet.size]}</span></h1>
      <p className="muted">{SPECIES_LABELS[pet.species as PetSpecies]}{pet.breed ? ` · ${pet.breed}` : ""} · taglia {SIZE_LABELS[pet.size].toLowerCase()}{pet.weightKg ? ` · ${pet.weightKg} kg` : ""}{pet.active ? "" : " · ARCHIVIATO"}</p>
      {pet.alert ? <p><span className="pet-alert">⚠ {pet.alert}</span></p> : null}</div>
      {photo ? <img className="pet-photo" src={photo} alt={`Foto di ${pet.name}`}/> : null}</section>
    {query.salvato ? <p className="success-message">Salvato.</p> : null}
    {query.errore ? <p className="error-message">{query.errore}</p> : null}
    <section className="module-grid">
      <article className="module-card"><h2>{fmt(pet.lastVisit)}</h2><p>Ultima toelettatura</p></article>
      <article className="module-card"><h2 className={pet.nextRecall && pet.nextRecall < today ? "overdue" : ""}>{fmt(pet.nextRecall)}</h2><p>Prossima consigliata{pet.recallWeeks ? ` (ogni ${pet.recallWeeks} sett.)` : ""}</p></article>
      <article className="module-card"><h2>{fmt(pet.vaccinationDate)}</h2><p>Vaccinazione</p></article>
      <article className="module-card"><h2>{fmt(pet.antiparasiticDate)}</h2><p>Antiparassitario</p></article>
    </section>
    <section className="list-section" id="scheda"><h2>{context.vocabulary.techCard}</h2>
      {entries.length ? <div className="data-list">{entries.map(e => <article className="data-row" key={e.id}><div><h3>{e.type} · {fmt(e.date)}</h3><p style={{ whiteSpace: "pre-wrap" }}>{e.text}</p><p className="muted">{e.author ?? ""}</p></div></article>)}</div> : <p className="muted">Nessuna voce per {pet.name}.</p>}
      <form action={petTechAction} className="compact-form"><input type="hidden" name="petId" value={pet.id}/><input type="hidden" name="customerId" value={pet.customerId}/>
        <select name="type">{types.map(t => <option key={t}>{t}</option>)}</select><input type="date" name="date" defaultValue={today} required/><input name="text" required maxLength={4000} placeholder="Es. tosatura 7 mm corpo, forbice testa"/><button className="ghost-button">Aggiungi voce</button></form>
    </section>
    <section className="list-section"><h2>Appuntamenti di {pet.name}</h2>{history.length ? <div className="data-list">{history.map(a => <article className="data-row" key={a.id}><div><h3>{a.service_name} · € {Number(a.price).toFixed(2)}</h3><p className="muted">{new Date(a.starts_at).toLocaleString("it-IT", { timeZone: context.timezone, dateStyle: "short", timeStyle: "short" })} · {a.staff} · {a.status}</p></div></article>)}</div> : <p className="muted">Nessun appuntamento.</p>}</section>
    <details className="panel action-disclosure"><summary><h2>Modifica anagrafica</h2></summary><PetForm pet={pet} customers={customers}/></details>
    {pet.behaviourNotes ? <section className="panel"><h2>Comportamento</h2><p style={{ whiteSpace: "pre-wrap" }}>{pet.behaviourNotes}</p></section> : null}
    <form action={petActiveAction} className="panel"><input type="hidden" name="petId" value={pet.id}/><input type="hidden" name="active" value={pet.active ? "0" : "1"}/><button className="ghost-button">{pet.active ? "Archivia animale" : "Riattiva animale"}</button></form>
  </main>;
}
