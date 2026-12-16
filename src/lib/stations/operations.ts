import { and, eq, gt, isNull, lt, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { appointmentEvents, appointmentPayments, appointments, customerRelations, fidelityCards, fidelityRedemptions, fidelitySettings, locations, services } from "@/db/schema";
import { offerNextWaitlist } from "@/lib/waitlist";
import { canTransitionAppointment, isAppointmentStatus, type AppointmentStatus } from "@/modules/appointments/domain/status";
import { calculateEarnedPoints } from "@/modules/fidelity/domain/rewards";
import type { StationDevice } from "./auth";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
export class OperationError extends Error { constructor(message: string, public retry = false) { super(message); } }

const uuid = z.string().uuid();
export const operationSchema = z.object({ id: uuid, type: z.string(), operatorId: uuid.nullish(), at: z.string().optional(), data: z.record(z.string(), z.unknown()) });
export type StationOperation = z.infer<typeof operationSchema>;

const PERMISSION: Record<string, string> = { "appointment.status": "agenda.edit", "appointment.create": "agenda.edit", "payment.record": "cassa.incassa", "fiscal.receipt": "cassa.fiscale" };

async function operatorAllowed(device: StationDevice, operatorId: string | null | undefined, permission: string) {
  if (!operatorId) throw new OperationError("Operatore mancante.");
  const rows = await db.execute(sql`select permissions, admin, active from station_operators where id=${operatorId} and business_id=${device.businessId}`);
  const op = rows.rows[0] as { permissions: string; admin: boolean; active: boolean } | undefined;
  if (!op?.active) throw new OperationError("Operatore non valido o disattivato.");
  if (!op.admin && !(JSON.parse(op.permissions || "[]") as string[]).includes(permission)) throw new OperationError("Permesso negato per questo operatore.");
}

/** Applica un'operazione in modo idempotente (stesso id → nessun effetto). */
export async function applyOperation(device: StationDevice, op: StationOperation): Promise<{ id: string; ok: boolean; error?: string; retry?: boolean }> {
  const done = await db.execute(sql`select ok, error from station_operations where id=${op.id}`);
  const previous = done.rows[0] as { ok: boolean; error: string | null } | undefined;
  if (previous) return previous.ok ? { id: op.id, ok: true } : { id: op.id, ok: false, error: previous.error ?? "Operazione rifiutata.", retry: false };
  try {
    const permission = PERMISSION[op.type];
    if (!permission) throw new OperationError(`Tipo di operazione non supportato: ${op.type}`);
    await operatorAllowed(device, op.operatorId, permission);
    const followUps: (() => Promise<unknown>)[] = [];
    await db.transaction(async tx => {
      if (op.type === "appointment.status") await changeStatus(tx, device, op, followUps);
      else if (op.type === "appointment.create") await createAppointment(tx, device, op);
      else if (op.type === "payment.record") await recordPayment(tx, device, op, followUps);
      else if (op.type === "fiscal.receipt") await recordFiscal(tx, device, op);
      await tx.execute(sql`insert into station_operations(id,business_id,device_id,operator_id,type,ok) values(${op.id},${device.businessId},${device.id},${op.operatorId ?? null},${op.type},true)`);
    });
    for (const task of followUps) await task().catch(error => console.error("Station follow-up failed", error));
    return { id: op.id, ok: true };
  } catch (error) {
    const known = error instanceof OperationError || error instanceof z.ZodError;
    const message = error instanceof z.ZodError ? "Dati operazione non validi." : error instanceof Error ? error.message : "Errore";
    if (!known) { console.error("Station operation failed", op.type, error); return { id: op.id, ok: false, error: "Errore temporaneo del server.", retry: true }; }
    await db.execute(sql`insert into station_operations(id,business_id,device_id,operator_id,type,ok,error) values(${op.id},${device.businessId},${device.id},${op.operatorId ?? null},${op.type},false,${message}) on conflict(id) do nothing`);
    return { id: op.id, ok: false, error: message, retry: false };
  }
}

async function loadAppointment(tx: Tx, businessId: string, id: string) {
  const [row] = await tx.select().from(appointments).where(and(eq(appointments.id, id), eq(appointments.businessId, businessId))).limit(1).for("update");
  if (!row) throw new OperationError("Appuntamento non trovato.");
  return row;
}

async function transition(tx: Tx, device: StationDevice, appointment: typeof appointments.$inferSelect, next: AppointmentStatus, note: string | undefined, followUps: (() => Promise<unknown>)[]) {
  const from = appointment.status as AppointmentStatus;
  if (from === next) return;
  const allowed = canTransitionAppointment(from, next) || (from === "BOOKED" && (next === "CONFIRMED" || next === "ARRIVED"));
  if (!allowed) throw new OperationError(`Passaggio di stato non consentito (${from} → ${next}).`);
  const paymentStatus = next === "COMPLETED" ? (appointment.paymentStatus === "PAID" ? "PAID" : appointment.paymentStatus === "PARTIALLY_PAID" ? "PARTIALLY_PAID" : "UNPAID") : appointment.paymentStatus;
  await tx.update(appointments).set({ status: next, paymentStatus, version: sql`${appointments.version} + 1`, updatedAt: new Date() }).where(eq(appointments.id, appointment.id));
  await tx.insert(appointmentEvents).values({ appointmentId: appointment.id, businessId: device.businessId, type: "STATUS_CHANGED", fromStatus: from, toStatus: next, note: note ?? `Postazione: ${device.name}` });
  if (next === "CANCELLED") {
    const [redemption] = await tx.select().from(fidelityRedemptions).where(and(eq(fidelityRedemptions.appointmentId, appointment.id), isNull(fidelityRedemptions.reversedAt))).limit(1);
    if (redemption) {
      await tx.update(fidelityCards).set({ points: sql`${fidelityCards.points} + ${redemption.pointsSpent}`, updatedAt: new Date() }).where(and(eq(fidelityCards.businessId, device.businessId), eq(fidelityCards.customerRelationId, appointment.customerRelationId)));
      await tx.update(fidelityRedemptions).set({ reversedAt: new Date() }).where(eq(fidelityRedemptions.id, redemption.id));
    }
    followUps.push(() => offerNextWaitlist({ businessId: device.businessId, serviceId: appointment.serviceId, staffId: appointment.staffId, startsAt: appointment.startsAt }));
  }
  if (next === "COMPLETED") {
    const [settings] = await tx.select().from(fidelitySettings).where(eq(fidelitySettings.businessId, device.businessId)).limit(1);
    if (settings) {
      const earned = calculateEarnedPoints(Number(appointment.price), settings.spendCents, settings.pointsAward, settings.awardMode as "BY_SPEND" | "PER_SERVICE" | "PER_APPOINTMENT");
      const expiresAt = new Date();
      expiresAt.setMonth(expiresAt.getMonth() + settings.pointsValidityMonths);
      await tx.insert(fidelityCards).values({ businessId: device.businessId, customerRelationId: appointment.customerRelationId, cardNumber: `AB-${crypto.randomUUID().slice(0, 8).toUpperCase()}`, points: earned, pointsExpiresAt: expiresAt })
        .onConflictDoUpdate({ target: [fidelityCards.businessId, fidelityCards.customerRelationId], set: { points: sql`${fidelityCards.points} + ${earned}`, pointsExpiresAt: expiresAt, updatedAt: new Date() } });
    }
  }
}

async function changeStatus(tx: Tx, device: StationDevice, op: StationOperation, followUps: (() => Promise<unknown>)[]) {
  const data = z.object({ appointmentId: uuid, status: z.string() }).parse(op.data);
  if (!isAppointmentStatus(data.status) || data.status === "BOOKED") throw new OperationError("Stato non valido.");
  await transition(tx, device, await loadAppointment(tx, device.businessId, data.appointmentId), data.status, undefined, followUps);
}

async function createAppointment(tx: Tx, device: StationDevice, op: StationOperation) {
  const data = z.object({ appointmentId: uuid, staffId: uuid, serviceId: uuid, startsAt: z.string().datetime({ offset: true }), customerId: uuid.nullish(), customer: z.object({ name: z.string().trim().min(2).max(100), phone: z.string().trim().max(30).nullish(), email: z.string().trim().email().nullish().or(z.literal("")) }).nullish(), notes: z.string().max(500).nullish() }).parse(op.data);
  const [service] = await tx.select().from(services).where(and(eq(services.id, data.serviceId), eq(services.businessId, device.businessId))).limit(1);
  if (!service) throw new OperationError("Servizio non trovato.");
  const [staffRow] = (await tx.execute(sql`select s.id, s.location_id, b.timezone from staff_members s join businesses b on b.id=s.business_id where s.id=${data.staffId} and s.business_id=${device.businessId} and s.active`)).rows as { id: string; location_id: string; timezone: string }[];
  if (!staffRow) throw new OperationError("Operatore non trovato.");
  const startsAt = new Date(data.startsAt), endsAt = new Date(startsAt.getTime() + service.durationMinutes * 60_000);
  const [overlap] = await tx.select({ id: appointments.id }).from(appointments).where(and(eq(appointments.businessId, device.businessId), eq(appointments.staffId, data.staffId), lt(appointments.startsAt, endsAt), gt(appointments.endsAt, startsAt), sql`${appointments.status} in ('BOOKED','CONFIRMED','ARRIVED')`)).limit(1);
  if (overlap) throw new OperationError("L'operatore ha già un appuntamento in quell'orario.");
  let customerId = data.customerId ?? undefined;
  if (customerId) {
    const [known] = await tx.select({ id: customerRelations.id }).from(customerRelations).where(and(eq(customerRelations.id, customerId), eq(customerRelations.businessId, device.businessId))).limit(1);
    if (!known) throw new OperationError("Cliente non trovato.");
  } else {
    if (!data.customer) throw new OperationError("Cliente mancante.");
    const email = data.customer.email ? data.customer.email.toLowerCase() : null;
    const [existing] = email ? await tx.select({ id: customerRelations.id }).from(customerRelations).where(and(eq(customerRelations.businessId, device.businessId), eq(customerRelations.email, email))).limit(1) : [];
    customerId = existing?.id ?? (await tx.insert(customerRelations).values({ businessId: device.businessId, name: data.customer.name, phone: data.customer.phone || null, email }).returning({ id: customerRelations.id }))[0].id;
  }
  const [location] = await tx.select({ id: locations.id }).from(locations).where(eq(locations.businessId, device.businessId)).limit(1);
  await tx.insert(appointments).values({ id: data.appointmentId, businessId: device.businessId, locationId: staffRow.location_id ?? location.id, customerRelationId: customerId, staffId: data.staffId, serviceId: service.id, serviceName: service.name, durationMinutes: service.durationMinutes, price: String(service.price), startsAt, endsAt, timezone: staffRow.timezone, notes: data.notes ?? null, source: "STATION", idempotencyKey: op.id }).onConflictDoNothing();
  await tx.insert(appointmentEvents).values({ appointmentId: data.appointmentId, businessId: device.businessId, type: "CREATED", toStatus: "BOOKED", note: `Postazione: ${device.name}` });
}

async function recordPayment(tx: Tx, device: StationDevice, op: StationOperation, followUps: (() => Promise<unknown>)[]) {
  const data = z.object({ appointmentId: uuid, amount: z.coerce.number().positive().max(100000), method: z.enum(["CASH", "CARD", "TRANSFER", "OTHER"]), note: z.string().max(300).nullish() }).parse(op.data);
  let appointment = await loadAppointment(tx, device.businessId, data.appointmentId);
  if (appointment.status !== "COMPLETED") {
    await transition(tx, device, appointment, "COMPLETED", "Completato all'incasso", followUps);
    appointment = await loadAppointment(tx, device.businessId, data.appointmentId);
  }
  const [extra] = (await tx.execute(sql`select coalesce((select sum(price::numeric) from appointment_additional_services where appointment_id=${appointment.id}),0) + coalesce((select sum(quantity*unit_price) from appointment_products where appointment_id=${appointment.id}),0) as total`)).rows as { total: string }[];
  const total = Number(appointment.price) + Number(extra?.total ?? 0), paid = Number(appointment.amountPaid ?? 0), balance = Math.max(0, total - paid);
  if (data.amount > balance + 0.001) throw new OperationError(`L'importo supera il residuo di € ${balance.toFixed(2)}.`);
  const next = paid + data.amount, status = next + 0.001 >= total ? "PAID" : "PARTIALLY_PAID";
  await tx.insert(appointmentPayments).values({ businessId: device.businessId, appointmentId: appointment.id, amount: data.amount.toFixed(2), method: data.method, note: data.note ?? `Postazione: ${device.name}` });
  await tx.update(appointments).set({ amountPaid: next.toFixed(2), paymentStatus: status, paidAt: status === "PAID" ? new Date() : appointment.paidAt, version: sql`${appointments.version} + 1`, updatedAt: new Date() }).where(eq(appointments.id, appointment.id));
  await tx.insert(appointmentEvents).values({ appointmentId: appointment.id, businessId: device.businessId, type: "PAYMENT_RECORDED", note: `€ ${data.amount.toFixed(2)} · ${data.method} · ${device.name}` });
}

async function recordFiscal(tx: Tx, device: StationDevice, op: StationOperation) {
  const data = z.object({ appointmentId: uuid.nullish(), amount: z.coerce.number().min(0), documentNumber: z.string().max(60).nullish(), documentDate: z.string().max(40).nullish(), outcome: z.enum(["EMITTED", "UNCERTAIN", "FAILED"]), model: z.string().max(40).nullish(), detail: z.string().max(2000).nullish() }).parse(op.data);
  if (data.appointmentId) await loadAppointment(tx, device.businessId, data.appointmentId);
  await tx.execute(sql`insert into fiscal_receipts(id,business_id,device_id,operator_id,appointment_id,amount,outcome,model,document_number,document_date,detail) values(${op.id},${device.businessId},${device.id},${op.operatorId ?? null},${data.appointmentId ?? null},${data.amount.toFixed(2)},${data.outcome},${data.model ?? null},${data.documentNumber ?? null},${data.documentDate ?? null},${data.detail ?? null}) on conflict(id) do nothing`);
}
