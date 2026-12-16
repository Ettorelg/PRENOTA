"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { dashboardActor } from "@/lib/dashboard-actor";
import { ensureFidelitySchema } from "@/lib/ensure-fidelity-schema";
import { mergeDuplicateCustomers as mergeDuplicates } from "@/modules/customers/application/customers";
import { redeemFidelityReward as redeemReward } from "@/modules/fidelity/application/points";

async function ownerActor() {
  const result = await dashboardActor();
  if (result.context.role !== "OWNER") throw new Error("Operazione riservata al titolare.");
  return result.actor;
}

export async function mergeDuplicateCustomers(formData: FormData) {
  const actor = await ownerActor();
  const customerId = z.string().uuid().parse(formData.get("customerId"));
  await ensureFidelitySchema();
  await mergeDuplicates(actor, { customerId });
  revalidatePath(`/app/customers/${customerId}`);
  revalidatePath("/app/customers");
}

export async function redeemFidelityReward(formData: FormData) {
  const actor = await ownerActor();
  const input = z.object({ customerId: z.string().uuid(), ruleId: z.string().uuid() }).parse(Object.fromEntries(formData));
  await ensureFidelitySchema();
  await redeemReward(actor, input);
  revalidatePath(`/app/customers/${input.customerId}`);
  revalidatePath("/app/fidelity");
}
