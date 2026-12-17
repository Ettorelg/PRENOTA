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

export async function saveCustomerAlert(formData: FormData) {
  const actor = await ownerActor();
  const input = z.object({ customerId: z.string().uuid(), alert: z.string().trim().max(300) }).parse(Object.fromEntries(formData));
  const { ensureCustomerExtrasSchema } = await import("@/lib/ensure-customer-extras-schema");
  const { db } = await import("@/db/client");
  const { sql } = await import("drizzle-orm");
  await ensureCustomerExtrasSchema();
  await db.execute(sql`update customer_relations set alert=${input.alert || null}, updated_at=now() where id=${input.customerId} and business_id=${actor.businessId}`);
  revalidatePath(`/app/customers/${input.customerId}`);
}
