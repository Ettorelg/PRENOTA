"use server";
import { redirect } from "next/navigation";
import { requireBusinessContext } from "@/lib/business-context";
import { applyCategoryProfile } from "@/lib/categories/apply";
import { normalizeCategory } from "@/lib/categories/catalogue";
import { selectionFromForm } from "./profile-picker";

/** Applica il profilo: aggiunge solo gli elementi mancanti selezionati, non elimina nulla. */
export async function applyProfileAction(formData: FormData) {
  const c = await requireBusinessContext();
  if (c.role !== "OWNER") throw Error("Operazione riservata al titolare.");
  const category = normalizeCategory(formData.get("category"));
  if (!category) redirect("/app/settings/profilo");
  const r = await applyCategoryProfile(c.businessId, category, selectionFromForm(formData, category));
  const next = String(formData.get("next") ?? "");
  if (next.startsWith("/onboarding/")) redirect(next);
  redirect(`/app/settings/profilo?applied=${r.servicesAdded.length}-${r.techTypesAdded.length}-${r.modulesAdded.length}`);
}
