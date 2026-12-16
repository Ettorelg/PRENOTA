"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { dashboardActor } from "@/lib/dashboard-actor";
import { ensureFidelitySchema } from "@/lib/ensure-fidelity-schema";
import { zonedLocalToUtc } from "@/modules/availability/domain/timezone";
import { createFidelityRule, createPromotion, deleteFidelityRule as removeRule, deletePromotion as removePromotion, saveFidelitySettings as saveSettings, sendPromotionToAllCustomers as sendPromotion } from "@/modules/fidelity/application/config";
import { DomainError } from "@/modules/shared/application/actor";

async function owner() {
  const result = await dashboardActor();
  if (result.context.role !== "OWNER") throw Error("Operazione riservata al titolare.");
  await ensureFidelitySchema();
  return result;
}
const refresh = () => {
  revalidatePath("/app/fidelity");
  revalidatePath("/s/[slug]", "page");
};
/** Errori di dominio come Error semplici (stesso comportamento delle versioni precedenti). */
async function plain<T>(fn: () => Promise<T>) {
  try { return await fn(); } catch (error) { if (error instanceof DomainError) throw Error(error.message); throw error; }
}

export async function saveFidelitySettings(f: FormData) {
  const { actor } = await owner();
  const x = z.object({
    awardMode: z.enum(["BY_SPEND", "PER_SERVICE", "PER_APPOINTMENT"]),
    spendEuros: z.coerce.number().min(1),
    pointsAward: z.coerce.number().int().min(1),
    pointsValidityMonths: z.coerce.number().int().min(1).max(60),
    allowRewardStacking: z.string().optional(),
  }).parse(Object.fromEntries(f));
  await saveSettings(actor, { awardMode: x.awardMode, spendCents: Math.round(x.spendEuros * 100), pointsAward: x.pointsAward, pointsValidityMonths: x.pointsValidityMonths, allowRewardStacking: x.allowRewardStacking === "on" });
  refresh();
  redirect("/app/fidelity?saved=1");
}
export async function addFidelityRule(f: FormData) {
  const { actor } = await owner();
  const x = z.object({
    points: z.coerce.number().int().min(1),
    type: z.enum(["DISCOUNT_EUR", "DISCOUNT_PERCENT", "FREE_SERVICE"]),
    value: z.coerce.number().min(0),
    serviceId: z.string().uuid().optional(),
  }).parse({ ...Object.fromEntries(f), serviceId: f.get("serviceId") || undefined });
  await plain(() => createFidelityRule(actor, x));
  refresh();
  redirect("/app/fidelity?rule=1");
}
export async function deleteFidelityRule(f: FormData) {
  const { actor } = await owner();
  await removeRule(actor, { ruleId: z.string().uuid().parse(f.get("id")) });
  refresh();
}
export async function addPromotion(f: FormData) {
  const { actor, context } = await owner();
  const x = z.object({
    serviceId: z.string().uuid(),
    discountPercent: z.coerce.number().int().min(1).max(100),
    startsAt: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/),
    endsAt: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/),
  }).parse(Object.fromEntries(f));
  await plain(() => createPromotion(actor, { serviceId: x.serviceId, discountPercent: x.discountPercent, startsAt: zonedLocalToUtc(x.startsAt, context.timezone), endsAt: zonedLocalToUtc(x.endsAt, context.timezone) }));
  refresh();
  redirect("/app/fidelity?promo=1");
}
export async function deletePromotion(f: FormData) {
  const { actor } = await owner();
  await removePromotion(actor, { promotionId: z.string().uuid().parse(f.get("id")) });
  refresh();
}

export async function sendPromotionToAllCustomers(f: FormData) {
  const { actor, context } = await owner();
  const id = z.string().uuid().parse(f.get("id"));
  const result = await plain(() => sendPromotion(actor, { promotionId: id, businessName: context.businessName, timezone: context.timezone }));
  refresh();
  redirect(`/app/fidelity?sent=${result.queued ? 0 : result.sent}&failed=${result.queued ? 0 : result.failed}`);
}
