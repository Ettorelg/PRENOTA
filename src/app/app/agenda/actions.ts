"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { dashboardActor } from "@/lib/dashboard-actor";
import { ensureAdditionalServicesSchema } from "@/lib/ensure-additional-services-schema";
import { ensureFidelitySchema } from "@/lib/ensure-fidelity-schema";
import { ensureInventorySchema } from "@/lib/ensure-inventory-schema";
import { ensurePaymentSchema } from "@/lib/ensure-payment-schema";
import { ensureRescheduleSchema } from "@/lib/ensure-reschedule-schema";
import { ensureServicePricingSchema } from "@/lib/ensure-service-pricing-schema";
import { bookAppointment } from "@/modules/appointments/application/booking";
import { addAdditionalService, addCustomProductToAppointment as addCustomProduct, addInventoryProductToAppointment, changeAppointmentService as changeService, removeAdditionalService, removeProductFromAppointment as removeProduct } from "@/modules/appointments/application/edit";
import { approveCustomerReschedule, cancelServiceOccurrence as cancelOccurrence, createServiceOccurrences as createOccurrences, proposeAppointmentReschedule, rejectCustomerReschedule } from "@/modules/appointments/application/reschedule";
import { changeAppointmentStatus as changeStatus } from "@/modules/appointments/application/status";
import { isAppointmentStatus } from "@/modules/appointments/domain/status";
import { zonedLocalToUtc } from "@/modules/availability/domain/timezone";

const finalStatuses = ["COMPLETED", "CANCELLED", "NO_SHOW"] as const;
const bookingSchema = z.object({
  staffId: z.string().uuid(),
  serviceId: z.string().uuid(),
  customerId: z.string().uuid().optional(),
  customerName: z.string().trim().min(2).max(100),
  email: z.string().trim().email().optional(),
  phone: z.string().trim().min(6).max(30).optional(),
  startsAt: z.string(),
  durationMinutes: z.coerce.number().int().min(5).max(480).optional(),
  notes: z.string().trim().max(500).optional(),
  idempotencyKey: z.string().uuid(),
}).refine((value) => value.email || value.phone, { message: "Inserisci email o telefono." });

async function createAppointmentOrThrow(formData: FormData) {
  await ensureServicePricingSchema();
  const { context, actor } = await dashboardActor();
  if (context.role !== "OWNER") throw new Error("Solo il titolare può creare appuntamenti manuali.");
  const input = bookingSchema.parse({
    staffId: formData.get("staffId"), serviceId: formData.get("serviceId"), customerId: formData.get("customerId") || undefined, customerName: formData.get("customerName"),
    email: formData.get("email") || undefined, phone: formData.get("phone") || undefined,
    startsAt: formData.get("startsAt"), durationMinutes: formData.get("durationMinutes") || undefined, notes: formData.get("notes") || undefined, idempotencyKey: formData.get("idempotencyKey"),
  });
  await bookAppointment(actor, {
    staffId: input.staffId, serviceId: input.serviceId, startsAt: zonedLocalToUtc(input.startsAt, context.timezone), durationMinutes: input.durationMinutes, notes: input.notes,
    idempotencyKey: input.idempotencyKey, timezone: context.timezone, locationId: context.locationId,
    customer: { id: input.customerId, name: input.customerName, email: input.email, phone: input.phone },
    rules: { requireAssignment: true, requireFuture: true, ambiguousCustomer: "error", updateKnownCustomer: true, missingCustomerMessage: "Il cliente selezionato non è più disponibile.", notifyStoredEmail: false },
  });
  revalidatePath("/app/agenda");
}

export async function createAppointment(formData: FormData): Promise<{ ok: boolean; error?: string }> {
  try {
    await createAppointmentOrThrow(formData);
    return { ok: true };
  } catch (error) {
    if (error instanceof z.ZodError) return { ok: false, error: "Controlla i dati del cliente e riprova." };
    return { ok: false, error: error instanceof Error ? error.message : "Creazione appuntamento non riuscita." };
  }
}

export async function changeAppointmentStatus(formData: FormData) {
  const { context, actor, ownStaffId } = await dashboardActor();
  const id = z.string().uuid().parse(formData.get("id"));
  const next = z.string().parse(formData.get("status"));
  const completionNote = z.string().trim().max(500).optional().parse(formData.get("completionNote") || undefined);
  // "Pagato" richiede sempre un metodo: si registra un incasso reale del residuo (mai PAID senza riga di pagamento).
  const settlement = z.enum(["UNPAID", "CASH", "CARD", "TRANSFER", "OTHER"]).optional().parse(formData.get("paymentMethod") || undefined);
  if (!isAppointmentStatus(next) || !(finalStatuses as readonly string[]).includes(next)) throw new Error("Stato non valido.");
  if (context.role === "STAFF" && !ownStaffId) throw new Error("Profilo operatore non collegato.");
  await ensureFidelitySchema(); await ensurePaymentSchema();
  const settleWith = next === "COMPLETED" && context.role === "OWNER" && settlement && settlement !== "UNPAID" ? settlement : undefined;
  await changeStatus(actor, { appointmentId: id, status: next, completionNote, payment: "UNPAID", settleWith, strict: true });
  revalidatePath("/app/agenda"); revalidatePath("/app/customers"); revalidatePath("/app/fidelity");
}

export async function changeAppointmentService(formData: FormData) {
  const { actor } = await dashboardActor();
  const input = z.object({ id: z.string().uuid(), serviceId: z.string().uuid(), durationMinutes: z.coerce.number().int().min(5).max(480).optional() }).parse(Object.fromEntries(formData));
  await changeService(actor, { appointmentId: input.id, serviceId: input.serviceId, durationMinutes: input.durationMinutes });
  revalidatePath("/app/agenda");
}

