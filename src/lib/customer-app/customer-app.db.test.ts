import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/** Ricerca saloni e riepilogo cliente sul DB reale (solo con STATION_DB_TEST=1). */
const run = process.env.STATION_DB_TEST === "1" && Boolean(process.env.DATABASE_URL);
const tag = crypto.randomUUID().slice(0, 8);

const sessionMock = vi.hoisted(() => ({ current: null as null | { user: { id: string; email: string; emailVerified: boolean } } }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@/lib/auth", () => ({ auth: { api: { getSession: async () => sessionMock.current } } }));

describe.skipIf(!run)("app clienti (DB)", () => {
  let db: typeof import("@/db/client").db, sql: typeof import("drizzle-orm").sql;
  let dir: typeof import("./directory"), summary: typeof import("./summary");
  const ids = { visible: "", hidden: "", suspended: "", userA: "", userB: "" };

  beforeAll(async () => {
    ({ db } = await import("@/db/client")); ({ sql } = await import("drizzle-orm"));
    dir = await import("./directory"); summary = await import("./summary");
    await (await import("./schema")).ensureCustomerAppSchema();
    const one = async (q: ReturnType<typeof sql>) => String(((await db.execute(q)).rows[0] as { id: string }).id);
    const biz = (name: string, city: string, active: boolean, listed: boolean) => one(sql`insert into businesses(name,slug,city,active,listed_in_search,business_category) values(${name},${`${tag}-${name.toLowerCase().replace(/\W+/g, "-")}`},${city},${active},${listed},'NAILS') returning id`);
    ids.visible = await biz(`Zeta Nails ${tag}`, `Trapani${tag}`, true, true);
    ids.hidden = await biz(`Zeta Nascosto ${tag}`, `Trapani${tag}`, true, false);
    ids.suspended = await biz(`Zeta Sospeso ${tag}`, `Trapani${tag}`, false, true);
    ids.userA = await one(sql`insert into users(email,name,email_verified) values(${`a-${tag}@test.it`},'Cliente A',true) returning id`);
    ids.userB = await one(sql`insert into users(email,name,email_verified) values(${`b-${tag}@test.it`},'Cliente B',true) returning id`);
    const loc = await one(sql`insert into locations(business_id,name,timezone) values(${ids.visible},'Sede','Europe/Rome') returning id`);
    const staff = await one(sql`insert into staff_members(business_id,location_id,name) values(${ids.visible},${loc},'Anna') returning id`);
    const cat = await one(sql`insert into service_categories(business_id,name) values(${ids.visible},'Unghie') returning id`);
    const svc = await one(sql`insert into services(business_id,category_id,name,duration_minutes,price) values(${ids.visible},${cat},'Semipermanente',45,30) returning id`);
    for (const [user, label] of [[ids.userA, "A"], [ids.userB, "B"]] as const) {
      const cr = await one(sql`insert into customer_relations(business_id,user_id,name,email) values(${ids.visible},${user},${`Cliente ${label}`},${`${label.toLowerCase()}-${tag}@test.it`}) returning id`);
      const start = new Date(Date.now() + (label === "A" ? 1 : 2) * 86_400_000);
      await db.execute(sql`insert into appointments(business_id,location_id,staff_id,service_id,customer_relation_id,duration_minutes,service_name,starts_at,ends_at,timezone,price,status,idempotency_key) values(${ids.visible},${loc},${staff},${svc},${cr},45,${`Servizio ${label}`},${start},${new Date(start.getTime() + 2_700_000)},'Europe/Rome',30,'BOOKED',${crypto.randomUUID()})`);
      await db.execute(sql`insert into fidelity_cards(business_id,customer_relation_id,card_number,points) values(${ids.visible},${cr},${`${tag}${label}`},${label === "A" ? 7 : 99})`);
      await db.execute(sql`insert into gift_cards(business_id,kind,code,customer_relation_id,initial_amount,balance,payment_method) values(${ids.visible},'GIFT',${`G${tag}${label}`},${cr},50,${label === "A" ? 20 : 45},'CASH')`);
    }
    // Il cliente A ha anche una scheda presso il salone sospeso: non deve comparire.
    await db.execute(sql`insert into customer_relations(business_id,user_id,name) values(${ids.suspended},${ids.userA},'Cliente A')`);
  });

  afterAll(async () => {
    if (!db) return;
    await db.execute(sql`delete from businesses where id in (${ids.visible}, ${ids.hidden}, ${ids.suspended})`);
    await db.execute(sql`delete from users where id in (${ids.userA}, ${ids.userB})`);
  });

  it("ricerca: solo saloni con licenza attiva e visibili", async () => {
    const byCity = await dir.searchSalons(`trapani${tag}`);
    expect(byCity.map(s => s.name)).toEqual([`Zeta Nails ${tag}`]);
    expect(byCity[0]).toMatchObject({ color: "#c9184a", icon: `/s/${byCity[0].slug}/icon/192` });
    expect(await dir.searchSalons(`Nascosto ${tag}`)).toEqual([]);
    expect(await dir.searchSalons(`Sospeso ${tag}`)).toEqual([]);
    expect(await dir.searchSalons("z")).toEqual([]);
    expect(await dir.searchSalons("%")).toEqual([]);
  });

  it("schede per slug: anche se non in ricerca, mai se sospese", async () => {
    const rows = (await db.execute(sql`select slug from businesses where id in (${ids.hidden}, ${ids.suspended})`)).rows as { slug: string }[];
    const cards = await dir.salonsBySlug(rows.map(r => r.slug));
    expect(cards.map(c => c.name)).toEqual([`Zeta Nascosto ${tag}`]);
  });

  it("impostazione 'visibile nella ricerca' del titolare", async () => {
    await dir.setListedInSearch(ids.hidden, true);
    expect(await dir.isListedInSearch(ids.hidden)).toBe(true);
    expect((await dir.searchSalons(`Nascosto ${tag}`)).length).toBe(1);
    await dir.setListedInSearch(ids.hidden, false);
  });

  it("riepilogo: solo i dati del cliente collegato e dei saloni attivi", async () => {
    const a = await summary.customerSummary(ids.userA);
    expect(a.salons.map(s => s.name)).toEqual([`Zeta Nails ${tag}`]);
    expect(a.upcoming.map(x => x.serviceName)).toEqual(["Servizio A"]);
    expect(a.fidelity.map(f => f.points)).toEqual([7]);
    expect(a.giftCards.map(g => [g.code, g.balance])).toEqual([[`G${tag}A`, 20]]);
    const b = await summary.customerSummary(ids.userB);
    expect(b.upcoming.map(x => x.serviceName)).toEqual(["Servizio B"]);
    expect(JSON.stringify(b)).not.toContain("Servizio A");
  });

  it("endpoint riepilogo: 401 senza sessione, dati propri con sessione", async () => {
    const { GET } = await import("@/app/api/clienti/riepilogo/route");
    sessionMock.current = null;
    expect((await GET()).status).toBe(401);
    sessionMock.current = { user: { id: ids.userB, email: `b-${tag}@test.it`, emailVerified: true } };
    const body = await (await GET()).json() as Awaited<ReturnType<typeof summary.customerSummary>>;
    expect(body.fidelity.map(f => f.points)).toEqual([99]);
    expect(JSON.stringify(body)).not.toContain(`G${tag}A`);
  });

  it("token push: l'app clienti riceve solo notifiche per i clienti", async () => {
    const { nativeAppFor } = await import("@/lib/push-notifications");
    expect(nativeAppFor("team")).toBe("staff");
    expect(nativeAppFor("customer")).toBe("clienti");
    expect(nativeAppFor()).toBeNull();
    const { POST } = await import("@/app/api/push/native/route");
    sessionMock.current = { user: { id: ids.userA, email: "", emailVerified: true } };
    const token = `tok-${tag}-${"x".repeat(30)}`;
    const res = await POST(new Request("http://localhost/api/push/native", { method: "POST", body: JSON.stringify({ token, platform: "android", app: "clienti" }) }));
    expect(res.status).toBe(200);
    const [row] = (await db.execute(sql`select app, user_id from native_push_tokens where token=${token}`)).rows as { app: string; user_id: string }[];
    expect(row).toEqual({ app: "clienti", user_id: ids.userA });
  });
});
