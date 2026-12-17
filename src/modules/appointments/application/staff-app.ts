import { eq, sql } from "drizzle-orm";
import { appointmentEvents, appointments } from "@/db/schema";
import { actorNote, DomainError, runUnit, type ActorContext, type UnitOptions } from "@/modules/shared/application/actor";
import { canActOnAppointment, canStaffAppTransition, type StaffAppStatus } from "@/modules/staff/domain/permissions";
import type { AppointmentStatus } from "../domain/status";
import { changeAppointmentStatus, lockAppointment } from "./status";

const NOT_YOURS = "Puoi aggiornare solo i tuoi appuntamenti.";

/**
 * App Staff: arrivato / completato / non presentato. Nessun incasso (stato pagamento conservato, come alla postazione).
 * L'operatore (actor.staffRestrictionId) può agire solo sui propri appuntamenti; il titolare su tutti.
 */
export async function setStatusFromStaffApp(actor: ActorContext, input: { appointmentId: string; status: StaffAppStatus }, options?: UnitOptions) {
  return runUnit(options, async (tx, defer) => {
    const current = await lockAppointment(tx, actor.businessId, input.appointmentId, "Appuntamento non disponibile.");
    if (!canActOnAppointment(actor, current.staffId)) throw new DomainError(NOT_YOURS);
    if (!canStaffAppTransition(current.status as AppointmentStatus, input.status)) throw new DomainError("Questo passaggio di stato non è consentito dall'app.");
    return changeAppointmentStatus(actor, { appointmentId: current.id, status: input.status, payment: "PRESERVE", strict: true, note: "Da app Staff" }, { tx, defer });
  });
}

/** Aggiunge una nota all'appuntamento (in coda alle note esistenti) e la registra nello storico. */
export async function addAppointmentNote(actor: ActorContext, input: { appointmentId: string; note: string }, options?: UnitOptions) {
  const note = input.note.trim();
  if (!note || note.length > 500) throw new DomainError("La nota deve contenere da 1 a 500 caratteri.");
  return runUnit(options, async tx => {
    const current = await lockAppointment(tx, actor.businessId, input.appointmentId, "Appuntamento non disponibile.");
    if (!canActOnAppointment(actor, current.staffId)) throw new DomainError(NOT_YOURS);
    const notes = current.notes ? `${current.notes}\n${note}` : note;
    await tx.update(appointments).set({ notes, version: sql`${appointments.version} + 1`, updatedAt: new Date() }).where(eq(appointments.id, current.id));
    await tx.insert(appointmentEvents).values({ appointmentId: current.id, businessId: actor.businessId, type: "NOTE_ADDED", actorId: actor.actorUserId ?? null, note: actorNote(actor, note) });
    return { notes };
  });
}
