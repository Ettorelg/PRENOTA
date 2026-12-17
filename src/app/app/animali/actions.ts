"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireBusinessContext } from "@/lib/business-context";
import { sniffImageType } from "@/lib/media-upload";
import { createStay, saveBoardingSettings, saveServiceSizes, savePet, setPetActive, setStayStatus } from "@/lib/pets/service";
import { PET_SIZES } from "@/lib/pets/domain";
import { storePetPhoto } from "@/lib/pets/service";
import { saveTechEntry } from "@/modules/customers/application/tech-card";
import { DomainError } from "@/modules/shared/application/actor";

async function actor() {
  const c = await requireBusinessContext();
  if (c.role === "STAFF") throw Error("Operazione non consentita.");
  return { c, actor: { businessId: c.businessId, actorUserId: c.user.id, actorLabel: c.user.name || c.user.email } };
}
const text = (f: FormData, k: string) => { const v = f.get(k); return typeof v === "string" ? v : undefined; };
const back = (target: string, error?: unknown): never => {
  if (error instanceof DomainError) redirect(`${target}${target.includes("?") ? "&" : "?"}errore=${encodeURIComponent(error.message)}`);
  if (error instanceof z.ZodError) redirect(`${target}${target.includes("?") ? "&" : "?"}errore=${encodeURIComponent("Controlla i campi inseriti.")}`);
  throw error;
};

export async function savePetAction(formData: FormData) {
  const { actor: a } = await actor();
  const petId = text(formData, "petId") || null;
  let saved: { petId: string } | undefined;
  try {
    saved = await savePet(a, {
      petId, customerId: text(formData, "customerId") ?? "", name: text(formData, "name") ?? "", species: (text(formData, "species") || "DOG") as never, breed: text(formData, "breed"), size: (text(formData, "size") || "MEDIUM") as never,
      weightKg: text(formData, "weightKg") as never, sex: text(formData, "sex") as never, birthDate: text(formData, "birthDate"), coatType: text(formData, "coatType"), microchip: text(formData, "microchip"),
      behaviourNotes: text(formData, "behaviourNotes"), alert: text(formData, "alert"), vaccinationDate: text(formData, "vaccinationDate"), antiparasiticDate: text(formData, "antiparasiticDate"), recallWeeks: text(formData, "recallWeeks") as never,
      active: formData.get("active") !== "0",
    });
    const photo = formData.get("photo");
    if (photo instanceof File && photo.size > 0) {
      const type = await sniffImageType(photo);
      if (!type) throw new DomainError("Foto non valida: JPG, PNG o WebP fino a 5 MB.");
      await storePetPhoto(a, saved.petId, Buffer.from(await photo.arrayBuffer()), type);
    }
  } catch (error) { back(petId ? `/app/animali/${petId}` : "/app/animali", error); }
  redirect(`/app/animali/${saved!.petId}?salvato=1`);
}

export async function petActiveAction(formData: FormData) {
  const { actor: a } = await actor();
  const petId = z.string().uuid().parse(formData.get("petId"));
  await setPetActive(a, { petId, active: formData.get("active") === "1" });
  redirect(`/app/animali/${petId}?salvato=1`);
}

export async function petTechAction(formData: FormData) {
  const { actor: a } = await actor();
  const petId = z.string().uuid().parse(formData.get("petId"));
  try {
    await saveTechEntry(a, { customerId: z.string().uuid().parse(formData.get("customerId")), petId, type: z.string().trim().min(2).max(60).parse(formData.get("type")), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).parse(formData.get("date")), text: z.string().trim().min(1).max(4000).parse(formData.get("text")) });
  } catch (error) { back(`/app/animali/${petId}`, error); }
  redirect(`/app/animali/${petId}?salvato=1#scheda`);
}

export async function serviceSizesAction(formData: FormData) {
  const { c, actor: a } = await actor();
  if (c.role !== "OWNER") throw Error("Operazione riservata al titolare.");
  const serviceId = z.string().uuid().parse(formData.get("serviceId"));
  const sizes = PET_SIZES.flatMap(size => {
    const d = text(formData, `d_${size}`), p = text(formData, `p_${size}`);
    return d && p ? [{ size, durationMinutes: Number(d), price: Number(p.replace(",", ".")) }] : [];
  });
  try { await saveServiceSizes(a, { serviceId, sizes }); } catch (error) { back("/app/services", error); }
  redirect("/app/services?taglie=1#taglie");
}

export async function boardingSettingsAction(formData: FormData) {
  const { c, actor: a } = await actor();
  if (c.role !== "OWNER") throw Error("Operazione riservata al titolare.");
  try { await saveBoardingSettings(a, { places: Number(text(formData, "places")), dailyPrice: Number((text(formData, "dailyPrice") ?? "").replace(",", ".")), onlineRequests: formData.get("onlineRequests") === "on" }); }
  catch (error) { back("/app/pensione", error); }
  redirect("/app/pensione?salvato=1");
}

export async function createStayAction(formData: FormData) {
  const { actor: a } = await actor();
  const [customerId, petId] = String(formData.get("pet") ?? "").split("|");
  try { await createStay(a, { customerId, petId, checkIn: text(formData, "checkIn") ?? "", checkOut: text(formData, "checkOut") ?? "", notes: text(formData, "notes") || null, status: "CONFIRMED", source: "DASHBOARD" }); }
  catch (error) { back("/app/pensione", error); }
  redirect("/app/pensione?salvato=1");
}

export async function stayStatusAction(formData: FormData) {
  const { actor: a } = await actor();
  try { await setStayStatus(a, { stayId: z.string().uuid().parse(formData.get("stayId")), status: z.enum(["CONFIRMED", "CHECKED_IN", "COMPLETED", "CANCELLED", "REJECTED"]).parse(formData.get("status")) }); }
  catch (error) { back("/app/pensione", error); }
  redirect("/app/pensione?salvato=1");
}
