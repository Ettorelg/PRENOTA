export const appointmentStatuses = ["BOOKED", "CONFIRMED", "ARRIVED", "COMPLETED", "CANCELLED", "NO_SHOW"] as const;
export type AppointmentStatus = (typeof appointmentStatuses)[number];

const transitions: Record<AppointmentStatus, readonly AppointmentStatus[]> = {
  BOOKED: ["COMPLETED", "CANCELLED", "NO_SHOW"],
  CONFIRMED: ["ARRIVED", "COMPLETED", "CANCELLED", "NO_SHOW"],
  ARRIVED: ["COMPLETED", "CANCELLED", "NO_SHOW"],
  COMPLETED: [],
  CANCELLED: [],
  NO_SHOW: [],
};

export function canTransitionAppointment(from: AppointmentStatus, to: AppointmentStatus) {
  return transitions[from].includes(to);
}

export function isAppointmentStatus(value: string): value is AppointmentStatus {
  return appointmentStatuses.includes(value as AppointmentStatus);
}

/**
 * Annulla "Arrivato" (ARRIVED → CONFIRMED): l'unico ritorno indietro consentito, per correggere un tocco sbagliato.
 * Solo finché sull'appuntamento non è stato incassato nulla (dopo un incasso si usa lo storno).
 */
export function canUndoArrival(from: AppointmentStatus, to: AppointmentStatus, amountPaid: number) {
  return from === "ARRIVED" && to === "CONFIRMED" && !(amountPaid > 0);
}
