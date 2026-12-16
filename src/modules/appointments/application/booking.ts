import { and, eq, gt, lt, or, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { appointmentEvents, appointments, businesses, customerRelations, services, staffMembers, staffServices } from "@/db/schema";
import { sendBookingConfirmation } from "@/lib/staff-invitations";
import { actorNote, assertStaffScope, DomainError, runUnit, type ActorContext, type Tx, type UnitOptions } from "@/modules/shared/application/actor";
import { servicePricingFor } from "../domain/pricing";

export const normalizePhone = (value?: string | null) => value?.replace(/\D/g, "") || undefined;

export type CustomerInput = { id?: string | null; name?: string | null; email?: string | null; phone?: string | null };

/**
 * Cliente per una prenotazione: per id, oppure per email/telefono normalizzato, altrimenti nuovo.
 * `ambiguous`: "error" (dashboard) o "first" (postazione) quando più clienti corrispondono.
 */
export async function resolveCustomer(tx: Tx, businessId: string, input: CustomerInput, rules: { ambiguous: "error" | "first"; updateKnown: boolean; missingMessage: string }) {
  const email = input.email ? input.email.toLowerCase() : undefined;
  const phone = normalizePhone(input.phone);
  if (input.id) {
    const [known] = await tx.select({ id: customerRelations.id, email: customerRelations.email }).from(customerRelations).where(and(eq(customerRelations.businessId, businessId), eq(customerRelations.id, input.id))).limit(1);
    if (!known) throw new DomainError(rules.missingMessage);
    if (rules.updateKnown && input.name) await tx.update(customerRelations).set({ name: input.name, email, phone, updatedAt: new Date() }).where(eq(customerRelations.id, known.id));
    return { id: known.id, email: email ?? known.email ?? undefined };
  }
  if (!input.name) throw new DomainError("Cliente mancante.");
  const identity = or(
    email ? eq(sql`lower(${customerRelations.email})`, email) : undefined,
    phone ? eq(sql`regexp_replace(coalesce(${customerRelations.phone}, ''), '\\D', '', 'g')`, phone) : undefined,
  );
  const matches = identity ? await tx.select({ id: customerRelations.id, email: customerRelations.email }).from(customerRelations).where(and(eq(customerRelations.businessId, businessId), identity)).limit(2) : [];
  if (matches.length > 1 && rules.ambiguous === "error") throw new DomainError("Più clienti corrispondono ai dati inseriti: seleziona il cliente dalla lista.");
  const [known] = matches;
  if (known) {
    if (rules.updateKnown) await tx.update(customerRelations).set({ name: input.name, email, phone, updatedAt: new Date() }).where(eq(customerRelations.id, known.id));
    return { id: known.id, email: email ?? known.email ?? undefined };
  }
  const [created] = await tx.insert(customerRelations).values({ businessId, name: input.name, email: email ?? null, phone: phone ?? null }).returning({ id: customerRelations.id });
  return { id: created.id, email };
}

/** Il cliente ha già completato questo servizio? (per prezzo/durata "ripetizione") */
export async function hasCompletedService(tx: Tx, businessId: string, customerId: string, serviceId: string, excludeAppointmentId?: string) {
  const [row] = await tx.select({ id: appointments.id }).from(appointments).where(and(
    eq(appointments.businessId, businessId), eq(appointments.customerRelationId, customerId), eq(appointments.serviceId, serviceId), eq(appointments.status, "COMPLETED"),
    excludeAppointmentId ? sql`${appointments.id} <> ${excludeAppointmentId}` : undefined,
  )).limit(1);
  return Boolean(row);
}

/** Sovrapposizione con un appuntamento attivo dello stesso operatore. */
export async function findStaffConflict(tx: Tx, businessId: string, staffId: string, startsAt: Date, endsAt: Date, excludeAppointmentId?: string) {
  const [row] = await tx.select({ id: appointments.id }).from(appointments).where(and(
    eq(appointments.businessId, businessId), eq(appointments.staffId, staffId), lt(appointments.startsAt, endsAt), gt(appointments.endsAt, startsAt),
    sql`${appointments.status} in ('BOOKED','CONFIRMED','ARRIVED')`, excludeAppointmentId ? sql`${appointments.id} <> ${excludeAppointmentId}` : undefined,
  )).limit(1);
  return row?.id;
}

export type BookAppointmentInput = {
  appointmentId?: string;
  staffId: string;
  serviceId: string;
  startsAt: Date;
  durationMinutes?: number;
  notes?: string | null;
  idempotencyKey: string;
  timezone: string;
  locationId?: string;
  source?: string;
  customer: CustomerInput;
  rules: { requireAssignment: boolean; requireFuture: boolean; ambiguousCustomer: "error" | "first"; updateKnownCustomer: boolean; missingCustomerMessage: string; notifyStoredEmail: boolean };
};

/** Crea un appuntamento manuale (dashboard o postazione) con prezzo/durata ripetizione, controllo sovrapposizioni e conferma email. */
export async function bookAppointment(actor: ActorContext, input: BookAppointmentInput, options?: UnitOptions) {
  assertStaffScope(actor, input.staffId, "Puoi creare appuntamenti solo nella tua agenda.");
  const [selection] = input.rules.requireAssignment
    ? await db.select({ serviceName: services.name, durationMinutes: services.durationMinutes, price: services.price, repeatPrice: services.repeatPrice, repeatPriceEnabled: services.repeatPriceEnabled, repeatDurationMinutes: services.repeatDurationMinutes, locationId: staffMembers.locationId })
      .from(staffServices).innerJoin(staffMembers, and(eq(staffServices.staffId, staffMembers.id), eq(staffMembers.businessId, actor.businessId)))
      .innerJoin(services, and(eq(staffServices.serviceId, services.id), eq(services.businessId, actor.businessId), eq(services.active, true)))
      .where(and(eq(staffServices.businessId, actor.businessId), eq(staffServices.staffId, input.staffId), eq(staffServices.serviceId, input.serviceId))).limit(1)
    : await db.select({ serviceName: services.name, durationMinutes: services.durationMinutes, price: services.price, repeatPrice: services.repeatPrice, repeatPriceEnabled: services.repeatPriceEnabled, repeatDurationMinutes: services.repeatDurationMinutes, locationId: staffMembers.locationId })
      .from(services).innerJoin(staffMembers, and(eq(staffMembers.id, input.staffId), eq(staffMembers.businessId, actor.businessId), eq(staffMembers.active, true)))
      .where(and(eq(services.id, input.serviceId), eq(services.businessId, actor.businessId))).limit(1);
  if (!selection) throw new DomainError(input.rules.requireAssignment ? "Operatore non abilitato per questo servizio." : "Servizio o operatore non trovato.");
  if (input.rules.requireFuture && input.startsAt <= new Date()) throw new DomainError("L’appuntamento deve essere nel futuro.");
  return runUnit(options, async (tx, defer) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${input.staffId}))`);
    const customer = await resolveCustomer(tx, actor.businessId, input.customer, { ambiguous: input.rules.ambiguousCustomer, updateKnown: input.rules.updateKnownCustomer, missingMessage: input.rules.missingCustomerMessage });
    const pricing = servicePricingFor(selection, await hasCompletedService(tx, actor.businessId, customer.id, input.serviceId), input.durationMinutes);
    const endsAt = new Date(input.startsAt.getTime() + pricing.durationMinutes * 60_000);
    if (await findStaffConflict(tx, actor.businessId, input.staffId, input.startsAt, endsAt)) throw new DomainError("Lo slot non è più disponibile per la durata prevista.");
    const [created] = await tx.insert(appointments).values({
      ...(input.appointmentId ? { id: input.appointmentId } : {}),
      businessId: actor.businessId, locationId: input.locationId ?? selection.locationId, customerRelationId: customer.id, staffId: input.staffId, serviceId: input.serviceId, serviceName: selection.serviceName,
      durationMinutes: pricing.durationMinutes, price: pricing.price, startsAt: input.startsAt, endsAt, timezone: input.timezone, notes: input.notes ?? null, createdBy: actor.actorUserId ?? null,
      idempotencyKey: input.idempotencyKey, ...(input.source ? { source: input.source } : {}),
    }).onConflictDoNothing().returning({ id: appointments.id });
    if (!created) return { appointmentId: input.appointmentId, created: false, customerId: customer.id };
    await tx.insert(appointmentEvents).values({ appointmentId: created.id, businessId: actor.businessId, type: "CREATED", toStatus: "BOOKED", actorId: actor.actorUserId ?? null, note: actorNote(actor) });
    const email = input.customer.email ? input.customer.email.toLowerCase() : input.rules.notifyStoredEmail ? customer.email : undefined;
    if (email) defer(async () => {
      const [business] = await db.select({ name: businesses.name, address: businesses.address, phone: businesses.phone }).from(businesses).where(eq(businesses.id, actor.businessId)).limit(1);
      try { await sendBookingConfirmation({ businessId: actor.businessId, email, businessName: business?.name ?? "", serviceName: selection.serviceName, startsAt: input.startsAt, timezone: input.timezone, address: business?.address, phone: business?.phone }); } catch { /* La prenotazione resta valida anche se la notifica non parte. */ }
    });
    return { appointmentId: created.id, created: true, customerId: customer.id };
  });
}
