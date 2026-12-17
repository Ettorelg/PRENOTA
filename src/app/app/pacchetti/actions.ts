"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { dashboardActor } from "@/lib/dashboard-actor";
import { saveTechTypes } from "@/modules/customers/application/tech-card";
import { savePackageTemplate as saveTemplate, saveWalletSettings, setGiftCardActive } from "@/modules/wallet/application/wallet";

async function ownerActor() {
  const result = await dashboardActor();
  if (result.context.role !== "OWNER") throw new Error("Operazione riservata al titolare.");
  return result.actor;
}

export async function savePackageTemplate(formData: FormData) {
  const actor = await ownerActor();
  const input = z.object({ templateId: z.string().uuid().optional().or(z.literal("")), name: z.string().trim().min(2).max(100), serviceId: z.string().uuid(), sessions: z.coerce.number().int().min(1).max(100), price: z.coerce.number().min(0).max(100000), validityDays: z.coerce.number().int().min(1).max(3650), active: z.string().optional() }).parse(Object.fromEntries(formData));
  await saveTemplate(actor, { ...input, templateId: input.templateId || undefined, active: input.active !== "false" });
  revalidatePath("/app/pacchetti");
}

export async function toggleGiftCard(formData: FormData) {
  const actor = await ownerActor();
  const input = z.object({ cardId: z.string().uuid(), active: z.enum(["true", "false"]) }).parse(Object.fromEntries(formData));
  await setGiftCardActive(actor, { cardId: input.cardId, active: input.active === "true" });
  revalidatePath("/app/pacchetti");
}

export async function saveSettings(formData: FormData) {
  const actor = await ownerActor();
  await saveWalletSettings(actor, { packageReceiptAtSale: formData.get("packageReceiptAtSale") === "on" });
  revalidatePath("/app/pacchetti");
}

export async function saveTechTypeList(formData: FormData) {
  const actor = await ownerActor();
  const names = String(formData.get("names") ?? "").split("\n").map(s => s.trim()).filter(s => s.length >= 2).slice(0, 30);
  await saveTechTypes(actor, { names });
  revalidatePath("/app/pacchetti");
}
