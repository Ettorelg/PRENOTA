"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { dashboardActor } from "@/lib/dashboard-actor";
import { ensureAdditionalServicesSchema } from "@/lib/ensure-additional-services-schema";
import { ensureInventorySchema } from "@/lib/ensure-inventory-schema";
import { ensurePaymentSchema } from "@/lib/ensure-payment-schema";
import { recordAppointmentPayment } from "@/modules/appointments/application/status";

export async function recordPayment(formData: FormData) {
  const { context, actor } = await dashboardActor();
  if (context.role !== "OWNER") throw Error("Operazione riservata al titolare.");
  const i = z.object({ id: z.string().uuid(), amount: z.coerce.number().positive(), method: z.enum(["CASH", "CARD", "TRANSFER", "OTHER"]), note: z.string().trim().max(300).optional() }).parse(Object.fromEntries(formData));
  await Promise.all([ensurePaymentSchema(), ensureInventorySchema(), ensureAdditionalServicesSchema()]);
  await recordAppointmentPayment(actor, { appointmentId: i.id, amount: i.amount, method: i.method, note: i.note || null });
  revalidatePath("/app/sospesi"); revalidatePath("/app/agenda"); revalidatePath("/app/customers");
}
