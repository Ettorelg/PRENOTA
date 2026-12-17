import { and, eq, inArray, ne, or, sql } from "drizzle-orm";
import { appointments, customerRelations, fidelityCards, fidelityRedemptions } from "@/db/schema";
import { DomainError, runUnit, type ActorContext, type UnitOptions } from "@/modules/shared/application/actor";

/** Aggiorna anagrafica cliente (solo i campi presenti; null/"" svuota email, telefono, note). */
export async function updateCustomer(actor: ActorContext, input: { customerId: string; name?: string; phone?: string | null; email?: string | null; notes?: string | null }, options?: UnitOptions) {
  return runUnit(options, async tx => {
    const [current] = await tx.select({ id: customerRelations.id }).from(customerRelations).where(and(eq(customerRelations.id, input.customerId), eq(customerRelations.businessId, actor.businessId))).limit(1).for("update");
    if (!current) throw new DomainError("Cliente non trovato.");
    const set: Partial<typeof customerRelations.$inferInsert> = { updatedAt: new Date() };
    if (input.name !== undefined) set.name = input.name;
    if (input.phone !== undefined) set.phone = input.phone || null;
    if (input.email !== undefined) set.email = input.email ? input.email.toLowerCase() : null;
    if (input.notes !== undefined) set.notes = input.notes || null;
    await tx.update(customerRelations).set(set).where(eq(customerRelations.id, current.id));
  });
}

/** Unisce nel cliente indicato i duplicati con stessa email o stesso telefono (appuntamenti, riscatti, punti). */
export async function mergeDuplicateCustomers(actor: ActorContext, input: { customerId: string }, options?: UnitOptions) {
  const { businessId } = actor, customerId = input.customerId;
  return runUnit(options, async tx => {
    const [target] = await tx.select().from(customerRelations).where(and(eq(customerRelations.id, customerId), eq(customerRelations.businessId, businessId))).limit(1);
    if (!target) throw new DomainError("Cliente non trovato.");
    const normalizedPhone = target.phone?.replace(/\D/g, "");
    const identity = or(
      target.email ? eq(sql`lower(${customerRelations.email})`, target.email.toLowerCase()) : undefined,
      normalizedPhone ? eq(sql`regexp_replace(coalesce(${customerRelations.phone}, ''), '\\D', '', 'g')`, normalizedPhone) : undefined,
    );
    if (!identity) throw new DomainError("Il cliente non ha email o telefono utilizzabili per trovare duplicati.");
    const duplicates = await tx.select().from(customerRelations).where(and(eq(customerRelations.businessId, businessId), ne(customerRelations.id, customerId), identity));
    if (!duplicates.length) return { merged: [] as string[] };
    const duplicateIds = duplicates.map(row => row.id);
    await tx.update(appointments).set({ customerRelationId: customerId, updatedAt: new Date() }).where(and(eq(appointments.businessId, businessId), inArray(appointments.customerRelationId, duplicateIds)));
    await tx.update(fidelityRedemptions).set({ customerRelationId: customerId }).where(and(eq(fidelityRedemptions.businessId, businessId), inArray(fidelityRedemptions.customerRelationId, duplicateIds)));
    // Consensi firmati: immutabili, si sposta solo il cliente (consentito dal trigger).
    if ((await tx.execute(sql`select to_regclass('consent_records') is not null as ok`)).rows[0]?.ok) for (const id of duplicateIds) await tx.execute(sql`update consent_records set customer_relation_id=${customerId} where business_id=${businessId} and customer_relation_id=${id}`);
    const cards = await tx.select().from(fidelityCards).where(and(eq(fidelityCards.businessId, businessId), inArray(fidelityCards.customerRelationId, [customerId, ...duplicateIds])));
    const points = cards.reduce((sum, card) => sum + card.points, 0);
    const existingTargetCard = cards.find(card => card.customerRelationId === customerId);
    await tx.delete(fidelityCards).where(and(eq(fidelityCards.businessId, businessId), inArray(fidelityCards.customerRelationId, duplicateIds)));
    if (existingTargetCard) await tx.update(fidelityCards).set({ points, updatedAt: new Date() }).where(eq(fidelityCards.id, existingTargetCard.id));
    else if (cards.length) await tx.insert(fidelityCards).values({ businessId, customerRelationId: customerId, cardNumber: `AB-${crypto.randomUUID().slice(0, 8).toUpperCase()}`, points });
    const linked = duplicates.find(row => row.userId);
    await tx.update(customerRelations).set({ userId: target.userId ?? linked?.userId ?? null, email: target.email ?? duplicates.find(row => row.email)?.email ?? null, phone: target.phone ?? duplicates.find(row => row.phone)?.phone ?? null, updatedAt: new Date() }).where(eq(customerRelations.id, customerId));
    await tx.delete(customerRelations).where(inArray(customerRelations.id, duplicateIds));
    return { merged: duplicateIds };
  });
}
