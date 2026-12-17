"use server";
import { revalidatePath } from "next/cache";
import { businessProfileSchema, saveBusinessProfileFor } from "@/lib/business-profile";
import { requireBusinessContext } from "@/lib/business-context";
export async function saveBusinessProfile(f: FormData) { const c = await requireBusinessContext(); if (c.role !== "OWNER") throw Error("Solo titolare."); await saveBusinessProfileFor(c.businessId, businessProfileSchema.parse(Object.fromEntries(f))); revalidatePath("/app/profile"); }
