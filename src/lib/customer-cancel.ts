import { and, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { appointmentEvents, appointmentRescheduleRequests, appointments, customerRelations, fidelityCards, fidelityRedemptions } from "@/db/schema";
import { ensureRescheduleSchema } from "@/lib/ensure-reschedule-schema";
import { assertBusinessActive } from "@/lib/licence";
import { notifyBusinessTeam } from "@/lib/push-notifications";
import { refundAfterCancellation } from "@/lib/online-payments/payments";
import { cancellationPreview } from "@/lib/online-payments/cancel-preview";
import { connectConfigured, loadOnlinePaymentSettings } from "@/lib/online-payments/settings";
import { ensureOnlinePaymentSchema } from "@/lib/online-payments/schema";

const when = (date: Date, timeZone: string) => date.toLocaleString("it-IT", { dateStyle: "short", timeStyle: "short", timeZone });

/** Annullamento da parte del cliente (area clienti o link del promemoria). Senza userId l'autorizzazione è a carico del chiamante (es. link firmato). */
export async function cancelAppointmentAsCustomer(id: string, opts: { userId?: string | null; note: string }) {
  await ensureRescheduleSchema();
  const cancelled = await db.transaction(async (tx) => {
    const [booking] = await tx
      .select({
        id: appointments.id,
        businessId: appointments.businessId,
        staffId: appointments.staffId,
        serviceName: appointments.serviceName,
        timezone: appointments.timezone,
        customerName: customerRelations.name,
        status: appointments.status,
        startsAt: appointments.startsAt,
        customerId: appointments.customerRelationId,
        version: appointments.version,
      })
      .from(appointments)
      .innerJoin(customerRelations, eq(customerRelations.id, appointments.customerRelationId))
      .where(and(eq(appointments.id, id), opts.userId ? eq(customerRelations.userId, opts.userId) : undefined))
      .limit(1);

    if (!booking || !["BOOKED", "CONFIRMED"].includes(booking.status) || booking.startsAt.getTime() - Date.now() < 60 * 60 * 1000) {
      throw new Error("Questo appuntamento non può più essere annullato online.");
    }
    await assertBusinessActive(booking.businessId, tx);

    const updated = await tx
      .update(appointments)
      .set({ status: "CANCELLED", version: sql`${appointments.version} + 1`, updatedAt: new Date() })
      .where(and(eq(appointments.id, id), eq(appointments.status, booking.status), eq(appointments.version, booking.version)))
      .returning({ id: appointments.id });
    if (!updated.length) throw new Error("L’appuntamento è già stato modificato. Aggiorna la pagina e riprova.");

    const [redemption] = await tx
      .select()
      .from(fidelityRedemptions)
      .where(and(eq(fidelityRedemptions.appointmentId, id), isNull(fidelityRedemptions.reversedAt)))
      .limit(1);
    if (redemption) {
      await tx
        .update(fidelityCards)
        .set({ points: sql`${fidelityCards.points} + ${redemption.pointsSpent}`, updatedAt: new Date() })
        .where(and(eq(fidelityCards.businessId, booking.businessId), eq(fidelityCards.customerRelationId, booking.customerId)));
      await tx.update(fidelityRedemptions).set({ reversedAt: new Date() }).where(eq(fidelityRedemptions.id, redemption.id));
    }

    await tx.update(appointmentRescheduleRequests).set({ status: "CANCELLED", respondedAt: new Date() }).where(and(eq(appointmentRescheduleRequests.appointmentId, id), eq(appointmentRescheduleRequests.status, "PENDING")));
    await tx.insert(appointmentEvents).values({
      appointmentId: id,
      businessId: booking.businessId,
      type: "STATUS_CHANGED",
      fromStatus: booking.status,
      toStatus: "CANCELLED",
      actorId: opts.userId ?? null,
      note: opts.note,
    });
    return booking;
  });
  // Pagamento online: rimborso secondo la politica del salone (preavviso minimo), mai bloccante per l'annullamento.
  await refundAfterCancellation(id);
  await notifyBusinessTeam({ businessId: cancelled.businessId, staffId: cancelled.staffId, title: "Prenotazione annullata", body: `${cancelled.customerName} · ${cancelled.serviceName} · ${when(cancelled.startsAt, cancelled.timezone)}`, url: `/app/lavoro/appuntamenti/${cancelled.id}` }).catch(error => console.error("Team push failed", error));
  return cancelled;
}

/** Anteprima (lato server) dell'esito economico dell'annullamento, con la stessa regola del rimborso reale. */
export async function loadCancellationPreview(id: string) {
  await ensureOnlinePaymentSchema();
  const [row] = (await db.execute(sql`select business_id, starts_at, online_payment_status, online_payment_kind, online_paid_cents, online_refunded_cents from appointments where id=${id}`)).rows as Record<string, unknown>[];
  if (!row) return null;
  const enabled = connectConfigured();
  const settings = enabled && row.online_payment_status ? await loadOnlinePaymentSettings(String(row.business_id)) : null;
  return cancellationPreview({
    onlineStatus: (row.online_payment_status as string | null) ?? null,
    kind: (row.online_payment_kind as string | null) ?? null,
    paidCents: Number(row.online_paid_cents ?? 0),
    refundedCents: Number(row.online_refunded_cents ?? 0),
    startsAt: new Date(row.starts_at as string),
    now: new Date(),
    refundHours: settings?.refundHours ?? 24,
    paymentsEnabled: enabled,
  });
}
