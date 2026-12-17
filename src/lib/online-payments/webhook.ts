import { sql } from "drizzle-orm";
import type Stripe from "stripe";
import { db } from "@/db/client";
import { ensureBillingSchema } from "@/lib/billing/schema";
import { applyChargeRefund, confirmCheckoutSession, releaseHold } from "./payments";

/** Eventi degli account collegati (destinazione "Connected accounts" con segreto STRIPE_CONNECT_WEBHOOK_SECRET). */
export const CONNECT_EVENTS = [
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded",
  "checkout.session.async_payment_failed",
  "checkout.session.expired",
  "charge.refunded",
  "account.application.deauthorized",
] as const;

async function process(event: Stripe.Event): Promise<string | null> {
  const account = event.account;
  if (!account) return null;
  const owner = async () => ((await db.execute(sql`select business_id from business_online_payments where stripe_account_id=${account}`)).rows[0] as { business_id: string } | undefined)?.business_id ?? null;
  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded":
      await confirmCheckoutSession(event.data.object, account);
      return owner();
    case "checkout.session.async_payment_failed":
    case "checkout.session.expired": {
      const id = event.data.object.metadata?.alpha_appointment;
      if (id) {
        const [row] = (await db.execute(sql`select id from appointments where id=${id} and stripe_account_id=${account}`)).rows;
        if (row) await releaseHold(id, event.type === "checkout.session.expired" ? "sessione scaduta" : "pagamento non riuscito");
      }
      return owner();
    }
    case "charge.refunded":
      await applyChargeRefund(event.data.object, account);
      return owner();
    case "account.application.deauthorized":
      await db.execute(sql`update business_online_payments set card_payments_status='inactive', payouts_status='inactive', status_checked_at=now(), updated_at=now() where stripe_account_id=${account}`);
      return owner();
    default:
      return null;
  }
}

/** Stesso registro idempotente degli abbonamenti (stripe_events): un evento già elaborato non viene rielaborato. */
export async function handleConnectEvent(event: Stripe.Event): Promise<"processed" | "duplicate" | "ignored"> {
  await ensureBillingSchema();
  const inserted = (await db.execute(sql`insert into stripe_events(id,type) values(${event.id},${event.type}) on conflict (id) do nothing returning id`)).rows;
  if (!inserted.length) {
    const [row] = (await db.execute(sql`select processed_at from stripe_events where id=${event.id}`)).rows as { processed_at: string | null }[];
    if (row?.processed_at) return "duplicate";
  }
  if (!(CONNECT_EVENTS as readonly string[]).includes(event.type)) {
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
