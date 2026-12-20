import { redirect } from "next/navigation";
import { requireBusinessContext } from "@/lib/business-context";
import { MODULE_LABELS } from "@/lib/business-settings";
import { billingDetailsComplete, hasLiveStripeSubscription } from "@/lib/billing/checkout";
import { getSubscription, listPlans } from "@/lib/billing/service";
import { SUSPENSION_MESSAGES } from "@/lib/billing/state";
import { billingConfigured, vatConfigured } from "@/lib/billing/stripe";
import { canBuyOnline, isPlanOnSale, parseSignupIntent } from "@/lib/public-plans";
import { AppNav } from "../app-nav";
import { openBillingPortal, saveBillingDetails, startCheckout } from "./actions";

const euro = (cents: number | null) => cents == null ? null : new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" }).format(cents / 100);
const day = (value: Date | null) => value ? value.toLocaleDateString("it-IT", { timeZone: "Europe/Rome" }) : "—";
const STATUS_LABELS: Record<string, string> = { trialing: "Prova gratuita", active: "Attivo", past_due: "Pagamento in ritardo", canceled: "Annullato", unpaid: "Non pagato", incomplete: "Da completare", incomplete_expired: "Scaduto", paused: "In pausa", comped: "Licenza omaggio", legacy: "Licenza attiva (cliente storico)" };

