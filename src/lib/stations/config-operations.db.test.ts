import { afterAll, beforeAll, describe, expect, it } from "vitest";

/** Operazioni di configurazione v5 sul DB reale (solo con STATION_DB_TEST=1 e DATABASE_URL di sviluppo con l'attività "demo"). */
const run = process.env.STATION_DB_TEST === "1" && Boolean(process.env.DATABASE_URL);

describe.skipIf(!run)("operazioni postazione v5 (DB)", () => {
  let ctx: { db: typeof import("@/db/client").db; sql: typeof import("drizzle-orm").sql; apply: typeof import("./operations").applyOperation; snapshot: typeof import("./sync").stationSnapshot;
    device: { id: string; businessId: string; name: string }; admin: string; plain: string; before: Record<string, unknown>; fiscal: Record<string, unknown> | undefined };
  const op = (type: string, operatorId: string, data: Record<string, unknown>) => ctx.apply(ctx.device, { id: crypto.randomUUID(), type, operatorId, data });

  beforeAll(async () => {
    const { db } = await import("@/db/client");
    const { sql } = await import("drizzle-orm");
    const { applyOperation } = await import("./operations");
    const { stationSnapshot } = await import("./sync");
    const { ensureStationSchema } = await import("./schema");
    const { ensureBusinessProfileSchema } = await import("@/lib/ensure-business-profile-schema");
    await ensureStationSchema(); await ensureBusinessProfileSchema();
    const before = (await db.execute(sql`select * from businesses where slug='demo'`)).rows[0] as Record<string, unknown>;
    const businessId = String(before.id);
    const fiscal = (await db.execute(sql`select * from station_fiscal_settings where business_id=${businessId}`)).rows[0] as Record<string, unknown> | undefined;
    const device = { id: crypto.randomUUID(), businessId, name: "Test v5" };
    await db.execute(sql`insert into station_devices(id,business_id,name,platform,credential_hash) values(${device.id},${businessId},${device.name},'test','x')`);
    const mk = async (admin: boolean) => ((await db.execute(sql`insert into station_operators(business_id,name,pin_salt,pin_hash,iterations,permissions,admin) values(${businessId},'Op test v5','s','h',1,'["agenda.view","cassa.fiscale"]',${admin}) returning id`)).rows[0] as { id: string }).id;
    ctx = { db, sql, apply: applyOperation, snapshot: stationSnapshot, device, admin: await mk(true), plain: await mk(false), before, fiscal };
  });

  afterAll(async () => {
    if (!ctx) return;
    const { db, sql, before, device } = ctx;
    await db.execute(sql`update businesses set name=${before.name}, address=${before.address}, city=${before.city}, postal_code=${before.postal_code}, phone=${before.phone}, email=${before.email}, description=${before.description}, website=${before.website}, instagram=${before.instagram}, logo_key=${before.logo_key}, cover_key=${before.cover_key}, gallery_keys=${before.gallery_keys}, enabled_modules=${before.enabled_modules}, business_type=${before.business_type} where id=${device.businessId}`);
    if (ctx.fiscal) { const f = ctx.fiscal; await db.execute(sql`update station_fiscal_settings set model=${f.model}, host=${f.host}, port=${f.port}, vat_code=${f.vat_code}, verified=${f.verified} where business_id=${device.businessId}`); }
    else await db.execute(sql`delete from station_fiscal_settings where business_id=${device.businessId}`);
    await db.execute(sql`delete from station_operations where device_id=${device.id}`);
    await db.execute(sql`delete from station_operators where business_id=${device.businessId} and name='Op test v5'`);
    await db.execute(sql`delete from station_devices where id=${device.id}`);
  });

  it("solo gli amministratori configurano", async () => {
    for (const [type, data] of [["fiscal.settings", { model: "AXON_DADO", host: "10.0.0.9" }], ["business.modules", { modules: [] }], ["business.profile", { name: "Hack" }]] as const) {
      const r = await op(type, ctx.plain, data);
      expect(r).toMatchObject({ ok: false, retry: false, error: "Operazione riservata agli operatori amministratori." });
    }
  });

  it("fiscal.settings salva e la sync lo restituisce", async () => {
    expect(await op("fiscal.settings", ctx.admin, { model: "AXON_DADO", host: "192.168.1.77", port: 8080, vatCode: "2", verified: true })).toMatchObject({ ok: true });
    expect((await ctx.snapshot(ctx.device.businessId)).fiscal).toMatchObject({ model: "AXON_DADO", host: "192.168.1.77", port: 8080, vatCode: "2", verified: true });
    expect(await op("fiscal.settings", ctx.admin, { model: "EPSON" })).toMatchObject({ ok: false, error: "Dati operazione non validi." });
  });

  it("business.modules aggiorna i moduli (magazzino incluso nella sync)", async () => {
    expect(await op("business.modules", ctx.admin, { modules: ["STAFF", "FIDELITY"] })).toMatchObject({ ok: true, result: { modules: ["STAFF", "FIDELITY"] } });
    const snap = await ctx.snapshot(ctx.device.businessId);
    expect(snap.modules.enabled).toEqual(["STAFF", "FIDELITY"]);
    expect(snap.inventory.enabled).toBe(false);
    expect(await op("business.modules", ctx.admin, { modules: ["WHATSAPP"] })).toMatchObject({ ok: false });
  });

  it("business.profile salva i dati pubblici e accetta solo immagini dell'attività", async () => {
    const prefix = `businesses/${ctx.device.businessId}/`;
    const r = await op("business.profile", ctx.admin, { name: "Salone Test", city: "Roma", email: "", description: "Descrizione", logoKey: `${prefix}logo.jpg`, coverKey: null, galleryKeys: [`${prefix}a.jpg`, `${prefix}b.jpg`, `${prefix}a.jpg`] });
    expect(r).toMatchObject({ ok: true });
    const snap = await ctx.snapshot(ctx.device.businessId);
    expect(snap.profile).toMatchObject({ name: "Salone Test", city: "Roma", email: null, logoKey: `${prefix}logo.jpg`, coverKey: null, galleryKeys: [`${prefix}a.jpg`, `${prefix}b.jpg`] });
    expect(await op("business.profile", ctx.admin, { name: "Salone Test", logoKey: "businesses/00000000-0000-4000-8000-000000000000/x.jpg" })).toMatchObject({ ok: false });
    expect(await op("business.profile", ctx.admin, { name: "X" })).toMatchObject({ ok: false });
    expect(await op("business.profile", ctx.admin, { name: "Salone", email: "non-email" })).toMatchObject({ ok: false });
  });
});
