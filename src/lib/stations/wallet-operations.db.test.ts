import { afterAll, beforeAll, describe, expect, it } from "vitest";

/** Operazioni v6 sul DB reale (solo con STATION_DB_TEST=1 e DATABASE_URL di sviluppo con l'attività "demo" e almeno 2 servizi abilitati allo stesso operatore). */
const run = process.env.STATION_DB_TEST === "1" && Boolean(process.env.DATABASE_URL);

describe.skipIf(!run)("operazioni postazione v6 (DB)", () => {
  let ctx: { db: typeof import("@/db/client").db; sql: typeof import("drizzle-orm").sql; apply: typeof import("./operations").applyOperation; snapshot: typeof import("./sync").stationSnapshot; history: typeof import("./customer-history").stationCustomerHistory;
    device: { id: string; businessId: string; name: string }; admin: string; staffId: string; main: { id: string; price: number; duration: number }; extra: { id: string; price: number; duration: number }; customerId: string };
  const op = (type: string, data: Record<string, unknown>, operatorId = ctx.admin) => ctx.apply(ctx.device, { id: crypto.randomUUID(), type, operatorId, data });
  let day = 0;
  const slot = () => new Date(Date.UTC(2031, 0, 6 + day++, 9, 0)).toISOString();

  beforeAll(async () => {
    const { db } = await import("@/db/client");
    const { sql } = await import("drizzle-orm");
    const { applyOperation } = await import("./operations");
    const { stationSnapshot } = await import("./sync");
    const { stationCustomerHistory } = await import("./customer-history");
    const { ensureStationSchema } = await import("./schema");
    await ensureStationSchema();
    const business = (await db.execute(sql`select id from businesses where slug='demo'`)).rows[0] as { id: string };
    const svc = (await db.execute(sql`select s.id, s.price, s.duration_minutes, ss.staff_id from services s join staff_services ss on ss.service_id=s.id where s.business_id=${business.id} and s.active order by ss.staff_id, s.duration_minutes desc`)).rows as { id: string; price: string; duration_minutes: number; staff_id: string }[];
    const staffId = svc[0].staff_id, mine = svc.filter(s => s.staff_id === staffId);
    const device = { id: crypto.randomUUID(), businessId: business.id, name: "Test v6" };
    await db.execute(sql`insert into station_devices(id,business_id,name,platform,credential_hash) values(${device.id},${business.id},${device.name},'test','x')`);
    const admin = ((await db.execute(sql`insert into station_operators(business_id,name,pin_salt,pin_hash,iterations,permissions,admin) values(${business.id},'Op test v6','s','h',1,'[]',true) returning id`)).rows[0] as { id: string }).id;
    const customerId = ((await db.execute(sql`insert into customer_relations(business_id,name,phone) values(${business.id},'Cliente Test v6','3330000006') returning id`)).rows[0] as { id: string }).id;
    const pick = (s: typeof mine[number]) => ({ id: s.id, price: Number(s.price), duration: Number(s.duration_minutes) });
    ctx = { db, sql, apply: applyOperation, snapshot: stationSnapshot, history: stationCustomerHistory, device, admin, staffId, main: pick(mine[0]), extra: pick(mine[1]), customerId };
  });

  afterAll(async () => {
    if (!ctx) return;
    const { db, sql, device, customerId } = ctx;
    await db.execute(sql`delete from gift_cards where business_id=${device.businessId} and (customer_relation_id=${customerId} or beneficiary='Test v6')`);
    await db.execute(sql`delete from customer_packages where customer_relation_id=${customerId}`);
    await db.execute(sql`delete from package_templates where business_id=${device.businessId} and name like 'Test v6%'`);
    await db.execute(sql`delete from appointments where customer_relation_id=${customerId}`);
    await db.execute(sql`delete from customer_relations where id=${customerId}`);
    await db.execute(sql`delete from customer_tech_types where business_id=${device.businessId}`);
    await db.execute(sql`delete from station_operations where device_id=${device.id}`);
    await db.execute(sql`delete from station_operators where id=${ctx.admin}`);
    await db.execute(sql`delete from station_devices where id=${device.id}`);
  });

  const create = async (extras: Record<string, unknown>[]) => {
    const appointmentId = crypto.randomUUID();
    const r = await op("appointment.create", { appointmentId, staffId: ctx.staffId, serviceId: ctx.main.id, startsAt: slot(), customerId: ctx.customerId, extras });
    return { r, appointmentId };
  };
  const appointment = async (id: string) => (await ctx.db.execute(ctx.sql`select starts_at, ends_at, duration_minutes, amount_paid, payment_status, status from appointments where id=${id}`)).rows[0] as Record<string, unknown> | undefined;

  it("appointment.create con più servizi: durata e prezzo sommati in una transazione", async () => {
    const { r, appointmentId } = await create([{ serviceId: ctx.extra.id }]);
    expect(r).toMatchObject({ ok: true });
    const a = await appointment(appointmentId);
    expect(Number(a!.duration_minutes)).toBe(ctx.main.duration + ctx.extra.duration);
    expect((new Date(String(a!.ends_at)).getTime() - new Date(String(a!.starts_at)).getTime()) / 60000).toBe(ctx.main.duration + ctx.extra.duration);
    const snap = await ctx.snapshot(ctx.device.businessId);
    expect(snap.apiVersion).toBeGreaterThanOrEqual(6);
  });

  it("se un servizio aggiuntivo fallisce non viene creato nulla", async () => {
    const { r, appointmentId } = await create([{ serviceId: ctx.extra.id }, { serviceId: crypto.randomUUID() }]);
    expect(r).toMatchObject({ ok: false, retry: false });
    expect(r.error).toMatch(/Nessun appuntamento creato|nessun appuntamento creato/);
    expect(await appointment(appointmentId)).toBeUndefined();
  });

  it("avviso cliente e scheda tecnica", async () => {
    expect(await op("customer.update", { customerId: ctx.customerId, alert: "Allergica al PPD" })).toMatchObject({ ok: true });
    const entryId = crypto.randomUUID();
    expect(await op("customer.tech.save", { entryId, customerId: ctx.customerId, type: "Colore", date: "2026-12-01", text: "7.1 + 20 vol" })).toMatchObject({ ok: true });
    expect(await op("customer.tech.save", { entryId, customerId: ctx.customerId, type: "Colore", date: "2026-12-02", text: "7.1 + 30 vol" })).toMatchObject({ ok: true });
    let h = await ctx.history(ctx.device.businessId, ctx.customerId);
    expect(h!.customer.alert).toBe("Allergica al PPD");
    expect(h!.techTypes).toContain("Allergie e sensibilità");
    expect(h!.techEntries).toEqual([expect.objectContaining({ id: entryId, type: "Colore", date: "2026-12-02", text: "7.1 + 30 vol" })]);
    expect(await op("customer.tech.types", { names: ["Colore", "Tecnica eseguita"] })).toMatchObject({ ok: true });
    expect((await ctx.snapshot(ctx.device.businessId)).techTypes).toEqual(["Colore", "Tecnica eseguita"]);
    expect(await op("customer.tech.delete", { entryId })).toMatchObject({ ok: true });
    h = await ctx.history(ctx.device.businessId, ctx.customerId);
    expect(h!.techEntries).toEqual([]);
    expect((await ctx.snapshot(ctx.device.businessId)).customers.find(c => c.id === ctx.customerId)?.alert).toBe("Allergica al PPD");
  });

  it("pacchetto: vendita, consumo seduta e incasso del resto", async () => {
    const templateId = crypto.randomUUID();
    expect(await op("package.template.save", { templateId, name: "Test v6 pacchetto", serviceId: ctx.main.id, sessions: 2, price: ctx.main.price * 1.5, validityDays: 180 })).toMatchObject({ ok: true });
    const sold = await op("package.sell", { customerId: ctx.customerId, templateId, method: "CARD" });
    expect(sold).toMatchObject({ ok: true, result: { sessions: 2, receiptAtSale: true } });
    const { appointmentId } = await create([{ serviceId: ctx.extra.id }]);
    const used = await op("package.consume", { appointmentId });
    expect(used).toMatchObject({ ok: true, result: { sessionsUsed: 1, sessionsTotal: 2, covered: ctx.main.price.toFixed(2) } });
    expect(await op("package.consume", { appointmentId })).toMatchObject({ ok: false, error: "Seduta di pacchetto già usata per questo appuntamento." });
    expect((await appointment(appointmentId))!.payment_status).toBe("PARTIALLY_PAID");
    expect(await op("payment.record", { appointmentId, amount: ctx.extra.price, method: "CASH" })).toMatchObject({ ok: true, result: { paymentStatus: "PAID" } });
    const { appointmentId: second } = await create([]);
    expect(await op("package.consume", { appointmentId: second })).toMatchObject({ ok: true, result: { sessionsUsed: 2 } });
    const { appointmentId: third } = await create([]);
    expect(await op("package.consume", { appointmentId: third })).toMatchObject({ ok: false, error: "Nessun pacchetto valido per questo servizio." });
  });

  it("gift card: vendita, riscatto parziale, niente conto diviso o acconto", async () => {
    const sold = await op("giftcard.sell", { kind: "GIFT", beneficiary: "Test v6", amount: 200, method: "CASH", validityDays: 365 });
    expect(sold).toMatchObject({ ok: true, result: { balance: "200.00", fiscalReceipt: false } });
    const code = (sold.result as { code: string }).code;
    const { appointmentId } = await create([{ serviceId: ctx.extra.id }]);
    const total = ctx.main.price + ctx.extra.price;
    expect(await op("giftcard.pay", { appointmentId, code, amount: total - 1 })).toMatchObject({ ok: false });
    const paid = await op("giftcard.pay", { appointmentId, code: code.toLowerCase(), amount: total });
    expect(paid).toMatchObject({ ok: true, result: { balance: (200 - total).toFixed(2), payment: { paymentStatus: "PAID" } } });
    const { appointmentId: deposit } = await create([]);
    expect(await op("payment.record", { appointmentId: deposit, amount: 5, method: "CASH" })).toMatchObject({ ok: true });
    expect(await op("giftcard.pay", { appointmentId: deposit, code, amount: ctx.main.price - 5 })).toMatchObject({ ok: false, error: expect.stringMatching(/acconto/) });
    const prepaid = await op("giftcard.sell", { kind: "PREPAID", amount: 50, method: "CARD" });
    expect(prepaid).toMatchObject({ ok: false, error: "La prepagata va intestata a un cliente." });
    const h = await ctx.history(ctx.device.businessId, ctx.customerId);
    expect(h!.wallet.packages.length).toBe(1);
  });
});
