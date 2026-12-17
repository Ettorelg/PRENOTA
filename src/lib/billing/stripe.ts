import Stripe from "stripe";

/**
 * Client Stripe condiviso (abbonamenti oggi, acconti delle prenotazioni domani).
 * Senza STRIPE_SECRET_KEY i pagamenti risultano "non configurati" e nulla si rompe.
 * I test sostituiscono il client con setStripeClientForTests (nessuna chiamata reale a Stripe).
 */
let client: Stripe | null | undefined;

export function billingConfigured() {
  return Boolean(process.env.STRIPE_SECRET_KEY);
}

export function webhookConfigured() {
  return Boolean(process.env.STRIPE_SECRET_KEY && process.env.STRIPE_WEBHOOK_SECRET);
}

/** Stripe Tax (IVA automatica) solo se attivato esplicitamente e configurato nel Dashboard Stripe. */
export function automaticTaxEnabled() {
  return process.env.STRIPE_AUTOMATIC_TAX === "1";
}

export function getStripe(): Stripe | null {
  if (client !== undefined) return client;
  const key = process.env.STRIPE_SECRET_KEY;
  // STRIPE_MOCK_HOST (es. "localhost:12111"): solo per test end-to-end con un server Stripe finto (stripe-mock o simile).
  const mock = process.env.STRIPE_MOCK_HOST?.match(/^([\w.-]+):(\d+)$/);
  client = key ? new Stripe(key, { appInfo: { name: "Alpha Prenota" }, ...(mock ? { host: mock[1], port: Number(mock[2]), protocol: "http" as const } : {}) }) : null;
  return client;
}

export function setStripeClientForTests(value: Stripe | null | undefined) {
  client = value;
}

export function appBaseUrl() {
  return (process.env.APP_URL ?? process.env.BETTER_AUTH_URL ?? "https://prenota.alphasystemsrl.it").replace(/\/$/, "");
}
