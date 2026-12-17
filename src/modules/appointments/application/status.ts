import { and, eq, sql } from "drizzle-orm";
import { appointmentAdditionalServices, appointmentEvents, appointmentPayments, appointmentProducts, appointments } from "@/db/schema";
import { offerNextWaitlist } from "@/lib/waitlist";
import { awardCompletionPoints, reverseAppointmentRedemption } from "@/modules/fidelity/application/points";
import { actorNote, assertStaffScope, DomainError, runUnit, type ActorContext, type Tx, type UnitOptions } from "@/modules/shared/application/actor";
import { canTransitionAppointment, type AppointmentStatus } from "../domain/status";
import { appointmentBalance, applyPayment, preservedPaymentStatus } from "../domain/pricing";

export async function lockAppointment(tx: Tx, businessId: string, id: string, message = "Appuntamento non trovato.") {
  const [row] = await tx.select().from(appointments).where(and(eq(appointments.id, id), eq(appointments.businessId, businessId))).limit(1).for("update");
  if (!row) throw new DomainError(message);
  return row;
}

export type StatusChangeInput = {
  appointmentId: string;
  status: AppointmentStatus;
  completionNote?: string;
  /** "PAID"/"UNPAID": stato pagamento impostato al completamento (dashboard, titolare). "PRESERVE": conserva gli incassi registrati (postazione). */
  payment: "PAID" | "UNPAID" | "PRESERVE";
  /** true: applica la macchina a stati (BOOKED→CONFIRMED/ARRIVED consentiti, stato uguale = nessun effetto). */
  strict: boolean;
  note?: string;
};

/** Cambio stato appuntamento con effetti: punti Fidelity al completamento, storno premio e offerta lista d'attesa all'annullamento. */
export async function changeAppointmentStatus(actor: ActorContext, input: StatusChangeInput, options?: UnitOptions) {
  return runUnit(options, async (tx, defer) => {
    const current = await lockAppointment(tx, actor.businessId, input.appointmentId, "Appuntamento non disponibile.");
    assertStaffScope(actor, current.staffId, "Appuntamento non disponibile.");
    const from = current.status as AppointmentStatus, next = input.status;
    if (input.strict) {
      if (from === next) return { changed: false };
      const allowed = canTransitionAppointment(from, next) || (from === "BOOKED" && (next === "CONFIRMED" || next === "ARRIVED"));
      if (!allowed) throw new DomainError(`Passaggio di stato non consentito (${from} → ${next}).`);
    }
    let paymentStatus: string, paidAt: Date | null, note: string | undefined;
    if (input.payment === "PRESERVE") {
      paymentStatus = next === "COMPLETED" ? preservedPaymentStatus(current.paymentStatus) : current.paymentStatus;
      paidAt = current.paidAt;
      note = input.note;
    } else {
      paymentStatus = next === "COMPLETED" ? input.payment : "NOT_DUE";
      paidAt = paymentStatus === "PAID" ? new Date() : null;
      note = next === "COMPLETED" ? [input.completionNote, `Pagamento: ${paymentStatus === "PAID" ? "pagato" : "in sospeso"}`].filter(Boolean).join(" · ") : input.note;
    }
    await tx.update(appointments).set({ status: next, paymentStatus, paidAt, ...(next === "COMPLETED" && input.completionNote ? { notes: input.completionNote } : {}), version: sql`${appointments.version} + 1`, updatedAt: new Date() }).where(eq(appointments.id, current.id));
    await tx.insert(appointmentEvents).values({ appointmentId: current.id, businessId: actor.businessId, type: "STATUS_CHANGED", fromStatus: from, toStatus: next, actorId: actor.actorUserId ?? null, note: actorNote(actor, note) });
    if (next === "CANCELLED" && from !== "CANCELLED") {
      await reverseAppointmentRedemption(tx, actor.businessId, current.id, current.customerRelationId);
      defer(() => offerNextWaitlist({ businessId: actor.businessId, serviceId: current.serviceId, staffId: current.staffId, startsAt: current.startsAt }));
    }
    if (next === "COMPLETED" && from !== "COMPLETED") await awardCompletionPoints(tx, actor.businessId, current.customerRelationId, current.price);
    return { changed: true };
  });
}

/**
 * Incasso (acconto o saldo) su un appuntamento completato. Con `autoComplete` un appuntamento attivo viene prima
 * completato (conservando lo stato pagamento); altrimenti deve essere già COMPLETED.
 */
export async function recordAppointmentPayment(actor: ActorContext, input: { appointmentId: string; amount: number; method: "CASH" | "CARD" | "TRANSFER" | "OTHER" | "PACKAGE" | "GIFT_CARD" | "PREPAID"; note?: string | null; autoComplete?: boolean }, options?: UnitOptions) {
  return runUnit(options, async (tx, defer) => {
    let appointment = await lockAppointment(tx, actor.businessId, input.appointmentId, "Prenotazione non disponibile.");
    if (appointment.status !== "COMPLETED") {
      if (!input.autoComplete) throw new DomainError("Prenotazione non disponibile.");
      await changeAppointmentStatus(actor, { appointmentId: appointment.id, status: "COMPLETED", payment: "PRESERVE", strict: true, note: "Completato all'incasso" }, { tx, defer });
      appointment = await lockAppointment(tx, actor.businessId, input.appointmentId);
    }
    const [extras] = await tx.select({ total: sql<string>`coalesce(sum(${appointmentAdditionalServices.price}::numeric),0)` }).from(appointmentAdditionalServices).where(eq(appointmentAdditionalServices.appointmentId, appointment.id));
    const [products] = await tx.select({ total: sql<string>`coalesce(sum(${appointmentProducts.quantity}*${appointmentProducts.unitPrice}),0)` }).from(appointmentProducts).where(eq(appointmentProducts.appointmentId, appointment.id));
    const { total, paid } = appointmentBalance({ price: appointment.price, extrasTotal: extras?.total, productsTotal: products?.total, amountPaid: appointment.amountPaid });
    const outcome = applyPayment({ total, paid, amount: input.amount });
    if (!outcome.ok) throw new DomainError(`L’importo supera il residuo di € ${outcome.balance.toFixed(2)}.`);
    await tx.insert(appointmentPayments).values({ businessId: actor.businessId, appointmentId: appointment.id, amount: input.amount.toFixed(2), method: input.method, note: input.note || (actor.actorUserId ? null : actor.actorLabel), actorId: actor.actorUserId ?? null });
    await tx.update(appointments).set({ amountPaid: outcome.amountPaid.toFixed(2), paymentStatus: outcome.status, paidAt: outcome.status === "PAID" ? new Date() : null, version: sql`${appointments.version} + 1`, updatedAt: new Date() }).where(eq(appointments.id, appointment.id));
    await tx.insert(appointmentEvents).values({ appointmentId: appointment.id, businessId: actor.businessId, type: outcome.status === "PAID" ? "PAYMENT_SETTLED" : "PAYMENT_RECORDED", actorId: actor.actorUserId ?? null, note: actorNote(actor, `Incasso € ${input.amount.toFixed(2)} · ${input.method}${input.note ? ` · ${input.note}` : ""}`) });
    return { amountPaid: outcome.amountPaid.toFixed(2), paymentStatus: outcome.status, total: total.toFixed(2) };
  });
}
