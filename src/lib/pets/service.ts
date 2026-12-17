import { GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { bucket, bucketConfigured } from "@/lib/bucket";
import type { ImageType } from "@/lib/media-upload";
import { DomainError, runUnit, type ActorContext, type Tx, type UnitOptions } from "@/modules/shared/application/actor";
import { addDays, fitsCapacity, localDay, nextRecallDay, nights, occupancyByNight, PET_SIZES, PET_SPECIES, priceForSize, type PetSize, type SizePrice } from "./domain";
import { ensurePetSchema } from "./schema";

type Row = Record<string, unknown>;
type Exec = Pick<typeof db, "execute"> | Tx;
const day = (value: unknown) => value == null ? null : value instanceof Date ? value.toISOString().slice(0, 10) : String(value).slice(0, 10);
const rows = async (exec: Exec, query: ReturnType<typeof sql>) => (await exec.execute(query)).rows as Row[];

const optionalDay = z.preprocess(v => v === "" ? null : v, z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish());
const optionalText = (max: number) => z.preprocess(v => typeof v === "string" && !v.trim() ? null : v, z.string().trim().max(max).nullish());
export const petInput = z.object({
  petId: z.string().uuid().nullish(),
  customerId: z.string().uuid(),
  name: z.string().trim().min(1).max(60),
  species: z.enum(PET_SPECIES).default("DOG"),
  breed: optionalText(80),
  size: z.enum(PET_SIZES).default("MEDIUM"),
  weightKg: z.preprocess(v => v === "" || v == null ? null : Number(v), z.number().min(0.1).max(150).nullable()).optional(),
  sex: z.preprocess(v => v === "" ? null : v, z.enum(["M", "F"]).nullish()),
  birthDate: optionalDay,
  coatType: optionalText(80),
  microchip: optionalText(30),
  behaviourNotes: optionalText(1000),
  alert: optionalText(120),
  vaccinationDate: optionalDay,
  antiparasiticDate: optionalDay,
  recallWeeks: z.preprocess(v => v === "" || v == null ? null : Number(v), z.number().int().min(1).max(104).nullable()).optional(),
  active: z.boolean().default(true),
});
export type PetInput = z.input<typeof petInput>;

export type Pet = {
  id: string; customerId: string; ownerName: string | null; name: string; species: string; breed: string | null; size: PetSize; weightKg: number | null; sex: string | null; birthDate: string | null;
  coatType: string | null; microchip: string | null; behaviourNotes: string | null; alert: string | null; photoKey: string | null; vaccinationDate: string | null; antiparasiticDate: string | null;
  recallWeeks: number | null; active: boolean; lastVisit: string | null; nextRecall: string | null;
};

const toPet = (r: Row): Pet => {
  const lastVisit = day(r.last_visit);
  const recallWeeks = r.recall_weeks == null ? null : Number(r.recall_weeks);
  return {
    id: String(r.id), customerId: String(r.customer_relation_id), ownerName: (r.owner_name as string | null) ?? null, name: String(r.name), species: String(r.species), breed: (r.breed as string | null) ?? null,
    size: r.size as PetSize, weightKg: r.weight_kg == null ? null : Number(r.weight_kg), sex: (r.sex as string | null) ?? null, birthDate: day(r.birth_date), coatType: (r.coat_type as string | null) ?? null,
    microchip: (r.microchip as string | null) ?? null, behaviourNotes: (r.behaviour_notes as string | null) ?? null, alert: (r.alert as string | null) ?? null, photoKey: (r.photo_key as string | null) ?? null,
    vaccinationDate: day(r.vaccination_date), antiparasiticDate: day(r.antiparasitic_date), recallWeeks, active: Boolean(r.active),
    lastVisit, nextRecall: nextRecallDay({ lastVisitDay: lastVisit, recallWeeks, hasFutureAppointment: false }),
  };
};

const PET_SELECT = sql`select p.*, c.name as owner_name,
  (select max((a.starts_at at time zone a.timezone)::date) from appointments a where a.pet_id=p.id and a.status='COMPLETED') as last_visit
  from pets p join customer_relations c on c.id=p.customer_relation_id`;

/** Animali dell'attività (facoltativamente di un solo proprietario). */
export async function listPets(businessId: string, filter: { customerId?: string; includeInactive?: boolean; search?: string } = {}) {
  await ensurePetSchema();
  const search = filter.search?.trim() ? `%${filter.search.trim().toLowerCase()}%` : null;
  return (await rows(db, sql`${PET_SELECT} where p.business_id=${businessId}
    ${filter.customerId ? sql`and p.customer_relation_id=${filter.customerId}` : sql``}
    ${filter.includeInactive ? sql`` : sql`and p.active`}
    ${search ? sql`and (lower(p.name) like ${search} or lower(c.name) like ${search} or lower(coalesce(p.breed,'')) like ${search})` : sql``}
    order by p.active desc, p.name limit 5000`)).map(toPet);
}

export async function getPet(businessId: string, petId: string) {
  await ensurePetSchema();
  const [row] = await rows(db, sql`${PET_SELECT} where p.business_id=${businessId} and p.id=${petId}`);
  return row ? toPet(row) : null;
}

/** Crea o aggiorna un animale. Il proprietario deve appartenere all'attività; un animale non cambia attività. */
export async function savePet(actor: ActorContext, raw: PetInput, options?: UnitOptions) {
  await ensurePetSchema();
  const input = petInput.parse(raw);
  return runUnit(options, async tx => {
    const [owner] = await rows(tx, sql`select id from customer_relations where id=${input.customerId} and business_id=${actor.businessId}`);
    if (!owner) throw new DomainError("Proprietario non trovato.");
    const id = input.petId ?? crypto.randomUUID();
    const result = await rows(tx, sql`insert into pets(id,business_id,customer_relation_id,name,species,breed,size,weight_kg,sex,birth_date,coat_type,microchip,behaviour_notes,alert,vaccination_date,antiparasitic_date,recall_weeks,active)
      values(${id},${actor.businessId},${input.customerId},${input.name},${input.species},${input.breed ?? null},${input.size},${input.weightKg ?? null},${input.sex ?? null},${input.birthDate ?? null},${input.coatType ?? null},${input.microchip ?? null},${input.behaviourNotes ?? null},${input.alert ?? null},${input.vaccinationDate ?? null},${input.antiparasiticDate ?? null},${input.recallWeeks ?? null},${input.active})
      on conflict(id) do update set customer_relation_id=excluded.customer_relation_id, name=excluded.name, species=excluded.species, breed=excluded.breed, size=excluded.size, weight_kg=excluded.weight_kg, sex=excluded.sex, birth_date=excluded.birth_date,
        coat_type=excluded.coat_type, microchip=excluded.microchip, behaviour_notes=excluded.behaviour_notes, alert=excluded.alert, vaccination_date=excluded.vaccination_date, antiparasitic_date=excluded.antiparasitic_date, recall_weeks=excluded.recall_weeks, active=excluded.active, updated_at=now()
      where pets.business_id=excluded.business_id returning id`);
    if (!result.length) throw new DomainError("Animale non trovato.");
    return { petId: id };
  });
}

export async function setPetActive(actor: ActorContext, input: { petId: string; active: boolean }, options?: UnitOptions) {
  await ensurePetSchema();
  return runUnit(options, async tx => {
    const r = await rows(tx, sql`update pets set active=${input.active}, updated_at=now() where id=${input.petId} and business_id=${actor.businessId} returning id`);
    if (!r.length) throw new DomainError("Animale non trovato.");
    return { petId: input.petId };
  });
}

/** Foto: archivio privato, mai pubblico. Si accede solo con URL firmati di breve durata. */
export const petPhotoPrefix = (businessId: string) => `private/${businessId}/pets/`;
export async function storePetPhoto(actor: ActorContext, petId: string, bytes: Buffer, type: ImageType) {
  await ensurePetSchema();
  if (!bucketConfigured()) throw new DomainError("Archivio immagini non configurato sul server.");
  const [pet] = await rows(db, sql`select id from pets where id=${petId} and business_id=${actor.businessId}`);
  if (!pet) throw new DomainError("Animale non trovato.");
  const key = `${petPhotoPrefix(actor.businessId)}${petId}/${crypto.randomUUID()}.${type.split("/")[1]}`;
  const { client, bucketName } = bucket();
  await client.send(new PutObjectCommand({ Bucket: bucketName, Key: key, Body: bytes, ContentType: type }));
  await db.execute(sql`update pets set photo_key=${key}, updated_at=now() where id=${petId} and business_id=${actor.businessId}`);
  return { key };
}
export async function petPhotoUrl(businessId: string, key: string | null) {
  if (!key || !key.startsWith(petPhotoPrefix(businessId)) || key.includes("..") || !bucketConfigured()) return null;
  const { client, bucketName } = bucket();
  return getSignedUrl(client, new GetObjectCommand({ Bucket: bucketName, Key: key }), { expiresIn: 600 });
}

// ---- Prezzi e durate per taglia ----

export async function sizePrices(businessId: string, exec: Exec = db) {
  await ensurePetSchema();
  const list = await rows(exec, sql`select service_id, size, duration_minutes, price from service_size_prices where business_id=${businessId}`);
  const out: Record<string, SizePrice[]> = {};
  for (const r of list) (out[String(r.service_id)] ??= []).push({ size: r.size as PetSize, durationMinutes: Number(r.duration_minutes), price: Number(r.price) });
  for (const list of Object.values(out)) list.sort((a, b) => PET_SIZES.indexOf(a.size) - PET_SIZES.indexOf(b.size));
  return out;
}

export const sizeMatrixInput = z.object({ serviceId: z.string().uuid(), sizes: z.array(z.object({ size: z.enum(PET_SIZES), durationMinutes: z.coerce.number().int().min(5).max(480), price: z.coerce.number().min(0).max(100000) })).max(5) });
/** Sostituisce la matrice taglie del servizio (vuota = nessuna variante, si usa il prezzo base). */
export async function saveServiceSizes(actor: ActorContext, raw: z.input<typeof sizeMatrixInput>, options?: UnitOptions) {
  await ensurePetSchema();
  const input = sizeMatrixInput.parse(raw);
  return runUnit(options, async tx => {
    const [service] = await rows(tx, sql`select id from services where id=${input.serviceId} and business_id=${actor.businessId}`);
    if (!service) throw new DomainError("Servizio non trovato.");
    await tx.execute(sql`delete from service_size_prices where service_id=${input.serviceId} and business_id=${actor.businessId}`);
    for (const v of input.sizes) await tx.execute(sql`insert into service_size_prices(business_id,service_id,size,duration_minutes,price) values(${actor.businessId},${input.serviceId},${v.size},${v.durationMinutes},${v.price.toFixed(2)}) on conflict(service_id,size) do update set duration_minutes=excluded.duration_minutes, price=excluded.price`);
    return { serviceId: input.serviceId, sizes: input.sizes.length };
  });
}

/** Controlla che l'animale sia del proprietario indicato nella stessa attività; restituisce la taglia. */
export async function assertPetOwner(exec: Exec, businessId: string, customerId: string, petId: string) {
  await ensurePetSchema();
  const [pet] = await rows(exec, sql`select id, size, active from pets where id=${petId} and business_id=${businessId} and customer_relation_id=${customerId}`);
  if (!pet) throw new DomainError("Animale non trovato per questo proprietario.");
  if (!pet.active) throw new DomainError("L'animale è archiviato.");
  return { size: pet.size as PetSize };
}

/** Durata e prezzo del servizio per la taglia indicata. */
export async function servicePriceForSize(exec: Exec, businessId: string, serviceId: string, size: PetSize | null) {
  await ensurePetSchema();
  const [service] = await rows(exec, sql`select duration_minutes, price from services where id=${serviceId} and business_id=${businessId}`);
  if (!service) throw new DomainError("Servizio non trovato.");
  const variants = (await rows(exec, sql`select size, duration_minutes, price from service_size_prices where service_id=${serviceId} and business_id=${businessId}`)).map(r => ({ size: r.size as PetSize, durationMinutes: Number(r.duration_minutes), price: Number(r.price) }));
  return priceForSize({ durationMinutes: Number(service.duration_minutes), price: Number(service.price) }, variants, size);
}

// ---- Richiami ----

export type RecallRow = { petId: string; petName: string; species: string; size: PetSize; customerId: string; ownerName: string; phone: string | null; email: string | null; lastVisit: string; nextRecall: string; overdueDays: number; optedOut: boolean; futureAppointment: boolean };
/** Richiami in scadenza: animali con intervallo impostato e prossima toelettatura entro `withinDays` (o già scaduta). */
export async function dueRecalls(businessId: string, now = new Date(), withinDays = 14): Promise<RecallRow[]> {
  await ensurePetSchema();
  const [b] = await rows(db, sql`select timezone from businesses where id=${businessId}`);
  const today = localDay(now, String(b?.timezone ?? "Europe/Rome"));
  const list = await rows(db, sql`select p.id, p.name, p.species, p.size, p.recall_weeks, p.customer_relation_id, c.name as owner_name, c.phone, c.email, c.reminders_opt_out_at,
      (select max((a.starts_at at time zone a.timezone)::date) from appointments a where a.pet_id=p.id and a.status='COMPLETED') as last_visit,
      exists(select 1 from appointments a where a.pet_id=p.id and a.starts_at > ${now.toISOString()} and a.status in ('BOOKED','CONFIRMED')) as future
    from pets p join customer_relations c on c.id=p.customer_relation_id where p.business_id=${businessId} and p.active and p.recall_weeks is not null`);
  const limit = addDays(today, withinDays);
  return list.flatMap(r => {
    const lastVisit = day(r.last_visit);
    const next = nextRecallDay({ lastVisitDay: lastVisit, recallWeeks: Number(r.recall_weeks), hasFutureAppointment: false });
    if (!lastVisit || !next || next > limit) return [];
    return [{ petId: String(r.id), petName: String(r.name), species: String(r.species), size: r.size as PetSize, customerId: String(r.customer_relation_id), ownerName: String(r.owner_name), phone: (r.phone as string | null) ?? null, email: (r.email as string | null) ?? null,
      lastVisit, nextRecall: next, overdueDays: Math.round((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${next}T12:00:00Z`)) / 86_400_000), optedOut: r.reminders_opt_out_at != null, futureAppointment: Boolean(r.future) }];
  }).sort((a, b) => a.nextRecall.localeCompare(b.nextRecall));
}

// ---- Pensione ----

export type BoardingSettings = { places: number; dailyPrice: number; onlineRequests: boolean };
export async function boardingSettings(businessId: string, exec: Exec = db): Promise<BoardingSettings> {
  await ensurePetSchema();
  const [r] = await rows(exec, sql`select places, daily_price, online_requests from boarding_settings where business_id=${businessId}`);
  return r ? { places: Number(r.places), dailyPrice: Number(r.daily_price), onlineRequests: Boolean(r.online_requests) } : { places: 10, dailyPrice: 25, onlineRequests: true };
}
export async function saveBoardingSettings(actor: ActorContext, raw: { places: number; dailyPrice: number; onlineRequests?: boolean }, options?: UnitOptions) {
  await ensurePetSchema();
  const input = z.object({ places: z.coerce.number().int().min(0).max(500), dailyPrice: z.coerce.number().min(0).max(10000), onlineRequests: z.boolean().default(true) }).parse(raw);
  return runUnit(options, async tx => {
    await tx.execute(sql`insert into boarding_settings(business_id,places,daily_price,online_requests) values(${actor.businessId},${input.places},${input.dailyPrice.toFixed(2)},${input.onlineRequests}) on conflict(business_id) do update set places=excluded.places, daily_price=excluded.daily_price, online_requests=excluded.online_requests, updated_at=now()`);
    return input;
  });
}

const OCCUPYING = ["REQUESTED", "CONFIRMED", "CHECKED_IN"] as const;
export type Stay = { id: string; customerId: string; ownerName: string; ownerPhone: string | null; petId: string; petName: string; species: string; size: PetSize; checkIn: string; checkOut: string; nights: number; status: string; dailyPrice: number; total: number; notes: string | null; source: string; createdAt: string };
const toStay = (r: Row): Stay => ({ id: String(r.id), customerId: String(r.customer_relation_id), ownerName: String(r.owner_name), ownerPhone: (r.owner_phone as string | null) ?? null, petId: String(r.pet_id), petName: String(r.pet_name), species: String(r.species), size: r.size as PetSize,
  checkIn: day(r.check_in)!, checkOut: day(r.check_out)!, nights: nights(day(r.check_in)!, day(r.check_out)!), status: String(r.status), dailyPrice: Number(r.daily_price), total: Number(r.total), notes: (r.notes as string | null) ?? null, source: String(r.source), createdAt: new Date(String(r.created_at)).toISOString() });

export async function listStays(businessId: string, range: { from: string; to: string }, exec: Exec = db) {
  await ensurePetSchema();
  return (await rows(exec, sql`select s.*, c.name as owner_name, c.phone as owner_phone, p.name as pet_name, p.species, p.size from boarding_stays s join customer_relations c on c.id=s.customer_relation_id join pets p on p.id=s.pet_id
    where s.business_id=${businessId} and s.check_out > ${range.from}::date and s.check_in < ${range.to}::date order by s.check_in, s.created_at`)).map(toStay);
}

/** Occupazione per notte (soggiorni richiesti, confermati o in corso) e posti totali. */
export async function boardingOccupancy(businessId: string, from: string, to: string) {
  const [settings, stays] = await Promise.all([boardingSettings(businessId), listStays(businessId, { from, to })]);
  const active = stays.filter(s => (OCCUPYING as readonly string[]).includes(s.status));
  return { places: settings.places, nights: occupancyByNight(active, from, to) };
}

export const stayInput = z.object({
  stayId: z.string().uuid().nullish(), customerId: z.string().uuid(), petId: z.string().uuid(),
  checkIn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), checkOut: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  status: z.enum(["REQUESTED", "CONFIRMED"]).default("CONFIRMED"), notes: z.string().trim().max(1000).nullish(), dailyPrice: z.coerce.number().min(0).max(10000).nullish(),
  source: z.enum(["DASHBOARD", "STATION", "ONLINE"]).default("DASHBOARD"),
});
/**
 * Nuovo soggiorno: verifica proprietario/animale e posti liberi per ogni notte sotto lock dell'attività
 * (due richieste concorrenti non superano la capienza). Idempotente su stayId.
 */
export async function createStay(actor: ActorContext, raw: z.input<typeof stayInput>, options?: UnitOptions) {
  await ensurePetSchema();
  const input = stayInput.parse(raw);
  const n = nights(input.checkIn, input.checkOut);
  if (n < 1) throw new DomainError("La data di uscita deve essere successiva all'ingresso.");
  if (n > 120) throw new DomainError("Soggiorno troppo lungo (massimo 120 notti).");
  return runUnit(options, async tx => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"boarding:" + actor.businessId}))`);
    if (input.stayId) {
      const [existing] = await rows(tx, sql`select id from boarding_stays where id=${input.stayId}`);
      if (existing) return { stayId: input.stayId, created: false };
    }
    await assertPetOwner(tx, actor.businessId, input.customerId, input.petId);
    const settings = await boardingSettings(actor.businessId, tx);
    const busy = (await rows(tx, sql`select check_in, check_out from boarding_stays where business_id=${actor.businessId} and status in ('REQUESTED','CONFIRMED','CHECKED_IN') and check_out > ${input.checkIn}::date and check_in < ${input.checkOut}::date`)).map(r => ({ checkIn: day(r.check_in)!, checkOut: day(r.check_out)! }));
    if (!fitsCapacity(busy, input, settings.places)) throw new DomainError("Posti esauriti in pensione per una o più notti del periodo scelto.");
    const daily = input.dailyPrice ?? settings.dailyPrice;
    const id = input.stayId ?? crypto.randomUUID();
    await tx.execute(sql`insert into boarding_stays(id,business_id,customer_relation_id,pet_id,check_in,check_out,status,daily_price,total,notes,source,created_by) values(${id},${actor.businessId},${input.customerId},${input.petId},${input.checkIn}::date,${input.checkOut}::date,${input.status},${daily.toFixed(2)},${(daily * n).toFixed(2)},${input.notes ?? null},${input.source},${actor.actorLabel})`);
    return { stayId: id, created: true };
  });
}

const TRANSITIONS: Record<string, string[]> = { REQUESTED: ["CONFIRMED", "REJECTED", "CANCELLED"], CONFIRMED: ["CHECKED_IN", "CANCELLED"], CHECKED_IN: ["COMPLETED"], COMPLETED: [], CANCELLED: [], REJECTED: [] };
export async function setStayStatus(actor: ActorContext, input: { stayId: string; status: string }, options?: UnitOptions) {
  await ensurePetSchema();
  return runUnit(options, async tx => {
    const [stay] = await rows(tx, sql`select status from boarding_stays where id=${input.stayId} and business_id=${actor.businessId} for update`);
    if (!stay) throw new DomainError("Soggiorno non trovato.");
    if (stay.status === input.status) return { stayId: input.stayId, status: input.status };
    if (!TRANSITIONS[String(stay.status)]?.includes(input.status)) throw new DomainError("Cambio di stato non consentito.");
    await tx.execute(sql`update boarding_stays set status=${input.status}, updated_at=now() where id=${input.stayId}`);
    return { stayId: input.stayId, status: input.status };
  });
}
