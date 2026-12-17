import { sql } from "drizzle-orm";
import Link from "next/link";
import { redirect } from "next/navigation";
import { db } from "@/db/client";
import { requireBusinessContext } from "@/lib/business-context";
import { ensureConsentSchema } from "@/lib/consents/schema";
import { consentTemplates, listConsents } from "@/lib/consents/service";
import { CONSENT_KIND_LABELS } from "@/lib/consents/templates";
import { AppNav } from "../app-nav";
import { saveTemplateAction, serviceConsentAction } from "./actions";

export default async function ConsentsPage({ searchParams }: { searchParams: Promise<{ salvato?: string; errore?: string; cliente?: string }> }) {
  const context = await requireBusinessContext();
  if (context.role === "STAFF") redirect("/app/lavoro");
  const query = await searchParams;
  await ensureConsentSchema();
  const customerId = /^[0-9a-f-]{36}$/i.test(query.cliente ?? "") ? query.cliente : undefined;
  const [templates, records, services] = await Promise.all([
    consentTemplates(context.businessId), listConsents(context.businessId, { customerId }),
    db.execute(sql`select id, name, consent_kind from services where business_id=${context.businessId} and active order by name`).then(r => r.rows as { id: string; name: string; consent_kind: string | null }[]),
  ]);
  const owner = context.role === "OWNER";
  return <main className="dashboard-shell"><AppNav businessName={context.businessName} role={context.role}/>
    <section className="page-heading"><div><p className="eyebrow">{context.vocabulary.customers}</p><h1>Consensi informati</h1></div><p className="muted">Il {context.vocabulary.customer.toLowerCase()} firma sul tablet della postazione. Le firme sono conservate in modo riservato e non possono essere modificate.</p></section>
    {query.salvato ? <p className="success-message">Salvato.</p> : null}
    {query.errore ? <p className="error-message">Controlla i campi del modello (titolo, testo e informativa sono obbligatori).</p> : null}
    <section className="panel"><h2>Firme raccolte{customerId ? " per il cliente" : ""}</h2>
      {records.length ? <table className="data-table"><thead><tr><th>Data</th><th>{context.vocabulary.customer}</th><th>Modulo</th><th>Firmato da</th><th></th></tr></thead><tbody>
        {records.map(r => <tr key={r.id}><td>{new Date(r.signedAt).toLocaleString("it-IT", { timeZone: "Europe/Rome", dateStyle: "short", timeStyle: "short" })}</td><td><Link href={`/app/consensi?cliente=${r.customerId}`}>{r.customerName}</Link></td><td>{r.kindLabel} · v{r.templateVersion}</td><td>{r.signerName}{r.guardianName ? ` (tutore: ${r.guardianName})` : ""}</td><td><a className="ghost-button link-button" href={`/app/consensi/${r.id}`} target="_blank" rel="noreferrer">Apri / PDF</a></td></tr>)}
      </tbody></table> : <p className="empty-state">Nessun consenso firmato.</p>}
    </section>
    {owner ? <section className="panel" id="servizi"><h2>{context.vocabulary.services} che richiedono il consenso</h2><p className="muted">La postazione chiede la firma prima di iniziare questi {context.vocabulary.services.toLowerCase()}.</p>
      {services.map(s => <form key={s.id} action={serviceConsentAction} className="compact-form form-row"><input type="hidden" name="serviceId" value={s.id}/><span>{s.name}</span>
        <select name="kind" defaultValue={s.consent_kind ?? ""} aria-label={`Consenso per ${s.name}`}><option value="">Non richiesto</option><option value="TATTOO">Tatuaggio</option><option value="PIERCING">Piercing</option><option value="GROOMING">Toelettatura</option></select><button className="ghost-button">Salva</button></form>)}
    </section> : null}
    {owner ? templates.map(t => <section className="panel" key={t.kind}><h2>Modello {CONSENT_KIND_LABELS[t.kind]} <small className="muted">versione {t.version}</small></h2>
      <p className="muted">Ogni salvataggio crea una nuova versione; le firme già raccolte restano legate al testo firmato. Fai verificare il testo dal tuo consulente.</p>
      <form action={saveTemplateAction} className="compact-form stacked"><input type="hidden" name="kind" value={t.kind}/>
        <label>Titolo<input name="title" defaultValue={t.title} required maxLength={160}/></label>
        <label>Dichiarazioni<textarea name="body" defaultValue={t.body} rows={10} required/></label>
        <label>Domande sullo stato di salute (una per riga, risposta Sì/No)<textarea name="questions" defaultValue={t.questions.join("\n")} rows={6}/></label>
        <label>Informativa privacy<textarea name="privacyNotice" defaultValue={t.privacyNotice} rows={5} required/></label>
        <button className="primary-button">Salva nuova versione</button></form></section>) : null}
  </main>;
}
