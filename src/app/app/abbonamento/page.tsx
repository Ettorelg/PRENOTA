import { redirect } from "next/navigation";
import { requireBusinessContext } from "@/lib/business-context";
import { MODULE_LABELS } from "@/lib/business-settings";
import { billingDetailsComplete, hasLiveStripeSubscription, trialCarriesOver } from "@/lib/billing/checkout";
import { getSubscription, listPlans } from "@/lib/billing/service";
import { SUSPENSION_MESSAGES } from "@/lib/billing/state";
import { billingConfigured, vatConfigured } from "@/lib/billing/stripe";
import { canBuyOnline, isPlanOnSale, parseSignupIntent } from "@/lib/public-plans";
import { AppNav } from "../app-nav";
import { openBillingPortal, startCheckout } from "./actions";
import { BillingForm } from "./billing-form";

const euro = (cents: number | null) => cents == null ? null : new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" }).format(cents / 100);
const day = (value: Date | null) => value ? value.toLocaleDateString("it-IT", { timeZone: "Europe/Rome" }) : "—";
const STATUS_LABELS: Record<string, string> = { trialing: "Prova gratuita", active: "Attivo", past_due: "Pagamento in ritardo", canceled: "Annullato", unpaid: "Non pagato", incomplete: "Da completare", incomplete_expired: "Scaduto", paused: "In pausa", comped: "Licenza omaggio", legacy: "Licenza attiva (cliente storico)" };

