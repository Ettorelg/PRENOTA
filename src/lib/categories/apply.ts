import { sql } from "drizzle-orm";
import { db } from "@/db/client";
import { parseModules, serializeModules, type BusinessModule } from "@/lib/business-settings";
import { ensureBusinessSettingsSchema } from "@/lib/ensure-business-settings-schema";
import { DEFAULT_TECH_TYPES, ensureCustomerExtrasSchema } from "@/lib/ensure-customer-extras-schema";
import { ensureConsentSchema } from "@/lib/consents/schema";
import { ensurePetSchema } from "@/lib/pets/schema";
import { planLimits } from "@/lib/billing/service";
import { runUnit, type UnitOptions } from "@/modules/shared/application/actor";
import { CATEGORY_PROFILES, normalizeCategory, type BusinessCategory } from "./catalogue";

export type ProfileSelection = {
  /** Chiavi dei servizi del profilo da importare (default: tutti). */
  services?: string[];
  /** Voci della scheda tecnica da aggiungere (default: tutte). */
  techTypes?: string[];
  /** Moduli da attivare (default: quelli del profilo); limitati al piano. */
  modules?: BusinessModule[];
  /** Imposta la categoria dell'attività (default true). */
  setCategory?: boolean;
};

export type ApplyResult = { category: BusinessCategory; servicesAdded: string[]; categoriesAdded: string[]; techTypesAdded: string[]; modulesAdded: BusinessModule[] };

/**
 * Applica un profilo di categoria all'attività aggiungendo solo ciò che manca: non elimina né modifica
 * servizi, categorie, voci o moduli esistenti. Riapplicarlo non crea duplicati (confronto sul nome, senza maiuscole).
 */
export async function applyCategoryProfile(businessId: string, rawCategory: string, selection: ProfileSelection = {}, options?: UnitOptions): Promise<ApplyResult> {
  const category = normalizeCategory(rawCategory);
  if (!category) throw new Error("Categoria non valida.");
  const profile = CATEGORY_PROFILES[category];
  await Promise.all([ensureBusinessSettingsSchema(), ensureCustomerExtrasSchema(), ensureConsentSchema(), ensurePetSchema()]);
  const limits = await planLimits(businessId);
  const wantedServices = profile.services.filter(s => !selection.services || selection.services.includes(s.key));
  const wantedTech = profile.techTypes.filter(t => !selection.techTypes || selection.techTypes.includes(t));
  const wantedModules = (selection.modules ?? profile.modules).filter(m => limits.modules.includes(m));

  return runUnit(options, async tx => {
    const q = async (query: ReturnType<typeof sql>) => (await tx.execute(query)).rows as Record<string, unknown>[];
    const result: ApplyResult = { category, servicesAdded: [], categoriesAdded: [], techTypesAdded: [], modulesAdded: [] };
    // Serializza le applicazioni concorrenti sulla stessa attività.
    await q(sql`select id from businesses where id=${businessId} for update`);

    const categoryIds = new Map<string, string>();
    for (const r of await q(sql`select id, name from service_categories where business_id=${businessId}`)) categoryIds.set(String(r.name).toLowerCase(), String(r.id));
    const serviceNames = new Set((await q(sql`select name from services where business_id=${businessId}`)).map(r => String(r.name).toLowerCase()));
    const staff = (await q(sql`select id from staff_members where business_id=${businessId} and active`)).map(r => String(r.id));

    for (const service of wantedServices) {
      if (serviceNames.has(service.name.toLowerCase())) continue;
      let categoryId = categoryIds.get(service.category.toLowerCase());
      if (!categoryId) {
        const [created] = await q(sql`insert into service_categories(business_id,name,sort_order) values(${businessId},${service.category},${categoryIds.size}) returning id`);
        categoryId = String(created.id);
        categoryIds.set(service.category.toLowerCase(), categoryId);
        result.categoriesAdded.push(service.category);
      }
      const consentKind = service.requiresConsent ? (service.consentKind ?? (service.category === "Piercing" ? "PIERCING" : "TATTOO")) : null;
      const [created] = await q(sql`insert into services(business_id,category_id,name,duration_minutes,price,requires_consent,consent_kind) values(${businessId},${categoryId},${service.name},${service.durationMinutes},${service.price.toFixed(2)},${consentKind !== null},${consentKind}) returning id`);
      if (service.sizes) for (const [size, v] of Object.entries(service.sizes))
        await q(sql`insert into service_size_prices(business_id,service_id,size,duration_minutes,price) values(${businessId},${String(created.id)},${size},${v.durationMinutes},${v.price.toFixed(2)}) on conflict(service_id,size) do nothing`);
      for (const staffId of staff) await q(sql`insert into staff_services(business_id,staff_id,service_id) values(${businessId},${staffId},${String(created.id)}) on conflict do nothing`);
      serviceNames.add(service.name.toLowerCase());
      result.servicesAdded.push(service.name);
    }

    // Voci della scheda tecnica: se non ne è configurata nessuna l'app usa i predefiniti, che vengono
    // prima materializzati per non farli "sparire" aggiungendo quelle del profilo.
    const tech = await q(sql`select name, active from customer_tech_types where business_id=${businessId} order by sort_order`);
    const activeTech = tech.filter(r => r.active).map(r => String(r.name));
    const base = activeTech.length ? activeTech : [...DEFAULT_TECH_TYPES];
    const known = new Set(base.map(n => n.toLowerCase()));
    const finalList = [...base];
    for (const name of wantedTech) if (!known.has(name.toLowerCase())) { finalList.push(name); known.add(name.toLowerCase()); result.techTypesAdded.push(name); }
    if (result.techTypesAdded.length || !activeTech.length && wantedTech.length) {
      for (const [index, name] of finalList.entries())
        await q(sql`insert into customer_tech_types(business_id,name,sort_order,active) values(${businessId},${name},${index},true) on conflict(business_id,name) do update set active=true`);
    }

    const [business] = await q(sql`select enabled_modules, business_category from businesses where id=${businessId}`);
    const current = parseModules(business?.enabled_modules as string | null);
    result.modulesAdded = wantedModules.filter(m => !current.includes(m));
    const modules = serializeModules([...current, ...result.modulesAdded]);
    const setCategory = selection.setCategory ?? true;
    await q(sql`update businesses set enabled_modules=${modules}, business_type=${profile.businessType}, ${setCategory ? sql`business_category=${category},` : sql``} updated_at=now() where id=${businessId}`);
    return result;
  });
}

export async function readBusinessCategory(businessId: string) {
  await ensureBusinessSettingsSchema();
  const [row] = (await db.execute(sql`select business_category, business_type, vocabulary_overrides from businesses where id=${businessId}`)).rows as Record<string, unknown>[];
  return { category: normalizeCategory(row?.business_category), businessType: (row?.business_type as string | undefined) ?? "BEAUTY", vocabularyOverrides: (row?.vocabulary_overrides as string | null) ?? null };
}
