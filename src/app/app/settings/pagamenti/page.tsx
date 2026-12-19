import Link from "next/link";
import { redirect } from "next/navigation";
import { sql } from "drizzle-orm";
import { db } from "@/db/client";
import { requireBusinessContext } from "@/lib/business-context";
import { refreshAccountStatus, stripeDashboardUrl } from "@/lib/online-payments/connect";
import { euro, PAYMENT_MODE_LABELS, PAYMENT_MODES, percentage, pricing } from "@/lib/online-payments/fees";
import { accountReady, connectConfigured, loadOnlinePaymentSettings, platformLivemode } from "@/lib/online-payments/settings";
import { AppNav } from "../../app-nav";
import { connectStripeAccount, refreshStripeAccount, saveOnlinePaymentSettings } from "./actions";

export const dynamic = "force-dynamic";

const STATUS_LABELS: Record<string, string> = { active: "attivo", pending: "in verifica", restricted: "limitato", unsupported: "non supportato", inactive: "non attivo" };

/** Rilegge lo stato da Stripe al ritorno dall'onboarding o se l'ultimo controllo ha più di 10 minuti. */
async function freshSettings(businessId: string, platform: boolean, force: boolean) {
  const settings = await loadOnlinePaymentSettings(businessId);
  const stale = !settings.statusCheckedAt || new Date().getTime() - settings.statusCheckedAt.getTime() > 10 * 60_000;
  if (!platform || !settings.stripeAccountId || !(force || stale)) return { settings, refreshError: false };
  try {
    return { settings: await refreshAccountStatus(businessId), refreshError: false };
  } catch {
    return { settings, refreshError: true };
  }
}

