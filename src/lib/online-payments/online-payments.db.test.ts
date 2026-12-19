import Stripe from "stripe";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

/**
 * Pagamenti online (Stripe Connect) sul DB reale, con Stripe simulato: nessuna chiamata reale, nessun addebito.
 * Solo con ONLINE_PAYMENTS_DB_TEST=1 e DATABASE_URL di sviluppo. Eseguire con --no-file-parallelism.
 */
const run = process.env.ONLINE_PAYMENTS_DB_TEST === "1" && Boolean(process.env.DATABASE_URL);
const WEBHOOK_SECRET = "whsec_test_online_payments";

describe.skipIf(!run)("pagamenti online clienti (DB, Stripe simulato)", () => {
  type M = {
    db: typeof import("@/db/client").db; sql: typeof import("drizzle-orm").sql;
    payments: typeof import("./payments"); settings: typeof import("./settings"); stripe: typeof import("@/lib/billing/stripe");
    route: typeof import("@/app/api/stripe/connect/webhook/route"); ops: typeof import("@/lib/stations/operations"); sync: typeof import("@/lib/stations/sync");
  };
  let m: M;
  const suffix = crypto.randomUUID().slice(0, 8);
  const account = `acct_test${suffix}`;
  let businessId = "", staffId = "", serviceId = "", customerId = "";
  let hour = 0;
  const real = new Stripe("sk_test_dummy");

  // Stato del finto Stripe
  const calls: Record<string, unknown[]> = {};
  let session: Partial<Stripe.Checkout.Session> = {};
  let intent: Partial<Stripe.PaymentIntent> = {};
  let charge: Partial<Stripe.Charge> = {};
  let feeRefunded = 0;
  const log = (name: string, ...args: unknown[]) => { (calls[name] ??= []).push(args); };
  const fake = {
    webhooks: real.webhooks,
    checkout: { sessions: {
      create: async (params: Stripe.Checkout.SessionCreateParams, options: Stripe.RequestOptions) => { log("sessions.create", params, options); session = { id: `cs_test_${crypto.randomUUID().slice(0, 8)}`, status: "open", payment_status: "unpaid", url: "https://checkout.stripe.com/c/pay/test", amount_total: params.line_items![0].price_data!.unit_amount!, currency: "eur", metadata: params.metadata as Stripe.Metadata, client_reference_id: params.client_reference_id ?? null }; return session; },
      retrieve: async (id: string, _p: unknown, options: Stripe.RequestOptions) => { log("sessions.retrieve", id, options); return session; },
      expire: async (id: string, _p: unknown, options: Stripe.RequestOptions) => { log("sessions.expire", id, options); session = { ...session, status: "expired" }; return session; },
    } },
    paymentIntents: { retrieve: async (id: string, params: { expand?: string[] }, options: Stripe.RequestOptions) => { log("intents.retrieve", id, options); return params?.expand ? { ...intent, latest_charge: charge } : intent; } },
    refunds: { create: async (params: Stripe.RefundCreateParams, options: Stripe.RequestOptions) => { log("refunds.create", params, options); charge = { ...charge, amount_refunded: (charge.amount_refunded ?? 0) + params.amount! }; return { id: "re_1" }; } },
    applicationFees: {
      retrieve: async (id: string) => ({ id, account, amount: intent.application_fee_amount, amount_refunded: feeRefunded, charge: charge.id, currency: "eur" }),
      createRefund: async (id: string, params: { amount: number }, options: Stripe.RequestOptions) => { log("fees.refund", id, params, options); feeRefunded += params.amount; return { id: "fr_1" }; },
    },
  } as unknown as Stripe;

  const q = async <T,>(query: ReturnType<M["sql"]>) => (await m.db.execute(query)).rows as T[];
  const appt = async (id: string) => (await q<Record<string, unknown>>(m.sql`select * from appointments where id=${id}`))[0];

  /** Appuntamento futuro BOOKED da 50 € con pagamento in attesa (come la prenotazione pubblica). */
  async function pending(cents = 1500, daysAhead = 10) {
    const startsAt = new Date(Date.now() + daysAhead * 86_400_000 + (hour++) * 3_600_000);
    const id = (await q<{ id: string }>(m.sql`insert into appointments(business_id,location_id,customer_relation_id,staff_id,service_id,service_name,duration_minutes,price,starts_at,ends_at,timezone,source,idempotency_key)
      select ${businessId}, l.id, ${customerId}, ${staffId}, ${serviceId}, 'Colore test', 60, '50.00', ${startsAt.toISOString()}, ${new Date(startsAt.getTime() + 3_600_000).toISOString()}, 'Europe/Rome', 'PUBLIC', ${crypto.randomUUID()}
      from locations l where l.business_id=${businessId} limit 1 returning id`))[0].id;
    await m.db.transaction(tx => m.payments.markPendingPayment(tx, { appointmentId: id, businessId, accountId: account, amountCents: cents, kind: cents >= 5000 ? "FULL" : "DEPOSIT", commissionBps: 500 }));
    return id;
  }

  /** Simula il pagamento su Stripe e invia il webhook firmato alla route reale. */
  async function payAndWebhook(id: string) {
    const fee = Number((await appt(id)).online_fee_cents);
    intent = { id: `pi_${suffix}${hour}`, amount_received: session.amount_total!, currency: "eur", application_fee_amount: fee, metadata: { alpha_appointment: id }, latest_charge: `ch_${suffix}${hour}` };
    charge = { id: `ch_${suffix}${hour}`, amount: session.amount_total!, amount_refunded: 0, currency: "eur", payment_intent: intent.id, application_fee: `fee_${suffix}${hour}` };
    feeRefunded = 0;
    session = { ...session, status: "complete", payment_status: "paid", payment_intent: intent.id };
    return webhook("checkout.session.completed", session);
  }

  async function webhook(type: string, object: unknown, id = `evt_${suffix}_${crypto.randomUUID().slice(0, 8)}`) {
    const payload = JSON.stringify({ id, object: "event", type, account, data: { object } });
    const header = real.webhooks.generateTestHeaderString({ payload, secret: WEBHOOK_SECRET });
    const response = await m.route.POST(new Request("http://localhost/api/stripe/connect/webhook", { method: "POST", body: payload, headers: { "stripe-signature": header } }));
    return { status: response.status, body: await response.json() as Record<string, unknown> };
  }

  beforeAll(async () => {
    process.env.STRIPE_SECRET_KEY ??= "sk_test_dummy";
    process.env.STRIPE_CONNECT_WEBHOOK_SECRET = WEBHOOK_SECRET;
    const { db } = await import("@/db/client");
    const { sql } = await import("drizzle-orm");
    m = { db, sql, payments: await import("./payments"), settings: await import("./settings"), stripe: await import("@/lib/billing/stripe"), route: await import("@/app/api/stripe/connect/webhook/route"), ops: await import("@/lib/stations/operations"), sync: await import("@/lib/stations/sync") };
    m.stripe.setStripeClientForTests(fake);
    await (await import("./schema")).ensureOnlinePaymentSchema();
    await (await import("@/lib/billing/schema")).ensureBillingSchema();
    businessId = (await q<{ id: string }>(sql`insert into businesses(name,slug,timezone) values('Pagamenti test',${`pay-test-${suffix}`},'Europe/Rome') returning id`))[0].id;
    const locationId = (await q<{ id: string }>(sql`insert into locations(business_id,name) values(${businessId},'Sede') returning id`))[0].id;
    staffId = (await q<{ id: string }>(sql`insert into staff_members(business_id,location_id,name) values(${businessId},${locationId},'Op') returning id`))[0].id;
    const categoryId = (await q<{ id: string }>(sql`insert into service_categories(business_id,name) values(${businessId},'Cat') returning id`))[0].id;
    serviceId = (await q<{ id: string }>(sql`insert into services(business_id,category_id,name,duration_minutes,price) values(${businessId},${categoryId},'Colore test',60,'50.00') returning id`))[0].id;
    customerId = (await q<{ id: string }>(sql`insert into customer_relations(business_id,name,email) values(${businessId},'Cliente pay',${`pay-${suffix}@example.invalid`}) returning id`))[0].id;
    await sql`select 1`;
    await m.settings.ensureSettingsRow(businessId);
    await db.execute(sql`update business_online_payments set stripe_account_id=${account}, livemode=false, card_payments_status='active', payouts_status='active', mode='DEPOSIT', refund_hours=24 where business_id=${businessId}`);
  });

  beforeEach(() => { for (const key of Object.keys(calls)) delete calls[key]; });

  afterAll(async () => {
    if (!m) return;
    m.stripe.setStripeClientForTests(undefined);
    await m.db.execute(m.sql`delete from businesses where id=${businessId}`);
    await m.db.execute(m.sql`delete from stripe_events where id like ${`evt_${suffix}%`}`);
  });

  it("regola effettiva: disponibile solo con account pronto; eccezione per servizio", async () => {
    const rule = await m.settings.onlinePaymentRuleFor(businessId, serviceId);
    expect(rule?.rule.mode).toBe("DEPOSIT");
    await m.db.execute(m.sql`update services set online_payment_mode='NONE' where id=${serviceId}`);
    expect(await m.settings.onlinePaymentRuleFor(businessId, serviceId)).toBeNull();
    await m.db.execute(m.sql`update services set online_payment_mode=null where id=${serviceId}`);
    const saved = process.env.STRIPE_CONNECT_WEBHOOK_SECRET;
    delete process.env.STRIPE_CONNECT_WEBHOOK_SECRET;
    expect(await m.settings.onlinePaymentRuleFor(businessId, serviceId)).toBeNull(); // senza chiavi: opzione nascosta
    process.env.STRIPE_CONNECT_WEBHOOK_SECRET = saved;
  });

  it("checkout sull'account del salone con application_fee; webhook firmato conferma una sola volta", async () => {
    const id = await pending(1500);
    expect(await appt(id)).toMatchObject({ status: "BOOKED", online_payment_status: "PENDING", online_amount_cents: 1500, online_fee_cents: 53 }); // 3,5% di 15 € = 52,5 → 53
    const url = await m.payments.createCheckoutSession(id, { slug: "x", customerEmail: "c@example.invalid" });
    expect(url).toContain("checkout.stripe.com");
    const [params, options] = calls["sessions.create"][0] as [Stripe.Checkout.SessionCreateParams, Stripe.RequestOptions];
    expect(options).toMatchObject({ stripeAccount: account, idempotencyKey: `alpha-prenota-checkout:${id}` });
    expect(params.payment_intent_data).toMatchObject({ application_fee_amount: 53 });
    expect(params.line_items![0].price_data).toMatchObject({ currency: "eur", unit_amount: 1500 });

    const bad = await m.route.POST(new Request("http://localhost/x", { method: "POST", body: "{}", headers: { "stripe-signature": "t=1,v1=bad" } }));
    expect(bad.status).toBe(400);

    const first = await payAndWebhook(id);
    expect(first).toMatchObject({ status: 200, body: { outcome: "processed" } });
    expect(await appt(id)).toMatchObject({ status: "BOOKED", online_payment_status: "PAID", online_paid_cents: 1500, amount_paid: "15.00", payment_status: "PARTIALLY_PAID", online_hold_expires_at: null });
    // stesso pagamento da un secondo evento (es. rilettura): nessun secondo incasso
    expect((await webhook("checkout.session.completed", session)).body.outcome).toBe("processed");
    expect(await m.payments.reconcileAppointment(id)).toBe("PAID");
    const ledger = await q<{ amount: string; method: string }>(m.sql`select amount, method from appointment_payments where appointment_id=${id}`);
    expect(ledger).toEqual([{ amount: "15.00", method: "ONLINE" }]);

    // postazione v9: pagato online e parte da scontrinare
    const snapshot = m.sync.onlineFields(await appt(id));
    expect(snapshot).toMatchObject({ onlinePaymentStatus: "PAID", onlinePaid: "15.00", onlineToFiscalize: "15.00" });
  });

  it("importo manomesso: il webhook non conferma", async () => {
    const id = await pending(1500);
    await m.payments.createCheckoutSession(id, { slug: "x" });
    session = { ...session, amount_total: 100 };
    const result = await payAndWebhook(id);
    expect(result.status).toBe(500);
    expect((await appt(id)).online_payment_status).toBe("PENDING");
  });

  it("attesa scaduta: sessione fatta scadere su Stripe e slot liberato (idempotente)", async () => {
    const id = await pending(1500);
    await m.payments.createCheckoutSession(id, { slug: "x" });
    await m.db.execute(m.sql`update appointments set online_hold_expires_at=now() - interval '1 minute' where id=${id}`);
    await m.payments.releaseExpiredHolds(100);
    expect(calls["sessions.expire"]?.length).toBeGreaterThan(0);
    expect(await appt(id)).toMatchObject({ status: "CANCELLED", online_payment_status: "EXPIRED" });
    expect(await m.payments.releaseHold(id, "di nuovo")).toBe(false);
    // evento expired successivo: nessun effetto
    expect((await webhook("checkout.session.expired", { ...session, status: "expired" })).status).toBe(200);
    expect((await appt(id)).status).toBe("CANCELLED");
  });

  it("annullamento con preavviso: rimborso completo e quota Alpha restituita", async () => {
    const id = await pending(1500, 10);
    await m.payments.createCheckoutSession(id, { slug: "x" });
    await payAndWebhook(id);
    await m.db.execute(m.sql`update appointments set status='CANCELLED' where id=${id}`);
    const result = await m.payments.refundAfterCancellation(id);
    expect(result).toEqual({ refundedCents: 1500 });
    const [refund, options] = calls["refunds.create"][0] as [Stripe.RefundCreateParams, Stripe.RequestOptions];
    expect(refund).toMatchObject({ amount: 1500, payment_intent: intent.id });
    expect(options.stripeAccount).toBe(account);
    expect(feeRefunded).toBe(53);
    expect(await appt(id)).toMatchObject({ online_payment_status: "REFUNDED", online_refunded_cents: 1500, amount_paid: "0.00" });
    // webhook charge.refunded dopo: idempotente
    expect((await webhook("charge.refunded", charge)).status).toBe(200);
    expect(feeRefunded).toBe(53);
    expect((await q(m.sql`select 1 from appointment_payments where appointment_id=${id} and amount < 0`)).length).toBe(1);
  });

  it("annullamento tardivo: acconto trattenuto; rimborso manuale parziale con quota Alpha proporzionale", async () => {
    const id = await pending(2000, 0.5); // tra 12 ore, politica 24 ore
    await m.payments.createCheckoutSession(id, { slug: "x" });
    await payAndWebhook(id);
    expect(await m.payments.refundAfterCancellation(id)).toEqual({ refundedCents: 0 });
    expect(calls["refunds.create"]).toBeUndefined();
    await m.payments.refundOnline(id, { amountCents: 1000, reason: "gesto commerciale" });
    expect(feeRefunded).toBe(35); // 70 × 1000/2000
    expect(await appt(id)).toMatchObject({ online_payment_status: "PARTIALLY_REFUNDED", online_refunded_cents: 1000, amount_paid: "10.00" });
    await expect(m.payments.refundOnline(id, { amountCents: 5000, reason: "troppo" })).rejects.toThrow(/Importo non valido/);
  });

  it("rimborso fatto dalla dashboard Stripe: registrato dal webhook charge.refunded", async () => {
    const id = await pending(1500);
    await m.payments.createCheckoutSession(id, { slug: "x" });
    await payAndWebhook(id);
    charge = { ...charge, amount_refunded: 1500 };
    expect((await webhook("charge.refunded", charge)).body.outcome).toBe("processed");
    expect(feeRefunded).toBe(53);
    expect((await appt(id)).online_payment_status).toBe("REFUNDED");
  });

  it("postazione: lo scontrino con prepagato lo segna come registrato; un esito FAILED lo riapre", async () => {
    const id = await pending(5000);
    await m.payments.createCheckoutSession(id, { slug: "x" });
    await payAndWebhook(id);
    expect(await appt(id)).toMatchObject({ payment_status: "PAID", amount_paid: "50.00" });
    const deviceId = crypto.randomUUID();
    await m.db.execute(m.sql`insert into station_devices(id,business_id,name,platform,credential_hash) values(${deviceId},${businessId},'Test pay','test','x')`);
    const operatorId = (await q<{ id: string }>(m.sql`insert into station_operators(business_id,name,pin_salt,pin_hash,iterations,permissions,admin) values(${businessId},'Cassa','s','h',1,'[]',true) returning id`))[0].id;
    const device = { id: deviceId, businessId, name: "Test pay" };
    const receipt = (outcome: string) => m.ops.applyOperation(device, { id: crypto.randomUUID(), type: "fiscal.receipt", operatorId, data: { appointmentId: id, amount: "50.00", prepaidOnline: "50.00", outcome, model: "AXON_DADO" } });
    expect(await receipt("UNCERTAIN")).toMatchObject({ ok: true });
    expect(m.sync.onlineFields(await appt(id)).onlineToFiscalize).toBe("0.00");
    expect(await receipt("FAILED")).toMatchObject({ ok: true });
    expect(m.sync.onlineFields(await appt(id)).onlineToFiscalize).toBe("50.00");
    expect(await receipt("EMITTED")).toMatchObject({ ok: true });
    expect(m.sync.onlineFields(await appt(id))).toMatchObject({ onlinePaymentStatus: "PAID", onlinePaid: "50.00", onlineToFiscalize: "0.00", onlineAccontoFiscalized: "0.00" });
  });

  describe("scontrino acconto (v12, decisione del commercialista 2026-12-19)", () => {
    let devA: { id: string; businessId: string; name: string }, devB: { id: string; businessId: string; name: string }, operatorId = "";
    const op = (device: { id: string; businessId: string; name: string }, type: string, data: Record<string, unknown>) => m.ops.applyOperation(device, { id: crypto.randomUUID(), type, operatorId, data });
    const listed = async (id: string) => (await m.sync.stationSnapshot(businessId)).onlineAcconti.find(x => x.appointmentId === id);
    const tasks = async (id: string) => (await m.sync.stationSnapshot(businessId)).onlineVoidTasks.filter(x => x.appointmentId === id);
    async function paid(cents: number) { const id = await pending(cents); await m.payments.createCheckoutSession(id, { slug: "x" }); await payAndWebhook(id); return id; }

    beforeAll(async () => {
      const mk = async (name: string) => {
        const id = crypto.randomUUID();
        await m.db.execute(m.sql`insert into station_devices(id,business_id,name,platform,credential_hash) values(${id},${businessId},${name},'test','x')`);
        return { id, businessId, name };
      };
      devA = await mk("Postazione A"); devB = await mk("Postazione B");
      operatorId = (await q<{ id: string }>(m.sql`insert into station_operators(business_id,name,pin_salt,pin_hash,iterations,permissions,admin) values(${businessId},'Cassa acconti','s','h',1,'["cassa.fiscale"]',false) returning id`))[0].id;
    });

    it("presa in carico exactly-once tra due postazioni; esito EMITTED documenta e toglie dalla lista", async () => {
      const id = await paid(1500);
      const item = await listed(id);
      expect(item).toMatchObject({ amount: "15.00", claimedBy: null });
      expect(item!.description).toMatch(/^Acconto prenotazione Colore test del \d{2}\/\d{2}\/\d{4}$/);
      const [a, b] = await Promise.all([op(devA, "online.fiscal.claim", { appointmentId: id }), op(devB, "online.fiscal.claim", { appointmentId: id })]);
      expect([a.ok, b.ok].filter(Boolean)).toHaveLength(1);
      const winner = a.ok ? devA : devB, loser = a.ok ? devB : devA;
      expect((a.ok ? b : a).error).toBe("Scontrino dell'acconto in emissione su un'altra postazione.");
      expect((await op(winner, "online.fiscal.claim", { appointmentId: id })).ok).toBe(true); // stessa postazione: idempotente
      expect((await listed(id))!.claimedBy).toBe(winner.id);
      // esito FAILED dell'altra postazione non rilascia la presa in carico
      await op(loser, "fiscal.receipt", { appointmentId: id, amount: "15.00", outcome: "FAILED", kind: "ACCONTO", model: "AXON_DADO" });
      expect((await listed(id))!.claimedBy).toBe(winner.id);
      expect(await op(winner, "fiscal.receipt", { appointmentId: id, amount: "15.00", outcome: "EMITTED", kind: "ACCONTO", documentNumber: "0012-0034", documentDate: "2026-12-19", model: "AXON_DADO" })).toMatchObject({ ok: true });
      expect(await listed(id)).toBeUndefined();
      expect(m.sync.onlineFields(await appt(id))).toMatchObject({ onlineToFiscalize: "0.00", onlineAccontoFiscalized: "15.00", onlineAccontoDocument: "0012-0034" });
      expect((await op(loser, "online.fiscal.claim", { appointmentId: id })).error).toBe("Pagamento online già scontrinato.");
      // in cassa, un eventuale scontrino con prepagato non cambia la modalità ACCONTO
      await op(winner, "fiscal.receipt", { appointmentId: id, amount: "35.00", outcome: "EMITTED", model: "AXON_DADO" });
      expect((await appt(id)).online_fiscal_mode).toBe("ACCONTO");
    });

    it("FAILED rilascia, UNCERTAIN non si ripete; ripiego in cassa (CASSA) toglie dalla lista", async () => {
      const id = await paid(1500);
      await op(devA, "online.fiscal.claim", { appointmentId: id });
      await op(devA, "fiscal.receipt", { appointmentId: id, amount: "15.00", outcome: "FAILED", kind: "ACCONTO", model: "AXON_DADO" });
      expect((await listed(id))!.claimedBy).toBeNull();
      expect((await op(devB, "online.fiscal.claim", { appointmentId: id })).ok).toBe(true);
      await op(devB, "fiscal.receipt", { appointmentId: id, amount: "15.00", outcome: "UNCERTAIN", kind: "ACCONTO", model: "AXON_DADO" });
      expect(await listed(id)).toBeUndefined();
      expect((await appt(id)).online_fiscal_outcome).toBe("UNCERTAIN");

      const other = await paid(1500);
      await op(devA, "fiscal.receipt", { appointmentId: other, amount: "50.00", prepaidOnline: "15.00", outcome: "EMITTED", model: "AXON_DADO" });
      expect(await listed(other)).toBeUndefined();
      expect(await appt(other)).toMatchObject({ online_fiscal_mode: "CASSA", online_fiscal_claim_device: null });
      expect(m.sync.onlineFields(await appt(other)).onlineAccontoFiscalized).toBe("0.00");
    });

    it("no-show / annullamento tardivo con acconto trattenuto: l'acconto resta da scontrinare", async () => {
      const id = await paid(1500);
      await m.db.execute(m.sql`update appointments set status='NO_SHOW' where id=${id}`);
      expect(await listed(id)).toMatchObject({ amount: "15.00", appointmentStatus: "NO_SHOW" });
      await m.db.execute(m.sql`update appointments set status='CANCELLED' where id=${id}`);
      expect((await m.payments.refundOnline(id, { amountCents: 0, reason: "trattenuto" })).refundedCents).toBe(0);
      expect(await listed(id)).toMatchObject({ amount: "15.00" });
      expect(await tasks(id)).toHaveLength(0);
    });

    it("rimborso prima dello scontrino: solo Stripe, l'acconto esce dalla lista (parziale: resta il trattenuto)", async () => {
      const id = await paid(1500);
      await m.payments.refundOnline(id, { amountCents: 500, reason: "parziale" });
      expect(await listed(id)).toMatchObject({ amount: "10.00" });
      await m.payments.refundOnline(id, { mode: "full", reason: "annullata" });
      expect(await listed(id)).toBeUndefined();
      expect(await tasks(id)).toHaveLength(0);
    });

    it("rimborso dopo lo scontrino: annullo da fare; parziale → dopo l'annullo si riemette per il trattenuto", async () => {
      const id = await paid(1500);
      await op(devA, "online.fiscal.claim", { appointmentId: id });
      await op(devA, "fiscal.receipt", { appointmentId: id, amount: "15.00", outcome: "EMITTED", kind: "ACCONTO", documentNumber: "0012-0040", documentDate: "2026-12-19", model: "AXON_DADO" });
      await m.payments.refundOnline(id, { amountCents: 1000, reason: "parziale" });
      expect(await tasks(id)).toEqual([expect.objectContaining({ document: "0012-0040", documentDate: "2026-12-19", amount: "15.00", retained: "5.00" })]);
      expect(await listed(id)).toBeUndefined(); // finché l'annullo non è fatto
      // annullo automatico (Dado) registrato con l'esito
      await op(devA, "fiscal.receipt", { amount: "15.00", outcome: "EMITTED", kind: "VOID", originalDocument: "0012-0040", onlineAppointmentId: id, documentNumber: "0012-0041", model: "AXON_DADO" });
      expect(await tasks(id)).toHaveLength(0);
      expect(await listed(id)).toMatchObject({ amount: "5.00" });

      // rimborso totale dopo lo scontrino, annullo fatto a mano (DCR13)
      const full = await paid(1500);
      await op(devB, "online.fiscal.claim", { appointmentId: full });
      await op(devB, "fiscal.receipt", { appointmentId: full, amount: "15.00", outcome: "EMITTED", kind: "ACCONTO", documentNumber: "77", model: "AXON_DCR13" });
      await m.payments.refundOnline(full, { mode: "full", reason: "annullata" });
      expect(await tasks(full)).toHaveLength(1);
      expect(await op(devB, "online.void.done", { appointmentId: full })).toMatchObject({ ok: true, result: { resolved: true, reissue: false } });
      expect(await tasks(full)).toHaveLength(0);
      expect(await listed(full)).toBeUndefined();
    });

    it("rimborso arrivato durante l'emissione: lo scontrino più alto del netto apre subito l'annullo", async () => {
      const id = await paid(1500);
      await op(devA, "online.fiscal.claim", { appointmentId: id });
      await m.payments.refundOnline(id, { mode: "full", reason: "annullata" });
      await op(devA, "fiscal.receipt", { appointmentId: id, amount: "15.00", outcome: "EMITTED", kind: "ACCONTO", documentNumber: "0012-0050", model: "AXON_DADO" });
      expect(await tasks(id)).toEqual([expect.objectContaining({ document: "0012-0050", retained: "0.00" })]);
    });

    it("permessi: presa in carico con cassa.fiscale, rilascio solo admin", async () => {
      const id = await paid(1500);
      await op(devA, "online.fiscal.claim", { appointmentId: id });
      expect((await op(devA, "online.fiscal.release", { appointmentId: id })).error).toBe("Operazione riservata agli operatori amministratori.");
      const none = (await q<{ id: string }>(m.sql`insert into station_operators(business_id,name,pin_salt,pin_hash,iterations,permissions,admin) values(${businessId},'Agenda','s','h',1,'["agenda.edit"]',false) returning id`))[0].id;
      expect((await m.ops.applyOperation(devB, { id: crypto.randomUUID(), type: "online.fiscal.claim", operatorId: none, data: { appointmentId: id } })).error).toBe("Permesso negato per questo operatore.");
    });
  });

  it("agenda / area cliente: etichetta pagato e da saldare in una query", async () => {
    const id = await pending(1500);
    await m.payments.createCheckoutSession(id, { slug: "x" });
    await payAndWebhook(id);
    const info = (await m.settings.onlinePaymentInfo(businessId, [id])).get(id)!;
    expect(m.settings.onlinePaymentLabel(info)).toBe("Pagato online € 15,00 · Da saldare € 35,00");
    expect((await m.settings.onlinePaymentInfo(crypto.randomUUID(), [id])).size).toBe(0); // altro salone: nulla
  });
});
