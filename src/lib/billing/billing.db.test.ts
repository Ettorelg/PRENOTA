import type Stripe from "stripe";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/** Abbonamenti sul DB reale (solo con BILLING_DB_TEST=1 e DATABASE_URL di sviluppo). Stripe è simulato: nessuna chiamata reale. */
const run = process.env.BILLING_DB_TEST === "1" && Boolean(process.env.DATABASE_URL);

describe.skipIf(!run)("abbonamenti (DB)", () => {
  let m: {
    db: typeof import("@/db/client").db; sql: typeof import("drizzle-orm").sql;
    service: typeof import("./service"); webhook: typeof import("./webhook"); schema: typeof import("./schema"); stripe: typeof import("./stripe");
    staff: typeof import("@/modules/staff/application/staff");
  };
  const ids: string[] = [];
  let planId = "";
  let current: Partial<Stripe.Subscription> = {};
  const suffix = crypto.randomUUID().slice(0, 8);

  async function business(name: string, active = true) {
    const { db, sql } = m;
    const id = ((await db.execute(sql`insert into businesses(name,slug,active,enabled_modules) values(${name},${`test-billing-${name}-${suffix}`.toLowerCase()},${active},'STAFF,PAYMENTS,FIDELITY,STATISTICS,INVENTORY') returning id`)).rows[0] as { id: string }).id;
    await db.execute(sql`insert into locations(business_id,name) values(${id},'Sede')`);
    ids.push(id);
    return id;
  }
  const row = async (id: string) => (await m.db.execute(m.sql`select s.*, b.active, b.enabled_modules from business_subscriptions s join businesses b on b.id=s.business_id where s.business_id=${id}`)).rows[0] as Record<string, unknown>;
  const subscription = (businessId: string, patch: Partial<Stripe.Subscription>) => ({
    id: `sub_test_${suffix}`, object: "subscription", status: "active", customer: `cus_test_${suffix}`, metadata: { business_id: businessId }, cancel_at_period_end: false, trial_end: null,
    items: { object: "list", data: [{ id: "si_1", price: { id: `price_m_${suffix}`, recurring: { interval: "month" } }, current_period_end: Math.floor(Date.now() / 1000) + 30 * 86400 }] }, ...patch,
  }) as unknown as Stripe.Subscription;
  const event = (id: string, type: string, object: unknown) => ({ id, type, object: "event", data: { object } }) as unknown as Stripe.Event;

  beforeAll(async () => {
    const { db } = await import("@/db/client");
    const { sql } = await import("drizzle-orm");
    m = { db, sql, service: await import("./service"), webhook: await import("./webhook"), schema: await import("./schema"), stripe: await import("./stripe"), staff: await import("@/modules/staff/application/staff") };
    await m.schema.ensureBillingSchema();
    planId = ((await db.execute(sql`insert into billing_plans(code,name,stripe_price_monthly,stripe_price_yearly,max_staff,max_stations,modules,whatsapp_reminders) values(${`test-${suffix}`},'Piano test',${`price_m_${suffix}`},${`price_y_${suffix}`},1,1,'STAFF,STATISTICS',false) returning id`)).rows[0] as { id: string }).id;
    // Client Stripe finto: solo i metodi usati dal webhook.
    m.stripe.setStripeClientForTests({ subscriptions: { retrieve: async () => current } } as unknown as Stripe);
  });

  afterAll(async () => {
    if (!m) return;
    m.stripe.setStripeClientForTests(undefined);
    for (const id of ids) await m.db.execute(m.sql`delete from businesses where id=${id}`);
    await m.db.execute(m.sql`delete from billing_plans where id=${planId}`);
    await m.db.execute(m.sql`delete from stripe_events where id like ${`evt_${suffix}%`}`);
  });

  it("migra i saloni esistenti a licenza legacy senza sospenderli (e conserva le sospensioni manuali)", async () => {
    const active = await business("Esistente"), suspended = await business("Sospeso", false);
    await m.db.execute(m.sql.raw(m.schema.LEGACY_MIGRATION));
    expect(await row(active)).toMatchObject({ status: "legacy", admin_override: null, active: true });
    expect(await row(suspended)).toMatchObject({ status: "legacy", admin_override: "SUSPENDED", active: false });
    expect((await m.service.syncLicence(active)).state.active).toBe(true);
    expect((await m.service.syncLicence(suspended)).state.active).toBe(false);
    expect(await m.service.planLimits(active)).toEqual((await import("./state")).UNLIMITED);
  });

  it("webhook: attivazione, idempotenza, pagamento fallito (grazia), annullamento", async () => {
    const id = await business("Webhook");
    await m.service.startTrial(m.db, id, 14);
    expect(await row(id)).toMatchObject({ status: "trialing", active: true });

    current = subscription(id, { status: "active" });
    const created = event(`evt_${suffix}_1`, "customer.subscription.created", current);
    expect(await m.webhook.handleStripeEvent(created)).toBe("processed");
    expect(await m.webhook.handleStripeEvent(created)).toBe("duplicate");
    const count = (await m.db.execute(m.sql`select count(*)::int as n from stripe_events where id=${`evt_${suffix}_1`}`)).rows[0] as { n: number };
    expect(count.n).toBe(1);
    expect(await row(id)).toMatchObject({ status: "active", plan_id: planId, billing_interval: "month", stripe_customer_id: `cus_test_${suffix}`, active: true, enabled_modules: "STAFF,STATISTICS" });

    current = subscription(id, { status: "past_due" });
    const invoice = { id: "in_1", object: "invoice", parent: { subscription_details: { subscription: current.id } } };
    expect(await m.webhook.handleStripeEvent(event(`evt_${suffix}_2`, "invoice.payment_failed", invoice))).toBe("processed");
    const pastDue = await row(id);
    expect(pastDue).toMatchObject({ status: "past_due", active: true });
    expect(pastDue.past_due_since).toBeTruthy();
    expect(pastDue.payment_failed_notified_at).toBeTruthy();
    // Grazia scaduta → il controllo periodico sospende.
    await m.db.execute(m.sql`update business_subscriptions set past_due_since=now()-interval '30 days' where business_id=${id}`);
    await m.service.runBillingSweep();
    expect(await row(id)).toMatchObject({ active: false });

    current = subscription(id, { status: "active" });
    expect(await m.webhook.handleStripeEvent(event(`evt_${suffix}_3`, "invoice.paid", invoice))).toBe("processed");
    expect(await row(id)).toMatchObject({ status: "active", active: true, past_due_since: null });

    expect(await m.webhook.handleStripeEvent(event(`evt_${suffix}_4`, "customer.subscription.deleted", subscription(id, { status: "canceled" })))).toBe("processed");
    expect(await row(id)).toMatchObject({ status: "canceled", active: false });
    expect(await m.webhook.handleStripeEvent(event(`evt_${suffix}_5`, "customer.created", {}))).toBe("ignored");
  });

  it("checkout.session.completed collega cliente e abbonamento", async () => {
    const id = await business("Checkout");
    await m.service.startTrial(m.db, id, 14);
    current = subscription(id, { id: `sub_co_${suffix}`, customer: `cus_co_${suffix}`, status: "trialing", trial_end: Math.floor(Date.now() / 1000) + 5 * 86400 });
    const session = { id: "cs_1", object: "checkout.session", mode: "subscription", subscription: `sub_co_${suffix}`, customer: `cus_co_${suffix}`, client_reference_id: id, metadata: { business_id: id } };
    expect(await m.webhook.handleStripeEvent(event(`evt_${suffix}_6`, "checkout.session.completed", session))).toBe("processed");
    expect(await row(id)).toMatchObject({ status: "trialing", source: "stripe", stripe_subscription_id: `sub_co_${suffix}`, stripe_customer_id: `cus_co_${suffix}`, active: true });
  });

  it("limiti del piano: staff e moduli", async () => {
    const id = await business("Limiti");
    await m.service.startTrial(m.db, id, 14);
    await m.db.execute(m.sql`update business_subscriptions set plan_id=${planId} where business_id=${id}`);
    const actor = { businessId: id, actorUserId: null, actorLabel: "test" };
    await m.staff.createStaffMember(actor, { name: "Prima" });
    await expect(m.staff.createStaffMember(actor, { name: "Seconda" })).rejects.toThrow(/al massimo 1 membro dello staff/);
    await expect(m.service.assertPlanModules(id, ["INVENTORY"])).rejects.toThrow(/Magazzino/);
    await expect(m.service.assertPlanModules(id, ["STAFF"], true)).rejects.toThrow(/WhatsApp/);
    await expect(m.service.assertStationLimit(id)).resolves.toBeUndefined();
  });

  it("controllo periodico: avviso fine prova e sospensione a prova scaduta; omaggio la riattiva", async () => {
    const id = await business("Prova");
    await m.service.startTrial(m.db, id, 2);
    let result = await m.service.runBillingSweep();
    expect(result.trialEnding).toBeGreaterThanOrEqual(1);
    expect((await row(id)).trial_ending_notified_at).toBeTruthy();
    await m.db.execute(m.sql`update business_subscriptions set trial_ends_at=now()-interval '1 hour' where business_id=${id}`);
    result = await m.service.runBillingSweep();
    expect(await row(id)).toMatchObject({ active: false });
    expect((await row(id)).suspension_notified_at).toBeTruthy();
    await m.db.execute(m.sql`update business_subscriptions set status='comped' where business_id=${id}`);
    await m.service.syncLicence(id);
    expect(await row(id)).toMatchObject({ active: true });
  });
});
