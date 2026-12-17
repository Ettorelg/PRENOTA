import { afterAll, beforeAll, describe, expect, it } from "vitest";

/** Query aggregata della dashboard super-admin sul DB reale (solo con ADMIN_DB_TEST=1). */
const run = process.env.ADMIN_DB_TEST === "1" && Boolean(process.env.DATABASE_URL);

describe.skipIf(!run)("panoramica super-admin (DB)", () => {
  let m: { db: typeof import("@/db/client").db; sql: typeof import("drizzle-orm").sql; overview: typeof import("./overview") };
  let id = "";
  const suffix = crypto.randomUUID().slice(0, 8);
  beforeAll(async () => {
    m = { db: (await import("@/db/client")).db, sql: (await import("drizzle-orm")).sql, overview: await import("./overview") };
    await m.overview.loadAdminOverview();
    const { db, sql } = m;
    id = ((await db.execute(sql`insert into businesses(name,slug) values(${`Admin test ${suffix}`},${`admin-test-${suffix}`}) returning id`)).rows[0] as { id: string }).id;
    await db.execute(sql`insert into business_subscriptions(business_id,status,source,billing_interval) values(${id},'active','stripe','month')`);
    await db.execute(sql`insert into station_devices(id,business_id,name,platform,credential_hash,last_seen_at) values(gen_random_uuid(),${id},'A','android','x',now()),(gen_random_uuid(),${id},'B','android','x',now()-interval '3 days'),(gen_random_uuid(),${id},'C','android','x',null)`);
    await db.execute(sql`update station_devices set revoked_at=now() where business_id=${id} and name='C'`);
  });
  afterAll(async () => { if (id) await m.db.execute(m.sql`delete from businesses where id=${id}`); });

  it("conta postazioni online/attive in una sola query", async () => {
    const { rows } = await m.overview.loadAdminOverview();
    const row = rows.find(r => r.id === id)!;
    expect(row).toMatchObject({ status: "active", stationsActive: 1, stationsTotal: 2, staff: 0, appointments30: 0, billingInterval: "month" });
    expect(row.lastActivity).not.toBeNull();
  });
});
