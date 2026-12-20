"use server";

import { and, eq } from "drizzle-orm";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { isValidTimeZone } from "@/modules/availability/domain/timezone";
import { db } from "@/db/client";
import { businessMemberships, businesses, locations } from "@/db/schema";
import { auth } from "@/lib/auth";
import { normalizeBusinessSlug } from "@/modules/businesses/domain/business-slug";
import { ensureBusinessProfileSchema } from "@/lib/ensure-business-profile-schema";
import { ensureBillingSchema } from "@/lib/billing/schema";
import { ensureBusinessSettingsSchema } from "@/lib/ensure-business-settings-schema";
import { startTrial } from "@/lib/billing/service";
import { BUSINESS_TYPES, presetModules, serializeModules } from "@/lib/business-settings";
import { parseSignupIntent } from "@/lib/public-plans";

const onboardingSchema = z.object({
  businessName: z.string().trim().min(2).max(100),
  locationName: z.string().trim().min(2).max(100),
  timezone: z.string().trim().min(3).max(64).refine(isValidTimeZone, "Fuso orario non valido."),
  businessType: z.enum(BUSINESS_TYPES).default("BEAUTY"),
});

/** Prova gratuita self-service dalla landing: crea l'attività e prosegue con la configurazione o con il checkout del piano scelto. */
export async function startFreeTrial(formData: FormData) {
  const intent = parseSignupIntent({ piano: String(formData.get("piano") ?? ""), intervallo: String(formData.get("intervallo") ?? "") });
  const name = String(formData.get("businessName") ?? "");
  const form = new FormData();
  form.set("businessName", name);
  form.set("locationName", String(formData.get("locationName") ?? "") || name);
  form.set("timezone", "Europe/Rome");
  form.set("businessType", String(formData.get("businessType") ?? "BEAUTY"));
  await createOwnerBusiness(form, intent ? `/app/abbonamento?${new URLSearchParams({ piano: intent.plan, intervallo: intent.interval })}` : "/onboarding/configura");
}

export async function onboardBusiness(formData: FormData) {
  await createOwnerBusiness(formData, "/app");
}

async function createOwnerBusiness(formData: FormData, destination: string) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect("/login");

  const input = onboardingSchema.parse({
    businessName: formData.get("businessName"),
    locationName: formData.get("locationName"),
    timezone: formData.get("timezone"),
    businessType: formData.get("businessType") ?? undefined,
  });

  const existingMembership = await db.query.businessMemberships.findFirst({
    where: and(
      eq(businessMemberships.userId, session.user.id),
      eq(businessMemberships.role, "OWNER"),
    ),
  });
  if (existingMembership) redirect(destination);

  const baseSlug = normalizeBusinessSlug(input.businessName) || "salone";
  const suffix = crypto.randomUUID().slice(0, 6);
  const slug = `${baseSlug}-${suffix}`;

  await Promise.all([ensureBusinessProfileSchema(), ensureBusinessSettingsSchema(), ensureBillingSchema()]);

  await db.transaction(async (tx) => {
    const [business] = await tx
      .insert(businesses)
      .values({ name: input.businessName, slug, timezone: input.timezone, businessType: input.businessType, enabledModules: serializeModules(presetModules(input.businessType)) })
      .returning({ id: businesses.id });

    await tx.insert(locations).values({
      businessId: business.id,
      name: input.locationName,
      timezone: input.timezone,
    });

    await tx.insert(businessMemberships).values({
      businessId: business.id,
      userId: session.user.id,
      role: "OWNER",
    });
    // Nuovo salone: prova gratuita automatica, senza carta.
    await startTrial(tx, business.id);
  });

  redirect(destination);
}
