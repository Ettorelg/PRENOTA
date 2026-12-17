"use server";
import { revalidatePath } from "next/cache";
import { requireBusinessContext } from "@/lib/business-context";
import { setListedInSearch } from "@/lib/customer-app/directory";

/** Visibilità del salone nella ricerca dell'app Alpha Prenota (solo titolare). */
export async function saveSearchVisibility(formData: FormData) {
  const context = await requireBusinessContext();
  if (context.role !== "OWNER") throw new Error("Operazione riservata al titolare.");
  await setListedInSearch(context.businessId, formData.get("listed") === "on");
  revalidatePath("/app/prenotazione-online");
}