export async function rescheduleAppointment(formData: FormData) {
  try {
    const { context, actor, ownStaffId } = await dashboardActor();
    const input = z.object({ id: z.string().uuid(), startsAt: z.string().min(16), staffId: z.string().uuid().optional() }).parse(Object.fromEntries(formData));
    if (context.role === "STAFF" && !ownStaffId) throw new Error("Profilo operatore non collegato.");
    await proposeAppointmentReschedule(actor, { appointmentId: input.id, startsAt: zonedLocalToUtc(input.startsAt, context.timezone), staffId: context.role === "OWNER" ? input.staffId : undefined, timezone: context.timezone, businessName: context.businessName });
    revalidatePath("/app/agenda");
    return { ok: true as const };
  } catch (error) {
    return { ok: false as const, error: error instanceof Error ? error.message : "Impossibile proporre lo spostamento." };
  }
}

async function customerRequestActor() {
  await ensureRescheduleSchema();
  const result = await dashboardActor();
  if (result.context.role !== "OWNER" && result.context.role !== "STAFF") throw new Error("Operazione riservata al titolare o allo staff assegnato.");
  return result;
}

export async function approveCustomerRescheduleRequest(formData: FormData) {
  const { actor } = await customerRequestActor();
  const id = z.string().uuid().parse(formData.get("id"));
  await approveCustomerReschedule(actor, { requestId: id });
  revalidatePath("/app/agenda");
  revalidatePath("/account");
}

export async function rejectCustomerRescheduleRequest(formData: FormData) {
  const { actor } = await customerRequestActor();
  const id = z.string().uuid().parse(formData.get("id"));
  await rejectCustomerReschedule(actor, { requestId: id });
  revalidatePath("/app/agenda");
  revalidatePath("/account");
}

export async function approveCustomerRescheduleRequestSafely(formData: FormData): Promise<{ ok: boolean; error?: string }> {
  try {
    await approveCustomerRescheduleRequest(formData);
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Impossibile accettare la modifica." };
  }
}

export async function rejectCustomerRescheduleRequestSafely(formData: FormData): Promise<{ ok: boolean; error?: string }> {
  try {
    await rejectCustomerRescheduleRequest(formData);
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Impossibile rifiutare la modifica." };
  }
}

async function inventoryActor() {
  const result = await dashboardActor();
  if (!result.context.modules.includes("INVENTORY")) throw new Error("Modulo magazzino non attivo.");
  await ensureInventorySchema();
  return result;
}

export async function addProductToAppointment(formData: FormData) {
  const { actor } = await inventoryActor();
  const input = z.object({ appointmentId: z.string().uuid(), productId: z.string().uuid(), quantity: z.coerce.number().int().positive() }).parse(Object.fromEntries(formData));
  await addInventoryProductToAppointment(actor, input);
  revalidatePath("/app/agenda"); revalidatePath("/app/inventory");
}

export async function addCustomProductToAppointment(formData: FormData) {
  const { actor } = await inventoryActor();
  const input = z.object({ appointmentId: z.string().uuid(), description: z.string().trim().min(2).max(120), quantity: z.coerce.number().int().positive(), unitPrice: z.coerce.number().min(0).max(100000) }).parse(Object.fromEntries(formData));
  await addCustomProduct(actor, input);
  revalidatePath("/app/agenda");
}

export async function addServiceToAppointment(formData: FormData) {
  const { actor } = await dashboardActor(); await ensureAdditionalServicesSchema();
  const input = z.object({ appointmentId: z.string().uuid(), serviceId: z.string().uuid(), durationMinutes: z.coerce.number().int().min(0).max(480), price: z.coerce.number().min(0).max(100000) }).parse(Object.fromEntries(formData));
  await addAdditionalService(actor, input);
  revalidatePath("/app/agenda");
}

export async function removeServiceFromAppointment(formData: FormData) {
  const { actor } = await dashboardActor(); await ensureAdditionalServicesSchema();
  const id = z.string().uuid().parse(formData.get("id"));
  await removeAdditionalService(actor, { extraId: id });
  revalidatePath("/app/agenda");
}

export async function createServiceOccurrences(formData: FormData) {
  const { context, actor } = await dashboardActor(); await ensureServicePricingSchema();
  const input = z.object({ serviceId: z.string().uuid(), staffId: z.string().uuid(), startsAt: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/), capacity: z.coerce.number().int().min(1).max(500), frequency: z.enum(["ONCE", "DAILY", "WEEKLY"]), occurrences: z.coerce.number().int().min(1).max(104), interval: z.coerce.number().int().min(1).max(12) }).parse(Object.fromEntries(formData));
  await createOccurrences(actor, { ...input, timezone: context.timezone });
  revalidatePath("/app/agenda"); revalidatePath("/s/[slug]", "page");
}

export async function cancelServiceOccurrence(formData: FormData) {
  const { actor } = await dashboardActor(); const id = z.string().uuid().parse(formData.get("id"));
  await cancelOccurrence(actor, { occurrenceId: id });
  revalidatePath("/app/agenda"); revalidatePath("/s/[slug]", "page");
}

export async function removeProductFromAppointment(formData: FormData) {
  const { actor } = await dashboardActor();
  const id = z.string().uuid().parse(formData.get("id"));
  await ensureInventorySchema();
  await removeProduct(actor, { lineId: id });
  revalidatePath("/app/agenda"); revalidatePath("/app/inventory");
}
