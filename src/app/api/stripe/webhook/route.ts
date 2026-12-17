import { NextResponse } from "next/server";
import { handleStripeEvent, verifyStripeEvent } from "@/lib/billing/webhook";
import { getStripe } from "@/lib/billing/stripe";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Webhook Stripe: firma verificata con STRIPE_WEBHOOK_SECRET, eventi registrati in modo idempotente. */
export async function POST(request: Request) {
  const stripe = getStripe(), secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!stripe || !secret) return NextResponse.json({ error: "Pagamenti non configurati." }, { status: 503 });
  const payload = await request.text();
  let event;
  try {
    event = verifyStripeEvent(stripe, payload, request.headers.get("stripe-signature"), secret);
  } catch {
    return NextResponse.json({ error: "Firma non valida." }, { status: 400 });
  }
  try {
    const outcome = await handleStripeEvent(event);
    return NextResponse.json({ received: true, outcome });
  } catch (error) {
    console.error("Stripe webhook", event.type, error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Elaborazione non riuscita." }, { status: 500 });
  }
}
