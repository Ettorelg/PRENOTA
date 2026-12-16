"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireBusinessContext } from "@/lib/business-context";
import { ensureServicePricingSchema } from "@/lib/ensure-service-pricing-schema";
import { removeWaitlistEntry as removeEntry } from "@/modules/appointments/application/reschedule";
import { createService as createCatalogService, createServiceCategory, deleteService as deleteCatalogService, updateService as updateCatalogService } from "@/modules/catalog/application/catalog";
import type { ActorContext } from "@/modules/shared/application/actor";

const actorOf = (context: { businessId: string; user: { id: string; name?: string | null; email: string } }): ActorContext => ({ businessId: context.businessId, actorUserId: context.user.id, actorLabel: context.user.name || context.user.email });

const categorySchema = z.object({ name: z.string().trim().min(2).max(60) });
const serviceSchema = z.object({
  categoryId: z.string().uuid(),
  name: z.string().trim().min(2).max(100),
  description: z.string().trim().max(180).optional(),
  durationMinutes: z.coerce.number().int().min(5).max(480),
  price: z.coerce.number().min(0).max(100000),
  repeatPrice: z.preprocess(
    (value) => (value === "" || value == null ? undefined : value),
    z.coerce.number().min(0).max(100000).optional(),
  ),
  repeatPriceEnabled: z.coerce.boolean(),
  repeatDurationMinutes: z.preprocess(
    (value) => (value === "" || value == null ? undefined : value),
    z.coerce.number().int().min(5).max(480).optional(),
  ),
  onlineBookable: z.coerce.boolean(),
  capacity: z.coerce.number().int().min(1).max(500),
  waitlistEnabled: z.coerce.boolean(),
  waitlistConfirmationMinutes: z.coerce.number().int().min(15).max(10080),
  addsDuration: z.coerce.boolean(),
  additionalServiceMode: z.enum(["ALL", "NONE", "SELECTED"]),
});

function ownerOnly(role: string) {
  if (role !== "OWNER") throw new Error("Operazione riservata al titolare.");
}

export async function removeWaitlistEntry(formData: FormData) {
  await ensureServicePricingSchema();
  const context = await requireBusinessContext();
  ownerOnly(context.role);
  const id = z.string().uuid().parse(formData.get("id"));
  await removeEntry(actorOf(context), { entryId: id });
  revalidatePath("/app/services");
}

function refreshServicePages() {
  revalidatePath("/app/services");
  revalidatePath("/app/staff");
  revalidatePath("/s/[slug]", "page");
}

export async function createCategory(formData: FormData) {
  const context = await requireBusinessContext();
  ownerOnly(context.role);
  const input = categorySchema.parse({ name: formData.get("name") });
  await createServiceCategory(actorOf(context), input);
  revalidatePath("/app/services");
}

export async function createService(formData: FormData) {
  await ensureServicePricingSchema();
  const context = await requireBusinessContext();
  ownerOnly(context.role);
  const input = serviceSchema.parse({
    categoryId: formData.get("categoryId"),
    name: formData.get("name"),
    description: formData.get("description") || undefined,
    durationMinutes: formData.get("durationMinutes"),
    price: formData.get("price"),
    repeatPrice: formData.get("repeatPrice"),
    repeatPriceEnabled: formData.get("repeatPriceEnabled") === "on",
    repeatDurationMinutes: formData.get("repeatDurationMinutes"),
    onlineBookable: formData.get("onlineBookable") === "on",
    capacity: formData.get("capacity") || 1,
    waitlistEnabled: formData.get("waitlistEnabled") === "on",
    waitlistConfirmationMinutes:
      formData.get("waitlistConfirmationMinutes") || 120,
    addsDuration: formData.get("addsDuration") === "on",
    additionalServiceMode: z.enum(["ALL", "NONE", "SELECTED"]).catch("ALL").parse(formData.get("additionalServiceMode")),
  });
  await createCatalogService(actorOf(context), input);
  refreshServicePages();
}

export async function updateService(formData: FormData) {
  await ensureServicePricingSchema();
  const context = await requireBusinessContext();
  ownerOnly(context.role);
  const input = serviceSchema.extend({ id: z.string().uuid() }).parse({
    id: formData.get("id"),
    categoryId: formData.get("categoryId"),
    name: formData.get("name"),
    description: formData.get("description") || undefined,
    durationMinutes: formData.get("durationMinutes"),
    price: formData.get("price"),
    repeatPrice: formData.get("repeatPrice"),
    repeatPriceEnabled: formData.get("repeatPriceEnabled") === "on",
    repeatDurationMinutes: formData.get("repeatDurationMinutes"),
    onlineBookable: formData.get("onlineBookable") === "on",
    capacity: formData.get("capacity") || 1,
    waitlistEnabled: formData.get("waitlistEnabled") === "on",
    waitlistConfirmationMinutes:
      formData.get("waitlistConfirmationMinutes") || 120,
    addsDuration: formData.get("addsDuration") === "on",
    additionalServiceMode: z.enum(["ALL", "NONE", "SELECTED"]).catch("ALL").parse(formData.get("additionalServiceMode")),
  });
  await updateCatalogService(actorOf(context), { ...input, serviceId: input.id, compatibleServiceIds: formData.getAll("compatibleServiceIds").map(String).filter(id => z.string().uuid().safeParse(id).success) });
  refreshServicePages();
}

export async function deleteService(formData: FormData) {
  const context = await requireBusinessContext();
  ownerOnly(context.role);
  const id = z.string().uuid().parse(formData.get("id"));
  await deleteCatalogService(actorOf(context), { serviceId: id });
  refreshServicePages();
}
