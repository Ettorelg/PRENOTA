import { sql } from "drizzle-orm";
import { db } from "@/db/client";
import { ensureReminderSchema } from "./schema";
import { DEFAULT_REMINDER_SETTINGS, normalizeSettings, type ReminderSettings } from "./schedule";

type Row = { enabled: boolean; mode: string; hours_before: number; day_before_time: string; short_enabled: boolean; short_hours_before: number; channel_email: boolean; channel_push: boolean; channel_whatsapp: boolean; channel_sms: boolean };

export function rowToSettings(row: Row | undefined): ReminderSettings {
  if (!row) return DEFAULT_REMINDER_SETTINGS;
  return normalizeSettings({ enabled: row.enabled, mode: row.mode as ReminderSettings["mode"], hoursBefore: row.hours_before, dayBeforeTime: row.day_before_time, shortEnabled: row.short_enabled, shortHoursBefore: row.short_hours_before, channels: { EMAIL: row.channel_email, PUSH: row.channel_push, WHATSAPP: row.channel_whatsapp, SMS: row.channel_sms } });
}

export async function getReminderSettings(businessId: string) {
  await ensureReminderSchema();
  const result = await db.execute(sql`select * from reminder_settings where business_id = ${businessId}`);
  return rowToSettings(result.rows[0] as Row | undefined);
}

/** `executor`: transazione dell'operazione (postazione) oppure il pool (dashboard). */
export async function saveReminderSettings(businessId: string, input: ReminderSettings, executor: Pick<typeof db, "execute"> = db) {
  await ensureReminderSchema();
  const s = normalizeSettings(input);
  await executor.execute(sql`insert into reminder_settings (business_id, enabled, mode, hours_before, day_before_time, short_enabled, short_hours_before, channel_email, channel_push, channel_whatsapp, channel_sms, updated_at)
    values (${businessId}, ${s.enabled}, ${s.mode}, ${s.hoursBefore}, ${s.dayBeforeTime}, ${s.shortEnabled}, ${s.shortHoursBefore}, ${s.channels.EMAIL}, ${s.channels.PUSH}, ${s.channels.WHATSAPP}, ${s.channels.SMS}, now())
    on conflict (business_id) do update set enabled = excluded.enabled, mode = excluded.mode, hours_before = excluded.hours_before, day_before_time = excluded.day_before_time, short_enabled = excluded.short_enabled, short_hours_before = excluded.short_hours_before, channel_email = excluded.channel_email, channel_push = excluded.channel_push, channel_whatsapp = excluded.channel_whatsapp, channel_sms = excluded.channel_sms, updated_at = now()`);
  return s;
}
