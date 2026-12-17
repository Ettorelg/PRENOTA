import { and, eq, sql } from "drizzle-orm";
import { staffInvitations } from "@/db/schema/staff-invitations";
import { appointments, businessMemberships, customerRelations, locations, services, staffAbsences, staffMembers, staffServices, workingHours } from "@/db/schema";
import { sendAbsenceConflictNotification } from "@/lib/staff-invitations";
import { validateDailyShifts, type DailyShift } from "@/modules/availability/domain/staff-shifts";
import { assertStaffScope, DomainError, runUnit, type ActorContext, type UnitOptions } from "@/modules/shared/application/actor";
import { assertStaffLimit } from "@/lib/billing/service";
import { PlanLimitError } from "@/lib/billing/state";

export async function createStaffMember(actor: ActorContext, input: { name: string; title?: string | null; locationId?: string; staffId?: string }, options?: UnitOptions) {
  return runUnit(options, async tx => {
    const locationId = input.locationId ?? (await tx.select({ id: locations.id }).from(locations).where(eq(locations.businessId, actor.businessId)).limit(1))[0]?.id;
    if (!locationId) throw new DomainError("Sede non configurata.");
    // Limite del piano (dashboard e postazioni passano entrambe da qui).
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"staff:" + actor.businessId}))`);
    try { await assertStaffLimit(actor.businessId, tx); } catch (error) { if (error instanceof PlanLimitError) throw new DomainError(error.message); throw error; }
    const [created] = await tx.insert(staffMembers).values({ ...(input.staffId ? { id: input.staffId } : {}), businessId: actor.businessId, locationId, name: input.name, title: input.title ?? undefined }).returning({ id: staffMembers.id });
    return { staffId: created.id };
  });
}

export async function updateStaffMember(actor: ActorContext, input: { staffId: string; name: string; title?: string | null }, options?: UnitOptions) {
  return runUnit(options, async tx => {
    const updated = await tx.update(staffMembers).set({ name: input.name, title: input.title ?? null, updatedAt: new Date() }).where(and(eq(staffMembers.id, input.staffId), eq(staffMembers.businessId, actor.businessId))).returning({ id: staffMembers.id });
    return { found: updated.length > 0 };
  });
}

/** Elimina l'operatore (o lo disattiva se ha appuntamenti storici) con turni, assenze, abilitazioni e accesso staff. */
export async function deleteStaffMember(actor: ActorContext, input: { staffId: string }, options?: UnitOptions) {
  const { businessId } = actor, id = input.staffId;
  return runUnit(options, async tx => {
    const [member] = await tx.select({ userId: staffMembers.userId }).from(staffMembers).where(and(eq(staffMembers.id, id), eq(staffMembers.businessId, businessId))).limit(1);
    const [linkedAppointment] = await tx.select({ id: appointments.id }).from(appointments).where(and(eq(appointments.staffId, id), eq(appointments.businessId, businessId))).limit(1);
    await tx.delete(staffServices).where(and(eq(staffServices.staffId, id), eq(staffServices.businessId, businessId)));
    await tx.delete(workingHours).where(and(eq(workingHours.staffId, id), eq(workingHours.businessId, businessId)));
    await tx.delete(staffAbsences).where(and(eq(staffAbsences.staffId, id), eq(staffAbsences.businessId, businessId)));
    if (member?.userId) await tx.delete(businessMemberships).where(and(eq(businessMemberships.businessId, businessId), eq(businessMemberships.userId, member.userId), eq(businessMemberships.role, "STAFF")));
    if (linkedAppointment) await tx.update(staffMembers).set({ active: false, updatedAt: new Date() }).where(and(eq(staffMembers.id, id), eq(staffMembers.businessId, businessId)));
    else await tx.delete(staffMembers).where(and(eq(staffMembers.id, id), eq(staffMembers.businessId, businessId)));
    return { deactivated: Boolean(linkedAppointment) };
  });
}

export async function assignServiceToStaff(actor: ActorContext, input: { staffId: string; serviceId: string }, options?: UnitOptions) {
  return runUnit(options, async tx => {
    const [staff] = await tx.select({ id: staffMembers.id }).from(staffMembers).where(and(eq(staffMembers.id, input.staffId), eq(staffMembers.businessId, actor.businessId), eq(staffMembers.active, true))).limit(1);
    const [service] = await tx.select({ id: services.id }).from(services).where(and(eq(services.id, input.serviceId), eq(services.businessId, actor.businessId), eq(services.active, true))).limit(1);
    if (!staff || !service) throw new DomainError("Operatore o servizio non valido.");
    await tx.insert(staffServices).values({ ...input, businessId: actor.businessId }).onConflictDoNothing();
  });
}

export async function removeServiceFromStaff(actor: ActorContext, input: { staffId: string; serviceId: string }, options?: UnitOptions) {
  return runUnit(options, async tx => {
    await tx.delete(staffServices).where(and(eq(staffServices.staffId, input.staffId), eq(staffServices.serviceId, input.serviceId), eq(staffServices.businessId, actor.businessId)));
  });
}

/** Sostituisce i turni di un giorno (weekday 0 = domenica). `shifts` vuoto = giorno libero. */
export async function saveWorkingDay(actor: ActorContext, input: { staffId: string; weekday: number; shifts: DailyShift[] }, options?: UnitOptions) {
  let shifts: DailyShift[] = [];
  try { if (input.shifts.length) shifts = validateDailyShifts(input.shifts); } catch (error) { throw new DomainError(error instanceof Error ? error.message : "Turni non validi."); }
  return runUnit(options, async tx => {
    const [staff] = await tx.select({ id: staffMembers.id }).from(staffMembers).where(and(eq(staffMembers.id, input.staffId), eq(staffMembers.businessId, actor.businessId), eq(staffMembers.active, true))).limit(1);
    if (!staff) throw new DomainError("Operatore non valido.");
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`${input.staffId}:${input.weekday}`}))`);
    await tx.delete(workingHours).where(and(eq(workingHours.businessId, actor.businessId), eq(workingHours.staffId, input.staffId), eq(workingHours.weekday, input.weekday)));
    if (shifts.length) await tx.insert(workingHours).values(shifts.map(shift => ({ businessId: actor.businessId, staffId: input.staffId, weekday: input.weekday, ...shift })));
  });
}

