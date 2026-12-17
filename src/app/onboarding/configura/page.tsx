import { sql } from "drizzle-orm";
import Link from "next/link";
import { redirect } from "next/navigation";
import { db } from "@/db/client";
import { requireBusinessContext } from "@/lib/business-context";
import { CATEGORY_PROFILES, normalizeCategory } from "@/lib/categories/catalogue";
import { applyProfileAction } from "@/app/app/settings/profilo/actions";
import { CategoryChooser, ProfileFields } from "@/app/app/settings/profilo/profile-picker";
import { saveHoursAction, saveStaffAction } from "./actions";

const STEPS = [["categoria", "Categoria"], ["profilo", "Servizi e scheda"], ["orari", "Orari"], ["staff", "Staff"], ["link", "Link di prenotazione"], ["postazione", "Postazione"]] as const;
type Step = typeof STEPS[number][0];
const DAYS: [number, string][] = [[1, "Lun"], [2, "Mar"], [3, "Mer"], [4, "Gio"], [5, "Ven"], [6, "Sab"], [0, "Dom"]];

/** Configurazione guidata della nuova attività: categoria → profilo → orari → staff → link → postazione. */
export default async function SetupWizard({ searchParams }: { searchParams: Promise<{ passo?: string; categoria?: string; errore?: string }> }) {
  const c = await requireBusinessContext();
  if (c.role !== "OWNER") redirect("/app");
  const q = await searchParams;
  const step: Step = (STEPS.find(([k]) => k === q.passo)?.[0]) ?? "categoria";
  const chosen = normalizeCategory(q.categoria) ?? c.category;
  const v = c.vocabulary;
  const appUrl = (process.env.APP_URL ?? "https://prenota.alphasystemsrl.it").replace(/\/$/, "");
  const staff = step === "staff" ? ((await db.execute(sql`select name from staff_members where business_id=${c.businessId} and active order by created_at`)).rows as { name: string }[]) : [];
  return <main className="dashboard-shell onboarding-wizard">
    <section className="page-heading"><div><p className="eyebrow">{c.businessName}</p><h1>Configura la tua attività</h1></div><Link className="ghost-button link-button" href="/app">Salta, lo farò dopo</Link></section>
    <ol className="wizard-steps">{STEPS.map(([k, label], i) => <li key={k} className={k === step ? "current" : ""}>{i + 1}. {label}</li>)}</ol>
    {q.errore ? <p className="error-message" role="alert">{q.errore}</p> : null}
    {step === "categoria" ? <section className="panel"><h2>Che tipo di attività hai?</h2><p className="muted">Ti proponiamo servizi, scheda tecnica e funzioni adatti. Potrai cambiare tutto in seguito.</p>
      <CategoryChooser current={chosen} hrefFor={cat => `/onboarding/configura?passo=profilo&categoria=${cat}`}/></section> : null}
    {step === "profilo" && chosen ? <section className="panel"><h2>{CATEGORY_PROFILES[chosen].emoji} {CATEGORY_PROFILES[chosen].label}: cosa importiamo?</h2>
      <form action={applyProfileAction} className="compact-form stacked"><input type="hidden" name="next" value="/onboarding/configura?passo=orari"/>
        <ProfileFields category={chosen} availableModules={c.limits.modules}/>
        <div className="button-row"><Link className="ghost-button link-button" href="/onboarding/configura?passo=categoria">Indietro</Link><button className="primary-button">Importa e continua</button></div></form></section> : null}
    {step === "profilo" && !chosen ? <p className="empty-state">Scegli prima la categoria. <Link href="/onboarding/configura">Torna indietro</Link></p> : null}
    {step === "orari" ? <section className="panel"><h2>Orari di apertura</h2><p className="muted">Valgono per tutto lo staff; potrai impostare turni diversi per ciascuno in {v.staff}.</p>
      <form action={saveHoursAction} className="compact-form stacked">
        <fieldset className="compact-form form-row"><legend>Giorni</legend>{DAYS.map(([d, l]) => <label key={d} className="checkbox-row"><input type="checkbox" name={`day_${d}`} defaultChecked={d >= 2 && d <= 6}/>{l}</label>)}</fieldset>
        <div className="form-row"><label>Apertura<input type="time" name="start" defaultValue="09:00" required/></label><label>Chiusura<input type="time" name="end" defaultValue="19:00" required/></label></div>
        <button className="primary-button">Salva e continua</button></form></section> : null}
    {step === "staff" ? <section className="panel"><h2>{v.staff}</h2><p className="muted">Già presenti: {staff.map(s => s.name).join(", ") || "nessuno"}. Aggiungi altri {v.staff.toLowerCase()} (uno per riga): riceveranno gli stessi orari e tutti i {v.services.toLowerCase()}.</p>
      <form action={saveStaffAction} className="compact-form stacked"><textarea name="names" rows={4} placeholder={"Giulia\nMarco"}/>
        <button className="primary-button">Continua</button></form></section> : null}
    {step === "link" ? <section className="panel"><h2>Il tuo link di prenotazione</h2><p className="muted">Condividilo su Instagram, WhatsApp e Google: i {v.customers.toLowerCase()} prenotano da soli.</p>
      <p><a href={`/s/${c.businessSlug}`} target="_blank" rel="noreferrer"><strong>{appUrl}/s/{c.businessSlug}</strong></a></p>
      <div className="button-row"><Link className="ghost-button link-button" href="/app/prenotazione-online">Personalizza la pagina</Link><Link className="primary-button link-button" href="/onboarding/configura?passo=postazione">Continua</Link></div></section> : null}
    {step === "postazione" ? <section className="panel"><h2>Attiva la postazione</h2><p className="muted">Installa l’app Alpha Prenota Postazione sul tablet della cassa e inserisci il codice di attivazione: agenda, cassa, scheda tecnica{c.category === "TATTOO" ? " e firma dei consensi" : ""} funzionano anche senza connessione.</p>
      <div className="button-row"><Link className="primary-button link-button" href="/app/dispositivi">Genera il codice di attivazione</Link><Link className="ghost-button link-button" href="/app">Vai alla dashboard</Link></div></section> : null}
  </main>;
}
