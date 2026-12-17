import { afterAll, beforeAll, describe, expect, it } from "vitest";

/** Profili di categoria e consensi sul DB reale (solo con STATION_DB_TEST=1). Crea e rimuove un'attività di prova. */
const run = process.env.STATION_DB_TEST === "1" && Boolean(process.env.DATABASE_URL);
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const png = Buffer.concat([PNG, Buffer.alloc(40)]).toString("base64");

describe.skipIf(!run)("profili categoria e consensi (DB)", () => {
  let db: typeof import("@/db/client").db, sql: typeof import("drizzle-orm").sql;
  let apply: typeof import("./apply").applyCategoryProfile, consents: typeof import("@/lib/consents/service"), ops: typeof import("@/lib/stations/operations");
  let businessId = "", customerId = "", otherBusiness = "", device = { id: "", businessId: "", name: "Test categorie" }, admin = "", plain = "";
  const stored: string[] = [];
  const store = async (key: string) => { stored.push(key); };
  const actor = () => ({ businessId, actorLabel: "Test" });

  beforeAll(async () => {
    ({ db } = await import("@/db/client")); ({ sql } = await import("drizzle-orm"));
    ({ applyCategoryProfile: apply } = await import("./apply"));
    consents = await import("@/lib/consents/service"); ops = await import("@/lib/stations/operations");
    await (await import("@/lib/stations/schema")).ensureStationSchema();
    const mk = async (name: string) => String(((await db.execute(sql`insert into businesses(name,slug) values(${name},${"test-cat-" + crypto.randomUUID().slice(0, 8)}) returning id`)).rows[0] as { id: string }).id);
    businessId = await mk("Test categorie"); otherBusiness = await mk("Altra attività");
    const loc = String(((await db.execute(sql`insert into locations(business_id,name,timezone) values(${businessId},'Sede','Europe/Rome') returning id`)).rows[0] as { id: string }).id);
    await db.execute(sql`insert into staff_members(business_id,location_id,name) values(${businessId},${loc},'Anna')`);
    customerId = String(((await db.execute(sql`insert into customer_relations(business_id,name,phone) values(${businessId},'Mario Rossi','3330000000') returning id`)).rows[0] as { id: string }).id);
    device = { id: crypto.randomUUID(), businessId, name: "Test categorie" };
    await db.execute(sql`insert into station_devices(id,business_id,name,platform,credential_hash) values(${device.id},${businessId},${device.name},'test','x')`);
    const op = async (isAdmin: boolean, perms: string) => String(((await db.execute(sql`insert into station_operators(business_id,name,pin_salt,pin_hash,iterations,permissions,admin) values(${businessId},'Op','s','h',1,${perms},${isAdmin}) returning id`)).rows[0] as { id: string }).id);
    admin = await op(true, "[]"); plain = await op(false, '["agenda.view"]');
  });

  afterAll(async () => {
    if (!db) return;
    await db.execute(sql`delete from station_operations where device_id=${device.id}`);
    await db.execute(sql`delete from businesses where id in (${businessId}, ${otherBusiness})`);
  });

  it("applicare due volte non crea duplicati e non elimina nulla", async () => {
    await db.execute(sql`insert into service_categories(business_id,name) values(${businessId},'Tatuaggi')`);
    const first = await apply(businessId, "TATTOO");
    expect(first.servicesAdded.length).toBe(6);
    expect(first.categoriesAdded).not.toContain("Tatuaggi");
    const count = async (t: string) => Number(((await db.execute(sql.raw(`select count(*)::int n from ${t} where business_id='${businessId}'`))).rows[0] as { n: number }).n);
    const before = { s: await count("services"), c: await count("service_categories"), t: await count("customer_tech_types"), ss: await count("staff_services") };
    expect(before.ss).toBe(6);
    const second = await apply(businessId, "TATTOO");
    expect(second).toMatchObject({ servicesAdded: [], categoriesAdded: [], techTypesAdded: [], modulesAdded: [] });
    expect({ s: await count("services"), c: await count("service_categories"), t: await count("customer_tech_types"), ss: await count("staff_services") }).toEqual(before);
    // Un altro profilo aggiunge solo ciò che manca; i servizi del tatuatore restano.
    const nails = await apply(businessId, "NAILS", { services: ["semipermanente"], techTypes: ["Forma", "Allergie e sensibilità"] });
    expect(nails.servicesAdded).toEqual(["Semipermanente mani"]);
    expect(nails.techTypesAdded).toEqual(["Forma"]);
    expect(await count("services")).toBe(before.s + 1);
    const [b] = (await db.execute(sql`select business_category from businesses where id=${businessId}`)).rows as { business_category: string }[];
    expect(b.business_category).toBe("NAILS");
    const consentServices = Number(((await db.execute(sql`select count(*)::int n from services where business_id=${businessId} and requires_consent`)).rows[0] as { n: number }).n);
    expect(consentServices).toBe(5);
  });

  it("consenso firmato: salvato, idempotente, immutabile, isolato per attività", async () => {
    const [t] = (await consents.consentTemplates(businessId)).filter(x => x.kind === "TATTOO");
    expect(t.version).toBe(1);
    const recordId = crypto.randomUUID();
    const input = { recordId, customerId, templateId: t.id, templateVersion: 1, signerName: "Mario Rossi", signaturePng: png, answers: [{ question: t.questions[0], answer: false }] };
    expect(await consents.signConsent(actor(), input, { store })).toEqual({ recordId, duplicate: false });
    expect(await consents.signConsent(actor(), input, { store })).toEqual({ recordId, duplicate: true });
    expect(stored).toEqual([`consents/${businessId}/${recordId}.png`]);
    const rec = await consents.getConsent(businessId, recordId);
    expect(rec).toMatchObject({ customerName: "Mario Rossi", templateVersion: 1, kind: "TATTOO" });
    expect(rec!.body).toBe(t.body);
    expect(await consents.getConsent(otherBusiness, recordId)).toBeNull();
    await expect(db.execute(sql`update consent_records set signer_name='X' where id=${recordId}`)).rejects.toThrow();
    await expect(db.execute(sql`delete from consent_records where id=${recordId}`)).rejects.toThrow();
    // Nuova versione del modello: la firma resta legata al testo firmato.
    const v2 = await consents.saveConsentTemplate(actor(), "TATTOO", { title: "Consenso v2", body: "Testo aggiornato del consenso informato.", questions: [], privacyNotice: "Informativa privacy aggiornata per il test." });
    expect(v2.version).toBe(2);
    expect((await consents.getConsent(businessId, recordId))!.title).toBe(t.title);
  });

  it("validazioni: minore senza tutore, firma non PNG, cliente di un'altra attività", async () => {
    const [t] = await consents.consentTemplates(businessId);
    const base = { customerId, templateId: t.id, templateVersion: t.version, signerName: "Luca", signaturePng: png };
    await expect(consents.signConsent(actor(), { ...base, recordId: crypto.randomUUID(), minor: true }, { store })).rejects.toThrow(/tutore/);
    await expect(consents.signConsent(actor(), { ...base, recordId: crypto.randomUUID(), signaturePng: Buffer.from("GIF89a".padEnd(100, "x")).toString("base64") }, { store })).rejects.toThrow(/PNG/);
    await expect(consents.signConsent({ businessId: otherBusiness, actorLabel: "X" }, { ...base, recordId: crypto.randomUUID() }, { store })).rejects.toThrow(/Modello/);
  });

  it("permessi postazione: firma con clienti.edit, modello solo admin; sync v7", async () => {
    const r = await ops.applyOperation(device, { id: crypto.randomUUID(), type: "consent.template", operatorId: plain, data: { kind: "PIERCING", title: "X", body: "x", questions: [], privacyNotice: "x" } });
    expect(r).toMatchObject({ ok: false });
    const okTpl = await ops.applyOperation(device, { id: crypto.randomUUID(), type: "consent.template", operatorId: admin, data: { kind: "PIERCING", title: "Piercing v2", body: "Testo del consenso al piercing aggiornato.", questions: ["Allergie?"], privacyNotice: "Informativa privacy di prova aggiornata." } });
    expect(okTpl).toMatchObject({ ok: true, result: { version: 2 } });
    const [t] = await consents.consentTemplates(businessId);
    const s = await ops.applyOperation(device, { id: crypto.randomUUID(), type: "consent.sign", operatorId: plain, data: { recordId: crypto.randomUUID(), customerId, templateId: t.id, templateVersion: t.version, signerName: "Mario", signaturePng: png } });
    expect(s).toMatchObject({ ok: false });
    const snap = await (await import("@/lib/stations/sync")).stationSnapshot(businessId);
    expect(snap.apiVersion).toBeGreaterThanOrEqual(8);
    expect(snap.labels.customer).toBe("Cliente");
    expect(snap.category?.key).toBe("NAILS");
    expect(snap.consentTemplates.length).toBe(3);
    expect(snap.services.some(x => x.requiresConsent)).toBe(true);
  });
});
