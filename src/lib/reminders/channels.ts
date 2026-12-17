import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { businesses } from "@/db/schema";
import { pushConfigured, sendPushToUser } from "@/lib/push-notifications";
import { decryptWhatsAppToken } from "@/lib/whatsapp-credentials";
import { normalizeWhatsAppRecipient } from "@/lib/whatsapp-notifications";
import { buildReminderEmail, buildReminderShortText, formatWhen, type ReminderMessageInput } from "./message";
import type { ChannelAvailability, ReminderChannel } from "./schedule";

export type DeliveryTarget = ReminderMessageInput & { appointmentId: string; businessId: string; email: string | null; phone: string | null; userId: string | null };
export type DeliveryResult = { ok: boolean; detail?: string };

/** Interfaccia comune dei canali: aggiungere un provider = implementare `available` e `send`. */
export interface ReminderProvider {
  channel: ReminderChannel;
  available(businessId: string): Promise<boolean>;
  send(target: DeliveryTarget, idempotencyKey: string): Promise<DeliveryResult>;
}

export const emailProvider: ReminderProvider = {
  channel: "EMAIL",
  async available() { return Boolean(process.env.RESEND_API_KEY && process.env.RESEND_FROM_EMAIL); },
  async send(target, idempotencyKey) {
    if (!target.email) return { ok: false, detail: "Nessuna email" };
    const message = buildReminderEmail(target);
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json", "Idempotency-Key": idempotencyKey },
      body: JSON.stringify({ from: process.env.RESEND_FROM_EMAIL, to: [target.email], subject: message.subject, html: message.html, text: message.text, headers: { "List-Unsubscribe": `<${target.links.unsubscribe}>` } }),
    });
    return response.ok ? { ok: true } : { ok: false, detail: `Resend ${response.status}: ${(await response.text()).slice(0, 200)}` };
  },
};

export const pushProvider: ReminderProvider = {
  channel: "PUSH",
  async available() { return pushConfigured(); },
  async send(target) {
    if (!target.userId) return { ok: false, detail: "Cliente senza account" };
    const ok = await sendPushToUser({ userId: target.userId, title: target.kind === "SHORT" ? "Il tuo appuntamento è tra poco" : "Promemoria appuntamento", body: buildReminderShortText(target), url: target.links.manage, audience: "customer" });
    return ok ? { ok } : { ok, detail: "Nessun dispositivo iscritto alle notifiche" };
  },
};

/** WhatsApp Cloud API (Meta) col numero collegato dall'attività e il template approvato "promemoria_prenotazione". */
export const whatsappProvider: ReminderProvider = {
  channel: "WHATSAPP",
  async available(businessId) {
    if (!process.env.WHATSAPP_CREDENTIALS_KEY) return false;
    const [b] = await db.select({ enabled: businesses.whatsappRemindersEnabled, phoneId: businesses.whatsappPhoneNumberId, token: businesses.whatsappAccessTokenEncrypted, template: businesses.whatsappReminderTemplate }).from(businesses).where(eq(businesses.id, businessId)).limit(1);
    return Boolean(b?.enabled && b.phoneId && b.token && b.template);
  },
  async send(target) {
    const [b] = await db.select({ phoneId: businesses.whatsappPhoneNumberId, token: businesses.whatsappAccessTokenEncrypted, template: businesses.whatsappReminderTemplate, language: businesses.whatsappTemplateLanguage }).from(businesses).where(eq(businesses.id, target.businessId)).limit(1);
    const recipient = normalizeWhatsAppRecipient(target.phone ?? "");
    if (!b?.phoneId || !b.token || !b.template || !recipient) return { ok: false, detail: "WhatsApp non configurato o numero mancante" };
    const response = await fetch(`https://graph.facebook.com/${process.env.WHATSAPP_GRAPH_VERSION ?? "v25.0"}/${b.phoneId}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${decryptWhatsAppToken(b.token)}`, "Content-Type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", to: recipient, type: "template", template: { name: b.template, language: { code: b.language || "it" }, components: [{ type: "body", parameters: [target.customerName, target.businessName, target.serviceName, formatWhen(target.startsAt, target.timezone)].map(text => ({ type: "text", text })) }] } }),
    });
    return response.ok ? { ok: true } : { ok: false, detail: `Meta ${response.status}: ${(await response.text()).slice(0, 200)}` };
  },
};

/**
 * SMS: nessun provider configurato. Il canale resta disattivato finché non si implementa `send`
 * con un gateway (es. Twilio: TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM) e si imposta SMS_PROVIDER.
 */
export const smsProvider: ReminderProvider = {
  channel: "SMS",
  async available() { return false; },
  async send() { return { ok: false, detail: "Provider SMS non configurato" }; },
};

export const PROVIDERS: Record<ReminderChannel, ReminderProvider> = { EMAIL: emailProvider, PUSH: pushProvider, WHATSAPP: whatsappProvider, SMS: smsProvider };

export async function channelAvailability(businessId: string): Promise<ChannelAvailability> {
  const entries = await Promise.all(Object.values(PROVIDERS).map(async p => [p.channel, await p.available(businessId).catch(() => false)] as const));
  return Object.fromEntries(entries) as ChannelAvailability;
}
