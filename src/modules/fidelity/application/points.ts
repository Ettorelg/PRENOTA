import { and, eq, gte, isNull, sql } from "drizzle-orm";
import { appointments, customerRelations, fidelityCards, fidelityRedemptions, fidelityRules, fidelitySettings } from "@/db/schema";
import { DomainError, runUnit, type ActorContext, type Tx, type UnitOptions } from "@/modules/shared/application/actor";
import { calculateEarnedPoints, type FidelityAwardMode } from "../domain/rewards";

/** Punti accreditati al completamento di un appuntamento (se la Fidelity è configurata). */
export async function awardCompletionPoints(tx: Tx, businessId: string, customerId: string, price: string | number) {
  const [settings] = await tx.select().from(fidelitySettings).where(eq(fidelitySettings.businessId, businessId)).limit(1);
  if (!settings) return 0;
  const earned = calculateEarnedPoints(Number(price), settings.spendCents, settings.pointsAward, settings.awardMode as FidelityAwardMode);
  const expiresAt = new Date();
  expiresAt.setMonth(expiresAt.getMonth() + settings.pointsValidityMonths);
  await tx.insert(fidelityCards).values({ businessId, customerRelationId: customerId, cardNumber: `AB-${crypto.randomUUID().slice(0, 8).toUpperCase()}`, points: earned, pointsExpiresAt: expiresAt })
    .onConflictDoUpdate({ target: [fidelityCards.businessId, fidelityCards.customerRelationId], set: { points: sql`${fidelityCards.points} + ${earned}`, pointsExpiresAt: expiresAt, updatedAt: new Date() } });
  return earned;
}

/** Adegua i punti quando cambia il prezzo di un appuntamento già completato. */
export async function adjustPointsForPriceChange(tx: Tx, businessId: string, customerId: string, previousPrice: number, nextPrice: number) {
  const [settings] = await tx.select().from(fidelitySettings).where(eq(fidelitySettings.businessId, businessId)).limit(1);
  if (!settings) return;
  const mode = settings.awardMode as FidelityAwardMode;
  const difference = calculateEarnedPoints(nextPrice, settings.spendCents, settings.pointsAward, mode) - calculateEarnedPoints(previousPrice, settings.spendCents, settings.pointsAward, mode);
  if (difference) await tx.update(fidelityCards).set({ points: sql`greatest(0, ${fidelityCards.points} + ${difference})`, updatedAt: new Date() })
    .where(and(eq(fidelityCards.businessId, businessId), eq(fidelityCards.customerRelationId, customerId)));
}

/** Storna il premio riscattato su un appuntamento annullato. */
export async function reverseAppointmentRedemption(tx: Tx, businessId: string, appointmentId: string, customerId: string) {
  const [redemption] = await tx.select().from(fidelityRedemptions).where(and(eq(fidelityRedemptions.appointmentId, appointmentId), isNull(fidelityRedemptions.reversedAt))).limit(1);
  if (!redemption) return;
  await tx.update(fidelityCards).set({ points: sql`${fidelityCards.points} + ${redemption.pointsSpent}`, updatedAt: new Date() }).where(and(eq(fidelityCards.businessId, businessId), eq(fidelityCards.customerRelationId, customerId)));
  await tx.update(fidelityRedemptions).set({ reversedAt: new Date() }).where(eq(fidelityRedemptions.id, redemption.id));
}

/** Riscatto di un premio Fidelity (scala i punti). `appointmentId` opzionale: se l'appuntamento viene annullato il riscatto è stornato. */
export async function redeemFidelityReward(actor: ActorContext, input: { customerId: string; ruleId: string; appointmentId?: string | null }, options?: UnitOptions) {
  return runUnit(options, async tx => {
    const [rule] = await tx.select().from(fidelityRules).where(and(eq(fidelityRules.id, input.ruleId), eq(fidelityRules.businessId, actor.businessId))).limit(1);
    if (!rule) throw new DomainError("Regola Fidelity non valida.");
    if (input.appointmentId) {
      const [appointment] = await tx.select({ id: appointments.id }).from(appointments).where(and(eq(appointments.id, input.appointmentId), eq(appointments.businessId, actor.businessId), eq(appointments.customerRelationId, input.customerId))).limit(1);
      if (!appointment) throw new DomainError("Appuntamento non valido per questo cliente.");
    }
    const [card] = await tx.update(fidelityCards).set({ points: sql`${fidelityCards.points} - ${rule.points}`, updatedAt: new Date() })
      .where(and(eq(fidelityCards.businessId, actor.businessId), eq(fidelityCards.customerRelationId, input.customerId), gte(fidelityCards.points, rule.points)))
      .returning({ id: fidelityCards.id });
    if (!card) throw new DomainError("Punti insufficienti per riscattare questo premio.");
    const [redemption] = await tx.insert(fidelityRedemptions).values({ businessId: actor.businessId, customerRelationId: input.customerId, ruleId: rule.id, appointmentId: input.appointmentId ?? null, pointsSpent: rule.points, rewardType: rule.type, rewardValue: rule.value, serviceId: rule.serviceId }).returning({ id: fidelityRedemptions.id });
    return { redemptionId: redemption.id, pointsSpent: rule.points };
  });
}

/** Verifica che il cliente appartenga all'attività. */
export async function assertCustomer(tx: Tx, businessId: string, customerId: string) {
  const [row] = await tx.select({ id: customerRelations.id }).from(customerRelations).where(and(eq(customerRelations.id, customerId), eq(customerRelations.businessId, businessId))).limit(1);
  if (!row) throw new DomainError("Cliente non trovato.");
}
