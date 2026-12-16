import { and, eq, gt, gte, inArray, lt, lte, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { appointmentEvents, appointmentRescheduleRequests, appointments, businesses, customerRelations, serviceOccurrences, services, serviceWaitlist, staffAbsences, staffMembers, staffServices, workingHours } from "@/db/schema";
import { approveRescheduleRequest, createRescheduleRequest } from "@/lib/reschedule-requests";
import { sendRescheduleApprovalEmail } from "@/lib/staff-invitations";
import { zonedLocalToUtc } from "@/modules/availability/domain/timezone";
import { actorNote, assertStaffScope, DomainError, runUnit, type ActorContext, type Tx, type UnitOptions } from "@/modules/shared/application/actor";
import { localParts } from "../domain/pricing";
import { findStaffConflict } from "./booking";

/**
 * Verifica un nuovo orario/operatore per un appuntamento BOOKED/CONFIRMED: abilitazione al servizio, futuro,
 * turno di lavoro, assenze, sovrapposizioni. Con `staffRestrictionId` l'operatore non può essere cambiato.
 */
async function validateMove(tx: Tx, actor: ActorContext, input: { appointmentId: string; startsAt: Date; staffId?: string; timezone: string; checkHolds: boolean }) {
  const [current] = await tx.select().from(appointments).where(and(eq(appointments.id, input.appointmentId), eq(appointments.businessId, actor.businessId))).limit(1).for("update");
  if (!current) throw new DomainError("Appuntamento non spostabile.");
  assertStaffScope(actor, current.staffId, "Appuntamento non spostabile.");
  if (!["BOOKED", "CONFIRMED"].includes(current.status)) throw new DomainError("Solo gli appuntamenti prenotati o confermati possono essere spostati.");
  const targetStaffId = actor.staffRestrictionId ? current.staffId : input.staffId ?? current.staffId;
  const [assignment] = await tx.select({ id: staffServices.staffId }).from(staffServices).innerJoin(staffMembers, and(eq(staffServices.staffId, staffMembers.id), eq(staffMembers.businessId, actor.businessId), eq(staffMembers.active, true))).where(and(eq(staffServices.businessId, actor.businessId), eq(staffServices.staffId, targetStaffId), eq(staffServices.serviceId, current.serviceId))).limit(1);
  if (!assignment) throw new DomainError("Operatore non abilitato per questo servizio.");
  const startsAt = input.startsAt, endsAt = new Date(startsAt.getTime() + current.durationMinutes * 60_000);
  if (startsAt <= new Date()) throw new DomainError("Scegli una data futura.");
  const local = localParts(startsAt, input.timezone);
  const [workingSlot] = await tx.select({ id: workingHours.id }).from(workingHours).where(and(eq(workingHours.businessId, actor.businessId), eq(workingHours.staffId, targetStaffId), eq(workingHours.weekday, local.weekday), lte(workingHours.startMinutes, local.minutes), gte(workingHours.endMinutes, local.minutes + current.durationMinutes))).limit(1);
  if (!workingSlot) throw new DomainError("Orario fuori dal turno dell’operatore.");
  const [absence] = await tx.select({ id: staffAbsences.id }).from(staffAbsences).where(and(eq(staffAbsences.businessId, actor.businessId), eq(staffAbsences.staffId, targetStaffId), lt(staffAbsences.startsAt, endsAt), gt(staffAbsences.endsAt, startsAt))).limit(1);
  if (absence) throw new DomainError("Operatore assente nella fascia selezionata.");
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${targetStaffId}))`);
  if (await findStaffConflict(tx, actor.businessId, targetStaffId, startsAt, endsAt, current.id)) throw new DomainError("Fascia non disponibile.");
  if (input.checkHolds) {
    const [hold] = await tx.select({ id: appointmentRescheduleRequests.id }).from(appointmentRescheduleRequests).where(and(eq(appointmentRescheduleRequests.proposedStaffId, targetStaffId), eq(appointmentRescheduleRequests.status, "PENDING"), gt(appointmentRescheduleRequests.expiresAt, new Date()), sql`${appointmentRescheduleRequests.appointmentId} <> ${current.id}`, lt(appointmentRescheduleRequests.proposedStartsAt, endsAt), gt(appointmentRescheduleRequests.proposedEndsAt, startsAt))).limit(1);
    if (hold) throw new DomainError("Questo orario è riservato da un’altra richiesta.");
  }
  return { current, targetStaffId, startsAt, endsAt };
}

/** Spostamento proposto al cliente (dashboard e postazione): crea la richiesta e invia l'email di approvazione dopo il commit. */
export async function proposeAppointmentReschedule(actor: ActorContext, input: { appointmentId: string; startsAt: Date; staffId?: string; timezone: string; businessName: string }, options?: UnitOptions) {
  return runUnit(options, async (tx, defer) => {
    const { current, targetStaffId, startsAt, endsAt } = await validateMove(tx, actor, { ...input, checkHolds: false });
    const [customer] = await tx.select({ email: customerRelations.email }).from(customerRelations).where(and(eq(customerRelations.id, current.customerRelationId), eq(customerRelations.businessId, actor.businessId))).limit(1);
    if (!customer?.email) throw new DomainError("Il cliente non ha un’email: non è possibile richiedere l’approvazione online.");
    const request = await createRescheduleRequest({ appointmentId: input.appointmentId, businessId: actor.businessId, staffId: targetStaffId, startsAt, endsAt, version: current.version, proposerType: "STAFF", proposedBy: actor.actorUserId ?? null }, tx)
      .catch(error => { throw error instanceof DomainError ? error : new DomainError(error instanceof Error ? error.message : "Impossibile proporre lo spostamento."); });
    const email = customer.email;
    defer(() => sendRescheduleApprovalEmail({ businessId: actor.businessId, email, businessName: input.businessName, serviceName: current.serviceName, startsAt, timezone: input.timezone, token: request.token! }));
    return { requestId: request.id, startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString(), staffId: targetStaffId, expiresAt: request.expiresAt.toISOString() };
  });
}

/** Spostamento diretto (postazione, cliente presente o al telefono): stessi controlli, applicato subito. */
export async function moveAppointment(actor: ActorContext, input: { appointmentId: string; startsAt: Date; staffId?: string; timezone: string; expectedVersion?: number }, options?: UnitOptions) {
  return runUnit(options, async tx => {
    const { current, targetStaffId, startsAt, endsAt } = await validateMove(tx, actor, { ...input, checkHolds: true });
    if (input.expectedVersion != null && input.expectedVersion !== current.version) throw new DomainError("L’appuntamento è stato modificato. Aggiorna l’agenda e riprova.");
    await tx.update(appointments).set({ staffId: targetStaffId, startsAt, endsAt, reminderSentAt: null, version: sql`${appointments.version} + 1`, updatedAt: new Date() }).where(eq(appointments.id, current.id));
    await tx.update(appointmentRescheduleRequests).set({ status: "SUPERSEDED", respondedAt: new Date() }).where(and(eq(appointmentRescheduleRequests.appointmentId, current.id), eq(appointmentRescheduleRequests.status, "PENDING")));
    await tx.insert(appointmentEvents).values({ appointmentId: current.id, businessId: actor.businessId, type: "RESCHEDULED", actorId: actor.actorUserId ?? null, note: actorNote(actor, `${current.startsAt.toISOString()} → ${startsAt.toISOString()}`) });
    return { startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString(), staffId: targetStaffId };
  });
}

async function loadCustomerRequest(tx: Tx | typeof db, actor: ActorContext, id: string) {
  const [request] = await tx.select({ id: appointmentRescheduleRequests.id, businessId: appointmentRescheduleRequests.businessId, status: appointmentRescheduleRequests.status, expiresAt: appointmentRescheduleRequests.expiresAt, proposerType: appointmentRescheduleRequests.proposerType, currentStaffId: appointments.staffId })
    .from(appointmentRescheduleRequests).innerJoin(appointments, eq(appointments.id, appointmentRescheduleRequests.appointmentId)).where(eq(appointmentRescheduleRequests.id, id)).limit(1);
  return request;
}

/** Approvazione richiesta di spostamento del cliente. Già approvata = nessun effetto. Le richieste scadute vengono riaperte per 5 minuti e ricontrollate. */
export async function approveCustomerReschedule(actor: ActorContext, input: { requestId: string }, options?: UnitOptions) {
  return runUnit(options, async tx => {
    const request = await loadCustomerRequest(tx, actor, input.requestId);
    if (!request) throw new DomainError("Richiesta di modifica non trovata.");
    if (request.businessId !== actor.businessId) throw new DomainError("Richiesta appartenente a un altro punto vendita.");
    if (request.status === "ACCEPTED") return { alreadyAccepted: true };
    if (request.status !== "PENDING") throw new DomainError("La richiesta è stata sostituita o rifiutata. Aggiorna l’agenda per vedere quella attiva.");
    if (request.proposerType !== "CUSTOMER") throw new DomainError("Questa proposta deve essere approvata dal cliente.");
    assertStaffScope(actor, request.currentStaffId, "La richiesta non riguarda un tuo appuntamento.");
    if (request.expiresAt <= new Date()) await tx.update(appointmentRescheduleRequests).set({ expiresAt: new Date(Date.now() + 5 * 60_000) }).where(and(eq(appointmentRescheduleRequests.id, input.requestId), eq(appointmentRescheduleRequests.status, "PENDING")));
    try { await approveRescheduleRequest(input.requestId, actor.actorUserId, tx); } catch (error) { throw new DomainError(error instanceof Error ? error.message : "Impossibile accettare la modifica."); }
    return { alreadyAccepted: false };
  });
}

export async function rejectCustomerReschedule(actor: ActorContext, input: { requestId: string }, options?: UnitOptions) {
  return runUnit(options, async tx => {
    const request = await loadCustomerRequest(tx, actor, input.requestId);
    if (!request || request.businessId !== actor.businessId) throw new DomainError("Richiesta non disponibile per questo punto vendita.");
    if (request.status !== "PENDING") throw new DomainError("La richiesta è già stata gestita.");
    if (request.proposerType !== "CUSTOMER") throw new DomainError("Questa proposta deve essere gestita dal cliente.");
    assertStaffScope(actor, request.currentStaffId, "La richiesta non riguarda un tuo appuntamento.");
    await tx.update(appointmentRescheduleRequests).set({ status: "REJECTED", respondedAt: new Date() }).where(eq(appointmentRescheduleRequests.id, input.requestId));
  });
}

/** Sessioni di un servizio a capienza (corsi): una o più occorrenze giornaliere/settimanali. */
export async function createServiceOccurrences(actor: ActorContext, input: { serviceId: string; staffId: string; startsAt: string; capacity: number; frequency: "ONCE" | "DAILY" | "WEEKLY"; occurrences: number; interval: number; timezone: string }, options?: UnitOptions) {
  assertStaffScope(actor, input.staffId, "Puoi programmare sessioni solo per te.");
  return runUnit(options, async tx => {
    const [service] = await tx.select({ id: services.id, duration: services.durationMinutes }).from(services).innerJoin(staffServices, and(eq(staffServices.serviceId, services.id), eq(staffServices.staffId, input.staffId), eq(staffServices.businessId, actor.businessId))).where(and(eq(services.id, input.serviceId), eq(services.businessId, actor.businessId), eq(services.active, true))).limit(1);
    if (!service) throw new DomainError("Servizio non compatibile con l’operatore.");
    const [baseDate, baseTime] = input.startsAt.split("T"), count = input.frequency === "ONCE" ? 1 : input.occurrences, stepDays = input.frequency === "WEEKLY" ? 7 * input.interval : input.interval;
    const rows = Array.from({ length: count }, (_, index) => {
      const localDate = new Date(`${baseDate}T12:00:00Z`); localDate.setUTCDate(localDate.getUTCDate() + index * stepDays);
      const startsAt = zonedLocalToUtc(`${localDate.toISOString().slice(0, 10)}T${baseTime}`, input.timezone);
      return { businessId: actor.businessId, serviceId: service.id, staffId: input.staffId, startsAt, endsAt: new Date(startsAt.getTime() + service.duration * 60_000), capacity: input.capacity };
    });
    const created = await tx.insert(serviceOccurrences).values(rows).onConflictDoNothing().returning({ id: serviceOccurrences.id });
    return { occurrenceIds: created.map(row => row.id) };
  });
}

export async function cancelServiceOccurrence(actor: ActorContext, input: { occurrenceId: string }, options?: UnitOptions) {
  return runUnit(options, async tx => {
    const [occurrence] = await tx.select().from(serviceOccurrences).where(and(eq(serviceOccurrences.id, input.occurrenceId), eq(serviceOccurrences.businessId, actor.businessId))).limit(1);
    if (!occurrence) throw new DomainError("Sessione non trovata.");
    assertStaffScope(actor, occurrence.staffId, "Puoi modificare solo le tue sessioni.");
    const [booking] = await tx.select({ id: appointments.id }).from(appointments).where(and(eq(appointments.businessId, actor.businessId), eq(appointments.serviceId, occurrence.serviceId), eq(appointments.staffId, occurrence.staffId), eq(appointments.startsAt, occurrence.startsAt), inArray(appointments.status, ["BOOKED", "CONFIRMED", "ARRIVED"]))).limit(1);
    if (booking) throw new DomainError("La sessione ha già iscritti: annulla prima le relative prenotazioni.");
    await tx.update(serviceOccurrences).set({ active: false }).where(eq(serviceOccurrences.id, input.occurrenceId));
  });
}

export async function removeWaitlistEntry(actor: ActorContext, input: { entryId: string }, options?: UnitOptions) {
  return runUnit(options, async tx => {
    await tx.update(serviceWaitlist).set({ status: "REMOVED", offerTokenHash: null, offerExpiresAt: null, updatedAt: new Date() }).where(and(eq(serviceWaitlist.id, input.entryId), eq(serviceWaitlist.businessId, actor.businessId)));
  });
}

export async function businessTimezone(businessId: string) {
  const [row] = await db.select({ timezone: businesses.timezone, name: businesses.name }).from(businesses).where(eq(businesses.id, businessId)).limit(1);
  return row ?? { timezone: "Europe/Rome", name: "" };
}