export default async function SubscriptionPage({ searchParams }: { searchParams: Promise<{ saved?: string; error?: string; checkout?: string; piano?: string; intervallo?: string }> }) {
  const context = await requireBusinessContext({ allowSuspended: true });
  if (context.role !== "OWNER") redirect("/app/agenda");
  const query = await searchParams;
  const [sub, plans] = await Promise.all([getSubscription(context.businessId), listPlans(true)]);
  const portalReady = billingConfigured();
  const configured = portalReady && vatConfigured();
  const current = plans.find(plan => plan.id === sub?.planId);
  const licence = context.licence;
  const live = hasLiveStripeSubscription(sub);
  const detailsOk = billingDetailsComplete(sub);
  const free = sub?.status === "comped" || sub?.status === "legacy";
  // Piano scelto dalla landing ("Abbonati"): validato contro i piani in vendita.
  const intent = parseSignupIntent(query);
  const chosen = intent ? plans.find(plan => plan.code === intent.plan && isPlanOnSale(plan)) : undefined;
  const chosenBuyable = Boolean(chosen && intent && configured && !live && !free && canBuyOnline(chosen, intent.interval));
  const trialNote = sub?.status === "trialing" && sub.trialEndsAt && trialCarriesOver(sub)
    ? <p className="muted" data-testid="first-charge">La prova gratuita continua: primo addebito il {day(sub.trialEndsAt)}. Nessun addebito oggi.</p> : null;
  return <main className="dashboard-shell">{licence.active ? <AppNav businessName={context.businessName} role={context.role}/> : null}
    <section className="page-heading"><div><p className="eyebrow">Account</p><h1>Abbonamento</h1></div><p className="muted">Piano, pagamenti e dati di fatturazione di {context.businessName}.</p></section>
    {query.saved ? <p className="success-message">Dati di fatturazione salvati.</p> : null}
    {query.checkout === "success" ? <p className="success-message">Pagamento completato: l’abbonamento si attiva appena Stripe conferma (pochi secondi).</p> : null}
    {query.checkout === "cancel" ? <p className="muted">Pagamento annullato: nessun addebito.</p> : null}
    {query.error ? <p className="error-message" role="alert">{query.error}</p> : null}
    {chosen && intent ? <section className="panel chosen-plan-banner" data-testid="chosen-plan">
      <h2>Hai scelto {chosen.name} · {intent.interval === "year" ? "annuale" : "mensile"}</h2>
      {chosenBuyable ? (detailsOk
        ? <><form action={startCheckout}><input type="hidden" name="planId" value={chosen.id}/><input type="hidden" name="interval" value={intent.interval}/><button className="primary-button">Procedi al pagamento sicuro</button></form>{trialNote}</>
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
        {portalReady && sub?.stripeCustomerId ? <form action={openBillingPortal}><button className="ghost-button">Gestisci abbonamento, carta e fatture</button></form> : null}
      </article>

      <article className="panel">
        <h2>Dati di fatturazione</h2>
        <BillingForm key={query.saved ?? "form"} intent={intent ? { plan: intent.plan, interval: intent.interval } : null} initial={{ billingName: sub?.billingName ?? context.businessName, vatNumber: sub?.vatNumber ?? "", taxCode: sub?.taxCode ?? "", sdiCode: sub?.sdiCode ?? "", pec: sub?.pec ?? "", billingAddress: sub?.billingAddress ?? "", billingCity: sub?.billingCity ?? "", billingPostalCode: sub?.billingPostalCode ?? "", billingCountry: sub?.billingCountry ?? "IT" }}/>
      </article>
    </section>

    {!free ? <section className="list-section">
      <h2>Piani</h2>
      {!configured ? <p className="error-message" data-testid="billing-not-configured">Pagamenti non configurati: l’acquisto online del piano non è ancora disponibile. Contatta l’assistenza Alpha Prenota.</p> : null}
      {configured && !detailsOk && !live ? <p className="error-message" data-testid="billing-details-missing">Completa prima i dati di fatturazione: poi i pulsanti “Abbonati” si attivano.</p> : null}
      {configured && !live && detailsOk ? trialNote : null}
      {live ? <p className="muted">Per cambiare piano o disdire usa “Gestisci abbonamento”.</p> : null}
      <div className="data-list">{plans.map(plan => <article className="data-row" key={plan.id} data-testid="plan-card">
        <div><h3>{plan.name}{plan.id === current?.id ? " · piano attuale" : ""}</h3>
          {plan.description ? <p>{plan.description}</p> : null}
          <p>{[euro(plan.monthlyPriceCents) && `${euro(plan.monthlyPriceCents)}/mese`, euro(plan.yearlyPriceCents) && `${euro(plan.yearlyPriceCents)}/anno`].filter(Boolean).join(" · ") || "Prezzo su richiesta"} <span className="muted">+ IVA</span></p>
          <p className="muted">{plan.maxStations ?? "Postazioni illimitate"}{plan.maxStations != null ? (plan.maxStations === 1 ? " postazione" : " postazioni") : ""} · {plan.maxStaff ?? "Staff illimitato"}{plan.maxStaff != null ? " staff" : ""} · {plan.modules.map(module => MODULE_LABELS[module]).join(", ") || "Funzioni base"}{plan.whatsappReminders ? " · Promemoria WhatsApp" : ""}</p>
        </div>
        {configured && !live ? <div className="button-row">
          {plan.stripePriceMonthly ? <form action={startCheckout}><input type="hidden" name="planId" value={plan.id}/><input type="hidden" name="interval" value="month"/><button className="primary-button" disabled={!detailsOk} title={detailsOk ? undefined : "Completa prima i dati di fatturazione"}>Abbonati · {euro(plan.monthlyPriceCents)}/mese</button></form> : null}
          {plan.stripePriceYearly ? <form action={startCheckout}><input type="hidden" name="planId" value={plan.id}/><input type="hidden" name="interval" value="year"/><button className="ghost-button" disabled={!detailsOk} title={detailsOk ? undefined : "Completa prima i dati di fatturazione"}>Abbonati · {euro(plan.yearlyPriceCents)}/anno</button></form> : null}
        </div> : null}
      </article>)}</div>
      {!plans.length ? <p className="muted">Nessun piano disponibile al momento.</p> : null}
    </section> : null}
  </main>;
}
