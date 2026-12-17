import { canTransitionAppointment, type AppointmentStatus } from "@/modules/appointments/domain/status";

/** Ruolo/ambito di chi usa l'app Staff. `staffRestrictionId` presente = operatore (STAFF) limitato ai propri appuntamenti. */
export type StaffScope = { staffRestrictionId?: string };

/** Il titolare (nessuna restrizione) agisce su tutto; l'operatore solo sugli appuntamenti assegnati a sé. */
export function canActOnAppointment(scope: StaffScope, appointmentStaffId: string) {
  return !scope.staffRestrictionId || scope.staffRestrictionId === appointmentStaffId;
}

/** Stati impostabili dall'app Staff: arrivo, completato senza incasso, non presentato. Annullamenti e incassi restano alla postazione. */
export const STAFF_APP_STATUSES = ["ARRIVED", "COMPLETED", "NO_SHOW"] as const;
export type StaffAppStatus = (typeof STAFF_APP_STATUSES)[number];
export const isStaffAppStatus = (value: string): value is StaffAppStatus => (STAFF_APP_STATUSES as readonly string[]).includes(value);

/** Transizione consentita dall'app Staff (BOOKED → ARRIVED ammesso come alla postazione). */
export function canStaffAppTransition(from: AppointmentStatus, to: StaffAppStatus) {
  if (from === to) return false;
  return canTransitionAppointment(from, to) || (from === "BOOKED" && to === "ARRIVED");
}

/** Azioni disponibili sull'appuntamento per questo attore. */
export function availableStaffActions(scope: StaffScope, appointment: { staffId: string; status: AppointmentStatus }): StaffAppStatus[] {
  if (!canActOnAppointment(scope, appointment.staffId)) return [];
  return STAFF_APP_STATUSES.filter(status => canStaffAppTransition(appointment.status, status));
}