export default async function OnlinePaymentsPage({ searchParams }: { searchParams: Promise<{ stripe?: string; salvato?: string; aggiornato?: string; errore?: string }> }) {
  const context = await requireBusinessContext();
  if (context.role !== "OWNER") redirect("/app/agenda");
  const query = await searchParams;
  const platform = connectConfigured();
  const { settings, refreshError } = await freshSettings(context.businessId, platform, query.stripe === "return");
  const ready = accountReady(settings);
  const fee = pricing(settings.commissionBps);
  const services = (await db.execute(sql`select id, name, price, online_payment_mode from services where business_id=${context.businessId} and active order by name`)).rows as { id: string; name: string; price: string; online_payment_mode: string | null }[];
  const example = 5000;
  return <main className="dashboard-shell"><AppNav businessName={context.businessName} role={context.role}/>
    <section className="page-heading"><div><p className="eyebrow">Impostazioni</p><h1>Pagamenti online</h1></div><p className="muted">I clienti pagano un acconto o l’intero servizio con carta al momento della prenotazione. Gli incassi arrivano direttamente sul tuo conto Stripe.</p></section>
    {query.salvato ? <p className="success-message">Impostazioni dei pagamenti salvate.</p> : null}
    {query.aggiornato ? <p className="success-message">Stato dell’account Stripe aggiornato.</p> : null}
    {query.errore ? <p className="error-message" role="alert">{query.errore}</p> : null}
    {refreshError ? <p className="error-message">Impossibile leggere lo stato da Stripe in questo momento.</p> : null}
    {!platform ? <section className="panel"><h2>Non ancora disponibile</h2><p className="empty-state">I pagamenti online devono essere abilitati dall’amministratore di Alpha Prenota. Fino ad allora le prenotazioni restano senza pagamento anticipato.</p></section> : <>
      <section className="panel" data-testid="stripe-connect-panel">
        <h2>1. Collega Stripe</h2>
        {settings.stripeAccountId ? <p>Account <code>{settings.stripeAccountId}</code>{platformLivemode() ? "" : " · modalità di prova"} · pagamenti con carta <strong>{STATUS_LABELS[settings.cardPaymentsStatus ?? "inactive"] ?? settings.cardPaymentsStatus}</strong> · bonifici <strong>{STATUS_LABELS[settings.payoutsStatus ?? "inactive"] ?? settings.payoutsStatus}</strong></p> : <p className="muted">Crea o collega il tuo account Stripe: la verifica dei dati avviene su Stripe, Alpha Prenota non riceve i tuoi documenti.</p>}
        {ready ? <p className="success-message">Account pronto a incassare.</p> : settings.stripeAccountId ? <p className="muted">Completa i dati richiesti da Stripe per attivare gli incassi.</p> : null}
        <p className="muted">Commissione Alpha Prenota: <strong>{fee.commissionPercent}%</strong> del pagato online{fee.valid ? <> (di cui {fee.stripeReferencePercent}% + {euro(fee.stripeReferenceFixedCents)} di riferimento per i costi Stripe, addebitati da Stripe al salone; trattenuta Alpha {fee.alphaPercent}%, es. {euro(Math.floor((example * (fee.alphaBps ?? 0) + 5000) / 10000))} su {euro(example)})</> : null}. Il prezzo per il cliente non cambia.</p>
        <div className="button-row">
          {!ready ? <form action={connectStripeAccount}><button className="primary-button">{settings.stripeAccountId ? "Completa il collegamento su Stripe" : "Prosegui e collega Stripe"}</button></form> : null}
          {settings.stripeAccountId ? <form action={refreshStripeAccount}><button className="ghost-button">Aggiorna stato</button></form> : null}
          {settings.stripeAccountId ? <a className="ghost-button link-button" href={stripeDashboardUrl()} target="_blank" rel="noreferrer">Dashboard Stripe ↗</a> : null}
        </div>
        {query.stripe === "refresh" ? <p className="muted">Il link di collegamento è scaduto: premi di nuovo il pulsante per continuare.</p> : null}
      </section>
      <section className="panel">
        <h2>2. Cosa chiedere ai clienti</h2>
        <form action={saveOnlinePaymentSettings} className="compact-form stacked" data-testid="online-payment-settings">
          <label>Modalità<select name="mode" defaultValue={settings.mode}>{PAYMENT_MODES.map(mode => <option key={mode} value={mode}>{PAYMENT_MODE_LABELS[mode]}</option>)}</select></label>
          <fieldset className="compact-form stacked"><legend>Acconto</legend>
            <label className="checkbox-row"><input type="radio" name="depositType" value="PERCENT" defaultChecked={settings.depositType === "PERCENT"}/> Percentuale del prezzo<input name="depositPercent" inputMode="decimal" defaultValue={settings.depositType === "PERCENT" ? percentage(settings.depositValue) : "30"} aria-label="Percentuale acconto" style={{ maxWidth: 90 }}/>%</label>
            <label className="checkbox-row"><input type="radio" name="depositType" value="FIXED" defaultChecked={settings.depositType === "FIXED"}/> Importo fisso €<input name="depositAmount" inputMode="decimal" defaultValue={settings.depositType === "FIXED" ? (settings.depositValue / 100).toFixed(2).replace(".", ",") : "10,00"} aria-label="Importo acconto" style={{ maxWidth: 110 }}/></label>
          </fieldset>
          <label>Rimborso completo se il cliente annulla almeno<span style={{ display: "flex", alignItems: "center", gap: 8 }}><input name="refundHours" type="number" min={0} max={720} defaultValue={settings.refundHours} style={{ maxWidth: 90 }}/> ore prima dell’appuntamento</span></label>
          <p className="muted" data-testid="refund-fee-note">Sui rimborsi Stripe non restituisce la propria commissione (circa 1,5% + 0,25 €): resta a carico del salone. La commissione Alpha viene invece restituita.</p>
          <p className="muted">Annullamenti successivi o mancate presentazioni: l’importo pagato viene trattenuto. Puoi sempre rimborsare manualmente dall’appuntamento.</p>
          {services.length ? <details className="service-category"><summary>Regole per singolo servizio<span>{services.filter(s => s.online_payment_mode).length} eccezioni</span></summary><div className="compact-form stacked">
            <p className="muted">Ad esempio: nessun pagamento per il salone, acconto obbligatorio solo per alcuni servizi.</p>
            {services.map(service => <label key={service.id}>{service.name} · € {Number(service.price).toFixed(2)}<select name={`service_${service.id}`} defaultValue={service.online_payment_mode ?? ""}><option value="">Come il salone</option>{PAYMENT_MODES.map(mode => <option key={mode} value={mode}>{PAYMENT_MODE_LABELS[mode]}</option>)}</select></label>)}
          </div></details> : null}
          <button className="primary-button">Salva pagamenti</button>
        </form>
      </section>
      <section className="panel"><h2>In cassa</h2><p className="muted">Il pagato online compare in agenda e in postazione come «Pagato online · Da saldare». Il pagamento online è un acconto: la postazione emette lo scontrino dell’importo pagato (pagamento elettronico) alla prima occasione dopo il pagamento; in salone lo scontrino copre solo il resto. Se il cliente viene rimborsato dopo lo scontrino, la postazione segnala l’annullo da fare sul registratore.</p></section>
    </>}
    <p><Link href="/app/settings">← Impostazioni</Link></p>
  </main>;
}
