"use server";
import { sql } from "drizzle-orm";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/db/client";
import { OPTIONAL_MODULES, serializeModules } from "@/lib/business-settings";
import { ensureBillingSchema } from "@/lib/billing/schema";
import { requireSuperAdmin } from "@/lib/super-admin";

const cents = z.string().trim().transform(value => value.replace(",", ".")).pipe(z.union([z.literal(""), z.string().regex(/^\d+(\.\d{1,2})?$/, "Prezzo non valido.")])).transform(value => value ? Math.round(Number(value) * 100) : null);
const limit = z.string().trim().pipe(z.union([z.literal(""), z.string().regex(/^\d{1,4}$/, "Limite non valido.")])).transform(value => value === "" ? null : Number(value));
const priceId = z.string().trim().pipe(z.union([z.literal(""), z.string().regex(/^price_[A-Za-z0-9]+$/, "ID prezzo Stripe non valido (price_…).")])).transform(value => value || null);
const planSchema = z.object({
  id: z.union([z.literal(""), z.string().uuid()]),
  code: z.string().trim().toLowerCase().regex(/^[a-z0-9-]{2,40}$/, "Codice: lettere minuscole, numeri e trattini."),
  name: z.string().trim().min(2).max(80), description: z.string().trim().max(300),
  monthlyPrice: cents, yearlyPrice: cents, stripePriceMonthly: priceId, stripePriceYearly: priceId,
  maxStations: limit, maxStaff: limit, trialDays: z.coerce.number().int().min(0).max(365), sortOrder: z.coerce.number().int().min(0).max(999),
});

const target = (formData: FormData) => formData.get("returnTo") === "/admin" ? "/admin" : "/admin/plans";

export async function savePlan(formData: FormData) {
  await requireSuperAdmin();
  await ensureBillingSchema();
  const parsed = planSchema.safeParse(Object.fromEntries(["id", "code", "name", "description", "monthlyPrice", "yearlyPrice", "stripePriceMonthly", "stripePriceYearly", "maxStations", "maxStaff", "trialDays", "sortOrder"].map(key => [key, String(formData.get(key) ?? "")])));
  if (!parsed.success) redirect(`${target(formData)}?error=${encodeURIComponent(parsed.error.issues[0]?.message ?? "Dati non validi.")}`);
  const p = parsed.data;
  const modules = serializeModules(OPTIONAL_MODULES.filter(module => formData.get(`module_${module}`) === "on"));
  const whatsapp = formData.get("whatsappReminders") === "on", active = formData.get("active") === "on";
  try {
    if (p.id) await db.execute(sql`update billing_plans set code=${p.code}, name=${p.name}, description=${p.description || null}, monthly_price_cents=${p.monthlyPrice}, yearly_price_cents=${p.yearlyPrice},
      stripe_price_monthly=${p.stripePriceMonthly}, stripe_price_yearly=${p.stripePriceYearly}, max_stations=${p.maxStations}, max_staff=${p.maxStaff}, modules=${modules},
      whatsapp_reminders=${whatsapp}, trial_days=${p.trialDays}, active=${active}, sort_order=${p.sortOrder}, updated_at=now() where id=${p.id}`);
    else await db.execute(sql`insert into billing_plans(code,name,description,monthly_price_cents,yearly_price_cents,stripe_price_monthly,stripe_price_yearly,max_stations,max_staff,modules,whatsapp_reminders,trial_days,active,sort_order)
      values(${p.code},${p.name},${p.description || null},${p.monthlyPrice},${p.yearlyPrice},${p.stripePriceMonthly},${p.stripePriceYearly},${p.maxStations},${p.maxStaff},${modules},${whatsapp},${p.trialDays},${active},${p.sortOrder})`);
  } catch (error) {
    if ((error as { code?: string; cause?: { code?: string } }).code === "23505" || (error as { cause?: { code?: string } }).cause?.code === "23505") redirect(`${target(formData)}?error=${encodeURIComponent("Esiste già un piano con questo codice.")}`);
    throw error;
  }
  redirect(`${target(formData)}?saved=1`);
}

/** Mette in vendita o ritira un piano senza toccare gli altri campi. */
export async function togglePlanActive(formData: FormData) {
  await requireSuperAdmin();
  await ensureBillingSchema();
  const id = z.string().uuid().parse(formData.get("planId"));
  const active = z.enum(["true", "false"]).parse(formData.get("active")) === "true";
  await db.execute(sql`update billing_plans set active=${active}, updated_at=now() where id=${id}`);
  redirect(`${target(formData)}?saved=1`);
}
