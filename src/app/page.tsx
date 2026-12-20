import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { AUDIENCES, FAQS, FEATURE_GROUPS, STEPS, STRENGTHS } from "@/content/landing";
import { listPlans, type BillingPlan } from "@/lib/billing/service";
import { billingConfigured, vatConfigured } from "@/lib/billing/stripe";
import { MODULE_LABELS } from "@/lib/business-settings";
import { canBuyOnline, formatEuro, isPlanOnSale, trialPath, type BillingInterval } from "@/lib/public-plans";

// Prezzi letti dal database a ogni richiesta: la landing segue sempre i piani in vendita.
export const dynamic = "force-dynamic";

// Contatto commerciale configurabile; in assenza si usa la PEC aziendale già pubblicata nel footer.
const CONTACT_EMAIL = process.env.PUBLIC_CONTACT_EMAIL || "alphasystemsrl@pec.it";
const description = "Prenotazioni online, agenda, cassa con registratore telematico Axon, pagamenti e fidelity per saloni, centri estetici e toelettature. Prova gratis 14 giorni, senza carta.";

export const metadata: Metadata = {
  metadataBase: new URL("https://prenota.alphasystemsrl.it"),
  title: "Alpha Prenota · Gestionale e prenotazioni online per saloni ed estetiste",
  description,
  alternates: { canonical: "/" },
  openGraph: { title: "Alpha Prenota · Prenotazioni, agenda e cassa in un unico software", description, url: "https://prenota.alphasystemsrl.it/", siteName: "Alpha Prenota", locale: "it_IT", type: "website", images: [{ url: "/landing/statistiche.webp", width: 1200, height: 750, alt: "Dashboard Alpha Prenota" }] },
};

async function plansOnSale(): Promise<BillingPlan[]> {
  try { return (await listPlans(true)).filter(isPlanOnSale); } catch { return []; }
}

function limit(value: number | null, one: string, many: string, unlimited: string) {
  return value == null ? unlimited : `${value} ${value === 1 ? one : many}`;
}

function PlanPrice({ plan, interval }: { plan: BillingPlan; interval: BillingInterval }) {
  const cents = interval === "year" ? plan.yearlyPriceCents : plan.monthlyPriceCents;
  if (cents == null) return <p className="landing-price landing-price-na">Disponibile solo con fatturazione {interval === "year" ? "mensile" : "annuale"}</p>;
  const monthlyEquivalent = interval === "year" ? Math.round(cents / 12) : null;
  return <p className="landing-price">{formatEuro(cents)}<span>/{interval === "year" ? "anno" : "mese"}</span>{monthlyEquivalent ? <small>pari a {formatEuro(monthlyEquivalent)}/mese</small> : null}</p>;
}

function PlanActions({ plan, interval, stripe }: { plan: BillingPlan; interval: BillingInterval; stripe: boolean }) {
  const price = interval === "year" ? plan.yearlyPriceCents : plan.monthlyPriceCents;
  if (price == null) return null;
  return <div className="landing-plan-actions">
    <Link className="landing-button landing-button-primary" href="/prova-gratuita">Prova gratis {plan.trialDays} giorni</Link>
    {stripe && canBuyOnline(plan, interval) ? <Link className="landing-button landing-button-secondary" href={trialPath({ plan: plan.code, interval })}>Abbonati subito</Link> : null}
  </div>;
}

