import { sql } from "drizzle-orm";
import type Stripe from "stripe";
import { db } from "@/db/client";
import { appBaseUrl, getStripe } from "@/lib/billing/stripe";
import { DomainError } from "@/modules/shared/application/actor";
import { connectConfigured, ensureSettingsRow, loadOnlinePaymentSettings, platformLivemode } from "./settings";

/**
 * Collegamento dell'account Stripe del salone, come AlphaMenu (menu_connect.py): Accounts v2 con configurazione
 * merchant e card_payments richiesto, dashboard Stripe completa, costi di elaborazione e saldi negativi a carico
 * di Stripe/salone (fees_collector=stripe, losses_collector=stripe). Onboarding ospitato da Stripe (Account Links v2).
 */
const INCLUDE = ["configuration.merchant", "defaults", "identity"] as const;

type V2Account = Stripe.V2.Core.Account;

export function capabilityStatus(account: V2Account) {
  const caps = account.configuration?.merchant?.capabilities as Record<string, unknown> | undefined;
  const card = (caps?.card_payments as { status?: string } | undefined)?.status ?? "inactive";
  const balance = caps?.stripe_balance as { payouts?: { status?: string } } | undefined;
  return { card, payouts: balance?.payouts?.status ?? "inactive" };
}

function stripeOrThrow() {
  const stripe = getStripe();
  if (!stripe || !connectConfigured()) throw new DomainError("Pagamenti online non ancora abilitati dall’amministratore di Alpha Prenota.");
  return stripe;
}

function assertCompatible(account: V2Account, accountId: string) {
  const responsibilities = account.defaults?.responsibilities;
  if (account.id !== accountId || account.livemode !== platformLivemode() || account.dashboard !== "full"
    || !responsibilities || !["stripe", "application"].includes(String(responsibilities.fees_collector)) || responsibilities.losses_collector !== "stripe")
    throw new DomainError("Configurazione Stripe del salone non compatibile con gli incassi diretti.");
}


/** Passaggio test → live (o viceversa): l'account salvato appartiene all'altro ambiente, quindi va ricollegato. */
async function dropAccountFromOtherMode(businessId: string) {
  const settings = await loadOnlinePaymentSettings(businessId);
  if (settings.stripeAccountId && settings.livemode !== null && settings.livemode !== platformLivemode()) {
    await db.execute(sql`update business_online_payments set stripe_account_id=null, livemode=null, card_payments_status=null, payouts_status=null, status_checked_at=null, updated_at=now() where business_id=${businessId}`);
    return loadOnlinePaymentSettings(businessId);
  }
  return settings;
}

/** Rilegge l'account da Stripe e aggiorna lo stato salvato. */
export async function refreshAccountStatus(businessId: string) {
  const stripe = stripeOrThrow();
  const settings = await dropAccountFromOtherMode(businessId);
  if (!settings.stripeAccountId) return settings;
  const account = await stripe.v2.core.accounts.retrieve(settings.stripeAccountId, { include: [...INCLUDE] });
  assertCompatible(account, settings.stripeAccountId);
  const status = capabilityStatus(account);
  await db.execute(sql`update business_online_payments set card_payments_status=${status.card}, payouts_status=${status.payouts}, livemode=${account.livemode}, status_checked_at=now(), updated_at=now() where business_id=${businessId}`);
  return loadOnlinePaymentSettings(businessId);
}

/** Crea (una sola volta, chiave di idempotenza per salone e ambiente) l'account e restituisce il link di onboarding. */
export async function onboardingLink(businessId: string, businessName: string) {
  const stripe = stripeOrThrow();
  await ensureSettingsRow(businessId);
  let { stripeAccountId } = await dropAccountFromOtherMode(businessId);
  const live = platformLivemode();
  if (!stripeAccountId) {
    const account = await stripe.v2.core.accounts.create({
      display_name: businessName.slice(0, 100) || `Salone Alpha Prenota`,
      identity: { country: "it" },
      dashboard: "full",
      defaults: { responsibilities: { fees_collector: "stripe", losses_collector: "stripe" }, currency: "eur", locales: ["it-IT"] },
      configuration: { merchant: { capabilities: { card_payments: { requested: true } } } },
      metadata: { alpha_business: businessId },
      include: [...INCLUDE],
    }, { idempotencyKey: `alpha-prenota-connect:${businessId}:${live ? "live" : "test"}` });
    if (account.livemode !== live || !/^acct_[A-Za-z0-9]+$/.test(account.id)) throw new DomainError("Risposta Stripe non coerente con l’ambiente.");
    const status = capabilityStatus(account);
    // Il primo account vince: una richiesta concorrente non sostituisce l'account già salvato.
    await db.execute(sql`update business_online_payments set stripe_account_id=${account.id}, livemode=${account.livemode}, card_payments_status=${status.card}, payouts_status=${status.payouts}, status_checked_at=now(), updated_at=now() where business_id=${businessId} and stripe_account_id is null`);
    stripeAccountId = (await loadOnlinePaymentSettings(businessId)).stripeAccountId;
  }
  const base = appBaseUrl();
  const link = await stripe.v2.core.accountLinks.create({
    account: stripeAccountId!,
    use_case: { type: "account_onboarding", account_onboarding: {
      return_url: `${base}/app/settings/pagamenti?stripe=return`,
      refresh_url: `${base}/app/settings/pagamenti?stripe=refresh`,
    } },
  });
  const url = new URL(link.url);
  if (url.protocol !== "https:" || !["connect.stripe.com", "onboarding.stripe.com"].includes(url.hostname)) throw new DomainError("Indirizzo di collegamento Stripe non valido.");
  // Accettazione delle condizioni (commissione mostrata nella pagina) registrata solo dopo un link valido.
  await db.execute(sql`update business_online_payments set terms_accepted_at=coalesce(terms_accepted_at, now()), updated_at=now() where business_id=${businessId}`);
  return link.url;
}

/** Dashboard Stripe del salone (account con dashboard completa: il titolare accede con le proprie credenziali). */
export function stripeDashboardUrl() {
  return `https://dashboard.stripe.com/${platformLivemode() ? "" : "test/"}payments`;
}
