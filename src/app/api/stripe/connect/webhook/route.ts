import { NextResponse } from "next/server";
import { getStripe } from "@/lib/billing/stripe";
import { verifyStripeEvent } from "@/lib/billing/webhook";
import { handleConnectEvent } from "@/lib/online-payments/webhook";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Webhook Stripe Connect (eventi degli account dei saloni): firma con STRIPE_CONNECT_WEBHOOK_SECRET, registro idempotente. */
export async function POST(request: Request) {
  const stripe = getStripe(), secret = process.env.STRIPE_CONNECT_WEBHOOK_SECRET;
  if (!stripe || !secret) return NextResponse.json({ error: "Pagamenti online non configurati." }, { status: 503 });
  const payload = await request.text();
  let event;
  try {
    event = verifyStripeEvent(stripe, payload, request.headers.get("stripe-signature"), secret);
  } catch {
    return NextResponse.json({ error: "Firma non valida." }, { status: 400 });
  }
  try {
    const outcome = await handleConnectEvent(event);
    return NextResponse.json({ received: true, outcome });
  } catch (error) {
    console.error("Stripe Connect webhook", event.type, error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Elaborazione non riuscita." }, { status: 500 });
  }
}
