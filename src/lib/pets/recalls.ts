import { sql } from "drizzle-orm";
import { db } from "@/db/client";
import { pushConfigured, sendPushToUser } from "@/lib/push-notifications";
import { appBaseUrl, reminderLinks } from "@/lib/reminders/links";
import { eligibleChannels, type ReminderChannel } from "@/lib/reminders/schedule";
import { rowToSettings } from "@/lib/reminders/settings";
import { ensureReminderSchema } from "@/lib/reminders/schema";
import { recallDue } from "./domain";
import { ensurePetSchema } from "./schema";

/**
 * Richiami "prossima toelettatura consigliata": per ogni animale con intervallo impostato, dal giorno di scadenza
 * (fuso dell'attività) si invia un messaggio al proprietario con il link di prenotazione. Rispetta le impostazioni
 * promemoria dell'attività (attivi + canali) e la disiscrizione del cliente. Un invio per animale/scadenza/canale
 * (vincolo unico su pet_recall_log). Canali: email e notifica push; WhatsApp richiede un modello dedicato e non è usato.
 */
export type RecallMessage = { email: string | null; userId: string | null; ownerName: string; petName: string; businessName: string; bookingUrl: string; unsubscribeUrl: string | null; dueDay: string };
export type RecallSender = { channel: ReminderChannel; available: () => Promise<boolean> | boolean; send: (m: RecallMessage) => Promise<{ ok: boolean; detail?: string }> };

const esc = (v: string) => v.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[c]!);
export function recallText(m: RecallMessage) {
  return `Ciao ${m.ownerName}, è il momento della prossima toelettatura di ${m.petName} da ${m.businessName}. Prenota qui: ${m.bookingUrl}`;
}

export const RECALL_SENDERS: RecallSender[] = [
  { channel: "EMAIL", available: () => Boolean(process.env.RESEND_API_KEY && process.env.RESEND_FROM_EMAIL), async send(m) {
    if (!m.email) return { ok: false, detail: "Nessuna email" };
    const html = `<p>Ciao ${esc(m.ownerName)},</p><p>è il momento della prossima toelettatura di <strong>${esc(m.petName)}</strong> da ${esc(m.businessName)}.</p><p><a href="${esc(m.bookingUrl)}">Prenota ora</a></p>${m.unsubscribeUrl ? `<p style="font-size:12px;color:#777"><a href="${esc(m.unsubscribeUrl)}">Non voglio più ricevere promemoria</a></p>` : ""}`;
    const response = await fetch("https://api.resend.com/emails", { method: "POST", headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json", "Idempotency-Key": `recall-${m.petName}-${m.dueDay}-${m.email}` },
      body: JSON.stringify({ from: process.env.RESEND_FROM_EMAIL, to: [m.email], subject: `È ora della toelettatura di ${m.petName}`, html, text: recallText(m), ...(m.unsubscribeUrl ? { headers: { "List-Unsubscribe": `<${m.unsubscribeUrl}>` } } : {}) }) });
    return response.ok ? { ok: true } : { ok: false, detail: `Resend ${response.status}` };
  } },
  { channel: "PUSH", available: () => pushConfigured(), async send(m) {
    if (!m.userId) return { ok: false, detail: "Cliente senza account" };
    const ok = await sendPushToUser({ userId: m.userId, title: `Toelettatura di ${m.petName}`, body: recallText(m), url: m.bookingUrl, audience: "customer" });
    return ok ? { ok } : { ok, detail: "Nessun dispositivo iscritto" };
  } },
];

export type RecallRunResult = { sent: number; failed: number; skipped: number };

