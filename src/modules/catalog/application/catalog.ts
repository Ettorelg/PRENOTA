import { and, eq, inArray } from "drizzle-orm";
import { serviceAdditionalCompatibilities, serviceCategories, services, staffServices } from "@/db/schema";
import { DomainError, runUnit, type ActorContext, type Tx, type UnitOptions } from "@/modules/shared/application/actor";

export type ServiceFields = {
  categoryId: string; name: string; description?: string | null; durationMinutes: number; price: number;
  repeatPrice?: number | null; repeatPriceEnabled: boolean; repeatDurationMinutes?: number | null;
  onlineBookable: boolean; capacity: number; waitlistEnabled: boolean; waitlistConfirmationMinutes: number;
  addsDuration: boolean; additionalServiceMode: "ALL" | "NONE" | "SELECTED";
};

function columns(input: ServiceFields) {
  return {
    name: input.name, description: input.description ?? null, durationMinutes: input.durationMinutes, price: input.price.toFixed(2),
    repeatPrice: input.repeatPrice?.toFixed(2) ?? null, repeatPriceEnabled: input.repeatPriceEnabled && input.repeatPrice != null, repeatDurationMinutes: input.repeatDurationMinutes ?? null,
    onlineBookable: input.onlineBookable, capacity: input.capacity, waitlistEnabled: input.waitlistEnabled, waitlistConfirmationMinutes: input.waitlistConfirmationMinutes,
    addsDuration: input.addsDuration, additionalServiceMode: input.additionalServiceMode,
  };
}

export async function createServiceCategory(actor: ActorContext, input: { name: string; categoryId?: string }, options?: UnitOptions) {
  return runUnit(options, async tx => {
    const [existing] = await tx.select({ id: serviceCategories.id }).from(serviceCategories).where(and(eq(serviceCategories.businessId, actor.businessId), eq(serviceCategories.name, input.name))).limit(1);
    if (existing && input.categoryId) throw new DomainError("Esiste già una categoria con questo nome.");
    const [created] = await tx.insert(serviceCategories).values({ ...(input.categoryId ? { id: input.categoryId } : {}), businessId: actor.businessId, name: input.name }).returning({ id: serviceCategories.id });
    return { categoryId: created.id };
  });
}

async function assertCategory(tx: Tx, businessId: string, categoryId: string) {
  const [category] = await tx.select({ id: serviceCategories.id }).from(serviceCategories).where(and(eq(serviceCategories.id, categoryId), eq(serviceCategories.businessId, businessId), eq(serviceCategories.active, true))).limit(1);
  if (!category) throw new DomainError("Categoria non valida.");
}

export async function createService(actor: ActorContext, input: ServiceFields & { serviceId?: string }, options?: UnitOptions) {
  return runUnit(options, async tx => {
    await assertCategory(tx, actor.businessId, input.categoryId);
    const [duplicate] = await tx.select({ id: services.id }).from(services).where(and(eq(services.businessId, actor.businessId), eq(services.name, input.name))).limit(1);
    if (duplicate && input.serviceId) throw new DomainError("Esiste già un servizio con questo nome.");
    const [created] = await tx.insert(services).values({ ...(input.serviceId ? { id: input.serviceId } : {}), businessId: actor.businessId, categoryId: input.categoryId, ...columns(input) }).returning({ id: services.id });
    return { serviceId: created.id };
  });
}

/** Aggiorna un servizio. `compatibleServiceIds` è usato solo con additionalServiceMode = SELECTED. */
export async function updateService(actor: ActorContext, input: ServiceFields & { serviceId: string; compatibleServiceIds?: string[] }, options?: UnitOptions) {
  return runUnit(options, async tx => {
    await assertCategory(tx, actor.businessId, input.categoryId);
    await tx.update(services).set({ ...columns(input), updatedAt: new Date() }).where(and(eq(services.id, input.serviceId), eq(services.businessId, actor.businessId)));
    await tx.delete(serviceAdditionalCompatibilities).where(and(eq(serviceAdditionalCompatibilities.businessId, actor.businessId), eq(serviceAdditionalCompatibilities.primaryServiceId, input.serviceId)));
    if (input.additionalServiceMode === "SELECTED") {
      const requested = [...new Set(input.compatibleServiceIds ?? [])].filter(id => id !== input.serviceId);
      const valid = requested.length ? await tx.select({ id: services.id }).from(services).where(and(eq(services.businessId, actor.businessId), eq(services.active, true), inArray(services.id, requested))) : [];
      if (valid.length) await tx.insert(serviceAdditionalCompatibilities).values(valid.map(item => ({ businessId: actor.businessId, primaryServiceId: input.serviceId, additionalServiceId: item.id })));
    }
  });
}

/** Disattiva il servizio (non prenotabile) e rimuove le abilitazioni degli operatori. */
export async function deleteService(actor: ActorContext, input: { serviceId: string }, options?: UnitOptions) {
  return runUnit(options, async tx => {
    await tx.delete(staffServices).where(and(eq(staffServices.serviceId, input.serviceId), eq(staffServices.businessId, actor.businessId)));
    await tx.update(services).set({ active: false, onlineBookable: false, updatedAt: new Date() }).where(and(eq(services.id, input.serviceId), eq(services.businessId, actor.businessId)));
  });
}