export default async function HomePage() {
  const plans = await plansOnSale();
  const stripe = billingConfigured() && vatConfigured();
  const hasYearly = plans.some(plan => plan.yearlyPriceCents != null);
  const hasMonthly = plans.some(plan => plan.monthlyPriceCents != null);
  const toggle = hasYearly && hasMonthly;
  return (
    <main className={`landing-main${!toggle && hasYearly ? " landing-only-year" : ""}`}>
      <section className="landing-hero">
        <header className="landing-nav">
          <Link className="landing-brand" href="/" aria-label="Alpha Prenota · Pagina iniziale">
            <Image src="/brand/alpha-prenota-logo-v1.png" alt="Alpha Prenota" width={420} height={140} priority />
          </Link>
          <nav aria-label="Navigazione principale">
            <a href="#funzionalita">Funzioni</a>
            <a href="#prezzi">Prezzi</a>
            <a href="#faq">FAQ</a>
            <Link className="landing-nav-login" href="/login">Accedi</Link>
          </nav>
        </header>

        <div className="landing-hero-grid landing-hero-grid-wide">
          <div className="landing-copy">
            <p className="landing-kicker">Il gestionale per chi lavora su appuntamento</p>
            <h1>Prenoti, incassi, <span>batti lo scontrino.</span></h1>
            <p className="landing-lead">Prenotazioni online, agenda dello staff, postazione Android con registratore telematico, pagamenti e fidelity: Alpha Prenota mette tutta la tua attività in un unico software. Senza commissioni sui tuoi clienti.</p>
            <div className="landing-actions">
              <Link className="landing-button landing-button-primary" href="/prova-gratuita">Prova gratis 14 giorni</Link>
              <a className="landing-button landing-button-secondary" href="#prezzi">Vedi i prezzi</a>
            </div>
            <p className="landing-note">Nessuna carta richiesta · Disdici quando vuoi</p>
            <ul className="landing-audiences" aria-label="Per chi è">{AUDIENCES.map(item => <li key={item}>{item}</li>)}</ul>
          </div>
          <figure className="landing-shot landing-shot-hero">
            <Image src="/landing/statistiche.webp" alt="Dashboard del titolare con statistiche e incassi" width={1200} height={750} priority sizes="(max-width: 960px) 100vw, 560px" />
            <Image className="landing-shot-phone" src="/landing/prenotazione-mobile.webp" alt="Prenotazione online da smartphone con acconto" width={390} height={690} sizes="170px" />
          </figure>
        </div>
      </section>

      <section className="landing-section" id="funzionalita">
        <div className="landing-section-heading">
          <p className="landing-kicker">Funzioni</p>
          <h2>Tutto quello che serve, dal primo clic allo scontrino.</h2>
          <p>Ogni funzione elencata è già disponibile oggi. Le novità compaiono qui appena rilasciate.</p>
        </div>
        <div className="landing-groups">
          {FEATURE_GROUPS.map(group => <article className="landing-group" key={group.id} id={`funzione-${group.id}`}>
            <span>{group.kicker}</span>
            <h3>{group.title}</h3>
            <ul>{group.features.map(feature => <li key={feature.title}><strong>{feature.title}</strong><p>{feature.text}</p></li>)}</ul>
          </article>)}
        </div>
      </section>

      <section className="landing-section landing-showcase" aria-labelledby="cassa-title">
        <div className="landing-section-heading">
          <p className="landing-kicker">Cassa e fisco</p>
          <h2 id="cassa-title">Dall’appuntamento allo scontrino, senza ribattere nulla.</h2>
          <p>La postazione Android incassa e invia lo scontrino al registratore telematico Axon. Dalla dashboard online ritrovi scontrini, incassi e sospesi in tempo reale.</p>
        </div>
        <figure className="landing-shot"><Image src="/landing/scontrini.webp" alt="Elenco degli scontrini fiscali emessi dalle postazioni" width={1200} height={696} sizes="(max-width: 1100px) 100vw, 1088px" /></figure>
      </section>

      <section className="landing-section" id="perche" aria-labelledby="perche-title">
        <div className="landing-section-heading">
          <p className="landing-kicker">Perché Alpha Prenota</p>
          <h2 id="perche-title">Quello che fa la differenza.</h2>
        </div>
        <div className="landing-feature-grid landing-strengths">
          {STRENGTHS.map((item, index) => <article key={item.title}><span>{String(index + 1).padStart(2, "0")}</span><h3>{item.title}</h3><p>{item.text}</p></article>)}
        </div>
      </section>

      <section className="landing-section landing-how" id="come-funziona">
        <div className="landing-how-copy">
          <p className="landing-kicker">Come funziona</p>
          <h2>Operativi in un pomeriggio.</h2>
          <p>La configurazione guidata propone servizi, orari e funzioni adatti alla tua categoria. A te restano solo i ritocchi.</p>
        </div>
        <ol className="landing-steps">
          {STEPS.map(step => <li key={step.title}><h3>{step.title}</h3><p>{step.text}</p></li>)}
        </ol>
      </section>

      <section className="landing-section landing-pricing" id="prezzi" aria-labelledby="prezzi-title">
        <div className="landing-section-heading">
          <p className="landing-kicker">Prezzi</p>
          <h2 id="prezzi-title">Il piano giusto per la tua attività.</h2>
          <p>Prova gratuita di 14 giorni con tutte le funzioni, oppure abbonati subito. Nessuna commissione sulle prenotazioni. Prezzi IVA esclusa.</p>
        </div>
        {plans.length ? <>
          {toggle ? <>
            <input className="landing-interval-input" type="radio" name="intervallo" id="intervallo-mese" defaultChecked />
            <input className="landing-interval-input" type="radio" name="intervallo" id="intervallo-anno" />
            <div className="landing-interval" role="group" aria-label="Fatturazione"><label htmlFor="intervallo-mese">Mensile</label><label htmlFor="intervallo-anno">Annuale</label></div>
          </> : null}
          <div className="landing-plans">
            {plans.map(plan => <article className="landing-plan" key={plan.id} data-testid="landing-plan">
              <h3>{plan.name}</h3>
              {plan.description ? <p className="landing-plan-intro">{plan.description}</p> : null}
              {(["month", "year"] as const).map(interval => <div className={`landing-plan-interval landing-plan-${interval}`} key={interval}>
                <PlanPrice plan={plan} interval={interval} />
                <PlanActions plan={plan} interval={interval} stripe={stripe} />
              </div>)}
              <ul>
                <li>{limit(plan.maxStations, "postazione Android", "postazioni Android", "Postazioni Android illimitate")}</li>
                <li>{limit(plan.maxStaff, "operatore", "operatori", "Operatori illimitati")}</li>
                <li>Prenotazioni online e app clienti</li>
                {plan.modules.map(module => <li key={module}>{MODULE_LABELS[module]}</li>)}
                {plan.whatsappReminders ? <li>Promemoria WhatsApp</li> : null}
              </ul>
              <p className="landing-plan-vat">IVA esclusa</p>
            </article>)}
          </div>
        </> : <div className="landing-contact-box" data-testid="landing-pricing-fallback">
          <h3>Prezzi su misura per la tua attività</h3>
          <p>Stiamo aggiornando i piani. Inizia la prova gratuita oppure scrivici: ti proponiamo la soluzione adatta.</p>
          <div className="landing-actions">
            <Link className="landing-button landing-button-primary" href="/prova-gratuita">Prova gratis 14 giorni</Link>
            <a className="landing-button landing-button-secondary" href={`mailto:${CONTACT_EMAIL}?subject=Informazioni%20Alpha%20Prenota`}>Contattaci</a>
          </div>
        </div>}
      </section>

      <section className="landing-section" id="faq" aria-labelledby="faq-title">
        <div className="landing-section-heading">
          <p className="landing-kicker">Domande frequenti</p>
          <h2 id="faq-title">Prima di iniziare.</h2>
        </div>
        <div className="landing-faq">
          {FAQS.map(item => <details key={item.q}><summary>{item.q}</summary><p>{item.a}</p></details>)}
        </div>
      </section>

      <section className="landing-section landing-cta">
        <div>
          <p className="landing-kicker">Parliamo della tua attività</p>
          <h2>Prova Alpha Prenota sulla tua attività.</h2>
          <p>14 giorni gratis, senza carta. Se preferisci, ti aiutiamo noi a configurarlo.</p>
        </div>
        <div className="landing-actions">
          <Link className="landing-button landing-button-primary" href="/prova-gratuita">Inizia la prova gratuita</Link>
          <a className="landing-button landing-button-secondary" href={`mailto:${CONTACT_EMAIL}?subject=Richiesta%20demo%20Alpha%20Prenota`}>Richiedi una demo</a>
        </div>
        <p className="landing-cta-links">Sei un cliente? <Link href="/account/login">Prenota un appuntamento</Link> · Sei già registrato? <Link href="/login">Accedi al gestionale</Link></p>
      </section>
    </main>
  );
}