export const ABSENCE_CONFLICT_MESSAGE = "Sono presenti appuntamenti sovrapposti. Spostali oppure conferma esplicitamente l’assenza.";

/**
 * Assenza operatore. Con appuntamenti attivi sovrapposti: senza `force` errore (dettagli = elenco conflitti);
 * con `force` l'assenza è registrata e i clienti con email vengono avvisati.
 */
export async function addStaffAbsence(actor: ActorContext, input: { staffId: string; startsAt: Date; endsAt: Date; reason?: string | null; force: boolean; timezone: string; businessName: string; absenceId?: string }, options?: UnitOptions) {
  if (input.endsAt <= input.startsAt) throw new DomainError("La fine dell’assenza deve essere successiva all’inizio.");
  assertStaffScope(actor, input.staffId, "Puoi registrare solo le tue assenze.");
  return runUnit(options, async (tx, defer) => {
    const [staff] = await tx.select({ id: staffMembers.id }).from(staffMembers).where(and(eq(staffMembers.id, input.staffId), eq(staffMembers.businessId, actor.businessId), eq(staffMembers.active, true))).limit(1);
    if (!staff) throw new DomainError("Profilo operatore non collegato.");
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${staff.id}))`);
    const rows = await tx.select({ id: appointments.id, email: customerRelations.email, customerName: customerRelations.name, serviceName: appointments.serviceName, startsAt: appointments.startsAt }).from(appointments).leftJoin(customerRelations, eq(customerRelations.id, appointments.customerRelationId))
      .where(and(eq(appointments.businessId, actor.businessId), eq(appointments.staffId, staff.id), sql`${appointments.status} in ('BOOKED', 'CONFIRMED', 'ARRIVED')`, sql`${appointments.startsAt} < ${input.endsAt}`, sql`${appointments.endsAt} > ${input.startsAt}`));
    const conflicts = rows.map(row => ({ appointmentId: row.id, customerName: row.customerName, serviceName: row.serviceName, startsAt: row.startsAt.toISOString(), notified: Boolean(row.email) }));
    if (rows.length && !input.force) throw new DomainError(ABSENCE_CONFLICT_MESSAGE, { conflicts });
    const [absence] = await tx.insert(staffAbsences).values({ ...(input.absenceId ? { id: input.absenceId } : {}), businessId: actor.businessId, staffId: staff.id, startsAt: input.startsAt, endsAt: input.endsAt, reason: input.reason ?? undefined }).returning({ id: staffAbsences.id });
    if (input.force && rows.length) defer(() => Promise.allSettled(rows.filter(item => item.email).map(item => sendAbsenceConflictNotification({ businessId: actor.businessId, email: item.email!, businessName: input.businessName, serviceName: item.serviceName, startsAt: item.startsAt, timezone: input.timezone, appointmentId: item.id }))));
    return { absenceId: absence.id, conflicts };
  });
}

/** Revoca l'accesso all'app Staff: scollega l'account dal profilo operatore, rimuove il ruolo STAFF e l'invito. Il titolare non è revocabile. */
export async function revokeStaffAccess(actor: ActorContext, input: { staffId: string }, options?: UnitOptions) {
  return runUnit(options, async tx => {
    const [member] = await tx.select({ userId: staffMembers.userId }).from(staffMembers).where(and(eq(staffMembers.id, input.staffId), eq(staffMembers.businessId, actor.businessId))).limit(1);
    if (!member) throw new DomainError("Operatore non trovato.");
    if (member.userId) {
      const [membership] = await tx.select({ role: businessMemberships.role }).from(businessMemberships).where(and(eq(businessMemberships.businessId, actor.businessId), eq(businessMemberships.userId, member.userId))).limit(1);
      if (membership?.role === "OWNER") throw new DomainError("Non puoi revocare l'accesso del titolare.");
      await tx.delete(businessMemberships).where(and(eq(businessMemberships.businessId, actor.businessId), eq(businessMemberships.userId, member.userId), eq(businessMemberships.role, "STAFF")));
      await tx.update(staffMembers).set({ userId: null, updatedAt: new Date() }).where(and(eq(staffMembers.id, input.staffId), eq(staffMembers.businessId, actor.businessId)));
    }
    await tx.delete(staffInvitations).where(and(eq(staffInvitations.staffId, input.staffId), eq(staffInvitations.businessId, actor.businessId)));
    return { revoked: true };
  });
}
