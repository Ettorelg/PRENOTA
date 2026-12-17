import { eq } from "drizzle-orm";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "@/db/client";
import { businessMemberships, businesses, locations } from "@/db/schema";
import { auth } from "@/lib/auth";
import { createTenantContext } from "@/modules/businesses/domain/tenant-context";
import { ensureBusinessSettingsSchema } from "./ensure-business-settings-schema";
import { normalizeBusinessType, parseModules } from "./business-settings";
import { readBusinessCategory } from "./categories/apply";
import { parseVocabularyOverrides, vocabularyFor } from "./categories/vocabulary";
import { planLimits, syncLicence } from "./billing/service";

/**
 * Contesto dell'attività dell'utente collegato. La licenza viene riallineata all'abbonamento a ogni richiesta
 * (fine prova/grazia senza eventi Stripe); i moduli attivi sono limitati a quelli inclusi nel piano.
 * `allowSuspended`: solo la pagina Abbonamento, per riattivare una licenza sospesa.
 */
export async function requireBusinessContext(options: { allowSuspended?: boolean } = {}) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect("/login");
  await ensureBusinessSettingsSchema();
  const [m] = await db.select({ businessId: businesses.id, businessName: businesses.name, businessSlug: businesses.slug, businessType: businesses.businessType, enabledModules: businesses.enabledModules, timezone: businesses.timezone, active: businesses.active, locationId: locations.id, locationName: locations.name, role: businessMemberships.role })
    .from(businessMemberships).innerJoin(businesses, eq(businessMemberships.businessId, businesses.id)).innerJoin(locations, eq(locations.businessId, businesses.id))
    .where(eq(businessMemberships.userId, session.user.id)).limit(1);
  if (!m) redirect("/onboarding");
  const { state } = await syncLicence(m.businessId);
  const [limits, cat] = await Promise.all([planLimits(m.businessId), readBusinessCategory(m.businessId)]);
  /* Licenza sospesa: dashboard e app Staff bloccate, il titolare vede l'avviso. */
  if (!state.active && !(options.allowSuspended && m.role === "OWNER")) redirect("/sospesa");
  return { ...m, active: state.active, licence: state, limits, businessType: normalizeBusinessType(m.businessType), category: cat.category, vocabulary: vocabularyFor({ category: cat.category, businessType: m.businessType, overrides: parseVocabularyOverrides(cat.vocabularyOverrides) }), modules: parseModules(m.enabledModules).filter(module => limits.modules.includes(module)), user: session.user, tenant: createTenantContext({ businessId: m.businessId, actorId: session.user.id }) };
}
