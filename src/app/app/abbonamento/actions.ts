"use server";
import { sql } from "drizzle-orm";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/db/client";
import { requireBusinessContext } from "@/lib/business-context";
import { createPortalSession, createSubscriptionCheckout } from "@/lib/billing/checkout";
import { ensureBillingSchema } from "@/lib/billing/schema";
import { parseSignupIntent } from "@/lib/public-plans";

const back = (params: Record<string, string>) => `/app/abbonamento?${new URLSearchParams(params)}`;

async function owner() {
  // La pagina resta raggiungibile anche a licenza sospesa, per poterla riattivare.
  const context = await requireBusinessContext({ allowSuspended: true });
  if (context.role !== "OWNER") redirect("/app/agenda");
  await ensureBillingSchema();
  return context;
}

const optional = (max: number) => z.string().trim().max(max).transform(value => value || null);
const detailsSchema = z.object({
  billingName: z.string().trim().min(2, "Indica la ragione sociale o il nome.").max(150),
  vatNumber: z.string().trim().toUpperCase().transform(value => value.replace(/^IT/, "")).pipe(z.string().regex(/^(\d{11})?$/, "La partita IVA deve avere 11 cifre.")).transform(value => value || null),
  taxCode: z.string().trim().toUpperCase().pipe(z.string().regex(/^([A-Z0-9]{16}|\d{11})?$/, "Il codice fiscale deve avere 16 caratteri (o 11 cifre).")).transform(value => value || null),
  sdiCode: z.string().trim().toUpperCase().pipe(z.string().regex(/^([A-Z0-9]{7})?$/, "Il codice SDI ha 7 caratteri.")).transform(value => value || null),
  pec: z.string().trim().toLowerCase().pipe(z.union([z.literal(""), z.string().email("PEC non valida.")])).transform(value => value || null),
  billingAddress: z.string().trim().min(3, "Indica l’indirizzo.").max(200),
  billingCity: z.string().trim().min(2, "Indica il comune.").max(100),
  billingPostalCode: z.string().trim().regex(/^\d{5}$/, "Il CAP ha 5 cifre."),
  billingCountry: optional(2),
}).refine(value => value.vatNumber || value.taxCode, { message: "Indica partita IVA o codice fiscale." })
  .refine(value => !value.vatNumber || value.sdiCode || value.pec, { message: "Per la fattura elettronica indica il codice SDI o la PEC." });

export async function saveBillingDetails(formData: FormData) {
  const context = await owner();
  // Il piano scelto dalla landing resta selezionato anche dopo un errore di validazione.
  const intent = parseSignupIntent({ piano: String(formData.get("piano") ?? ""), intervallo: String(formData.get("intervallo") ?? "") });
  const keep: Record<string, string> = intent ? { piano: intent.plan, intervallo: intent.interval } : {};
  const parsed = detailsSchema.safeParse(Object.fromEntries(["billingName", "vatNumber", "taxCode", "sdiCode", "pec", "billingAddress", "billingCity", "billingPostalCode", "billingCountry"].map(key => [key, String(formData.get(key) ?? "")])));
  if (!parsed.success) redirect(back({ error: parsed.error.issues[0]?.message ?? "Dati non validi.", ...keep }));
  const d = parsed.data;
  await db.execute(sql`update business_subscriptions set billing_name=${d.billingName}, vat_number=${d.vatNumber}, tax_code=${d.taxCode}, sdi_code=${d.sdiCode}, pec=${d.pec},
    billing_address=${d.billingAddress}, billing_city=${d.billingCity}, billing_postal_code=${d.billingPostalCode}, billing_country=${(d.billingCountry ?? "IT").toUpperCase()}, updated_at=now()
    where business_id=${context.businessId}`);
  redirect(back({ saved: "1", ...keep }));
}

export async function startCheckout(formData: FormData) {
  const context = await owner();
  const input = z.object({ planId: z.string().uuid(), interval: z.enum(["month", "year"]) }).safeParse({ planId: formData.get("planId"), interval: formData.get("interval") });
  if (!input.success) redirect(back({ error: "Piano non valido." }));
  let url: string;
  try {
    url = await createSubscriptionCheckout({ businessId: context.businessId, businessName: context.businessName, email: context.user.email, ...input.data });
  } catch (error) {
    redirect(back({ error: error instanceof Error ? error.message : "Pagamento non avviato." }));
  }
  redirect(url);
}

export async function openBillingPortal() {
  const context = await owner();
  let url: string;
  try {
    url = await createPortalSession(context.businessId);
  } catch (error) {
    redirect(back({ error: error instanceof Error ? error.message : "Portale non disponibile." }));
  }
  redirect(url);
}
