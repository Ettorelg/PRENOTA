"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { dashboardActor } from "@/lib/dashboard-actor";
import { ensureFidelitySchema } from "@/lib/ensure-fidelity-schema";
import { updateAppointmentPrice as updatePrice } from "@/modules/appointments/application/edit";

const priceInput = z.string().trim().regex(/^\d{1,7}(?:[.,]\d{1,2})?$/, "Inserisci un prezzo valido.");

export async function updateAppointmentPrice(formData: FormData): Promise<{ ok: boolean; price?: string; error?: string }> {
  try {
    const { context, actor } = await dashboardActor();
    if (context.role !== "OWNER") throw new Error("Solo il titolare può modificare il prezzo.");
    const id = z.string().uuid().parse(formData.get("id"));
    const parsedPrice = Number(priceInput.parse(formData.get("price")).replace(",", "."));
    if (!Number.isFinite(parsedPrice) || parsedPrice < 0) throw new Error("Inserisci un prezzo valido.");
    await ensureFidelitySchema();
    const { price } = await updatePrice(actor, { appointmentId: id, price: parsedPrice });
    revalidatePath("/app/agenda");
    revalidatePath("/app/statistics");
    revalidatePath("/app/customers");
    return { ok: true, price };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Impossibile modificare il prezzo." };
  }
}