export default async function SubscriptionPage({ searchParams }: { searchParams: Promise<{ saved?: string; error?: string; checkout?: string; piano?: string; intervallo?: string }> }) {
  const context = await requireBusinessContext({ allowSuspended: true });
  if (context.role !== "OWNER") redirect("/app/agenda");
  const query = await searchParams;
  const [sub, plans] = await Promise.all([getSubscription(context.businessId), listPlans(true)]);
  const configured = billingConfigured() && vatConfigured();
  const current = plans.find(plan => plan.id === sub?.planId);
  const licence = context.licence;
  const live = hasLiveStripeSubscription(sub);
  const detailsOk = billingDetailsComplete(sub);
  const free = sub?.status === "comped" || sub?.status === "legacy";
  // Piano scelto dalla landing ("Abbonati"): validato contro i piani in vendita.
  const intent = parseSignupIntent(query);
  const chosen = intent ? plans.find(plan => plan.code === intent.plan && isPlanOnSale(plan)) : undefined;
  const chosenBuyable = Boolean(chosen && intent && configured && !live && !free && canBuyOnline(chosen, intent.interval));
  return <main className="dashboard-shell">{licence.active ? <AppNav businessName={context.businessName} role={context.role}/> : null}
    <section className="page-heading"><div><p className="eyebrow">Account</p><h1>Abbonamento</h1></div><p className="muted">Piano, pagamenti e dati di fatturazione di {context.businessName}.</p></section>
    {query.saved ? <p className="success-message">Dati di fatturazione salvati.</p> : null}
    {query.checkout === "success" ? <p className="success-message">Pagamento completato: l’abbonamento si attiva appena Stripe conferma (pochi secondi).</p> : null}
    {query.checkout === "cancel" ? <p className="muted">Pagamento annullato: nessun addebito.</p> : null}
    {query.error ? <p className="error-message" role="alert">{query.error}</p> : null}
    {chosen && intent ? <section className="panel chosen-plan-banner" data-testid="chosen-plan">
      <h2>Hai scelto {chosen.name} · {intent.interval === "year" ? "annuale" : "mensile"}</h2>
      {chosenBuyable ? (detailsOk
        ? <form action={startCheckout}><input type="hidden" name="planId" value={chosen.id}/><input type="hidden" name="interval" value={intent.interval}/><button className="primary-button">Procedi al pagamento sicuro</button></form>
        : <p className="muted">Compila i dati di fatturazione qui sotto: poi potrai procedere al pagamento.</p>)
        : <p className="muted">{free ? "La tua licenza è già attiva: non serve un abbonamento." : live ? "Hai già un abbonamento attivo: puoi gestirlo qui sotto." : "L’acquisto online di questo piano non è disponibile ora: la prova gratuita è attiva, ti contatteremo per l’attivazione."}</p>}
    </section> : null}
    {!licence.active ? <p className="error-message" role="alert"><strong>Licenza sospesa.</strong> {SUSPENSION_MESSAGES[licence.reason]}</p> : null}

    <section className="management-grid">
      <article className="panel" data-testid="subscription-status">
        <h2>Stato</h2>
        <p><span className="status-pill">{STATUS_LABELS[sub?.status ?? "legacy"]}</span></p>
        {current ? <p>Piano: <strong>{current.name}</strong>{sub?.billingInterval ? ` · fatturazione ${sub.billingInterval === "year" ? "annuale" : "mensile"}` : ""}</p> : null}
        {licence.active && licence.kind === "trial" ? <p>Prova gratuita: <strong>{licence.daysLeft} giorn{licence.daysLeft === 1 ? "o" : "i"}</strong> rimanenti (fino al {day(sub?.trialEndsAt ?? null)}). Nessuna carta richiesta.</p> : null}
        {sub?.currentPeriodEnd && live ? <p>{sub.cancelAtPeriodEnd ? "Termina il" : "Prossimo rinnovo"}: {day(sub.currentPeriodEnd)}</p> : null}
        {free ? <p className="muted">La tua licenza è gestita direttamente da Alpha Prenota: non serve un abbonamento.</p> : null}
        <p className="muted">Limiti attuali: {context.limits.maxStations ?? "∞"} postazion{context.limits.maxStations === 1 ? "e" : "i"} · {context.limits.maxStaff ?? "∞"} staff · promemoria WhatsApp {context.limits.whatsappReminders ? "inclusi" : "non inclusi"}.</p>
        {configured && sub?.stripeCustomerId ? <form action={openBillingPortal}><button className="ghost-button">Gestisci abbonamento, carta e fatture</button></form> : null}
      </article>

      <article className="panel">
        <h2>Dati di fatturazione</h2>
        <form action={saveBillingDetails} className="compact-form stacked" data-testid="billing-form">
          <label>Ragione sociale o nome<input name="billingName" defaultValue={sub?.billingName ?? context.businessName} required/></label>
          <label>Partita IVA<input name="vatNumber" defaultValue={sub?.vatNumber ?? ""} inputMode="numeric" placeholder="11 cifre"/></label>
          <label>Codice fiscale<input name="taxCode" defaultValue={sub?.taxCode ?? ""}/></label>
          <label>Codice destinatario SDI<input name="sdiCode" defaultValue={sub?.sdiCode ?? ""} maxLength={7}/></label>
          <label>PEC<input name="pec" type="email" defaultValue={sub?.pec ?? ""}/></label>
          <label>Indirizzo<input name="billingAddress" defaultValue={sub?.billingAddress ?? ""} required/></label>
          <label>Comune<input name="billingCity" defaultValue={sub?.billingCity ?? ""} required/></label>
          <label>CAP<input name="billingPostalCode" defaultValue={sub?.billingPostalCode ?? ""} inputMode="numeric" required/></label>
          {intent ? <><input type="hidden" name="piano" value={intent.plan}/><input type="hidden" name="intervallo" value={intent.interval}/></> : null}
          <input type="hidden" name="billingCountry" value={sub?.billingCountry ?? "IT"}/>
          <button className="primary-button">Salva dati di fatturazione</button>
          <p className="muted">La fattura elettronica (SDI) viene emessa da Alpha Prenota con questi dati; Stripe invia la ricevuta del pagamento.</p>
        </form>
      </article>
    </section>

    {!free ? <section className="list-section">
      <h2>Piani</h2>
      {!configured ? <p className="error-message" data-testid="billing-not-configured">Pagamenti non configurati: l’acquisto online del piano non è ancora disponibile. Contatta l’assistenza Alpha Prenota.</p> : null}
      {configured && !detailsOk ? <p className="muted">Compila i dati di fatturazione per scegliere un piano.</p> : null}
      {live ? <p className="muted">Per cambiare piano o disdire usa “Gestisci abbonamento”.</p> : null}
      <div className="data-list">{plans.map(plan => <article className="data-row" key={plan.id} data-testid="plan-card">
        <div><h3>{plan.name}{plan.id === current?.id ? " · piano attuale" : ""}</h3>
          {plan.description ? <p>{plan.description}</p> : null}
          <p>{[euro(plan.monthlyPriceCents) && `${euro(plan.monthlyPriceCents)}/mese`, euro(plan.yearlyPriceCents) && `${euro(plan.yearlyPriceCents)}/anno`].filter(Boolean).join(" · ") || "Prezzo su richiesta"} <span className="muted">+ IVA</span></p>
          <p className="muted">{plan.maxStations ?? "Postazioni illimitate"}{plan.maxStations != null ? (plan.maxStations === 1 ? " postazione" : " postazioni") : ""} · {plan.maxStaff ?? "Staff illimitato"}{plan.maxStaff != null ? " staff" : ""} · {plan.modules.map(module => MODULE_LABELS[module]).join(", ") || "Funzioni base"}{plan.whatsappReminders ? " · Promemoria WhatsApp" : ""}</p>
        </div>
        {configured && !live ? <div className="button-row">
          {plan.stripePriceMonthly ? <form action={startCheckout}><input type="hidden" name="planId" value={plan.id}/><input type="hidden" name="interval" value="month"/><button className="primary-button" disabled={!detailsOk}>Mensile</button></form> : null}
          {plan.stripePriceYearly ? <form action={startCheckout}><input type="hidden" name="planId" value={plan.id}/><input type="hidden" name="interval" value="year"/><button className="ghost-button" disabled={!detailsOk}>Annuale</button></form> : null}
        </div> : null}
      </article>)}</div>
      {!plans.length ? <p className="muted">Nessun piano disponibile al momento.</p> : null}
    </section> : null}
  </main>;
}
