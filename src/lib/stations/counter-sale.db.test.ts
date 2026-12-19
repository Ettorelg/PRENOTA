import { afterAll, beforeAll, describe, expect, it } from "vitest";

/** Vendita al banco v10 (sale.quick) sul DB reale (solo con STATION_DB_TEST=1 e DATABASE_URL di sviluppo con l'attività "demo"). */
const run = process.env.STATION_DB_TEST === "1" && Boolean(process.env.DATABASE_URL);

describe.skipIf(!run)("operazione postazione sale.quick (DB)", () => {
  let ctx: { db: typeof import("@/db/client").db; sql: typeof import("drizzle-orm").sql; apply: typeof import("./operations").applyOperation; cash: typeof import("@/modules/reports/application/cash").computeCashSummary;
    device: { id: string; businessId: string; name: string }; admin: string; cashier: string; viewer: string; categoryId: string; productId: string; modules: string | null };
  const op = (type: string, data: Record<string, unknown>, operatorId = ctx.admin, id: string = crypto.randomUUID()) => ctx.apply(ctx.device, { id, type, operatorId, data });
  const stock = async () => Number(((await ctx.db.execute(ctx.sql`select stock from inventory_products where id=${ctx.productId}`)).rows[0] as { stock: number }).stock);
  const today = () => new Date().toISOString().slice(0, 10);

  beforeAll(async () => {
    const { db } = await import("@/db/client");
    const { sql } = await import("drizzle-orm");
    const { applyOperation } = await import("./operations");
    const { computeCashSummary } = await import("@/modules/reports/application/cash");
    const { ensureStationSchema } = await import("./schema");
    await ensureStationSchema();
    const business = (await db.execute(sql`select id, enabled_modules from businesses where slug='demo'`)).rows[0] as { id: string; enabled_modules: string | null };
    const modules = business.enabled_modules;
    const list = (modules ?? "").split(",").map(m => m.trim()).filter(Boolean);
    if (!list.includes("INVENTORY")) await db.execute(sql`update businesses set enabled_modules=${[...list, "INVENTORY"].join(",")} where id=${business.id}`);
    const device = { id: crypto.randomUUID(), businessId: business.id, name: "Test v10" };
    await db.execute(sql`insert into station_devices(id,business_id,name,platform,credential_hash) values(${device.id},${business.id},${device.name},'test','x')`);
    const operator = async (name: string, permissions: string[], admin = false) => ((await db.execute(sql`insert into station_operators(business_id,name,pin_salt,pin_hash,iterations,permissions,admin) values(${business.id},${name},'s','h',1,${JSON.stringify(permissions)},${admin}) returning id`)).rows[0] as { id: string }).id;
    const admin = await operator("Op test v10", [], true), cashier = await operator("Cassa v10", ["cassa.incassa"]), viewer = await operator("Vista v10", ["agenda.view"]);
    ctx = { db, sql, apply: applyOperation, cash: computeCashSummary, device, admin, cashier, viewer, categoryId: crypto.randomUUID(), productId: crypto.randomUUID(), modules };
    expect(await op("product.category.create", { categoryId: ctx.categoryId, name: `Test v10 ${device.id.slice(0, 8)}` })).toMatchObject({ ok: true });
    expect(await op("product.create", { productId: ctx.productId, categoryId: ctx.categoryId, name: "Shampoo test v10", sku: `V10-${device.id.slice(0, 8)}`, price: "12.50", stock: 5, minimum: 1 })).toMatchObject({ ok: true });
  });

  afterAll(async () => {
    if (!ctx) return;
    const { db, sql, device } = ctx;
    await db.execute(sql`delete from counter_sales where business_id=${device.businessId} and sold_by like 'Postazione: Test v10%'`);
    await db.execute(sql`delete from inventory_products where id=${ctx.productId}`);
    await db.execute(sql`delete from inventory_categories where id=${ctx.categoryId}`);
    await db.execute(sql`delete from station_operations where device_id=${device.id}`);
    await db.execute(sql`delete from station_operators where id in (${ctx.admin},${ctx.cashier},${ctx.viewer})`);
    await db.execute(sql`delete from station_devices where id=${device.id}`);
    await db.execute(sql`update businesses set enabled_modules=${ctx.modules} where id=${device.businessId}`);
  });

  it("vende articoli e righe libere: scarico giacenza, movimento VENDITA, incasso nel report", async () => {
    const before = await ctx.cash({ businessId: ctx.device.businessId, timezone: "UTC", from: today(), to: today() });
    const saleId = crypto.randomUUID(), opId = crypto.randomUUID();
    const r = await op("sale.quick", { saleId, method: "CARD", lines: [{ productId: ctx.productId, quantity: 2 }, { description: "Spazzola", quantity: 1, unitPrice: "4.00" }] }, ctx.cashier, opId);
    expect(r).toMatchObject({ ok: true, result: { saleId, total: "29.00", method: "CARD" } });
    expect(await stock()).toBe(3);
    const moves = (await ctx.db.execute(ctx.sql`select quantity, reason from inventory_movements where product_id=${ctx.productId} and reason='VENDITA'`)).rows as { quantity: number }[];
    expect(moves.map(m => Number(m.quantity))).toEqual([-2]);
    // idempotente: stesso id → stessa risposta, nessun nuovo scarico
    expect(await op("sale.quick", { saleId, method: "CARD", lines: [{ productId: ctx.productId, quantity: 2 }] }, ctx.cashier, opId)).toEqual(r);
    expect(await stock()).toBe(3);
    const after = await ctx.cash({ businessId: ctx.device.businessId, timezone: "UTC", from: today(), to: today() });
    expect(Number(after.collected.counterSales.amount) - Number(before.collected.counterSales.amount)).toBeCloseTo(29);
    expect(Number(after.collected.total) - Number(before.collected.total)).toBeCloseTo(29);
  });

  it("riga articolo con unitPrice: vale il prezzo mostrato in cassa (scontrino = totale registrato)", async () => {
    const r = await op("sale.quick", { saleId: crypto.randomUUID(), method: "CASH", lines: [{ productId: ctx.productId, quantity: 1, unitPrice: "9.90" }] });
    expect(r).toMatchObject({ ok: true, result: { total: "9.90", lines: [{ unitPrice: "9.90" }] } });
    expect(await stock()).toBe(2);
    await ctx.db.execute(ctx.sql`update inventory_products set stock=stock+1 where id=${ctx.productId}`);
  });

  it("rifiuta giacenza insufficiente senza effetti", async () => {
    const r = await op("sale.quick", { saleId: crypto.randomUUID(), method: "CASH", lines: [{ description: "Riga", quantity: 1, unitPrice: 1 }, { productId: ctx.productId, quantity: 99 }] });
    expect(r).toMatchObject({ ok: false, retry: false });
    expect((r as { error: string }).error).toContain("giacenza insufficiente");
    expect(await stock()).toBe(3);
  });

  it("permesso cassa.incassa e dati validi richiesti", async () => {
    expect(await op("sale.quick", { saleId: crypto.randomUUID(), method: "CASH", lines: [{ description: "Riga", quantity: 1, unitPrice: 1 }] }, ctx.viewer)).toMatchObject({ ok: false, error: "Permesso negato per questo operatore." });
    expect(await op("sale.quick", { saleId: crypto.randomUUID(), method: "CASH", lines: [] })).toMatchObject({ ok: false, error: "Dati operazione non validi." });
    expect(await op("sale.quick", { saleId: crypto.randomUUID(), method: "CASH", lines: [{ description: "Omaggio", quantity: 1, unitPrice: 0 }] })).toMatchObject({ ok: false, error: "Totale della vendita non valido." });
  });

  it("v11 storno vendita: giacenza ricaricata, storno nel report, una sola volta, permesso cassa.storno", async () => {
    const saleId = crypto.randomUUID(), start = await stock();
    expect(await op("sale.quick", { saleId, method: "CASH", lines: [{ productId: ctx.productId, quantity: 1, unitPrice: "12.50" }] })).toMatchObject({ ok: true });
    expect(await stock()).toBe(start - 1);
    const before = await ctx.cash({ businessId: ctx.device.businessId, timezone: "UTC", from: today(), to: today() });
    expect(await op("sale.void", { saleId, reason: "Prova" }, ctx.cashier)).toMatchObject({ ok: false, error: "Permesso negato per questo operatore." });
    expect(await op("sale.void", { saleId, reason: "x" })).toMatchObject({ ok: false });
    const r = await op("sale.void", { saleId, reason: "Cliente ha cambiato idea" });
    expect(r).toMatchObject({ ok: true, result: { saleId, refundToCustomer: "12.50", restocked: 1 } });
    expect(await stock()).toBe(start);
    const after = await ctx.cash({ businessId: ctx.device.businessId, timezone: "UTC", from: today(), to: today() });
    expect(Number(after.collected.total)).toBeCloseTo(Number(before.collected.total) - 12.5, 2);
    expect(Number(after.collected.reversals)).toBeCloseTo(Number(before.collected.reversals) + 12.5, 2);
    expect(await op("sale.void", { saleId, reason: "Di nuovo" })).toMatchObject({ ok: false, error: "Vendita già stornata." });
    const { stationSnapshot } = await import("./sync");
    const snap = await stationSnapshot(ctx.device.businessId);
    expect(snap.apiVersion).toBeGreaterThanOrEqual(11);
    expect(snap.counterSales.find(x => x.id === saleId)).toMatchObject({ total: "12.50", voidReason: "Cliente ha cambiato idea" });
  });

  it("v11 annulla arrivo: ARRIVED → CONFIRMED solo senza incassi", async () => {
    const [a] = (await ctx.db.execute(ctx.sql`select id from appointments where business_id=${ctx.device.businessId} and status in ('BOOKED','CONFIRMED') and coalesce(amount_paid,0)=0 limit 1`)).rows as { id: string }[];
    if (!a) return;
    const [orig] = (await ctx.db.execute(ctx.sql`select status from appointments where id=${a.id}`)).rows as { status: string }[];
    try {
      expect(await op("appointment.status", { appointmentId: a.id, status: "ARRIVED" })).toMatchObject({ ok: true });
      expect(await op("appointment.status", { appointmentId: a.id, status: "CONFIRMED" })).toMatchObject({ ok: true });
      const [ev] = (await ctx.db.execute(ctx.sql`select from_status, to_status, note from appointment_events where appointment_id=${a.id} order by created_at desc limit 1`)).rows as { from_status: string; to_status: string; note: string }[];
      expect(ev).toMatchObject({ from_status: "ARRIVED", to_status: "CONFIRMED" });
      expect(ev.note).toContain("Arrivo annullato");
      await ctx.db.execute(ctx.sql`update appointments set status='ARRIVED', amount_paid=5 where id=${a.id}`);
      expect(await op("appointment.status", { appointmentId: a.id, status: "CONFIRMED" })).toMatchObject({ ok: false, error: "Arrivo non annullabile: sull'appuntamento c'è già un incasso." });
    } finally {
      await ctx.db.execute(ctx.sql`update appointments set status=${orig.status}, amount_paid=0 where id=${a.id}`);
    }
  });
});
