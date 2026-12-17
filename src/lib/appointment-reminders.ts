import { and, eq, gt, inArray, lt, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { appointments, businesses, customerRelations, staffMembers } from "@/db/schema";
import { channelAvailability, PROVIDERS, type DeliveryTarget, type ReminderProvider } from "@/lib/reminders/channels";
import { reminderLinks } from "@/lib/reminders/links";
import { ensureReminderSchema } from "@/lib/reminders/schema";
import { dueReminderKinds, eligibleChannels, LOOKAHEAD_MS, REMINDER_CHANNELS, SENDABLE_STATUSES, type ReminderChannel } from "@/lib/reminders/schedule";
import { rowToSettings } from "@/lib/reminders/settings";
import { sendDuePetRecalls } from "@/lib/pets/recalls";

/**
 * Promemoria appuntamenti. Un solo ciclo alla volta in tutto il cluster (advisory lock di sessione),
 * e ogni invio è "prenotato" in reminder_log con vincolo unico: anche due ciclo concorrenti non duplicano.
 */
const LOCK_KEY = 482_390_117; // costante arbitraria per pg_try_advisory_lock
const MAX_ATTEMPTS = 3;
let workerStarted = false;

export type ReminderRunResult = { skippedLock?: boolean; businesses: number; sent: number; failed: number };

type SettingsRow = Parameters<typeof rowToSettings>[0] & { business_id: string };

export async function sendDueAppointmentReminders(now = new Date(), providers: Record<ReminderChannel, ReminderProvider> = PROVIDERS): Promise<ReminderRunResult> {
  await ensureReminderSchema();
  const client = await db.$client.connect();
  let locked = false;
  try {
    locked = Boolean((await client.query("select pg_try_advisory_lock($1) as ok", [LOCK_KEY])).rows[0]?.ok);
    if (!locked) return { skippedLock: true, businesses: 0, sent: 0, failed: 0 };
    const result = await runLocked(now, providers);
    // Richiami "prossima toelettatura" (categorie animali), sotto lo stesso lock.
    try { const recalls = await sendDuePetRecalls(now); result.sent += recalls.sent; result.failed += recalls.failed; }
    catch (error) { console.error("Richiami animali", error instanceof Error ? error.message : error); }
    return result;
  } finally {
    if (locked) await client.query("select pg_advisory_unlock($1)", [LOCK_KEY]).catch(() => {});
    client.release();
  }
}

async function runLocked(now: Date, providers: Record<ReminderChannel, ReminderProvider>): Promise<ReminderRunResult> {
  const result: ReminderRunResult = { businesses: 0, sent: 0, failed: 0 };
  const enabled = (await db.execute(sql`select rs.* from reminder_settings rs join businesses b on b.id = rs.business_id where rs.enabled and b.active`)).rows as SettingsRow[];
  for (const row of enabled) {
    const settings = rowToSettings(row);
    const available = Object.fromEntries(await Promise.all(REMINDER_CHANNELS.map(async c => [c, settings.channels[c] && await providers[c].available(row.business_id).catch(() => false)] as const))) as Record<ReminderChannel, boolean>;
    if (!Object.values(available).some(Boolean)) continue;
    result.businesses++;
    const [business] = await db.select({ name: businesses.name, address: businesses.address, city: businesses.city, phone: businesses.phone }).from(businesses).where(eq(businesses.id, row.business_id)).limit(1);
    if (!business) continue;
    const candidates = await db.select({
      id: appointments.id, status: appointments.status, startsAt: appointments.startsAt, createdAt: appointments.createdAt, timezone: appointments.timezone, serviceName: appointments.serviceName,
      staffName: staffMembers.name, customerName: customerRelations.name, email: customerRelations.email, phone: customerRelations.phone, userId: customerRelations.userId,
      optedOut: sql<boolean>`${customerRelations}.reminders_opt_out_at is not null`,
    }).from(appointments)
      .innerJoin(customerRelations, eq(customerRelations.id, appointments.customerRelationId))
      .innerJoin(staffMembers, eq(staffMembers.id, appointments.staffId))
      .where(and(eq(appointments.businessId, row.business_id), inArray(appointments.status, [...SENDABLE_STATUSES]), gt(appointments.startsAt, now), lt(appointments.startsAt, new Date(now.getTime() + LOOKAHEAD_MS))));
    for (const appointment of candidates) {
      const kinds = dueReminderKinds(appointment, settings, now);
      if (!kinds.length) continue;
      const channels = eligibleChannels(settings, { email: appointment.email, phone: appointment.phone, hasAccount: Boolean(appointment.userId), optedOut: Boolean(appointment.optedOut) }, available);
      for (const kind of kinds) for (const channel of channels) {
        const claimed = await db.execute(sql`insert into reminder_log (appointment_id, business_id, kind, channel, appointment_starts_at, status)
          values (${appointment.id}, ${row.business_id}, ${kind}, ${channel}, ${appointment.startsAt.toISOString()}, 'SENDING')
          on conflict (appointment_id, kind, channel, appointment_starts_at) do update set status = 'SENDING', attempts = reminder_log.attempts + 1
          where reminder_log.status = 'FAILED' and reminder_log.attempts < ${MAX_ATTEMPTS} returning id, attempts`);
        const claim = claimed.rows[0] as { id: string; attempts: number } | undefined;
        if (!claim) continue;
        const target: DeliveryTarget = {
          appointmentId: appointment.id, businessId: row.business_id, email: appointment.email?.trim().toLowerCase() ?? null, phone: appointment.phone, userId: appointment.userId,
          kind, customerName: appointment.customerName, businessName: business.name, businessAddress: [business.address, business.city].filter(Boolean).join(", ") || null, businessPhone: business.phone,
          serviceName: appointment.serviceName, staffName: appointment.staffName, startsAt: appointment.startsAt, timezone: appointment.timezone, status: appointment.status, links: reminderLinks(appointment.id),
        };
        let status = "FAILED", detail: string | undefined;
        try {
          const delivery = await providers[channel].send(target, `reminder-${appointment.id}-${kind}-${channel}-${appointment.startsAt.getTime()}`);
          status = delivery.ok ? "SENT" : "FAILED"; detail = delivery.detail;
        } catch (error) {
          // Esito incerto (rete): non si ritenta, per non inviare due volte.
          status = "ERROR"; detail = error instanceof Error ? error.message.slice(0, 200) : "Errore";
        }
        await db.execute(sql`update reminder_log set status = ${status}, detail = ${detail ?? null}, sent_at = ${status === "SENT" ? now.toISOString() : null} where id = ${claim.id}`);
        if (status === "SENT") {
          result.sent++;
          if (kind === "MAIN") await db.update(appointments).set({ reminderSentAt: now }).where(eq(appointments.id, appointment.id));
        } else {
          result.failed++;
          console.error("Promemoria non inviato", channel, appointment.id, detail);
        }
      }
    }
  }
  return result;
}

export function startAppointmentReminderWorker() {
  if (workerStarted || process.env.REMINDER_WORKER_DISABLED === "1") return;
  workerStarted = true;
  const tick = () => void sendDueAppointmentReminders().catch(error => console.error("Reminder worker", error instanceof Error ? error.message : error));
  setTimeout(tick, 30_000).unref();
  setInterval(tick, 2 * 60_000).unref();
}

export { channelAvailability };
