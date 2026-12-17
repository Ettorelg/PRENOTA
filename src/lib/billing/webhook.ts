import { sql } from "drizzle-orm";
import type Stripe from "stripe";
import { db } from "@/db/client";
import { notifyOwners } from "./notify";
import { ensureBillingSchema } from "./schema";
import { applyStripeSubscription, markStripeSubscriptionDeleted, suspensionDetail } from "./service";
import { getStripe } from "./stripe";
import { graceDays } from "./state";

export const HANDLED_EVENTS = [
  "checkout.session.completed",
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "invoice.paid",
  "invoice.payment_failed",
] as const;

/** Verifica la firma (STRIPE_WEBHOOK_SECRET) e restituisce l'evento; lancia se la firma non è valida. */
export function verifyStripeEvent(stripe: Stripe, payload: string, signature: string | null, secret: string) {
  if (!signature) throw new Error("Firma Stripe mancante.");
  return stripe.webhooks.constructEvent(payload, signature, secret);
}

function subscriptionIdOf(invoice: Stripe.Invoice): string | null {
  const legacy = (invoice as unknown as { subscription?: string | { id: string } | null }).subscription;
  const fromParent = invoice.parent?.subscription_details?.subscription;
  const value = fromParent ?? legacy;
  return typeof value === "string" ? value : value?.id ?? null;
}

async function loadSubscription(id: string) {
  const stripe = getStripe();
  if (!stripe) throw new Error("Stripe non configurato.");
  return stripe.subscriptions.retrieve(id);
}

/** Effetti di un evento. Ogni ramo rilegge lo stato da Stripe quando serve, così l'ordine di arrivo non conta. */
async function process(event: Stripe.Event): Promise<string | null> {
  switch (event.type) {
    case "checkout.session.completed": {
      const session = event.data.object;
      if (session.mode !== "subscription" || !session.subscription) return null;
      const businessId = session.client_reference_id ?? session.metadata?.business_id ?? null;
      const customer = typeof session.customer === "string" ? session.customer : session.customer?.id ?? null;
      if (businessId && customer) await db.execute(sql`update business_subscriptions set stripe_customer_id=${customer}, updated_at=now() where business_id=${businessId} and (stripe_customer_id is null or stripe_customer_id=${customer})`);
      const subscription = await loadSubscription(typeof session.subscription === "string" ? session.subscription : session.subscription.id);
      return (await applyStripeSubscription(subscription))?.businessId ?? businessId;
    }
    case "customer.subscription.created":
    case "customer.subscription.updated":
      return (await applyStripeSubscription(event.data.object))?.businessId ?? null;
    case "customer.subscription.deleted": {
      const result = await markStripeSubscriptionDeleted(event.data.object);
      if (result?.changed && !result.state.active) await notifyOwners(result.businessId, "suspended", suspensionDetail(result.state));
      return result?.businessId ?? null;
    }
    case "invoice.paid":
    case "invoice.payment_failed": {
      const id = subscriptionIdOf(event.data.object);
      if (!id) return null;
      const result = await applyStripeSubscription(await loadSubscription(id));
      if (!result) return null;
      if (event.type === "invoice.payment_failed") {
        const claimed = (await db.execute(sql`update business_subscriptions set payment_failed_notified_at=now() where business_id=${result.businessId} and payment_failed_notified_at is null returning past_due_since`)).rows as { past_due_since: string | null }[];
        if (claimed.length) {
          const since = claimed[0].past_due_since ? new Date(claimed[0].past_due_since) : new Date();
          const deadline = new Date(since.getTime() + graceDays() * 86_400_000).toLocaleDateString("it-IT", { timeZone: "Europe/Rome" });
          await notifyOwners(result.businessId, "payment_failed", deadline);
        }
      }
      if (result.changed && !result.state.active) await notifyOwners(result.businessId, "suspended", suspensionDetail(result.state));
      return result.businessId;
    }
    default:
      return null;
  }
}

/**
 * Registro idempotente: l'evento viene "prenotato" con un insert; un duplicato già elaborato restituisce "duplicate".
 * Se l'elaborazione fallisce l'errore resta nel registro e Stripe ritenta (risposta 500): il retry rielabora.
 */
export async function handleStripeEvent(event: Stripe.Event): Promise<"processed" | "duplicate" | "ignored"> {
  await ensureBillingSchema();
  const inserted = (await db.execute(sql`insert into stripe_events(id,type) values(${event.id},${event.type}) on conflict (id) do nothing returning id`)).rows;
  if (!inserted.length) {
    const [row] = (await db.execute(sql`select processed_at from stripe_events where id=${event.id}`)).rows as { processed_at: string | null }[];
    if (row?.processed_at) return "duplicate";
  }
  if (!(HANDLED_EVENTS as readonly string[]).includes(event.type)) {
    await db.execute(sql`update stripe_events set processed_at=now(), error=null where id=${event.id}`);
    return "ignored";
  }
  try {
    const businessId = await process(event);
    await db.execute(sql`update stripe_events set processed_at=now(), error=null, business_id=${businessId} where id=${event.id}`);
    return "processed";
  } catch (error) {
    await db.execute(sql`update stripe_events set error=${error instanceof Error ? error.message.slice(0, 500) : "errore"} where id=${event.id}`);
    throw error;
  }
}