export async function sendDuePetRecalls(now = new Date(), senders: RecallSender[] = RECALL_SENDERS, onlyBusinessId?: string): Promise<RecallRunResult> {
  await Promise.all([ensurePetSchema(), ensureReminderSchema()]);
  const result: RecallRunResult = { sent: 0, failed: 0, skipped: 0 };
  const settingsRows = (await db.execute(sql`select rs.*, b.name as business_name, b.slug, b.timezone from reminder_settings rs join businesses b on b.id=rs.business_id
    where rs.enabled and b.active and exists(select 1 from pets p where p.business_id=b.id and p.active and p.recall_weeks is not null) ${onlyBusinessId ? sql`and b.id=${onlyBusinessId}` : sql``}`)).rows as (Parameters<typeof rowToSettings>[0] & { business_id: string; business_name: string; slug: string; timezone: string })[];
  for (const row of settingsRows) {
    const settings = rowToSettings(row);
    const available = { EMAIL: false, PUSH: false, WHATSAPP: false, SMS: false } as Record<ReminderChannel, boolean>;
    for (const s of senders) available[s.channel] = settings.channels[s.channel] && Boolean(await s.available());
    const pets = (await db.execute(sql`select p.id, p.name, p.recall_weeks, c.name as owner_name, c.email, c.phone, c.user_id, c.reminders_opt_out_at,
        (select max((a.starts_at at time zone a.timezone)::date) from appointments a where a.pet_id=p.id and a.status='COMPLETED') as last_visit,
        (select a.id from appointments a where a.pet_id=p.id and a.status='COMPLETED' order by a.starts_at desc limit 1) as last_appointment_id,
        exists(select 1 from appointments a where a.pet_id=p.id and a.starts_at > ${now.toISOString()} and a.status in ('BOOKED','CONFIRMED')) as future
      from pets p join customer_relations c on c.id=p.customer_relation_id where p.business_id=${row.business_id} and p.active and p.recall_weeks is not null`)).rows as Record<string, unknown>[];
    for (const pet of pets) {
      const lastVisit = pet.last_visit == null ? null : pet.last_visit instanceof Date ? pet.last_visit.toISOString().slice(0, 10) : String(pet.last_visit).slice(0, 10);
      const due = recallDue({ lastVisitDay: lastVisit, recallWeeks: Number(pet.recall_weeks), hasFutureAppointment: Boolean(pet.future) }, now, row.timezone);
      if (!due) continue;
      const channels = eligibleChannels(settings, { email: (pet.email as string | null) ?? null, phone: (pet.phone as string | null) ?? null, hasAccount: Boolean(pet.user_id), optedOut: pet.reminders_opt_out_at != null }, available);
      if (!channels.length) { result.skipped++; continue; }
      for (const channel of channels) {
        const sender = senders.find(s => s.channel === channel);
        if (!sender) continue;
        const claimed = await db.execute(sql`insert into pet_recall_log(pet_id,business_id,due_date,channel,status) values(${String(pet.id)},${row.business_id},${due}::date,${channel},'SENDING') on conflict do nothing returning pet_id`);
        if (!claimed.rows.length) continue;
        const message: RecallMessage = { email: (pet.email as string | null)?.trim().toLowerCase() ?? null, userId: (pet.user_id as string | null) ?? null, ownerName: String(pet.owner_name), petName: String(pet.name), businessName: row.business_name,
          bookingUrl: `${appBaseUrl()}/s/${row.slug}?animale=${pet.id}`, unsubscribeUrl: pet.last_appointment_id ? reminderLinks(String(pet.last_appointment_id)).unsubscribe : null, dueDay: due };
        let status = "FAILED", detail: string | undefined;
        try { const r = await sender.send(message); status = r.ok ? "SENT" : "FAILED"; detail = r.detail; }
        catch (error) { status = "ERROR"; detail = error instanceof Error ? error.message.slice(0, 200) : "Errore"; }
        await db.execute(sql`update pet_recall_log set status=${status}, detail=${detail ?? null} where pet_id=${String(pet.id)} and due_date=${due}::date and channel=${channel}`);
        if (status === "SENT") result.sent++; else result.failed++;
      }
    }
  }
  return result;
}

