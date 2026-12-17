import { sql } from "drizzle-orm";
import Link from "next/link";
import { redirect } from "next/navigation";
import { db } from "@/db/client";
import { requireBusinessContext } from "@/lib/business-context";
import { ensureCustomerExtrasSchema } from "@/lib/ensure-customer-extras-schema";
import { techTypes } from "@/modules/customers/application/tech-card";
import { walletSnapshot } from "@/modules/wallet/application/wallet";
import { AppNav } from "../app-nav";
import { StationNotice } from "../station-notice";
import { savePackageTemplate, saveSettings, saveTechTypeList, toggleGiftCard } from "./actions";

type Row = Record<string, unknown>;
const eur = (value: unknown) => `€ ${Number(value ?? 0).toFixed(2)}`;

export default async function PackagesPage() {
  const c = await requireBusinessContext();
  if (c.role !== "OWNER") redirect("/app/agenda");
  await ensureCustomerExtrasSchema();
  const q = async (query: ReturnType<typeof sql>) => (await db.execute(query)).rows as Row[];
  const [wallet, types, services, cards, balances] = await Promise.all([
    walletSnapshot(c.businessId),
    techTypes(c.businessId),
    q(sql`select id, name from services where business_id=${c.businessId} and active order by name`),
    q(sql`select g.*, cr.name as customer_name from gift_cards g left join customer_relations cr on cr.id=g.customer_relation_id where g.business_id=${c.businessId} order by g.created_at desc limit 300`),
    q(sql`select cr.id, cr.name, coalesce((select sum(p.sessions_total-p.sessions_used) from customer_packages p where p.customer_relation_id=cr.id and p.expires_at > now()),0) as sessions,
      coalesce((select sum(g.balance) from gift_cards g where g.customer_relation_id=cr.id and g.active and (g.expires_at is null or g.expires_at > now())),0) as credit
      from customer_relations cr where cr.business_id=${c.businessId} and (exists(select 1 from customer_packages p where p.customer_relation_id=cr.id) or exists(select 1 from gift_cards g where g.customer_relation_id=cr.id)) order by cr.name limit 500`),
  ]);
  const serviceName = new Map(services.map(s => [String(s.id), String(s.name)]));
  return <main className="dashboard-shell">
    <AppNav businessName={c.businessName} role={c.role}/>
    <section className="page-heading"><div><p className="eyebrow">Cassa</p><h1>Pacchetti, prepagate e gift card</h1></div><p className="muted">Configuri qui i pacchetti a sedute e consulti carte e saldi. Vendita e utilizzo avvengono dalla postazione in cassa.</p></section>
    <StationNotice>Vendita di pacchetti, prepagate e gift card, uso di una seduta e pagamento con carta si registrano dall’app Postazione.</StationNotice>
    <section className="management-grid">
      <article className="panel"><h2>Nuovo pacchetto a sedute</h2>{services.length ? <form action={savePackageTemplate} className="compact-form stacked">
        <input name="name" placeholder="Es. 5 pieghe" required/>
        <label>Servizio<select name="serviceId" required>{services.map(s => <option key={String(s.id)} value={String(s.id)}>{String(s.name)}</option>)}</select></label>
        <div className="form-row"><label>Sedute<input name="sessions" type="number" min="1" max="100" defaultValue="5" required/></label><label>Prezzo (€)<input name="price" type="number" min="0" step=".01" required/></label><label>Validità (giorni)<input name="validityDays" type="number" min="1" max="3650" defaultValue="365" required/></label></div>
        <button className="primary-button">Crea pacchetto</button></form> : <p className="muted">Crea prima un servizio.</p>}</article>
      <article className="panel"><h2>Scontrino dei pacchetti</h2>
        <form action={saveSettings} className="compact-form stacked"><label><input type="checkbox" name="packageReceiptAtSale" defaultChecked={wallet.settings.packageReceiptAtSale}/> Emetti lo scontrino alla vendita del pacchetto</label>
        <p className="muted">Un pacchetto di sedute di un servizio preciso è un buono monouso: l’IVA è dovuta alla vendita, quindi lo scontrino si emette subito e non all’uso delle sedute. Gift card e prepagate sono buoni multiuso: nessuno scontrino alla vendita, si emette quando vengono spese. Verifica la scelta con il tuo commercialista.</p>
        <button className="ghost-button">Salva</button></form></article>
    </section>
    <section className="list-section"><h2>Pacchetti configurati</h2>{wallet.packageTemplates.length ? <div className="data-list">{wallet.packageTemplates.map(t => <form action={savePackageTemplate} className="data-row" key={String(t.id)}>
      <input type="hidden" name="templateId" value={String(t.id)}/><input type="hidden" name="serviceId" value={String(t.serviceId)}/>
      <div><h3>{String(t.name)}</h3><p className="muted">{serviceName.get(String(t.serviceId)) ?? "Servizio"} · {t.sessions} sedute · {eur(t.price)} · validità {t.validityDays} giorni{t.active ? "" : " · DISATTIVATO"}</p></div>
      <input type="hidden" name="name" value={String(t.name)}/><input type="hidden" name="sessions" value={t.sessions}/><input type="hidden" name="price" value={t.price}/><input type="hidden" name="validityDays" value={t.validityDays}/><input type="hidden" name="active" value={t.active ? "false" : "true"}/>
      <button className="ghost-button">{t.active ? "Disattiva" : "Riattiva"}</button></form>)}</div> : <div className="empty-state">Nessun pacchetto configurato.</div>}</section>
    <section className="list-section"><h2>Gift card e prepagate</h2>{cards.length ? <div className="data-list">{cards.map(g => <form action={toggleGiftCard} className="data-row" key={String(g.id)}>
      <input type="hidden" name="cardId" value={String(g.id)}/><input type="hidden" name="active" value={g.active ? "false" : "true"}/>
      <div><p className="eyebrow">{g.kind === "GIFT" ? "Gift card" : "Prepagata"}</p><h3>{String(g.code)} · saldo {eur(g.balance)}</h3><p className="muted">Valore iniziale {eur(g.initial_amount)}{g.customer_name ? ` · ${String(g.customer_name)}` : g.beneficiary ? ` · ${String(g.beneficiary)}` : ""}{g.expires_at ? ` · scade il ${new Date(String(g.expires_at)).toLocaleDateString("it-IT", { timeZone: c.timezone })}` : ""}{g.active ? "" : " · DISATTIVATA"}</p></div>
      <button className="ghost-button">{g.active ? "Disattiva" : "Riattiva"}</button></form>)}</div> : <div className="empty-state">Nessuna carta venduta.</div>}</section>
    <section className="list-section"><h2>Saldi clienti</h2>{balances.length ? <div className="data-list">{balances.map(b => <article className="data-row" key={String(b.id)}><div><h3><Link href={`/app/customers/${String(b.id)}`}>{String(b.name)}</Link></h3><p className="muted">{Number(b.sessions)} sedute residue · credito {eur(b.credit)}</p></div></article>)}</div> : <div className="empty-state">Nessun cliente con pacchetti o carte.</div>}</section>
    <section className="panel"><h2>Scheda tecnica: tipi di voce</h2><form action={saveTechTypeList} className="compact-form stacked"><label>Un tipo per riga<textarea name="names" rows={7} defaultValue={types.join("\n")}/></label><button className="ghost-button">Salva tipi</button></form></section>
  </main>;
}
