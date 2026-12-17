import { and, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { businessMemberships, businesses, users } from "@/db/schema";
import { notifyBusinessTeam } from "@/lib/push-notifications";
import { appBaseUrl } from "./stripe";

export type BillingNotice = "trial_ending" | "payment_failed" | "suspended";

function content(kind: BillingNotice, businessName: string, detail?: string) {
  const link = `${appBaseUrl()}/app/abbonamento`;
  switch (kind) {
    case "trial_ending": return { subject: `La prova di Alpha Prenota termina ${detail ?? "a breve"}`, title: "Prova in scadenza", body: `La prova gratuita di ${businessName} termina ${detail ?? "a breve"}. Scegli un piano per continuare senza interruzioni.`, link };
    case "payment_failed": return { subject: "Pagamento dell’abbonamento non riuscito", title: "Pagamento non riuscito", body: `Non siamo riusciti ad addebitare l’abbonamento di ${businessName}. Aggiorna il metodo di pagamento${detail ? ` entro il ${detail}` : ""} per evitare la sospensione.`, link };
    case "suspended": return { subject: "Licenza Alpha Prenota sospesa", title: "Licenza sospesa", body: `La licenza di ${businessName} è sospesa${detail ? `: ${detail}` : ""}. I dati restano conservati: riattivala dalla pagina Abbonamento.`, link };
  }
}

/** Email (Resend) + push ai titolari. Non lancia mai: un errore di notifica non deve bloccare webhook o worker. */
export async function notifyOwners(businessId: string, kind: BillingNotice, detail?: string) {
  try {
    const owners = await db.select({ email: users.email, businessName: businesses.name }).from(businessMemberships)
      .innerJoin(users, eq(users.id, businessMemberships.userId)).innerJoin(businesses, eq(businesses.id, businessMemberships.businessId))
      .where(and(eq(businessMemberships.businessId, businessId), eq(businessMemberships.role, "OWNER")));
    if (!owners.length) return false;
    const message = content(kind, owners[0].businessName, detail);
    const apiKey = process.env.RESEND_API_KEY, from = process.env.RESEND_FROM_EMAIL;
    if (apiKey && from) {
      const html = `<div style="font-family:system-ui,sans-serif;max-width:520px;margin:auto;color:#2b2320"><h2>${message.title}</h2><p>${message.body}</p><p><a href="${message.link}" style="display:inline-block;background:#6f5145;color:#fff;padding:12px 22px;border-radius:10px;text-decoration:none;font-weight:600">Apri Abbonamento</a></p></div>`;
      for (const owner of owners) {
        const response = await fetch("https://api.resend.com/emails", { method: "POST", headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" }, body: JSON.stringify({ from, to: owner.email, subject: message.subject, html, text: `${message.body}\n${message.link}` }) });
        if (!response.ok) console.error("Billing email", kind, response.status);
      }
    }
    await notifyBusinessTeam({ businessId, title: message.title, body: message.body, url: "/app/abbonamento" }).catch(() => false);
    return true;
  } catch (error) {
    console.error("Billing notify", kind, error instanceof Error ? error.message : error);
    return false;
  }
}
