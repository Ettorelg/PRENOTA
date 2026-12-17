import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { businesses } from "@/db/schema";
import { ensureBusinessProfileSchema } from "@/lib/ensure-business-profile-schema";

/** Campi del profilo pubblico (dashboard › Profilo attività e operazione postazione `business.profile`). */
export const businessProfileFields = {
  name: z.string().min(2),
  address: z.string().max(160).optional(), city: z.string().max(80).optional(), postalCode: z.string().max(16).optional(),
  phone: z.string().max(30).optional(), email: z.string().email().optional().or(z.literal("")),
  description: z.string().max(800).optional(), website: z.string().max(200).optional(), instagram: z.string().max(100).optional(),
  logoKey: z.string().max(300).optional(), coverKey: z.string().max(300).optional(), galleryKeys: z.string().max(4000).optional(),
};
export const businessProfileSchema = z.object(businessProfileFields);
export type BusinessProfileInput = z.infer<typeof businessProfileSchema>;

/** Prefisso delle immagini caricate dall'attività nel bucket. */
export const businessMediaPrefix = (businessId: string) => `businesses/${businessId}/`;
export const MAX_GALLERY_IMAGES = 30;

/** `executor`: transazione dell'operazione (postazione) oppure il pool (dashboard). */
export async function saveBusinessProfileFor(businessId: string, data: BusinessProfileInput, executor: Pick<typeof db, "update"> = db) {
  await ensureBusinessProfileSchema();
  await executor.update(businesses).set({ ...data, email: data.email || null, updatedAt: new Date() }).where(eq(businesses.id, businessId));
}

export async function readBusinessProfile(businessId: string) {
  await ensureBusinessProfileSchema();
  const [b] = await db.select().from(businesses).where(eq(businesses.id, businessId)).limit(1);
  if (!b) return null;
  return {
    name: b.name, address: b.address ?? null, city: b.city ?? null, postalCode: b.postalCode ?? null, phone: b.phone ?? null, email: b.email ?? null,
    description: b.description ?? null, website: b.website ?? null, instagram: b.instagram ?? null,
    logoKey: b.logoKey || null, coverKey: b.coverKey || null, galleryKeys: (b.galleryKeys ?? "").split(",").map(k => k.trim()).filter(Boolean),
  };
}
