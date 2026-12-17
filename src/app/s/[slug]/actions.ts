"use server";

import { and, eq, gt, gte, inArray, lt, lte, sql } from "drizzle-orm";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { assertBusinessActive } from "@/lib/licence";
import { db } from "@/db/client";
import {
  appointmentEvents,
  appointmentAdditionalServices,
  appointments,
  businesses,
  customerRelations,
  fidelityCards,
  fidelityPromotions,
  fidelityRedemptions,
  fidelityRules,
  fidelitySettings,
  locations,
  services,
  staffMembers,
  staffServices,
  serviceWaitlist,
  serviceAdditionalCompatibilities,
  serviceOccurrences,
  users,
} from "@/db/schema";
import { auth } from "@/lib/auth";
import { sendBookingConfirmation } from "@/lib/staff-invitations";
import { ensureServicePricingSchema } from "@/lib/ensure-service-pricing-schema";
import { ensureAdditionalServicesSchema } from "@/lib/ensure-additional-services-schema";
import { getPublicAvailability } from "@/modules/availability/application/public-availability";
import { zonedLocalToUtc } from "@/modules/availability/domain/timezone";
import { calculateBookingPriceCents } from "@/modules/fidelity/domain/booking-price";
import { notifyBusinessTeam } from "@/lib/push-notifications";
import { categoryProfile } from "@/lib/categories/catalogue";
import { readBusinessCategory } from "@/lib/categories/apply";
import { PET_SIZES, PET_SPECIES, type PetSize } from "@/lib/pets/domain";
import { ensurePetSchema } from "@/lib/pets/schema";
import { boardingSettings, createStay, servicePriceForSize } from "@/lib/pets/service";
import { DomainError } from "@/modules/shared/application/actor";
import { amountDue } from "@/lib/online-payments/fees";
import { createCheckoutSession, markPendingPayment, releaseHold } from "@/lib/online-payments/payments";
import { onlinePaymentRuleFor } from "@/lib/online-payments/settings";

const schema = z.object({
  slug: z.string().min(1),
  serviceId: z.string().uuid(),
  selection: z.string().transform((value, context) => {
    const [staffId, startsAt] = value.split("|");
    if (
      !z.string().uuid().safeParse(staffId).success ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(startsAt ?? "")
    ) {
      context.addIssue({ code: "custom", message: "Slot non valido." });
      return z.NEVER;
    }
    return { staffId, startsAt };
  }),
  customerName: z.string().trim().min(2).max(100),
  email: z.string().trim().email(),
  phone: z.string().trim().min(6).max(30),
  idempotencyKey: z.string().uuid(),
  rewardRuleId: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().uuid().optional(),
  ),
  additionalServiceIds: z.preprocess((value) => typeof value === "string" && value ? value.split(",") : [], z.array(z.string().uuid()).max(5)),
  // Toelettatura: animale esistente del cliente oppure nuovo animale (nome, specie, razza, taglia).
  petId: z.preprocess(v => v === "" || v === "new" ? undefined : v, z.string().uuid().optional()),
  petName: z.preprocess(v => v === "" ? undefined : v, z.string().trim().min(1).max(60).optional()),
  petSpecies: z.preprocess(v => v === "" ? undefined : v, z.enum(PET_SPECIES).optional()),
  petBreed: z.preprocess(v => v === "" ? undefined : v, z.string().trim().max(80).optional()),
  petSize: z.preprocess(v => v === "" ? undefined : v, z.enum(PET_SIZES).optional()),
  // Pagamento online (solo se il salone lo richiede): "DEPOSIT" acconto, "FULL" intero; ignorato se la modalità è fissa.
  paymentChoice: z.preprocess(v => v === "" ? undefined : v, z.enum(["DEPOSIT", "FULL"]).optional()),
});

