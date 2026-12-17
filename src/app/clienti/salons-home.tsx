"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { slugFromLink } from "@/lib/customer-app/assetlinks";
import { isClientApp, qrScanAvailable, scanQrCode } from "../native-bridge";
import { addSavedSalon, readSavedSalons, removeSavedSalon } from "./saved-salons";

type Pet = { id: string; slug: string; businessName: string; name: string; species: string; size: string; lastVisit: string | null; nextRecall: string | null };
const SIZE: Record<string, string> = { TOY: "toy", SMALL: "piccola", MEDIUM: "media", LARGE: "grande", GIANT: "gigante" };
const dmy = (d: string) => d.split("-").reverse().join("/");
type Salon = { slug: string; name: string; city: string | null; address?: string | null; color: string; icon: string };

function SalonRow({ salon, onRemove, onAdd }: { salon: Salon; onRemove?: () => void; onAdd?: () => void }) {
  return <div className="client-salon">
    <img src={salon.icon} alt="" width={52} height={52} style={{ background: salon.color }} />
    <Link href={`/s/${salon.slug}`} style={{ color: "inherit", textDecoration: "none" }}><strong>{salon.name}</strong><br /><small>{[salon.address, salon.city].filter(Boolean).join(" · ") || "Prenota online"}</small></Link>
    {onAdd ? <button type="button" className="primary-button" onClick={onAdd}>Aggiungi</button>
      : onRemove ? <button type="button" className="ghost-button" aria-label={`Rimuovi ${salon.name}`} onClick={onRemove}>✕</button> : null}
  </div>;
}

/** Home "I miei saloni": saloni salvati sul dispositivo + quelli dove il cliente ha già prenotato. */
export function SalonsHome() {
  const [salons, setSalons] = useState<Salon[] | null>(null);
  const [results, setResults] = useState<Salon[]>([]);
  const [query, setQuery] = useState("");
  const [link, setLink] = useState("");
  const [message, setMessage] = useState("");
  const [scan, setScan] = useState(false);
  const [inApp, setInApp] = useState(false);
  const [pets, setPets] = useState<Pet[]>([]);

  const load = useCallback(async () => {
    const saved = readSavedSalons();
    const mine = await fetch("/api/clienti/riepilogo").then(r => (r.ok ? r.json() : { salons: [] })).catch(() => ({ salons: [] })) as { salons: Salon[]; pets?: Pet[] };
    setPets(mine.pets ?? []);
    const cards = saved.length ? (await fetch(`/api/clienti/saloni?slugs=${saved.join(",")}`).then(r => r.json()) as { salons: Salon[] }).salons : [];
    const bySlug = new Map<string, Salon>();
    for (const s of [...saved.map(slug => cards.find(c => c.slug === slug)).filter((s): s is Salon => Boolean(s)), ...mine.salons]) if (!bySlug.has(s.slug)) bySlug.set(s.slug, s);
    setSalons([...bySlug.values()]);
  }, []);

  useEffect(() => {
    void Promise.resolve().then(() => { setScan(qrScanAvailable()); setInApp(isClientApp()); return load(); });
  }, [load]);

  const add = (slug: string) => { addSavedSalon(slug); setMessage("Salone aggiunto."); setResults([]); setQuery(""); setLink(""); void load(); };

  async function search(event: React.FormEvent) {
    event.preventDefault();
    if (query.trim().length < 2) return setMessage("Scrivi almeno 2 lettere del nome o della città.");
    const data = await fetch(`/api/clienti/saloni?q=${encodeURIComponent(query)}`).then(r => r.json()) as { salons: Salon[] };
    setResults(data.salons);
    setMessage(data.salons.length ? "" : "Nessun salone trovato. Prova con la città o chiedi al salone il QR.");
  }

  async function scanQr() {
    setMessage("");
    try {
      const value = await scanQrCode();
      if (!value) return;
      const slug = slugFromLink(value);
      if (!slug) return setMessage("Questo QR non è di un salone Alpha Prenota.");
      add(slug);
      location.assign(`/s/${slug}`);
    } catch (error) { setMessage(error instanceof Error ? error.message : "Scansione non riuscita."); }
  }

  function openLink(event: React.FormEvent) {
    event.preventDefault();
    const slug = slugFromLink(link);
    if (!slug) return setMessage("Incolla il link del salone (es. https://prenota.alphasystemsrl.it/s/nome-salone).");
    add(slug);
  }

  return <>
    <header><p className="eyebrow">Alpha Prenota</p><h1>I miei saloni</h1></header>
    <section className="client-card" aria-label="Saloni salvati">
      {salons === null ? <p className="client-empty">Caricamento…</p>
        : salons.length === 0 ? <p className="client-empty">Nessun salone ancora. Scansiona il QR esposto in negozio, apri il link ricevuto o cerca qui sotto.</p>
        : salons.map(s => <SalonRow key={s.slug} salon={s} onRemove={() => { removeSavedSalon(s.slug); void load(); }} />)}
    </section>
    {pets.length ? <section className="client-card" aria-label="I miei animali">
      <strong>I miei animali</strong>
      {pets.map(p => <div className="client-salon" key={p.id}><span aria-hidden="true" style={{ fontSize: 30 }}>{p.species === "CAT" ? "🐈" : p.species === "OTHER" ? "🐾" : "🐕"}</span>
        <Link href={`/s/${p.slug}?animale=${p.id}`} style={{ color: "inherit", textDecoration: "none" }}><strong>{p.name}</strong> <small>· taglia {SIZE[p.size] ?? p.size}</small><br /><small>{p.businessName}{p.nextRecall ? ` · prossima toelettatura consigliata: ${dmy(p.nextRecall)}` : p.lastVisit ? ` · ultima visita ${dmy(p.lastVisit)}` : ""}</small></Link>
        <Link className="ghost-button" href={`/s/${p.slug}?animale=${p.id}`}>Prenota</Link></div>)}
    </section> : null}
    <section className="client-card" aria-label="Aggiungi un salone">
      <strong>Aggiungi un salone</strong>
      {scan ? <button type="button" className="primary-button" onClick={scanQr}>📷 Scansiona il QR del salone</button>
        : !inApp ? <small className="muted">Nell’app Android puoi aggiungere un salone scansionando il suo QR.</small> : null}
      <form className="client-search" onSubmit={search} role="search">
        <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Cerca per nome o città" aria-label="Cerca salone per nome o città" />
        <button className="ghost-button" type="submit">Cerca</button>
      </form>
      {results.map(s => <SalonRow key={s.slug} salon={s} onAdd={() => add(s.slug)} />)}
      <form className="client-search" onSubmit={openLink}>
        <input value={link} onChange={e => setLink(e.target.value)} placeholder="Incolla il link del salone" aria-label="Link del salone" inputMode="url" />
        <button className="ghost-button" type="submit">Aggiungi</button>
      </form>
      {message ? <p role="status" className="muted">{message}</p> : null}
    </section>
  </>;
}
