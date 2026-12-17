"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireBusinessContext } from "@/lib/business-context";
import { consentKind, saveConsentTemplate, setServiceConsent } from "@/lib/consents/service";

async function owner() { const c = await requireBusinessContext(); if (c.role !== "OWNER") throw Error("Operazione riservata al titolare."); return c; }

export async function saveTemplateAction(formData: FormData) {
  const c = await owner();
  const kind = consentKind.parse(formData.get("kind"));
  const questions = String(formData.get("questions") ?? "").split("\n").map(q => q.trim()).filter(Boolean);
  try {
    await saveConsentTemplate({ businessId: c.businessId, actorUserId: c.user.id, actorLabel: c.user.name || c.user.email }, kind, { title: String(formData.get("title") ?? ""), body: String(formData.get("body") ?? ""), questions, privacyNotice: String(formData.get("privacyNotice") ?? "") });
  } catch (error) { if (error instanceof z.ZodError) redirect("/app/consensi?errore=modello"); throw error; }
  redirect("/app/consensi?salvato=1");
}

export async function serviceConsentAction(formData: FormData) {
  const c = await owner();
  const serviceId = z.string().uuid().parse(formData.get("serviceId"));
  const raw = String(formData.get("kind") ?? "");
  await setServiceConsent(c.businessId, serviceId, raw ? consentKind.parse(raw) : null);
  redirect("/app/consensi?salvato=1#servizi");
}
