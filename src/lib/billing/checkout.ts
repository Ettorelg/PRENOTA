import { sql } from "drizzle-orm";
import type Stripe from "stripe";
import { db } from "@/db/client";
import { getPlan, getSubscription, type BusinessSubscription } from "./service";
import { appBaseUrl, automaticTaxEnabled, fixedTaxRateId, getStripe, vatConfigured } from "./stripe";

export class BillingNotConfiguredError extends Error { constructor() { super("Pagamenti online non configurati."); } }

export type BillingDetails = Pick<BusinessSubscription, "billingName" | "vatNumber" | "taxCode" | "sdiCode" | "pec" | "billingAddress" | "billingCity" | "billingPostalCode" | "billingCountry">;

export function billingDetailsComplete(sub: BillingDetails | null) {
  return Boolean(sub?.billingName && (sub.vatNumber || sub.taxCode) && sub.billingAddress && sub.billingCity && sub.billingPostalCode && (sub.sdiCode || sub.pec || !sub.vatNumber));
}

/** Abbonamento Stripe ancora "vivo": cambi piano, carta e disdetta passano dal Customer Portal. */
export function hasLiveStripeSubscription(sub: BusinessSubscription | null) {
  return Boolean(sub?.stripeSubscriptionId && sub.source === "stripe" && !["canceled", "incomplete_expired"].includes(sub.status));
}

async function ensureCustomer(stripe: Stripe, businessId: string, email: string, businessName: string, sub: BusinessSubscription) {
  const address = sub.billingAddress ? { line1: sub.billingAddress, city: sub.billingCity ?? undefined, postal_code: sub.billingPostalCode ?? undefined, country: sub.billingCountry || "IT" } : undefined;
  // I dati per la fattura elettronica (SDI/PEC, codice fiscale) restano anche nei metadati del cliente Stripe.
  const metadata = { business_id: businessId, codice_fiscale: sub.taxCode ?? "", codice_sdi: sub.sdiCode ?? "", pec: sub.pec ?? "" };
  const fields = { name: sub.billingName ?? businessName, email, address, metadata, preferred_locales: ["it"] };
  if (sub.stripeCustomerId) {
    await stripe.customers.update(sub.stripeCustomerId, fields);
    return sub.stripeCustomerId;
  }
  const customer = await stripe.customers.create({ ...fields, ...(sub.vatNumber ? { tax_id_data: [{ type: "eu_vat", value: `${sub.billingCountry || "IT"}${sub.vatNumber.replace(/^IT/i, "")}` }] } : {}) }, { idempotencyKey: `customer-${businessId}` });
  await db.execute(sql`update business_subscriptions set stripe_customer_id=${customer.id}, updated_at=now() where business_id=${businessId}`);
  return customer.id;
}

/** La prova locale prosegue su Stripe solo con più di 49 ore residue (Stripe ne richiede almeno 48). */
export function trialCarriesOver(sub: Pick<BusinessSubscription, "status" | "trialEndsAt"> | null, now = Date.now()) {
  return Boolean(sub?.status === "trialing" && sub.trialEndsAt && sub.trialEndsAt.getTime() > now + 49 * 3_600_000);
}

/** Crea una sessione Stripe Checkout (mode subscription) e restituisce l'URL a cui reindirizzare il titolare. */
export async function createSubscriptionCheckout(input: { businessId: string; businessName: string; email: string; planId: string; interval: "month" | "year" }) {
  const stripe = getStripe();
  if (!stripe) throw new BillingNotConfiguredError();
  const [plan, sub] = await Promise.all([getPlan(input.planId), getSubscription(input.businessId)]);
  if (!plan || !plan.active) throw new Error("Piano non disponibile.");
  const price = input.interval === "year" ? plan.stripePriceYearly : plan.stripePriceMonthly;
  if (!vatConfigured()) throw new Error("Abbonamenti non ancora acquistabili: IVA non configurata.");
  const taxRate = automaticTaxEnabled() ? null : fixedTaxRateId();
  if (!price) throw new Error(`Il piano ${plan.name} non è acquistabile con fatturazione ${input.interval === "year" ? "annuale" : "mensile"}.`);
  if (!sub) throw new Error("Abbonamento non inizializzato.");
  if (!billingDetailsComplete(sub)) throw new Error("Completa prima i dati di fatturazione.");
  if (hasLiveStripeSubscription(sub)) throw new Error("Hai già un abbonamento attivo: per cambiare piano usa “Gestisci abbonamento”.");
  const customer = await ensureCustomer(stripe, input.businessId, input.email, input.businessName, sub);
  // La prova locale non ancora consumata prosegue su Stripe (Stripe richiede almeno 48 ore di anticipo).
  const trialEnd = trialCarriesOver(sub) && sub.trialEndsAt ? Math.floor(sub.trialEndsAt.getTime() / 1000) : undefined;
  const base = appBaseUrl();
  const session = await stripe.checkout.sessions.create({
    mode: "subscription",
    customer,
    client_reference_id: input.businessId,
    line_items: [{ price, quantity: 1 }],
    metadata: { business_id: input.businessId, plan_id: plan.id },
    subscription_data: { metadata: { business_id: input.businessId, plan_id: plan.id }, ...(taxRate ? { default_tax_rates: [taxRate] } : {}), ...(trialEnd ? { trial_end: trialEnd } : {}) },
    allow_promotion_codes: true,
    // Nome e indirizzo sono già sul cliente Stripe (dati di fatturazione obbligatori): non li richiediamo di nuovo nel Checkout.
    billing_address_collection: "auto",
    locale: "it",
    ...(automaticTaxEnabled() ? { automatic_tax: { enabled: true }, customer_update: { address: "auto" as const, name: "auto" as const } } : {}),
    success_url: `${base}/app/abbonamento?checkout=success`,
    cancel_url: `${base}/app/abbonamento?checkout=cancel`,
  });
  if (!session.url) throw new Error("Stripe non ha restituito l’indirizzo di pagamento.");
  return session.url;
}

/** Stripe Customer Portal: carta, disdetta, fatture, cambio piano (se configurato nel Dashboard Stripe). */
export async function createPortalSession(businessId: string) {
  const stripe = getStripe();
  if (!stripe) throw new BillingNotConfiguredError();
  const sub = await getSubscription(businessId);
  if (!sub?.stripeCustomerId) throw new Error("Nessun abbonamento Stripe da gestire: scegli prima un piano.");
  const session = await stripe.billingPortal.sessions.create({ customer: sub.stripeCustomerId, return_url: `${appBaseUrl()}/app/abbonamento`, locale: "it" });
  return session.url;
}
