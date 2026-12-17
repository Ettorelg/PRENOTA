import Link from "next/link";
import { redirect } from "next/navigation";
import { requireBusinessContext } from "@/lib/business-context";
import { addDays, localDay, SIZE_SHORT, SPECIES_ICONS, type PetSpecies } from "@/lib/pets/domain";
import { boardingOccupancy, boardingSettings, listPets, listStays } from "@/lib/pets/service";
import { AppNav } from "../app-nav";
import { boardingSettingsAction, createStayAction, stayStatusAction } from "../animali/actions";
import "../animali/pets.css";

const fmt = (d: string) => d.split("-").reverse().join("/");
const STATUS: Record<string, string> = { REQUESTED: "Richiesta", CONFIRMED: "Confermato", CHECKED_IN: "In pensione", COMPLETED: "Concluso", CANCELLED: "Annullato", REJECTED: "Rifiutato" };
const NEXT: Record<string, [string, string][]> = { REQUESTED: [["CONFIRMED", "Conferma"], ["REJECTED", "Rifiuta"]], CONFIRMED: [["CHECKED_IN", "Check-in"], ["CANCELLED", "Annulla"]], CHECKED_IN: [["COMPLETED", "Check-out"]] };

export default async function BoardingPage({ searchParams }: { searchParams: Promise<{ salvato?: string; errore?: string }> }) {
  const context = await requireBusinessContext();
  if (context.role === "STAFF") redirect("/app/lavoro");
  const query = await searchParams;
  const today = localDay(new Date(), context.timezone);
  const to = addDays(today, 28);
  const [settings, occupancy, stays, pets] = await Promise.all([boardingSettings(context.businessId), boardingOccupancy(context.businessId, today, to), listStays(context.businessId, { from: addDays(today, -14), to: addDays(today, 120) }), listPets(context.businessId)]);
  const owner = context.role === "OWNER";
  return <main className="dashboard-shell"><AppNav businessName={context.businessName} role={context.role}/>
    <section className="page-heading"><div><p className="eyebrow">Animali</p><h1>Pensione</h1></div><p className="muted">{settings.places} posti · € {settings.dailyPrice.toFixed(2)} a notte. Il giorno di uscita libera il posto.</p></section>
    {query.salvato ? <p className="success-message">Salvato.</p> : null}
    {query.errore ? <p className="error-message">{query.errore}</p> : null}
    <section className="panel"><h2>Occupazione prossime 4 settimane</h2>
      <div className="occupancy">{Object.entries(occupancy.nights).map(([d, n]) => <div key={d} className={n >= occupancy.places ? "full" : n > 0 ? "busy" : ""} title={`${fmt(d)}: ${n} su ${occupancy.places}`}>{new Date(`${d}T12:00:00Z`).toLocaleDateString("it-IT", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" })}<strong>{n}/{occupancy.places}</strong></div>)}</div>
    </section>
    <section className="panel"><h2>Soggiorni</h2>{stays.length ? <table className="data-table"><thead><tr><th>Animale</th><th>{context.vocabulary.customer}</th><th>Periodo</th><th>Totale</th><th>Stato</th><th></th></tr></thead><tbody>
      {stays.map(s => <tr key={s.id}><td><span className="pet-badge">{SPECIES_ICONS[s.species as PetSpecies] ?? "🐾"} <Link href={`/app/animali/${s.petId}`}>{s.petName}</Link> <span className="pet-size">{SIZE_SHORT[s.size]}</span></span></td>
        <td><Link href={`/app/customers/${s.customerId}`}>{s.ownerName}</Link>{s.ownerPhone ? <><br/><span className="muted">{s.ownerPhone}</span></> : null}</td>
        <td>{fmt(s.checkIn)} → {fmt(s.checkOut)}<br/><span className="muted">{s.nights} {s.nights === 1 ? "notte" : "notti"}{s.source === "ONLINE" ? " · online" : ""}</span></td><td>€ {s.total.toFixed(2)}</td><td>{STATUS[s.status] ?? s.status}</td>
        <td>{(NEXT[s.status] ?? []).map(([status, label]) => <form key={status} action={stayStatusAction} style={{ display: "inline" }}><input type="hidden" name="stayId" value={s.id}/><input type="hidden" name="status" value={status}/><button className="ghost-button">{label}</button></form>)}</td></tr>)}
    </tbody></table> : <p className="empty-state">Nessun soggiorno nel periodo.</p>}</section>
    <section className="management-grid">
      <article className="panel"><h2>Nuovo soggiorno</h2>{pets.length ? <form action={createStayAction} className="compact-form stacked">
        <select name="pet" required defaultValue=""><option value="" disabled>Animale (proprietario)</option>{pets.map(p => <option key={p.id} value={`${p.customerId}|${p.id}`}>{p.name} ({p.ownerName})</option>)}</select>
        <label>Ingresso<input type="date" name="checkIn" required min={today} defaultValue={today}/></label><label>Uscita<input type="date" name="checkOut" required min={addDays(today, 1)} defaultValue={addDays(today, 1)}/></label>
        <input name="notes" maxLength={1000} placeholder="Note (alimentazione, terapie…)"/><button className="primary-button">Registra soggiorno</button></form> : <p className="muted">Registra prima l’animale in <Link href="/app/animali">Animali</Link>.</p>}</article>
      {owner ? <article className="panel"><h2>Impostazioni pensione</h2><form action={boardingSettingsAction} className="compact-form stacked">
        <label>Posti disponibili<input type="number" name="places" min={0} max={500} defaultValue={settings.places} required/></label>
        <label>Prezzo a notte (€)<input name="dailyPrice" inputMode="decimal" defaultValue={settings.dailyPrice.toFixed(2)} required/></label>
        <label><input type="checkbox" name="onlineRequests" defaultChecked={settings.onlineRequests}/> Accetta richieste dalla pagina di prenotazione</label>
        <button className="ghost-button">Salva</button></form></article> : null}
    </section>
  </main>;
}
