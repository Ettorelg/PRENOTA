import Link from "next/link";
import { LogoutButton } from "@/app/app/logout-button";
import { MODULE_LABELS, OPTIONAL_MODULES } from "@/lib/business-settings";
import { listPlans, type BillingPlan } from "@/lib/billing/service";
import { automaticTaxEnabled, billingConfigured, webhookConfigured } from "@/lib/billing/stripe";
import { requireSuperAdmin } from "@/lib/super-admin";
import { savePlan } from "./actions";

const price = (cents: number | null) => cents == null ? "" : (cents / 100).toFixed(2);

function PlanForm({ plan }: { plan?: BillingPlan }) {
  return <form action={savePlan} className="compact-form stacked" data-testid={plan ? `plan-form-${plan.code}` : "plan-form-new"}>
    <input type="hidden" name="id" value={plan?.id ?? ""}/>
    <label>Codice<input name="code" defaultValue={plan?.code} placeholder="base" required/></label>
    <label>Nome<input name="name" defaultValue={plan?.name} placeholder="Alpha Prenota Base" required/></label>
    <label>Descrizione<input name="description" defaultValue={plan?.description ?? ""}/></label>
    <label>Prezzo mensile € (IVA esclusa)<input name="monthlyPrice" defaultValue={price(plan?.monthlyPriceCents ?? null)} inputMode="decimal"/></label>
    <label>Prezzo annuale € (IVA esclusa)<input name="yearlyPrice" defaultValue={price(plan?.yearlyPriceCents ?? null)} inputMode="decimal"/></label>
    <label>Stripe Price ID mensile<input name="stripePriceMonthly" defaultValue={plan?.stripePriceMonthly ?? ""} placeholder="price_…"/></label>
    <label>Stripe Price ID annuale<input name="stripePriceYearly" defaultValue={plan?.stripePriceYearly ?? ""} placeholder="price_…"/></label>
    <label>Max postazioni (vuoto = illimitate)<input name="maxStations" defaultValue={plan?.maxStations ?? ""} inputMode="numeric"/></label>
    <label>Max staff (vuoto = illimitato)<input name="maxStaff" defaultValue={plan?.maxStaff ?? ""} inputMode="numeric"/></label>
    <label>Giorni di prova indicati<input name="trialDays" type="number" min={0} max={365} defaultValue={plan?.trialDays ?? 14}/></label>
    <label>Ordine<input name="sortOrder" type="number" min={0} defaultValue={plan?.sortOrder ?? 0}/></label>
    <fieldset><legend>Moduli inclusi</legend>{OPTIONAL_MODULES.map(module => <label key={module} className="check-row"><input type="checkbox" name={`module_${module}`} defaultChecked={plan ? plan.modules.includes(module) : false}/> {MODULE_LABELS[module]}</label>)}
      <label className="check-row"><input type="checkbox" name="whatsappReminders" defaultChecked={plan?.whatsappReminders ?? false}/> Promemoria WhatsApp</label></fieldset>
    <label className="check-row"><input type="checkbox" name="active" defaultChecked={plan?.active ?? false}/> Piano in vendita</label>
    <button className="primary-button">{plan ? "Salva piano" : "Crea piano"}</button>
  </form>;
}

export default async function AdminPlansPage({ searchParams }: { searchParams: Promise<{ saved?: string; error?: string }> }) {
  const administrator = await requireSuperAdmin();
  const query = await searchParams;
  const plans = await listPlans();
  return <main className="dashboard-shell">
    <header className="app-header"><div><p className="eyebrow">Super amministratore</p><strong>{administrator.email}</strong></div><LogoutButton/></header>
    <nav className="app-nav"><Link href="/admin/licenses">Tutte le licenze</Link><Link href="/admin/plans">Piani e abbonamenti</Link></nav>
    <section className="page-heading"><div><p className="eyebrow">Amministrazione globale</p><h1>Piani e abbonamenti</h1></div></section>
    {query.saved ? <p className="success-message">Piano salvato.</p> : null}
    {query.error ? <p className="error-message" role="alert">{query.error}</p> : null}
    <article className="panel" data-testid="stripe-config"><p>Stripe: <strong>{billingConfigured() ? "chiave configurata" : "pagamenti non configurati (STRIPE_SECRET_KEY)"}</strong> · Webhook: {webhookConfigured() ? "configurato" : "manca STRIPE_WEBHOOK_SECRET"} · IVA automatica (Stripe Tax): {automaticTaxEnabled() ? "attiva" : "disattivata"}</p>
      <p className="muted">I limiti si applicano ai saloni con questo piano. Senza piano (prova, omaggio, clienti storici) non ci sono limiti. Guida: docs/ABBONAMENTI.md.</p></article>
    <section className="management-grid">
      {plans.map(plan => <article className="panel" key={plan.id}><h2>{plan.name} {plan.active ? "" : "(non in vendita)"}</h2><PlanForm plan={plan}/></article>)}
      <article className="panel"><h2>Nuovo piano</h2><PlanForm/></article>
    </section>
  </main>;
}
