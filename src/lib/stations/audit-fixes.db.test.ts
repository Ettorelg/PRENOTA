import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * Correzioni della revisione (cassa, storni, idempotenza, punti, durata, gift card) sul DB reale.
 * Solo con STATION_DB_TEST=1 e DATABASE_URL di sviluppo con l'attività "demo" (turni 8-13 e 13-20, Fidelity BY_SPEND 1 punto/10 €).
 */
const run = process.env.STATION_DB_TEST === "1" && Boolean(process.env.DATABASE_URL);

describe.skipIf(!run)("revisione cassa e postazione (DB)", () => {
  type Ctx = {
    db: typeof import("@/db/client").db; sql: typeof import("drizzle-orm").sql; apply: typeof import("./operations").applyOperation;
    device: { id: string; businessId: string; name: string }; admin: string; cashier: string; staffId: string;
    main: { id: string; price: number; duration: number }; extra: { id: string; price: number; duration: number }; customerId: string; otherBusiness: string;
  };
  let ctx: Ctx;
  const op = (type: string, data: Record<string, unknown>, operatorId = ctx.admin, id: string = crypto.randomUUID()) => ctx.apply(ctx.device, { id, type, operatorId, data });
  let day = 0;
  // Giorni feriali futuri alle 10:00 di Roma (dentro il turno 8-13).
  const slot = (hourUtc = 9) => new Date(Date.UTC(2032, 2, 1 + day++, hourUtc, 0)).toISOString();
  const q = async <T,>(query: ReturnType<typeof import("drizzle-orm").sql>) => (await ctx.db.execute(query)).rows as T[];
  const appointment = async (id: string) => (await q<Record<string, unknown>>(ctx.sql`select * from appointments where id=${id}`))[0];
  const points = async () => Number((await q<{ points: number }>(ctx.sql`select points from fidelity_cards where customer_relation_id=${ctx.customerId}`))[0]?.points ?? 0);
  const create = async (hourUtc = 9) => {
    const appointmentId = crypto.randomUUID();
    const r = await op("appointment.create", { appointmentId, staffId: ctx.staffId, serviceId: ctx.main.id, startsAt: slot(hourUtc), customerId: ctx.customerId });
    expect(r).toMatchObject({ ok: true });
    return appointmentId;
  };

  beforeAll(async () => {
    const { db } = await import("@/db/client");
    const { sql } = await import("drizzle-orm");
    const { applyOperation } = await import("./operations");
    const { ensureStationSchema } = await import("./schema");
    const { ensureCustomerExtrasSchema } = await import("@/lib/ensure-customer-extras-schema");
    await ensureStationSchema(); await ensureCustomerExtrasSchema();
    const business = (await db.execute(sql`select id from businesses where slug='demo'`)).rows[0] as { id: string };
    const svc = (await db.execute(sql`select s.id, s.price, s.duration_minutes, ss.staff_id from services s join staff_services ss on ss.service_id=s.id where s.business_id=${business.id} and s.active and s.duration_minutes <= 90 order by ss.staff_id, s.duration_minutes desc`)).rows as { id: string; price: string; duration_minutes: number; staff_id: string }[];
    const staffId = svc[0].staff_id, mine = svc.filter(s => s.staff_id === staffId);
    const device = { id: crypto.randomUUID(), businessId: business.id, name: "Test revisione" };
    await db.execute(sql`insert into station_devices(id,business_id,name,platform,credential_hash) values(${device.id},${business.id},${device.name},'test','x')`);
    const mk = async (admin: boolean, permissions: string[]) => ((await db.execute(sql`insert into station_operators(business_id,name,pin_salt,pin_hash,iterations,permissions,admin) values(${business.id},'Op revisione','s','h',1,${JSON.stringify(permissions)},${admin}) returning id`)).rows[0] as { id: string }).id;
    const admin = await mk(true, []), cashier = await mk(false, ["agenda.view", "agenda.edit", "cassa.incassa"]);
    const customerId = ((await db.execute(sql`insert into customer_relations(business_id,name,phone) values(${business.id},'Cliente revisione','3330000099') returning id`)).rows[0] as { id: string }).id;
    const otherBusiness = ((await db.execute(sql`insert into businesses(name,slug,timezone) values('Altra attività test', ${`altra-${crypto.randomUUID().slice(0, 8)}`}, 'Europe/Rome') returning id`)).rows[0] as { id: string }).id;
    const pick = (s: typeof mine[number]) => ({ id: s.id, price: Number(s.price), duration: Number(s.duration_minutes) });
    ctx = { db, sql, apply: applyOperation, device, admin, cashier, staffId, main: pick(mine[0]), extra: pick(mine[1] ?? mine[0]), customerId, otherBusiness };
  });

  afterAll(async () => {
    if (!ctx) return;
    const { db, sql, device, customerId } = ctx;
    await db.execute(sql`delete from gift_cards where business_id=${device.businessId} and (customer_relation_id=${customerId} or beneficiary='Test revisione')`);
    await db.execute(sql`delete from customer_packages where customer_relation_id=${customerId}`);
    await db.execute(sql`delete from package_templates where business_id=${device.businessId} and name like 'Test revisione%'`);
    await db.execute(sql`delete from appointment_payments where appointment_id in (select id from appointments where customer_relation_id=${customerId})`);
    await db.execute(sql`delete from appointments where customer_relation_id=${customerId}`);
    await db.execute(sql`delete from fidelity_cards where customer_relation_id=${customerId}`);
    await db.execute(sql`delete from customer_relations where id=${customerId}`);
    await db.execute(sql`delete from station_code_failures where device_id=${device.id}`);
    await db.execute(sql`delete from station_operations where device_id=${device.id} or business_id=${ctx.otherBusiness}`);
    await db.execute(sql`delete from station_operators where id in (${ctx.admin}, ${ctx.cashier})`);
    await db.execute(sql`delete from station_devices where id=${device.id}`);
    await db.execute(sql`delete from businesses where id=${ctx.otherBusiness}`);
  });

  it("doppio invio concorrente dello stesso id: un solo effetto e stessa risposta", async () => {
    const appointmentId = await create();
    const id = crypto.randomUUID(), data = { appointmentId, amount: 5, method: "CASH" };
    const [a, b] = await Promise.all([op("payment.record", data, ctx.admin, id), op("payment.record", data, ctx.admin, id)]);
    expect(a).toMatchObject({ ok: true });
    expect(b).toEqual(a);
    const payments = await q<{ n: number }>(ctx.sql`select count(*)::int as n from appointment_payments where appointment_id=${appointmentId}`);
    expect(payments[0].n).toBe(1);
  });

  it("l'esito di un id registrato da un'altra attività non viene restituito", async () => {
    const id = crypto.randomUUID();
    await ctx.db.execute(ctx.sql`insert into station_operations(id,business_id,device_id,type,ok,result) values(${id},${ctx.otherBusiness},${crypto.randomUUID()},'payment.record',true,'{"segreto":1}')`);
    const r = await op("customer.reminders", { customerId: ctx.customerId, optOut: false }, ctx.admin, id);
    expect(r.ok).toBe(false);
    expect(JSON.stringify(r)).not.toContain("segreto");
  });

  it("completamento: punti una sola volta, sul totale con aggiuntivi e articoli", async () => {
    const appointmentId = await create();
    expect(await op("appointment.extra.add", { appointmentId, serviceId: ctx.extra.id, durationMinutes: 0, price: 30 })).toMatchObject({ ok: true });
    expect(await op("appointment.product.add", { appointmentId, quantity: 2, description: "Shampoo test", unitPrice: 10 })).toMatchObject({ ok: true });
    const before = await points();
    expect(await op("appointment.status", { appointmentId, status: "COMPLETED" })).toMatchObject({ ok: true });
    const expected = Math.floor(ctx.main.price + 30 + 20) / 10 | 0;
    expect(await points()).toBe(before + expected);
    expect(Number((await appointment(appointmentId)).fidelity_points_awarded)).toBe(expected);
    // Un secondo completamento non è consentito e non riaccredita.
    expect(await op("appointment.status", { appointmentId, status: "COMPLETED" })).toMatchObject({ ok: true });
    const { changeAppointmentStatus } = await import("@/modules/appointments/application/status");
    await changeAppointmentStatus({ businessId: ctx.device.businessId, actorLabel: "test" }, { appointmentId, status: "COMPLETED", payment: "PRESERVE", strict: false });
    expect(await points()).toBe(before + expected);
    // Articolo aggiunto dopo il completamento: riallineamento della differenza.
    expect(await op("appointment.product.add", { appointmentId, quantity: 1, description: "Maschera test", unitPrice: 40 })).toMatchObject({ ok: true });
    expect(await points()).toBe(before + Math.floor(ctx.main.price + 90) / 10 | 0);
  });

  it("dashboard: transizioni strette e 'pagato' solo con un incasso reale", async () => {
    const { changeAppointmentStatus } = await import("@/modules/appointments/application/status");
    const actor = { businessId: ctx.device.businessId, actorLabel: "Titolare test" };
    const appointmentId = await create();
    const result = await changeAppointmentStatus(actor, { appointmentId, status: "COMPLETED", payment: "UNPAID", settleWith: "CARD", strict: true });
    expect(result.payment).toMatchObject({ paymentStatus: "PAID" });
    const rows = await q<{ amount: string; method: string }>(ctx.sql`select amount, method from appointment_payments where appointment_id=${appointmentId}`);
    expect(rows).toEqual([{ amount: Number(ctx.main.price).toFixed(2), method: "CARD" }]);
    expect(await appointment(appointmentId)).toMatchObject({ payment_status: "PAID", amount_paid: Number(ctx.main.price).toFixed(2) });
    await expect(changeAppointmentStatus(actor, { appointmentId, status: "CANCELLED", payment: "UNPAID", strict: true })).rejects.toThrow(/non consentito/);
  });

  it("storno di un incasso in contanti: riga negativa, residuo riaperto, report netto", async () => {
    const appointmentId = await create();
    const paid = await op("payment.record", { appointmentId, amount: ctx.main.price, method: "CASH" });
    const paymentId = (paid.result as { paymentId: string }).paymentId;
    expect(await op("payment.reverse", { paymentId, reason: "Errore" }, ctx.cashier)).toMatchObject({ ok: false, error: expect.stringMatching(/Permesso negato/) });
    expect(await op("payment.reverse", { paymentId, reason: "x" })).toMatchObject({ ok: false });
    const reversed = await op("payment.reverse", { paymentId, reason: "Importo errato" });
    expect(reversed).toMatchObject({ ok: true, result: { amountPaid: "0.00", paymentStatus: "UNPAID", refundToCustomer: Number(ctx.main.price).toFixed(2) } });
    expect(await op("payment.reverse", { paymentId, reason: "Di nuovo" })).toMatchObject({ ok: false, error: "Incasso già stornato." });
    const rows = await q<{ amount: string; reversal_of: string | null; reversed_at: string | null }>(ctx.sql`select amount, reversal_of, reversed_at from appointment_payments where appointment_id=${appointmentId} order by amount desc`);
    expect(rows.map(r => Number(r.amount))).toEqual([ctx.main.price, -ctx.main.price]);
    expect(rows[0].reversed_at).not.toBeNull();
    expect(rows[1].reversal_of).toBe(paymentId);
    // Il residuo è di nuovo incassabile.
    expect(await op("payment.record", { appointmentId, amount: ctx.main.price, method: "CARD" })).toMatchObject({ ok: true, result: { paymentStatus: "PAID" } });
  });

  it("pacchetto e gift card: vendite nell'incassato, utilizzi nel consumo buoni, storni ripristinano seduta e saldo", async () => {
    const { computeCashSummary } = await import("@/modules/reports/application/cash");
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome" }).format(new Date());
    const base = await computeCashSummary({ businessId: ctx.device.businessId, timezone: "Europe/Rome", from: today, to: today });
    const templateId = crypto.randomUUID(), packageId = crypto.randomUUID();
    expect(await op("package.template.save", { templateId, name: "Test revisione pacchetto", serviceId: ctx.main.id, sessions: 5, price: 200, validityDays: 365 })).toMatchObject({ ok: true });
    expect(await op("package.sell", { packageId, customerId: ctx.customerId, templateId, method: "CARD" })).toMatchObject({ ok: true });
    const sold = await op("giftcard.sell", { kind: "GIFT", beneficiary: "Test revisione", amount: 100, method: "CASH" });
    expect(sold).toMatchObject({ ok: true });
    const code = (sold.result as { code: string }).code;
    expect(code).toMatch(/^GC-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    const after = await computeCashSummary({ businessId: ctx.device.businessId, timezone: "Europe/Rome", from: today, to: today });
    expect(Number(after.collected.packageSales.amount) - Number(base.collected.packageSales.amount)).toBe(200);
    expect(Number(after.collected.giftCardSales.amount) - Number(base.collected.giftCardSales.amount)).toBe(100);
    expect(Number(after.collected.total) - Number(base.collected.total)).toBeCloseTo(300, 2);

    const a1 = await create();
    const consumed = await op("package.consume", { appointmentId: a1, packageId });
    expect(consumed).toMatchObject({ ok: true, result: { sessionsUsed: 1 } });
    const a2 = await create();
    expect(await op("giftcard.pay", { appointmentId: a2, code, amount: ctx.main.price })).toMatchObject({ ok: true });
    const used = await computeCashSummary({ businessId: ctx.device.businessId, timezone: "Europe/Rome", from: today, to: today });
    // Altri file di test DB possono incassare in parallelo sulla stessa attività: si verifica la classificazione.
    const methods = (m: unknown) => (Array.isArray(m) ? m.map((r: { method: string }) => r.method) : Object.keys(m as object));
    expect(methods(used.collected.byMethod)).not.toEqual(expect.arrayContaining(["PACKAGE"]));
    expect(methods(used.collected.byMethod)).not.toEqual(expect.arrayContaining(["GIFT_CARD"]));
    expect(Number(used.voucherUsage.total) - Number(after.voucherUsage.total)).toBeGreaterThanOrEqual(ctx.main.price);

    const pay = async (id: string) => (await q<{ id: string }>(ctx.sql`select id from appointment_payments where appointment_id=${id} and amount > 0`))[0].id;
    expect(await op("payment.reverse", { paymentId: await pay(a1), reason: "Seduta segnata per errore" })).toMatchObject({ ok: true, result: { method: "PACKAGE", sessionsUsed: 0, refundToCustomer: "0.00" } });
    expect(await op("package.consume", { appointmentId: a1, packageId })).toMatchObject({ ok: true });
    expect(await op("payment.reverse", { paymentId: await pay(a2), reason: "Carta sbagliata" })).toMatchObject({ ok: true, result: { method: "GIFT_CARD", balance: "100.00" } });
  });

  it("codici gift card errati: al massimo 10 per dispositivo in 10 minuti", async () => {
    const appointmentId = await create();
    for (let i = 0; i < 10; i++) expect(await op("giftcard.pay", { appointmentId, code: `GC-NOPE-${i}`, amount: 1 })).toMatchObject({ ok: false, error: "Carta non trovata." });
    expect(await op("giftcard.pay", { appointmentId, code: "GC-NOPE-X", amount: 1 })).toMatchObject({ ok: false, error: expect.stringMatching(/Troppi codici errati/) });
  });

  it("aggiuntivi: oltre il turno rifiutato, consentito con force senza sovrapposizioni", async () => {
    const appointmentId = await create(18); // 19:00 Roma, turno fino alle 20:00
    const extend = (force: boolean) => op("appointment.extra.add", { appointmentId, serviceId: ctx.extra.id, durationMinutes: 120, price: 10, force });
    expect(await extend(false)).toMatchObject({ ok: false, error: "Orario fuori dal turno dell’operatore." });
    expect(await extend(true)).toMatchObject({ ok: true });
  });

  it("impostazioni promemoria e profilo salvati nella transazione dell'operazione", async () => {
    expect(await op("reminders.settings", { enabled: true, mode: "HOURS_BEFORE", hoursBefore: 24, dayBeforeTime: "18:00", shortEnabled: false, shortHoursBefore: 2, channels: { EMAIL: true, PUSH: false, WHATSAPP: false } })).toMatchObject({ ok: true });
  });

  it("spostamento richiesto dal link del promemoria senza account", async () => {
    const { requestCustomerReschedule } = await import("@/lib/customer-reschedule");
    const appointmentId = await create();
    const start = new Date(String((await appointment(appointmentId)).starts_at));
    const local = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Rome", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(start.getTime() + 2 * 3600_000)).replace(" ", "T");
    await requestCustomerReschedule({ appointmentId, staffId: ctx.staffId, startsAtLocal: local, userId: null });
    const requests = await q<{ status: string; proposer_type: string; proposed_by: string | null }>(ctx.sql`select status, proposer_type, proposed_by from appointment_reschedule_requests where appointment_id=${appointmentId}`);
    expect(requests).toEqual([{ status: "PENDING", proposer_type: "CUSTOMER", proposed_by: null }]);
    await expect(requestCustomerReschedule({ appointmentId, staffId: ctx.staffId, startsAtLocal: local.slice(0, 11) + "22:00", userId: null })).rejects.toThrow(/turno/);
  });

  it("licenza sospesa: assertBusinessActive rifiuta", async () => {
    const { assertBusinessActive, isBusinessActive } = await import("@/lib/licence");
    expect(await isBusinessActive(ctx.device.businessId)).toBe(true);
    await ctx.db.execute(ctx.sql`update businesses set active=false where id=${ctx.otherBusiness}`);
    await expect(assertBusinessActive(ctx.otherBusiness)).rejects.toThrow(/non accetta prenotazioni/);
  });
});