export async function createPublicAppointment(formData: FormData) {
  await ensureServicePricingSchema();
  await ensureAdditionalServicesSchema();
  const input = schema.parse(Object.fromEntries(formData));
  const session = await auth.api.getSession({ headers: await headers() });
  const { staffId, startsAt: localStart } = input.selection;
  const [selection] = await db
    .select({
      businessId: businesses.id,
      businessName: businesses.name,
      address: businesses.address,
      phone: businesses.phone,
      timezone: businesses.timezone,
      locationId: locations.id,
      serviceName: services.name,
      duration: services.durationMinutes,
      price: services.price,
      repeatPrice: services.repeatPrice,
      repeatPriceEnabled: services.repeatPriceEnabled,
      repeatDuration: services.repeatDurationMinutes,
      capacity: services.capacity,
      additionalServiceMode: services.additionalServiceMode,
    })
    .from(businesses)
    .innerJoin(locations, eq(locations.businessId, businesses.id))
    .innerJoin(
      services,
      and(
        eq(services.businessId, businesses.id),
        eq(services.id, input.serviceId),
        eq(services.active, true),
        eq(services.onlineBookable, true),
      ),
    )
    .innerJoin(
      staffServices,
      and(
        eq(staffServices.businessId, businesses.id),
        eq(staffServices.serviceId, services.id),
        eq(staffServices.staffId, staffId),
      ),
    )
    .innerJoin(
      staffMembers,
      and(
        eq(staffMembers.id, staffId),
        eq(staffMembers.businessId, businesses.id),
        eq(staffMembers.active, true),
      ),
    )
    .where(eq(businesses.slug, input.slug))
    .limit(1);
  if (!selection) throw Error("Prenotazione non valida.");
  await assertBusinessActive(selection.businessId);
  // Toelettatura: l'animale è obbligatorio; durata e prezzo seguono la taglia (varianti del servizio).
  const petMode = categoryProfile((await readBusinessCategory(selection.businessId)).category)?.pet?.kind === "GROOMING";
  let petSize: PetSize | null = null;
  if (petMode || input.petId || input.petName) {
    await ensurePetSchema();
    if (input.petId) {
      const [pet] = (await db.execute(sql`select size from pets where id=${input.petId} and business_id=${selection.businessId} and active`)).rows as { size: PetSize }[];
      if (!pet) throw Error("Animale non trovato.");
      petSize = pet.size;
    } else if (input.petName) petSize = input.petSize ?? "MEDIUM";
    else throw Error("Indica l'animale da portare.");
    const sized = await servicePriceForSize(db, selection.businessId, input.serviceId, petSize);
    if (sized.variant) Object.assign(selection, { duration: sized.durationMinutes, price: sized.price.toFixed(2), repeatDuration: null, repeatPriceEnabled: false });
  }
  const extraIds = [...new Set(input.additionalServiceIds)].filter(id => id !== input.serviceId);
  if (extraIds.length && selection.additionalServiceMode === "NONE") throw Error("Questo servizio non può essere abbinato ad altri servizi.");
  if (extraIds.length && selection.additionalServiceMode === "SELECTED") {
    const allowed = await db.select({ id: serviceAdditionalCompatibilities.additionalServiceId }).from(serviceAdditionalCompatibilities).where(and(eq(serviceAdditionalCompatibilities.businessId, selection.businessId), eq(serviceAdditionalCompatibilities.primaryServiceId, input.serviceId), inArray(serviceAdditionalCompatibilities.additionalServiceId, extraIds)));
    if (allowed.length !== extraIds.length) throw Error("Uno dei servizi scelti non è compatibile con il servizio principale.");
  }
  const extras = extraIds.length ? await db.select({ id: services.id, name: services.name, duration: services.durationMinutes, price: services.price, addsDuration: services.addsDuration }).from(services).innerJoin(staffServices, and(eq(staffServices.serviceId, services.id), eq(staffServices.staffId, staffId), eq(staffServices.businessId, selection.businessId))).where(and(eq(services.businessId, selection.businessId), eq(services.active, true), eq(services.onlineBookable, true), inArray(services.id, extraIds))) : [];
  if (extras.length !== extraIds.length) throw Error("Uno dei servizi aggiuntivi non è disponibile con questo operatore.");
  const extraDuration = extras.filter(item => item.addsDuration).reduce((sum, item) => sum + item.duration, 0);

  const date = localStart.slice(0, 10);
  const slots = await getPublicAvailability({
    businessId: selection.businessId,
    serviceId: input.serviceId,
    date,
    durationMinutes: selection.duration + extraDuration,
    timezone: selection.timezone,
    capacity: selection.capacity,
  });
  if (
    !slots.some(
      (slot) => slot.staffId === staffId && slot.localStart === localStart,
    )
  )
    throw Error("Lo slot non è più disponibile.");

  const startsAt = zonedLocalToUtc(localStart, selection.timezone);
  const [occurrence] = await db.select({ capacity: serviceOccurrences.capacity }).from(serviceOccurrences).where(and(eq(serviceOccurrences.businessId, selection.businessId), eq(serviceOccurrences.serviceId, input.serviceId), eq(serviceOccurrences.staffId, staffId), eq(serviceOccurrences.startsAt, startsAt), eq(serviceOccurrences.active, true))).limit(1);
  const bookingCapacity = occurrence?.capacity ?? selection.capacity;
  const signedIn =
    session?.user.email.toLowerCase() === input.email.toLowerCase()
      ? session.user
      : null;
  if (input.rewardRuleId && !signedIn)
    throw Error("Accedi come cliente per utilizzare i punti Fidelity.");
  const [promotion] = await db
    .select({ discount: fidelityPromotions.discountPercent })
    .from(fidelityPromotions)
    .where(
      and(
        eq(fidelityPromotions.businessId, selection.businessId),
        eq(fidelityPromotions.serviceId, input.serviceId),
        lte(fidelityPromotions.startsAt, startsAt),
        gte(fidelityPromotions.endsAt, startsAt),
      ),
    )
    .limit(1);

  const online = await onlinePaymentRuleFor(selection.businessId, input.serviceId);
  const booked = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${staffId}))`);
    const email = input.email.toLowerCase();
    if (signedIn)
      await tx
        .update(users)
        .set({ phone: input.phone, updatedAt: new Date() })
        .where(eq(users.id, signedIn.id));
    const normalizedPhone = input.phone.replace(/\D/g, "");
    const knownRows = signedIn
      ? await tx
          .select({ id: customerRelations.id })
          .from(customerRelations)
          .where(
            and(
              eq(customerRelations.businessId, selection.businessId),
              eq(customerRelations.userId, signedIn.id),
            ),
          )
          .limit(1)
      : await tx
          .select({ id: customerRelations.id })
          .from(customerRelations)
          .where(
            and(
              eq(customerRelations.businessId, selection.businessId),
              eq(customerRelations.email, email),
              eq(
                sql`regexp_replace(coalesce(${customerRelations.phone}, ''), '\\D', '', 'g')`,
                normalizedPhone,
              ),
            ),
          )
          .limit(2);
    const [known] = knownRows;
    const customerId =
      known?.id ??
      (
        await tx
          .insert(customerRelations)
          .values({
            businessId: selection.businessId,
            userId: signedIn?.id ?? null,
            name: input.customerName,
            email,
            phone: input.phone,
          })
          .returning({ id: customerRelations.id })
      )[0].id;
    if (known)
      await tx
        .update(customerRelations)
        .set({
          userId: signedIn?.id ?? null,
          name: input.customerName,
          phone: input.phone,
          updatedAt: new Date(),
        })
        .where(eq(customerRelations.id, known.id));

    let petId: string | null = null;
    if (input.petId) {
      const [own] = (await tx.execute(sql`select id from pets where id=${input.petId} and business_id=${selection.businessId} and customer_relation_id=${customerId}`)).rows;
      if (!own) throw Error("Animale non trovato per questo cliente.");
      petId = input.petId;
    } else if (input.petName && petSize) {
      const [existing] = (await tx.execute(sql`select id from pets where business_id=${selection.businessId} and customer_relation_id=${customerId} and lower(name)=lower(${input.petName}) and active limit 1`)).rows as { id: string }[];
      petId = existing?.id ?? String(((await tx.execute(sql`insert into pets(business_id,customer_relation_id,name,species,breed,size,recall_weeks) values(${selection.businessId},${customerId},${input.petName},${input.petSpecies ?? "DOG"},${input.petBreed ?? null},${petSize},${categoryProfile((await readBusinessCategory(selection.businessId)).category)?.pet?.recallWeeks ?? null}) returning id`)).rows[0] as { id: string }).id);
    }
    const [previousService] = await tx
      .select({ id: appointments.id })
      .from(appointments)
      .where(
        and(
          eq(appointments.businessId, selection.businessId),
          eq(appointments.customerRelationId, customerId),
          eq(appointments.serviceId, input.serviceId),
          eq(appointments.status, "COMPLETED"),
        ),
      )
      .limit(1);
    const primaryDuration =
      previousService && selection.repeatDuration != null
        ? selection.repeatDuration
        : selection.duration;
    const effectiveDuration = primaryDuration + extraDuration;
    const effectiveSlots = await getPublicAvailability({
      businessId: selection.businessId,
      serviceId: input.serviceId,
      date,
      durationMinutes: effectiveDuration,
      timezone: selection.timezone,
      capacity: bookingCapacity,
    });
    if (
      !effectiveSlots.some(
        (slot) => slot.staffId === staffId && slot.localStart === localStart,
      )
    )
      throw Error("Lo slot non è disponibile per la durata prevista.");
    const busy = await tx
      .select({ id: appointments.id })
      .from(appointments)
      .where(
        and(
          eq(appointments.businessId, selection.businessId),
          eq(appointments.staffId, staffId),
          lt(
            appointments.startsAt,
            new Date(startsAt.getTime() + effectiveDuration * 60_000),
          ),
          gt(appointments.endsAt, startsAt),
          sql`"status" in ('BOOKED','CONFIRMED','ARRIVED')`,
        ),
      );
    if (busy.length >= bookingCapacity)
      throw Error("Lo slot ha raggiunto il numero massimo di posti.");
    const basePrice =
      previousService &&
      selection.repeatPriceEnabled &&
      selection.repeatPrice != null
        ? selection.repeatPrice
        : selection.price;

    const [fidelityConfig] = await tx
      .select({ allowRewardStacking: fidelitySettings.allowRewardStacking })
      .from(fidelitySettings)
      .where(eq(fidelitySettings.businessId, selection.businessId))
      .limit(1);
    let priceCents = calculateBookingPriceCents(
      Math.round(Number(basePrice) * 100),
      promotion?.discount ?? 0,
    );
    let reward: typeof fidelityRules.$inferSelect | undefined;
    if (input.rewardRuleId) {
      [reward] = await tx
        .select()
        .from(fidelityRules)
        .where(
          and(
            eq(fidelityRules.id, input.rewardRuleId),
            eq(fidelityRules.businessId, selection.businessId),
          ),
        )
        .limit(1);
      if (!reward || (reward.serviceId && reward.serviceId !== input.serviceId))
        throw Error("Il bonus selezionato non è valido per questo servizio.");
      const [card] = await tx
        .select({
          points: fidelityCards.points,
          expiresAt: fidelityCards.pointsExpiresAt,
        })
        .from(fidelityCards)
        .where(
          and(
            eq(fidelityCards.businessId, selection.businessId),
            eq(fidelityCards.customerRelationId, customerId),
          ),
        )
        .limit(1);
      if (
        !card ||
        (card.expiresAt && card.expiresAt < new Date()) ||
        card.points < reward.points
      )
        throw Error("Punti Fidelity insufficienti o scaduti.");
      priceCents = calculateBookingPriceCents(
        Math.round(Number(basePrice) * 100),
        promotion?.discount ?? 0,
        reward,
        fidelityConfig?.allowRewardStacking ?? false,
      );
    }
    const [created] = await tx
      .insert(appointments)
      .values({
        businessId: selection.businessId,
        locationId: selection.locationId,
        customerRelationId: customerId,
        staffId,
        serviceId: input.serviceId,
        serviceName: selection.serviceName,
        durationMinutes: effectiveDuration,
        price: (priceCents / 100).toFixed(2),
        startsAt,
        endsAt: new Date(startsAt.getTime() + effectiveDuration * 60_000),
        timezone: selection.timezone,
        source: "PUBLIC",
        idempotencyKey: input.idempotencyKey,
      })
      .onConflictDoNothing({
        target: [appointments.businessId, appointments.idempotencyKey],
      })
      .returning({ id: appointments.id });
    if (!created) throw Error("Prenotazione già registrata.");
    if (petId) await tx.execute(sql`update appointments set pet_id=${petId} where id=${created.id}`);
    if (extras.length) await tx.insert(appointmentAdditionalServices).values(extras.map(item => ({ businessId: selection.businessId, appointmentId: created.id, serviceId: item.id, serviceName: item.name, durationMinutes: item.addsDuration ? item.duration : 0, price: String(item.price) })));

    if (reward) {
      const [updatedCard] = await tx
        .update(fidelityCards)
        .set({
          points: sql`${fidelityCards.points} - ${reward.points}`,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(fidelityCards.businessId, selection.businessId),
            eq(fidelityCards.customerRelationId, customerId),
            gte(fidelityCards.points, reward.points),
          ),
        )
        .returning({ id: fidelityCards.id });
      if (!updatedCard) throw Error("Punti Fidelity insufficienti.");
      await tx
        .insert(fidelityRedemptions)
        .values({
          businessId: selection.businessId,
          customerRelationId: customerId,
          ruleId: reward.id,
          appointmentId: created.id,
          pointsSpent: reward.points,
          rewardType: reward.type,
          rewardValue: reward.value,
          serviceId: reward.serviceId,
        });
    }
    await tx
      .insert(appointmentEvents)
      .values({
        appointmentId: created.id,
        businessId: selection.businessId,
        type: "CREATED",
        toStatus: "BOOKED",
        note: reward ? `Premio Fidelity: ${reward.points} punti` : null,
      });
    // Pagamento online richiesto: lo slot resta bloccato (BOOKED) fino al pagamento o alla scadenza.
    const totalCents = priceCents + extras.reduce((sum, item) => sum + Math.round(Number(item.price) * 100), 0);
    const due = online ? amountDue(totalCents, online.rule, input.paymentChoice) : null;
    if (online && due) await markPendingPayment(tx, { appointmentId: created.id, businessId: selection.businessId, accountId: online.settings.stripeAccountId!, amountCents: due.cents, kind: due.kind, commissionBps: online.settings.commissionBps });
    return { id: created.id, pending: Boolean(online && due) };
  });

  if (booked.pending) {
    let url: string | null = null;
    try {
      url = await createCheckoutSession(booked.id, { slug: input.slug, customerEmail: input.email });
    } catch (error) {
      console.error("Online checkout", error instanceof Error ? error.message : error);
      await releaseHold(booked.id, "pagina di pagamento non disponibile");
    }
    redirect(url ?? `/s/${input.slug}?service=${input.serviceId}&pagamento=errore`);
  }

  await sendBookingConfirmation({
    businessId: selection.businessId,
    email: input.email,
    businessName: selection.businessName ?? input.slug,
    serviceName: [selection.serviceName, ...extras.map(item => item.name)].join(" + "),
    startsAt,
    timezone: selection.timezone,
    address: selection.address,
    phone: selection.phone,
  });
  await notifyBusinessTeam({businessId:selection.businessId,staffId,title:"Nuova prenotazione online",body:`${input.customerName} · ${selection.serviceName} · ${startsAt.toLocaleString("it-IT",{dateStyle:"short",timeStyle:"short",timeZone:selection.timezone})}`,url:"/app/lavoro"}).catch(error=>console.error("Team push failed",error));
  redirect(`/s/${input.slug}/conferma${signedIn ? "" : "?account=1"}`);
}

export async function joinServiceWaitlist(formData:FormData){await ensureServicePricingSchema();const input=z.object({slug:z.string().min(1),serviceId:z.string().uuid(),staffId:z.string().uuid(),startsAt:z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/),customerName:z.string().trim().min(2).max(100),email:z.string().trim().email(),phone:z.string().trim().min(6).max(30)}).parse(Object.fromEntries(formData));const[row]=await db.select({businessId:businesses.id,capacity:services.capacity,enabled:services.waitlistEnabled,timezone:businesses.timezone}).from(businesses).innerJoin(services,and(eq(services.businessId,businesses.id),eq(services.id,input.serviceId),eq(services.active,true))).innerJoin(staffServices,and(eq(staffServices.businessId,businesses.id),eq(staffServices.serviceId,services.id),eq(staffServices.staffId,input.staffId))).where(eq(businesses.slug,input.slug)).limit(1);if(!row||!row.enabled)throw Error("Lista d’attesa non disponibile.");await assertBusinessActive(row.businessId);const startsAt=zonedLocalToUtc(input.startsAt,row.timezone),bookings=await db.select({id:appointments.id}).from(appointments).where(and(eq(appointments.businessId,row.businessId),eq(appointments.serviceId,input.serviceId),eq(appointments.staffId,input.staffId),eq(appointments.startsAt,startsAt),sql`"status" in ('BOOKED','CONFIRMED','ARRIVED')`));if(bookings.length<row.capacity)throw Error("C’è ancora un posto disponibile: effettua direttamente la prenotazione.");const email=input.email.toLowerCase(),[known]=await db.select({id:customerRelations.id}).from(customerRelations).where(and(eq(customerRelations.businessId,row.businessId),eq(customerRelations.email,email))).limit(1);const customerId=known?.id??(await db.insert(customerRelations).values({businessId:row.businessId,name:input.customerName,email,phone:input.phone}).returning({id:customerRelations.id}))[0].id;const[duplicate]=await db.select({id:serviceWaitlist.id}).from(serviceWaitlist).where(and(eq(serviceWaitlist.businessId,row.businessId),eq(serviceWaitlist.serviceId,input.serviceId),eq(serviceWaitlist.staffId,input.staffId),eq(serviceWaitlist.startsAt,startsAt),eq(serviceWaitlist.email,email),sql`"status" in ('WAITING','OFFERED')`)).limit(1);if(!duplicate)await db.insert(serviceWaitlist).values({businessId:row.businessId,serviceId:input.serviceId,staffId:input.staffId,customerRelationId:customerId,customerName:input.customerName,email,phone:input.phone,startsAt});redirect(`/s/${input.slug}?service=${input.serviceId}&waitlist=1`)}

export async function joinDayWaitlist(formData: FormData) {
  await ensureServicePricingSchema();
  const input = z.object({ slug: z.string().min(1), serviceId: z.string().uuid(), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), staffId: z.preprocess(v => v || undefined, z.string().uuid().optional()), customerName: z.string().trim().min(2).max(100), email: z.string().trim().email(), phone: z.string().trim().min(6).max(30) }).parse(Object.fromEntries(formData));
  const [row] = await db.select({ businessId: businesses.id, timezone: businesses.timezone, duration: services.durationMinutes, capacity: services.capacity, enabled: services.waitlistEnabled }).from(businesses).innerJoin(services, and(eq(services.businessId, businesses.id), eq(services.id, input.serviceId), eq(services.active, true))).where(eq(businesses.slug, input.slug)).limit(1);
  if (!row?.enabled) throw Error("Lista d’attesa non disponibile.");
  await assertBusinessActive(row.businessId);
  let available = await getPublicAvailability({ businessId: row.businessId, serviceId: input.serviceId, date: input.date, durationMinutes: row.duration, timezone: row.timezone, capacity: row.capacity });
  if (input.staffId) available = available.filter(slot => slot.staffId === input.staffId);
  if (available.length) throw Error("Ci sono ancora orari disponibili: effettua direttamente la prenotazione.");
  const eligibleStaff = await db.select({ id: staffServices.staffId }).from(staffServices).innerJoin(staffMembers, and(eq(staffMembers.id, staffServices.staffId), eq(staffMembers.active, true))).where(and(eq(staffServices.businessId, row.businessId), eq(staffServices.serviceId, input.serviceId), input.staffId ? eq(staffServices.staffId, input.staffId) : undefined)).limit(1);
  if (!eligibleStaff[0]) throw Error("Nessun operatore disponibile per questo servizio.");
  const email = input.email.toLowerCase();
  const [known] = await db.select({ id: customerRelations.id }).from(customerRelations).where(and(eq(customerRelations.businessId, row.businessId), eq(customerRelations.email, email))).limit(1);
  const customerId = known?.id ?? (await db.insert(customerRelations).values({ businessId: row.businessId, name: input.customerName, email, phone: input.phone }).returning({ id: customerRelations.id }))[0].id;
  const [duplicate] = await db.select({ id: serviceWaitlist.id }).from(serviceWaitlist).where(and(eq(serviceWaitlist.businessId, row.businessId), eq(serviceWaitlist.serviceId, input.serviceId), eq(serviceWaitlist.requestedDay, input.date), eq(serviceWaitlist.email, email), sql`"status" in ('WAITING','OFFERED')`)).limit(1);
  if (!duplicate) await db.insert(serviceWaitlist).values({ businessId: row.businessId, serviceId: input.serviceId, staffId: eligibleStaff[0].id, customerRelationId: customerId, customerName: input.customerName, email, phone: input.phone, startsAt: zonedLocalToUtc(`${input.date}T00:00`, row.timezone), requestedDay: input.date, anyStaff: !input.staffId });
  redirect(`/s/${input.slug}?service=${input.serviceId}&date=${input.date}${input.staffId ? `&staff=${input.staffId}` : ""}&waitlist=1`);
}

/** Pensione: richiesta di soggiorno dalla pagina pubblica (stato REQUESTED, da confermare dall'attività). */
export async function requestBoardingStay(formData: FormData) {
  const input = z.object({
    slug: z.string().min(1), customerName: z.string().trim().min(2).max(100), email: z.string().trim().email(), phone: z.string().trim().min(6).max(30),
    checkIn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), checkOut: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), notes: z.string().trim().max(1000).optional(),
    petId: z.preprocess(v => v === "" || v === "new" ? undefined : v, z.string().uuid().optional()),
    petName: z.preprocess(v => v === "" ? undefined : v, z.string().trim().min(1).max(60).optional()),
    petSpecies: z.preprocess(v => v === "" ? undefined : v, z.enum(PET_SPECIES).optional()),
    petBreed: z.preprocess(v => v === "" ? undefined : v, z.string().trim().max(80).optional()),
    petSize: z.preprocess(v => v === "" ? undefined : v, z.enum(PET_SIZES).optional()),
  }).parse(Object.fromEntries(formData));
  await ensurePetSchema();
  const [b] = await db.select({ id: businesses.id, timezone: businesses.timezone }).from(businesses).where(eq(businesses.slug, input.slug)).limit(1);
  if (!b) throw Error("Attività non trovata.");
  await assertBusinessActive(b.id);
  const settings = await boardingSettings(b.id);
  if (!settings.onlineRequests || categoryProfile((await readBusinessCategory(b.id)).category)?.pet?.kind !== "BOARDING") throw Error("Richieste online non disponibili.");
  if (input.checkIn < new Intl.DateTimeFormat("en-CA", { timeZone: b.timezone }).format(new Date())) throw Error("La data di ingresso è nel passato.");
  if (!input.petId && !input.petName) throw Error("Indica l'animale.");
  const session = await auth.api.getSession({ headers: await headers() });
  const email = input.email.toLowerCase();
  const signedIn = session?.user.email.toLowerCase() === email ? session.user : null;
  let errorMessage: string | null = null;
  try {
    await db.transaction(async tx => {
      const normalizedPhone = input.phone.replace(/\D/g, "");
      const [known] = signedIn
        ? (await tx.execute(sql`select id from customer_relations where business_id=${b.id} and user_id=${signedIn.id} limit 1`)).rows as { id: string }[]
        : (await tx.execute(sql`select id from customer_relations where business_id=${b.id} and email=${email} and regexp_replace(coalesce(phone,''),'\\D','','g')=${normalizedPhone} limit 1`)).rows as { id: string }[];
      const customerId = known?.id ?? String(((await tx.execute(sql`insert into customer_relations(business_id,user_id,name,email,phone) values(${b.id},${signedIn?.id ?? null},${input.customerName},${email},${input.phone}) returning id`)).rows[0] as { id: string }).id);
      let petId = input.petId;
      if (!petId) {
        const [existing] = (await tx.execute(sql`select id from pets where business_id=${b.id} and customer_relation_id=${customerId} and lower(name)=lower(${input.petName!}) and active limit 1`)).rows as { id: string }[];
        petId = existing?.id ?? String(((await tx.execute(sql`insert into pets(business_id,customer_relation_id,name,species,breed,size) values(${b.id},${customerId},${input.petName!},${input.petSpecies ?? "DOG"},${input.petBreed ?? null},${input.petSize ?? "MEDIUM"}) returning id`)).rows[0] as { id: string }).id);
      }
      await createStay({ businessId: b.id, actorUserId: signedIn?.id ?? null, actorLabel: "Prenotazione online" }, { customerId, petId, checkIn: input.checkIn, checkOut: input.checkOut, notes: input.notes || null, status: "REQUESTED", source: "ONLINE" }, { tx, defer: () => {} });
    });
  } catch (error) {
    if (error instanceof DomainError) errorMessage = error.message; else throw error;
  }
  if (errorMessage) redirect(`/s/${input.slug}?pensione=errore&messaggio=${encodeURIComponent(errorMessage)}`);
  await notifyBusinessTeam({ businessId: b.id, title: "Nuova richiesta di pensione", body: `${input.customerName} · ${input.checkIn} → ${input.checkOut}`, url: "/app/pensione" }).catch(() => {});
  redirect(`/s/${input.slug}?pensione=ok`);
}
