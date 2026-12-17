import { afterAll, beforeAll, describe, expect, it } from "vitest";

/** Animali, taglie, richiami e pensione sul DB reale (solo con STATION_DB_TEST=1). */
const run = process.env.STATION_DB_TEST === "1" && Boolean(process.env.DATABASE_URL);

describe.skipIf(!run)("animali, taglie, richiami e pensione (DB)", () => {
  let db: typeof import("@/db/client").db, sql: typeof import("drizzle-orm").sql;
  let pets: typeof import("./service"), ops: typeof import("@/lib/stations/operations"), apply: typeof import("@/lib/categories/apply").applyCategoryProfile;
  let businessId = "", otherBusiness = "", owner = "", otherOwner = "", foreignOwner = "", staffId = "", device = { id: "", businessId: "", name: "Test animali" }, admin = "", plain = "";
  const actor = () => ({ businessId, actorLabel: "Test" });
  const id = (r: { rows: unknown[] }) => String((r.rows[0] as { id: string }).id);

  beforeAll(async () => {
    process.env.REMINDER_LINK_SECRET ??= "test-secret-per-i-richiami-0123456789";
    ({ db } = await import("@/db/client")); ({ sql } = await import("drizzle-orm"));
    pets = await import("./service"); ops = await import("@/lib/stations/operations"); ({ applyCategoryProfile: apply } = await import("@/lib/categories/apply"));
    await (await import("@/lib/stations/schema")).ensureStationSchema();
    await (await import("./schema")).ensurePetSchema();
    const mk = async (name: string) => id(await db.execute(sql`insert into businesses(name,slug,timezone) values(${name},${"test-pet-" + crypto.randomUUID().slice(0, 8)},'Europe/Rome') returning id`));
    businessId = await mk("Toelettatura di prova"); otherBusiness = await mk("Altra toelettatura");
    const loc = id(await db.execute(sql`insert into locations(business_id,name,timezone) values(${businessId},'Sede','Europe/Rome') returning id`));
    staffId = id(await db.execute(sql`insert into staff_members(business_id,location_id,name) values(${businessId},${loc},'Giulia') returning id`));
    owner = id(await db.execute(sql`insert into customer_relations(business_id,name,phone,email) values(${businessId},'Laura Bianchi','3331112222','laura@example.com') returning id`));
    otherOwner = id(await db.execute(sql`insert into customer_relations(business_id,name,phone) values(${businessId},'Paolo Verdi','3334445555') returning id`));
    foreignOwner = id(await db.execute(sql`insert into customer_relations(business_id,name,phone) values(${otherBusiness},'Estraneo','3330000000') returning id`));
    device = { id: crypto.randomUUID(), businessId, name: "Test animali" };
    await db.execute(sql`insert into station_devices(id,business_id,name,platform,credential_hash) values(${device.id},${businessId},${device.name},'test','x')`);
    const op = async (isAdmin: boolean, perms: string) => id(await db.execute(sql`insert into station_operators(business_id,name,pin_salt,pin_hash,iterations,permissions,admin) values(${businessId},'Op','s','h',1,${perms},${isAdmin}) returning id`));
    admin = await op(true, "[]"); plain = await op(false, '["agenda.view","agenda.edit","clienti.edit"]');
  });

  afterAll(async () => {
    if (!db) return;
    await db.execute(sql`delete from station_operations where device_id=${device.id}`);
    await db.execute(sql`delete from businesses where id in (${businessId}, ${otherBusiness})`);
  });

  it("il profilo toelettatura importa servizi con matrice taglie e il consenso", async () => {
    const r = await apply(businessId, "GROOMING");
    expect(r.servicesAdded).toContain("Tosatura completa");
    const [row] = (await db.execute(sql`select s.id, s.consent_kind, (select count(*)::int from service_size_prices x where x.service_id=s.id) as n from services s where s.business_id=${businessId} and s.name='Tosatura completa'`)).rows as { id: string; consent_kind: string; n: number }[];
    expect(row).toMatchObject({ consent_kind: "GROOMING", n: 5 });
    expect((await apply(businessId, "GROOMING")).servicesAdded).toEqual([]);
  });

  it("CRUD animali limitato all'attività e al proprietario", async () => {
    const { petId } = await pets.savePet(actor(), { customerId: owner, name: "Fido", species: "DOG", breed: "Barboncino", size: "TOY", recallWeeks: 6, alert: "morde" });
    const { petId: second } = await pets.savePet(actor(), { customerId: owner, name: "Micia", species: "CAT", size: "SMALL" });
    expect((await pets.listPets(businessId, { customerId: owner })).map(p => p.name)).toEqual(["Fido", "Micia"]);
    expect(await pets.listPets(businessId, { customerId: otherOwner })).toEqual([]);
    // Proprietario di un'altra attività: rifiutato.
    await expect(pets.savePet(actor(), { customerId: foreignOwner, name: "X" })).rejects.toThrow("Proprietario non trovato");
    // Un'altra attività non può modificare né leggere l'animale.
    await expect(pets.savePet({ businessId: otherBusiness, actorLabel: "x" }, { petId, customerId: foreignOwner, name: "Rubato" })).rejects.toThrow("Animale non trovato");
    expect(await pets.getPet(otherBusiness, petId)).toBeNull();
    await expect(pets.setPetActive({ businessId: otherBusiness, actorLabel: "x" }, { petId, active: false })).rejects.toThrow();
    // Archiviazione.
    await pets.setPetActive(actor(), { petId: second, active: false });
    expect((await pets.listPets(businessId, { customerId: owner })).map(p => p.name)).toEqual(["Fido"]);
    expect((await pets.listPets(businessId, { customerId: owner, includeInactive: true })).length).toBe(2);
    expect((await pets.getPet(businessId, petId))?.alert).toBe("morde");
  });

  it("appuntamento dalla postazione: animale obbligatorio, prezzo/durata dalla taglia, animale di un altro proprietario rifiutato", async () => {
    const [service] = (await db.execute(sql`select id from services where business_id=${businessId} and name='Tosatura completa'`)).rows as { id: string }[];
    const [fido] = await pets.listPets(businessId, { customerId: owner });
    const startsAt = new Date(Date.now() + 3 * 86400_000); startsAt.setUTCHours(9, 0, 0, 0);
    const base = { appointmentId: crypto.randomUUID(), staffId, serviceId: service.id, startsAt: startsAt.toISOString(), customerId: owner };
    const missing = await ops.applyOperation(device, { id: crypto.randomUUID(), type: "appointment.create", operatorId: plain, data: base });
    expect(missing).toMatchObject({ ok: false, error: "Scegli l'animale per l'appuntamento." });
    const { petId: rex } = await pets.savePet(actor(), { customerId: otherOwner, name: "Rex", size: "GIANT" });
    const wrong = await ops.applyOperation(device, { id: crypto.randomUUID(), type: "appointment.create", operatorId: plain, data: { ...base, petId: rex } });
    expect(wrong.ok).toBe(false);
    const ok = await ops.applyOperation(device, { id: crypto.randomUUID(), type: "appointment.create", operatorId: plain, data: { ...base, petId: fido.id } });
    expect(ok.ok).toBe(true);
    const [appt] = (await db.execute(sql`select pet_id, duration_minutes, price from appointments where id=${base.appointmentId}`)).rows as { pet_id: string; duration_minutes: number; price: string }[];
    expect(appt).toMatchObject({ pet_id: fido.id, duration_minutes: 45, price: "30.00" });
    // Gigante: 120 minuti, 80 €.
    const later = new Date(startsAt.getTime() + 2 * 3600_000);
    const big = { ...base, appointmentId: crypto.randomUUID(), startsAt: later.toISOString(), customerId: otherOwner, petId: rex };
    expect((await ops.applyOperation(device, { id: crypto.randomUUID(), type: "appointment.create", operatorId: plain, data: big })).ok).toBe(true);
    const [g] = (await db.execute(sql`select duration_minutes, price from appointments where id=${big.appointmentId}`)).rows as { duration_minutes: number; price: string }[];
    expect(g).toMatchObject({ duration_minutes: 120, price: "80.00" });
    // La sincronizzazione v8 espone animale e matrice.
    const snap = await (await import("@/lib/stations/sync")).stationSnapshot(businessId);
    expect(snap.apiVersion).toBeGreaterThanOrEqual(8);
    expect(snap.appointments.find(a => a.id === base.appointmentId)?.petId).toBe(fido.id);
    expect(snap.serviceSizes.filter(v => v.serviceId === service.id)).toHaveLength(5);
    expect(snap.petMode).toMatchObject({ kind: "GROOMING", requirePet: true });
  });

  it("matrice taglie: solo amministratori, sostituisce le varianti", async () => {
    const [service] = (await db.execute(sql`select id from services where business_id=${businessId} and name='Taglio unghie'`)).rows as { id: string }[];
    const denied = await ops.applyOperation(device, { id: crypto.randomUUID(), type: "service.sizes", operatorId: plain, data: { serviceId: service.id, sizes: [] } });
    expect(denied.ok).toBe(false);
    const ok = await ops.applyOperation(device, { id: crypto.randomUUID(), type: "service.sizes", operatorId: admin, data: { serviceId: service.id, sizes: [{ size: "TOY", durationMinutes: 10, price: 6 }, { size: "GIANT", durationMinutes: 25, price: 15 }] } });
    expect(ok.ok).toBe(true);
    expect((await pets.sizePrices(businessId))[service.id].map(v => v.size)).toEqual(["TOY", "GIANT"]);
  });

  it("pet.save dalla postazione con nuovo proprietario e scheda tecnica per animale", async () => {
    const newCustomer = { id: crypto.randomUUID(), name: "Nuovo Cliente", phone: "3339998888" };
    const petId = crypto.randomUUID();
    const r = await ops.applyOperation(device, { id: crypto.randomUUID(), type: "pet.save", operatorId: plain, data: { petId, newCustomer, name: "Birba", species: "DOG", size: "MEDIUM" } });
    expect(r).toMatchObject({ ok: true });
    expect((await pets.getPet(businessId, petId))?.customerId).toBe(newCustomer.id);
    const tech = await ops.applyOperation(device, { id: crypto.randomUUID(), type: "customer.tech.save", operatorId: plain, data: { customerId: newCustomer.id, petId, type: "Note tosatura", date: "2026-12-01", text: "Lama 7 mm" } });
    expect(tech.ok).toBe(true);
    const { techEntries } = await import("@/modules/customers/application/tech-card");
    expect((await techEntries(businessId, newCustomer.id, petId)).map(e => e.text)).toEqual(["Lama 7 mm"]);
    expect(await techEntries(businessId, newCustomer.id, null)).toEqual([]);
    // Animale non del cliente: rifiutato.
    const bad = await ops.applyOperation(device, { id: crypto.randomUUID(), type: "customer.tech.save", operatorId: plain, data: { customerId: owner, petId, type: "Note tosatura", date: "2026-12-01", text: "x" } });
    expect(bad.ok).toBe(false);
  });

  it("richiamo: inviato una sola volta alla scadenza, rispettando la disiscrizione", async () => {
    const [fido] = await pets.listPets(businessId, { customerId: owner });
    const loc = (await db.execute(sql`select location_id from staff_members where id=${staffId}`)).rows[0] as { location_id: string };
    const [service] = (await db.execute(sql`select id from services where business_id=${businessId} limit 1`)).rows as { id: string }[];
    await db.execute(sql`insert into appointments(business_id,location_id,customer_relation_id,staff_id,service_id,service_name,duration_minutes,price,starts_at,ends_at,timezone,status,idempotency_key,pet_id)
      values(${businessId},${loc.location_id},${owner},${staffId},${service.id},'Tosatura',45,'30.00','2026-01-01T09:00:00Z','2026-01-01T09:45:00Z','Europe/Rome','COMPLETED',${crypto.randomUUID()},${fido.id})`);
    await db.execute(sql`insert into reminder_settings(business_id,enabled) values(${businessId},true) on conflict(business_id) do update set enabled=true`);
    const sent: string[] = [];
    const sender = { channel: "EMAIL" as const, available: () => true, send: async (m: { petName: string; bookingUrl: string }) => { sent.push(`${m.petName} ${m.bookingUrl}`); return { ok: true }; } };
    const { sendDuePetRecalls } = await import("./recalls");
    // Scadenza 12/02/2026 (Roma). Il futuro appuntamento del test precedente bloccherebbe il richiamo: lo annulliamo.
    await db.execute(sql`update appointments set status='CANCELLED' where pet_id=${fido.id} and starts_at > now()`);
    expect((await sendDuePetRecalls(new Date("2026-02-11T12:00:00Z"), [sender], businessId)).sent).toBe(0);
    expect((await sendDuePetRecalls(new Date("2026-02-12T08:00:00Z"), [sender], businessId)).sent).toBe(1);
    expect(sent[0]).toContain("Fido");
    expect(sent[0]).toContain(`animale=${fido.id}`);
    expect((await sendDuePetRecalls(new Date("2026-02-13T08:00:00Z"), [sender], businessId)).sent).toBe(0);
    const due = await pets.dueRecalls(businessId, new Date("2026-02-13T08:00:00Z"));
    expect(due.find(r => r.petId === fido.id)).toMatchObject({ nextRecall: "2026-02-12", overdueDays: 1 });
    // Disiscritto: nessun invio per una nuova scadenza.
    await db.execute(sql`update customer_relations set reminders_opt_out_at=now() where id=${owner}`);
    await db.execute(sql`delete from pet_recall_log where pet_id=${fido.id}`);
    expect((await sendDuePetRecalls(new Date("2026-02-12T08:00:00Z"), [sender], businessId))).toMatchObject({ sent: 0, skipped: 1 });
  });

  it("pensione: capienza rispettata anche con richieste concorrenti", async () => {
    await pets.saveBoardingSettings(actor(), { places: 2, dailyPrice: 20 });
    const list = await pets.listPets(businessId, { includeInactive: false });
    const make = (p: typeof list[number], checkIn: string, checkOut: string) => pets.createStay(actor(), { customerId: p.customerId, petId: p.id, checkIn, checkOut });
    const results = await Promise.allSettled([make(list[0], "2027-07-01", "2027-07-05"), make(list[1], "2027-07-02", "2027-07-04"), make(list[2], "2027-07-03", "2027-07-06")]);
    expect(results.filter(r => r.status === "fulfilled")).toHaveLength(2);
    expect(results.find(r => r.status === "rejected")).toMatchObject({ reason: { message: expect.stringContaining("Posti esauriti") } });
    // Dopo l'uscita il posto è di nuovo libero.
    const ok = await make(list[2], "2027-07-05", "2027-07-08");
    expect(ok.created).toBe(true);
    const occ = await pets.boardingOccupancy(businessId, "2027-07-01", "2027-07-08");
    expect(Object.values(occ.nights).every(n => n <= 2)).toBe(true);
    const stays = await pets.listStays(businessId, { from: "2027-07-01", to: "2027-07-09" });
    expect(stays[0]).toMatchObject({ nights: 4, total: 80, status: "CONFIRMED" });
    // Annullato: libera il posto; transizioni non valide rifiutate.
    await pets.setStayStatus(actor(), { stayId: stays[0].id, status: "CANCELLED" });
    await expect(pets.setStayStatus(actor(), { stayId: stays[0].id, status: "CHECKED_IN" })).rejects.toThrow("non consentito");
    expect((await make(list[1], "2027-07-01", "2027-07-02")).created).toBe(true);
    // Animale non del proprietario indicato.
    await expect(pets.createStay(actor(), { customerId: otherOwner, petId: list[0].id, checkIn: "2027-08-01", checkOut: "2027-08-02" })).rejects.toThrow("Animale non trovato");
    // Altra attività non vede i soggiorni.
    expect(await pets.listStays(otherBusiness, { from: "2027-07-01", to: "2027-07-09" })).toEqual([]);
  });
});
