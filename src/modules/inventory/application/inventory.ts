import { and, eq, sql } from "drizzle-orm";
import { inventoryCategories, inventoryCategoryServiceCategories, inventoryCategoryServices, inventoryMovements, inventoryProductServices, inventoryProducts, serviceCategories, services } from "@/db/schema";
import { stockDelta } from "@/modules/appointments/domain/pricing";
import { DomainError, runUnit, type ActorContext, type UnitOptions } from "@/modules/shared/application/actor";

export async function createInventoryProduct(actor: ActorContext, input: { categoryId: string; name: string; sku?: string | null; price: number; stock: number; minimum: number; productId?: string }, options?: UnitOptions) {
  return runUnit(options, async tx => {
    const [category] = await tx.select({ id: inventoryCategories.id }).from(inventoryCategories).where(and(eq(inventoryCategories.id, input.categoryId), eq(inventoryCategories.businessId, actor.businessId)));
    if (!category) throw new DomainError("Categoria articoli non valida.");
    if (input.sku) {
      const [dup] = await tx.select({ id: inventoryProducts.id }).from(inventoryProducts).where(and(eq(inventoryProducts.businessId, actor.businessId), eq(inventoryProducts.sku, input.sku))).limit(1);
      if (dup) throw new DomainError("Codice articolo (SKU) già usato.");
    }
    const [product] = await tx.insert(inventoryProducts).values({ ...(input.productId ? { id: input.productId } : {}), businessId: actor.businessId, categoryId: input.categoryId, name: input.name, sku: input.sku ?? undefined, salePrice: input.price.toFixed(2), stock: input.stock, minimumStock: input.minimum }).returning({ id: inventoryProducts.id });
    if (input.stock) await tx.insert(inventoryMovements).values({ businessId: actor.businessId, productId: product.id, quantity: input.stock, reason: "CARICO_INIZIALE" });
    return { productId: product.id };
  });
}

/** Movimento di magazzino. CARICO/SCARICO/VENDITA: quantità positiva; RETTIFICA: quantità = giacenza contata. */
export async function moveStock(actor: ActorContext, input: { productId: string; quantity: number; reason: "CARICO" | "SCARICO" | "VENDITA" | "RETTIFICA"; note?: string | null }, options?: UnitOptions) {
  return runUnit(options, async tx => {
    const [product] = await tx.select({ stock: inventoryProducts.stock }).from(inventoryProducts).where(and(eq(inventoryProducts.id, input.productId), eq(inventoryProducts.businessId, actor.businessId))).for("update");
    const move = product && stockDelta(input.reason, input.quantity, product.stock);
    if (!move || !move.valid) throw new DomainError("Giacenza insufficiente.");
    await tx.update(inventoryProducts).set({ stock: sql`${inventoryProducts.stock} + ${move.delta}`, updatedAt: new Date() }).where(and(eq(inventoryProducts.id, input.productId), eq(inventoryProducts.businessId, actor.businessId)));
    await tx.insert(inventoryMovements).values({ businessId: actor.businessId, productId: input.productId, quantity: move.delta, reason: input.reason, note: input.note ?? undefined });
    return { stock: move.next };
  });
}

export async function createInventoryCategory(actor: ActorContext, input: { name: string; categoryId?: string }, options?: UnitOptions) {
  return runUnit(options, async tx => {
    const [existing] = await tx.select({ id: inventoryCategories.id }).from(inventoryCategories).where(and(eq(inventoryCategories.businessId, actor.businessId), eq(inventoryCategories.name, input.name))).limit(1);
    if (existing) throw new DomainError("Esiste già una categoria articoli con questo nome.");
    const [created] = await tx.insert(inventoryCategories).values({ ...(input.categoryId ? { id: input.categoryId } : {}), businessId: actor.businessId, name: input.name }).returning({ id: inventoryCategories.id });
    return { categoryId: created.id };
  });
}

/** Collegamento articolo → servizio con quantità usata per servizio (ripetuto = aggiorna la quantità). */
export async function linkProductToService(actor: ActorContext, input: { productId: string; serviceId: string; quantity: number }, options?: UnitOptions) {
  return runUnit(options, async tx => {
    const [product] = await tx.select({ id: inventoryProducts.id }).from(inventoryProducts).where(and(eq(inventoryProducts.id, input.productId), eq(inventoryProducts.businessId, actor.businessId)));
    if (!product) throw new DomainError("Articolo non valido.");
    const [service] = await tx.select({ id: services.id }).from(services).where(and(eq(services.id, input.serviceId), eq(services.businessId, actor.businessId)));
    if (!service) throw new DomainError("Servizio non valido.");
    await tx.insert(inventoryProductServices).values({ businessId: actor.businessId, ...input }).onConflictDoUpdate({ target: [inventoryProductServices.productId, inventoryProductServices.serviceId], set: { quantity: input.quantity } });
  });
}

/** Collegamento categoria articoli → servizio (già presente = nessun effetto). */
export async function linkInventoryCategoryToService(actor: ActorContext, input: { inventoryCategoryId: string; serviceId: string }, options?: UnitOptions) {
  return runUnit(options, async tx => {
    const [category] = await tx.select({ id: inventoryCategories.id }).from(inventoryCategories).where(and(eq(inventoryCategories.id, input.inventoryCategoryId), eq(inventoryCategories.businessId, actor.businessId)));
    const [service] = await tx.select({ id: services.id }).from(services).where(and(eq(services.id, input.serviceId), eq(services.businessId, actor.businessId)));
    if (!category || !service) throw new DomainError("Categoria articoli o servizio non valido.");
    await tx.insert(inventoryCategoryServices).values({ businessId: actor.businessId, ...input }).onConflictDoNothing();
  });
}

/** Collegamento categoria articoli → categoria servizi (già presente = nessun effetto). */
export async function linkInventoryCategoryToServiceCategory(actor: ActorContext, input: { inventoryCategoryId: string; serviceCategoryId: string }, options?: UnitOptions) {
  return runUnit(options, async tx => {
    const [category] = await tx.select({ id: inventoryCategories.id }).from(inventoryCategories).where(and(eq(inventoryCategories.id, input.inventoryCategoryId), eq(inventoryCategories.businessId, actor.businessId)));
    if (!category) throw new DomainError("Categoria articoli non valida.");
    const [valid] = await tx.select({ id: serviceCategories.id }).from(serviceCategories).where(and(eq(serviceCategories.id, input.serviceCategoryId), eq(serviceCategories.businessId, actor.businessId)));
    if (!valid) throw new DomainError("Categoria servizi non valida.");
    await tx.insert(inventoryCategoryServiceCategories).values({ businessId: actor.businessId, ...input }).onConflictDoNothing();
  });
}
