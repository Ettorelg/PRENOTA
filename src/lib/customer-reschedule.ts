import { and, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { appointments, customerRelations, staffMembers, staffServices } from "@/db/schema";
import { ensureRescheduleSchema } from "@/lib/ensure-reschedule-schema";
import { assertBusinessActive } from "@/lib/licence";
import { notifyBusinessTeam } from "@/lib/push-notifications";
import { createRescheduleRequest } from "@/lib/reschedule-requests";
import { assertSlotAvailable, lockStaffSchedule } from "@/modules/appointments/application/booking";
import { zonedLocalToUtc } from "@/modules/availability/domain/timezone";
import { DomainError } from "@/modules/shared/application/actor";

const when = (date: Date, timeZone: string) => date.toLocaleString("it-IT", { dateStyle: "short", timeStyle: "short", timeZone });

/** Modificabile online: prenotato/confermato e almeno un'ora prima dell'inizio. */
export const customerCanReschedule = (status: string, startsAt: Date, now = new Date()) => ["BOOKED", "CONFIRMED"].includes(status) && startsAt.getTime() - now.getTime() >= 60 * 60 * 1000;

/**
 * Richiesta di spostamento dal cliente (area clienti con login, oppure link firmato del promemoria con `userId: null`,
 * dove l'autorizzazione è il link stesso). Il vecchio orario resta valido finché il salone non accetta.
 */
export async function requestCustomerReschedule(input: { appointmentId: string; staffId: string; startsAtLocal: string; userId: string | null }) {
  await ensureRescheduleSchema();
  const proposal = await db.transaction(async tx => {
    const [booking] = await tx.select({ id: appointments.id, businessId: appointments.businessId, serviceId: appointments.serviceId, duration: appointments.durationMinutes, timezone: appointments.timezone, status: appointments.status, startsAt: appointments.startsAt, version: appointments.version })
      .from(appointments).innerJoin(customerRelations, eq(customerRelations.id, appointments.customerRelationId))
      .where(and(eq(appointments.id, input.appointmentId), input.userId ? eq(customerRelations.userId, input.userId) : undefined)).limit(1);
    if (!booking || !customerCanReschedule(booking.status, booking.startsAt)) throw new DomainError("Questa prenotazione non può più essere modificata online.");
    await assertBusinessActive(booking.businessId, tx);
    const [enabled] = await tx.select({ id: staffMembers.id }).from(staffServices).innerJoin(staffMembers, and(eq(staffMembers.id, staffServices.staffId), eq(staffMembers.active, true), eq(staffMembers.businessId, booking.businessId)))
      .where(and(eq(staffServices.businessId, booking.businessId), eq(staffServices.staffId, input.staffId), eq(staffServices.serviceId, booking.serviceId))).limit(1);
    if (!enabled) throw new DomainError("Operatore non disponibile per questo servizio.");
    const startsAt = zonedLocalToUtc(input.startsAtLocal, booking.timezone), endsAt = new Date(startsAt.getTime() + booking.duration * 60_000);
    if (startsAt.getTime() - Date.now() < 60 * 60 * 1000) throw new DomainError("Scegli un orario futuro (almeno un’ora da adesso).");
    await lockStaffSchedule(tx, input.staffId);
    try {
      await assertSlotAvailable(tx, { businessId: booking.businessId, staffId: input.staffId, startsAt, endsAt, timezone: booking.timezone, excludeAppointmentId: booking.id });
    } catch (error) {
      if (error instanceof DomainError && (error.details as { code?: string } | undefined)?.code === "OVERLAP") throw new DomainError("Lo slot è stato appena occupato. Scegline un altro.");
      throw error;
    }
    return { businessId: booking.businessId, staffId: input.staffId, startsAt, endsAt, version: booking.version, timezone: booking.timezone };
  });
  await createRescheduleRequest({ appointmentId: input.appointmentId, businessId: proposal.businessId, staffId: proposal.staffId, startsAt: proposal.startsAt, endsAt: proposal.endsAt, version: proposal.version, proposerType: "CUSTOMER", proposedBy: input.userId });
  await notifyBusinessTeam({ businessId: proposal.businessId, staffId: proposal.staffId, title: "Richiesta di spostamento", body: `Un cliente chiede di spostare l’appuntamento al ${when(proposal.startsAt, proposal.timezone)}`, url: `/app/lavoro/appuntamenti/${input.appointmentId}` }).catch(error => console.error("Team push failed", error));
  return proposal;
}
