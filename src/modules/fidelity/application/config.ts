import { and, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { customerRelations, fidelityPromotions, fidelityRules, fidelitySettings, promotionBroadcasts, services } from "@/db/schema";
import { sendPromotionEmail } from "@/lib/staff-invitations";
import { DomainError, runUnit, type ActorContext, type UnitOptions } from "@/modules/shared/application/actor";

/** Configurazione Fidelity (regole punti, premi, promozioni): usata dalla dashboard e dalle postazioni (admin). */

export type FidelitySettingsInput = { awardMode: "BY_SPEND" | "PER_SERVICE" | "PER_APPOINTMENT"; spendCents: number; pointsAward: number; pointsValidityMonths: number; allowRewardStacking: boolean };

export async function saveFidelitySettings(actor: ActorContext, input: FidelitySettingsInput, options?: UnitOptions) {
  return runUnit(options, async tx => {
    const settings = { ...input, updatedAt: new Date() };
    await tx.insert(fidelitySettings).values({ businessId: actor.businessId, ...settings }).onConflictDoUpdate({ target: fidelitySettings.businessId, set: settings });
  });
}

/** `value`: euro per DISCOUNT_EUR (salvati in centesimi), percentuale per DISCOUNT_PERCENT, ignorato per FREE_SERVICE. */
export async function createFidelityRule(actor: ActorContext, input: { ruleId?: string; points: number; type: "DISCOUNT_EUR" | "DISCOUNT_PERCENT" | "FREE_SERVICE"; value: number; serviceId?: string | null }, options?: UnitOptions) {
  return runUnit(options, async tx => {
    if (input.type === "FREE_SERVICE") {
      if (!input.serviceId) throw new DomainError("Seleziona il servizio omaggio.");
      const [service] = await tx.select({ id: services.id }).from(services).where(and(eq(services.id, input.serviceId), eq(services.businessId, actor.businessId))).limit(1);
      if (!service) throw new DomainError("Servizio non valido.");
    }
    if (input.type === "DISCOUNT_PERCENT" && input.value > 100) throw new DomainError("La percentuale non può superare 100.");
    const [rule] = await tx.insert(fidelityRules).values({
      ...(input.ruleId ? { id: input.ruleId } : {}), businessId: actor.businessId, points: input.points, type: input.type,
      value: input.type === "DISCOUNT_EUR" ? Math.round(input.value * 100) : Math.round(input.value),
      serviceId: input.type === "FREE_SERVICE" ? input.serviceId : null,
    }).returning({ id: fidelityRules.id });
    return { ruleId: rule.id };
  });
}

export async function deleteFidelityRule(actor: ActorContext, input: { ruleId: string }, options?: UnitOptions) {
  return runUnit(options, async tx => { await tx.delete(fidelityRules).where(and(eq(fidelityRules.id, input.ruleId), eq(fidelityRules.businessId, actor.businessId))); });
}

export async function createPromotion(actor: ActorContext, input: { promotionId?: string; serviceId: string; discountPercent: number; startsAt: Date; endsAt: Date }, options?: UnitOptions) {
  return runUnit(options, async tx => {
    if (input.endsAt <= input.startsAt) throw new DomainError("La fine deve essere successiva all'inizio.");
    const [service] = await tx.select({ id: services.id }).from(services).where(and(eq(services.id, input.serviceId), eq(services.businessId, actor.businessId), eq(services.active, true))).limit(1);
    if (!service) throw new DomainError("Servizio non valido.");
    const [promotion] = await tx.insert(fidelityPromotions).values({ ...(input.promotionId ? { id: input.promotionId } : {}), businessId: actor.businessId, serviceId: input.serviceId, discountPercent: input.discountPercent, startsAt: input.startsAt, endsAt: input.endsAt }).returning({ id: fidelityPromotions.id });
    return { promotionId: promotion.id };
  });
}

export async function deletePromotion(actor: ActorContext, input: { promotionId: string }, options?: UnitOptions) {
  return runUnit(options, async tx => { await tx.delete(fidelityPromotions).where(and(eq(fidelityPromotions.id, input.promotionId), eq(fidelityPromotions.businessId, actor.businessId))); });
}

/**
 * Invio della promozione a tutti i clienti con email (email + WhatsApp se configurato).
 * Nella transazione registra l'invio (SENDING) con il numero di destinatari; i messaggi partono dopo il commit
 * e aggiornano l'esito (SENT/PARTIAL/FAILED). Ritorna i conteggi finali quando eseguito senza transazione esterna
 * (dashboard); con transazione esterna (postazione) ritorna subito `recipients` e `queued: true`.
 */
export async function sendPromotionToAllCustomers(actor: ActorContext, input: { promotionId: string; businessName: string; timezone: string }, options?: UnitOptions) {
  const outcome = { success: 0, failure: 0 };
  const prepared = await runUnit(options, async (tx, defer) => {
    const [promotion] = await tx.select({ id: fidelityPromotions.id, discount: fidelityPromotions.discountPercent, startsAt: fidelityPromotions.startsAt, endsAt: fidelityPromotions.endsAt, serviceName: services.name })
      .from(fidelityPromotions).innerJoin(services, eq(services.id, fidelityPromotions.serviceId))
      .where(and(eq(fidelityPromotions.id, input.promotionId), eq(fidelityPromotions.businessId, actor.businessId))).limit(1);
    if (!promotion) throw new DomainError("Promozione non trovata.");
    const customers = await tx.select({ email: customerRelations.email }).from(customerRelations).where(eq(customerRelations.businessId, actor.businessId));
    const emails = [...new Set(customers.map(x => x.email?.trim().toLowerCase()).filter((x): x is string => Boolean(x)))];
    if (!emails.length) throw new DomainError("Nessun cliente con email disponibile.");
    const [broadcast] = await tx.insert(promotionBroadcasts).values({ businessId: actor.businessId, promotionId: promotion.id, status: "SENDING", recipientCount: emails.length }).returning({ id: promotionBroadcasts.id });
    defer(async () => {
      let lastError: string | null = null;
      for (const email of emails) {
        const result = await sendPromotionEmail({ businessId: actor.businessId, email, businessName: input.businessName, serviceName: promotion.serviceName, discountPercent: promotion.discount, startsAt: promotion.startsAt, endsAt: promotion.endsAt, timezone: input.timezone, promotionId: promotion.id })
          .catch(error => ({ sent: false, error: error instanceof Error ? error.message : "Invio non riuscito." }));
        if (result.sent) outcome.success++; else { outcome.failure++; lastError = result.error; }
      }
      await db.update(promotionBroadcasts).set({ status: outcome.failure === 0 ? "SENT" : outcome.success > 0 ? "PARTIAL" : "FAILED", successCount: outcome.success, failureCount: outcome.failure, lastError, sentAt: new Date() }).where(eq(promotionBroadcasts.id, broadcast.id));
    });
    return { broadcastId: broadcast.id, recipients: emails.length };
  });
  return options?.tx ? { ...prepared, queued: true as const } : { ...prepared, queued: false as const, sent: outcome.success, failed: outcome.failure };
}
