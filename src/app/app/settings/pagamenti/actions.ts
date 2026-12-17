"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { requireBusinessContext } from "@/lib/business-context";
import { onboardingLink, refreshAccountStatus } from "@/lib/online-payments/connect";
import { PAYMENT_MODES, parsePercentage } from "@/lib/online-payments/fees";
import { refundOnline } from "@/lib/online-payments/payments";
import { ensureSettingsRow } from "@/lib/online-payments/settings";
import { DomainError } from "@/modules/shared/application/actor";

const PAGE = "/app/settings/pagamenti";

async function owner() {
  const context = await requireBusinessContext();
  if (context.role !== "OWNER") throw new Error("Operazione riservata al titolare.");
  return context;
}

const fail = (error: unknown) => redirect(`${PAGE}?errore=${encodeURIComponent(error instanceof DomainError ? error.message : "Operazione Stripe non riuscita. Riprova tra poco.")}`);

/** Collega (o completa il collegamento di) l'account Stripe del salone: reindirizza all'onboarding ospitato da Stripe. */
export async function connectStripeAccount() {
  const context = await owner();
  let url: string;
  try {
    url = await onboardingLink(context.businessId, context.businessName);
  } catch (error) {
    console.error("Stripe onboarding", error instanceof Error ? error.message : error);
    return fail(error);
  }
  redirect(url);
}

export async function refreshStripeAccount() {
  const context = await owner();
  try { await refreshAccountStatus(context.businessId); } catch (error) { return fail(error); }
  redirect(`${PAGE}?aggiornato=1`);
}

const euroCents = z.string().trim().regex(/^\d{1,5}([.,]\d{1,2})?$/, "Importo non valido.").transform(v => Math.round(Number(v.replace(",", ".")) * 100));

export async function saveOnlinePaymentSettings(formData: FormData) {
  const context = await owner();
  const input = z.object({
    mode: z.enum(PAYMENT_MODES),
    depositType: z.enum(["FIXED", "PERCENT"]),
    depositAmount: z.string().optional(),
    depositPercent: z.string().optional(),
    refundHours: z.coerce.number().int().min(0).max(720),
  }).parse(Object.fromEntries(formData));
  let depositValue: number;
  try {
    depositValue = input.depositType === "FIXED" ? euroCents.parse(input.depositAmount ?? "") : parsePercentage(input.depositPercent ?? "");
  } catch {
    redirect(`${PAGE}?errore=${encodeURIComponent("Acconto non valido: indica un importo in euro o una percentuale tra 0 e 99,99.")}`);
  }
  if (input.depositType === "PERCENT" && (depositValue <= 0 || depositValue > 10_000)) redirect(`${PAGE}?errore=${encodeURIComponent("La percentuale di acconto deve essere maggiore di zero.")}`);
  await ensureSettingsRow(context.businessId);
  await db.execute(sql`update business_online_payments set mode=${input.mode}, deposit_type=${input.depositType}, deposit_value=${depositValue}, refund_hours=${input.refundHours}, updated_at=now() where business_id=${context.businessId}`);
  // Eccezioni per servizio: "" = come il salone.
  const overrides = [...formData.entries()].filter(([key]) => key.startsWith("service_"));
  for (const [key, value] of overrides) {
    const serviceId = z.string().uuid().parse(key.slice(8));
    const mode = z.enum(["", ...PAYMENT_MODES]).parse(value);
    await db.execute(sql`update services set online_payment_mode=${mode || null} where id=${serviceId} and business_id=${context.businessId}`);
  }
  revalidatePath(PAGE);
  redirect(`${PAGE}?salvato=1`);
}

/** Rimborso manuale dall'appuntamento (titolare): importo libero fino al residuo pagato online. */
export async function refundAppointmentOnline(formData: FormData) {
  const context = await owner();
  const input = z.object({ appointmentId: z.string().uuid(), amount: euroCents, returnTo: z.string().startsWith("/app/").default("/app/agenda") }).parse(Object.fromEntries(formData));
  const [row] = (await db.execute(sql`select id from appointments where id=${input.appointmentId} and business_id=${context.businessId}`)).rows;
  if (!row) throw new Error("Appuntamento non trovato.");
  const separator = input.returnTo.includes("?") ? "&" : "?";
  try {
    await refundOnline(input.appointmentId, { amountCents: input.amount, reason: `Rimborso manuale (${context.businessName})` });
  } catch (error) {
    redirect(`${input.returnTo}${separator}rimborso=${encodeURIComponent(error instanceof DomainError ? error.message : "Rimborso non riuscito.")}`);
  }
  redirect(`${input.returnTo}${separator}rimborso=ok`);
}
