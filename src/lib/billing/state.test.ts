import Stripe from "stripe";
import { describe, expect, it } from "vitest";
import { assertModulesAllowed, assertWhatsappAllowed, assertWithinLimit, licenceFor, PlanLimitError, UNLIMITED, type SubscriptionSnapshot } from "./state";
import { verifyStripeEvent } from "./webhook";
import { MODULE_LABELS } from "@/lib/business-settings";

const now = new Date("2026-06-15T10:00:00Z");
const day = 86_400_000;
const sub = (patch: Partial<SubscriptionSnapshot>): SubscriptionSnapshot => ({ status: "active", trialEndsAt: null, pastDueSince: null, adminOverride: null, ...patch });

describe("stato abbonamento → licenza", () => {
  it("prova attiva con giorni rimanenti, poi sospesa a scadenza", () => {
    expect(licenceFor(sub({ status: "trialing", trialEndsAt: new Date(now.getTime() + 2.5 * day) }), now)).toEqual({ active: true, kind: "trial", daysLeft: 3 });
    expect(licenceFor(sub({ status: "trialing", trialEndsAt: new Date(now.getTime() - 1000) }), now)).toMatchObject({ active: false, reason: "trial_expired" });
  });
  it("active, comped e legacy sono attive", () => {
    expect(licenceFor(sub({ status: "active" }), now)).toEqual({ active: true, kind: "paid" });
    expect(licenceFor(sub({ status: "comped" }), now)).toEqual({ active: true, kind: "free" });
    expect(licenceFor(sub({ status: "legacy" }), now)).toEqual({ active: true, kind: "free" });
    expect(licenceFor(null, now)).toEqual({ active: true, kind: "free" });
  });
  it("past_due: periodo di grazia configurabile, poi sospensione", () => {
    const inGrace = licenceFor(sub({ status: "past_due", pastDueSince: new Date(now.getTime() - 3 * day) }), now, 7);
    expect(inGrace).toMatchObject({ active: true, kind: "grace" });
    if (inGrace.active && inGrace.kind === "grace") expect(inGrace.graceEndsAt.toISOString()).toBe(new Date(now.getTime() + 4 * day).toISOString());
    expect(licenceFor(sub({ status: "past_due", pastDueSince: new Date(now.getTime() - 8 * day) }), now, 7)).toMatchObject({ active: false, reason: "payment" });
    expect(licenceFor(sub({ status: "past_due", pastDueSince: new Date(now.getTime() - 1 * day) }), now, 0)).toMatchObject({ active: false });
  });
  it("canceled, unpaid, incomplete → sospesa", () => {
    expect(licenceFor(sub({ status: "canceled" }), now)).toMatchObject({ active: false, reason: "canceled" });
    expect(licenceFor(sub({ status: "unpaid" }), now)).toMatchObject({ active: false, reason: "payment" });
    expect(licenceFor(sub({ status: "incomplete_expired" }), now)).toMatchObject({ active: false, reason: "incomplete" });
  });
  it("la sospensione manuale prevale su tutto, anche sull'omaggio", () => {
    expect(licenceFor(sub({ status: "comped", adminOverride: "SUSPENDED" }), now)).toMatchObject({ active: false, reason: "admin" });
    expect(licenceFor(sub({ status: "active", adminOverride: "SUSPENDED" }), now)).toMatchObject({ active: false, reason: "admin" });
  });
});

describe("limiti del piano", () => {
  const limits = { maxStations: 1, maxStaff: 2, modules: ["STAFF", "STATISTICS"] as const, whatsappReminders: false };
  it("postazioni e staff", () => {
    expect(() => assertWithinLimit("stations", 0, { ...limits, modules: [...limits.modules] })).not.toThrow();
    expect(() => assertWithinLimit("stations", 1, { ...limits, modules: [...limits.modules] })).toThrow(/al massimo 1 postazione attiva/);
    expect(() => assertWithinLimit("staff", 2, { ...limits, modules: [...limits.modules] })).toThrow(PlanLimitError);
    expect(() => assertWithinLimit("staff", 999, UNLIMITED)).not.toThrow();
  });
  it("moduli e WhatsApp con messaggi in italiano", () => {
    expect(() => assertModulesAllowed(["STAFF"], { ...limits, modules: [...limits.modules] }, MODULE_LABELS)).not.toThrow();
    expect(() => assertModulesAllowed(["STAFF", "INVENTORY"], { ...limits, modules: [...limits.modules] }, MODULE_LABELS)).toThrow("Non incluso nel tuo piano: Magazzino e vendita articoli");
    expect(() => assertWhatsappAllowed(true, { ...limits, modules: [...limits.modules] })).toThrow(/WhatsApp non sono inclusi/);
    expect(() => assertWhatsappAllowed(false, { ...limits, modules: [...limits.modules] })).not.toThrow();
  });
});

describe("firma webhook Stripe", () => {
  const stripe = new Stripe("sk_test_dummy");
  const secret = "whsec_test_secret";
  const payload = JSON.stringify({ id: "evt_test_1", object: "event", type: "invoice.paid", data: { object: {} } });
  it("accetta un payload firmato e rifiuta firme errate o mancanti", () => {
    const header = stripe.webhooks.generateTestHeaderString({ payload, secret });
    expect(verifyStripeEvent(stripe, payload, header, secret).id).toBe("evt_test_1");
    expect(() => verifyStripeEvent(stripe, payload, stripe.webhooks.generateTestHeaderString({ payload, secret: "whsec_altro" }), secret)).toThrow();
    expect(() => verifyStripeEvent(stripe, payload.replace("invoice.paid", "invoice.payment_failed"), header, secret)).toThrow();
    expect(() => verifyStripeEvent(stripe, payload, null, secret)).toThrow(/mancante/);
  });
});
