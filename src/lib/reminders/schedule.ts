import { zonedLocalToUtc } from "@/modules/availability/domain/timezone";

/** Logica pura dei promemoria (nessun accesso al DB): testabile in isolamento. */
export const REMINDER_CHANNELS = ["EMAIL", "PUSH", "WHATSAPP", "SMS"] as const;
export type ReminderChannel = (typeof REMINDER_CHANNELS)[number];
export type ReminderKind = "MAIN" | "SHORT";

export type ReminderSettings = {
  enabled: boolean;
  /** HOURS_BEFORE: N ore prima. DAY_BEFORE_AT: il giorno prima all'ora indicata (fuso dell'attività). */
  mode: "HOURS_BEFORE" | "DAY_BEFORE_AT";
  hoursBefore: number;
  dayBeforeTime: string; // "HH:MM"
  shortEnabled: boolean;
  shortHoursBefore: number;
  channels: Record<ReminderChannel, boolean>;
};

export const DEFAULT_REMINDER_SETTINGS: ReminderSettings = {
  enabled: false,
  mode: "HOURS_BEFORE",
  hoursBefore: 24,
  dayBeforeTime: "18:00",
  shortEnabled: false,
  shortHoursBefore: 2,
  channels: { EMAIL: true, PUSH: true, WHATSAPP: false, SMS: false },
};

/** Oltre questo ritardo un promemoria non inviato (server spento, ecc.) viene lasciato perdere. */
export const MAX_LATENESS_MS = { MAIN: 6 * 3600_000, SHORT: 45 * 60_000 } as const;
/** Finestra massima in avanti da interrogare (copre fino a 72 h e "giorno prima" alle 00:00). */
export const LOOKAHEAD_MS = 73 * 3600_000;

export const SENDABLE_STATUSES = ["BOOKED", "CONFIRMED"] as const;

function localDate(date: Date, timeZone: string) {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

function previousDay(isoDate: string) {
  const d = new Date(`${isoDate}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/** Istante (UTC) in cui il promemoria del tipo indicato diventa dovuto. */
export function reminderDueAt(kind: ReminderKind, startsAt: Date, timeZone: string, settings: ReminderSettings): Date {
  if (kind === "SHORT") return new Date(startsAt.getTime() - settings.shortHoursBefore * 3600_000);
  if (settings.mode === "DAY_BEFORE_AT") {
    const time = /^([01]\d|2[0-3]):[0-5]\d$/.test(settings.dayBeforeTime) ? settings.dayBeforeTime : "18:00";
    return zonedLocalToUtc(`${previousDay(localDate(startsAt, timeZone))}T${time}`, timeZone);
  }
  return new Date(startsAt.getTime() - settings.hoursBefore * 3600_000);
}

export type ReminderCandidate = { status: string; startsAt: Date; createdAt: Date; timezone: string };

/** Tipi di promemoria dovuti ora per l'appuntamento (senza considerare canali e log). */
export function dueReminderKinds(appointment: ReminderCandidate, settings: ReminderSettings, now: Date): ReminderKind[] {
  if (!settings.enabled) return [];
  if (!(SENDABLE_STATUSES as readonly string[]).includes(appointment.status)) return [];
  if (appointment.startsAt.getTime() <= now.getTime()) return [];
  const kinds: ReminderKind[] = settings.shortEnabled ? ["MAIN", "SHORT"] : ["MAIN"];
  return kinds.filter(kind => {
    const due = reminderDueAt(kind, appointment.startsAt, appointment.timezone, settings).getTime();
    if (now.getTime() < due || now.getTime() - due > MAX_LATENESS_MS[kind]) return false;
    // Prenotato dopo l'istante del promemoria: il cliente ha appena ricevuto la conferma.
    if (appointment.createdAt.getTime() >= due) return false;
    // Il promemoria principale non parte se è già il momento di quello breve.
    if (kind === "MAIN" && settings.shortEnabled && now.getTime() >= reminderDueAt("SHORT", appointment.startsAt, appointment.timezone, settings).getTime()) return false;
    return true;
  });
}

export type ContactInfo = { email: string | null; phone: string | null; hasAccount: boolean; optedOut: boolean };
export type ChannelAvailability = Record<ReminderChannel, boolean>;

/** Canali effettivamente utilizzabili per un cliente: attivi nelle impostazioni, provider configurato, recapito presente. */
export function eligibleChannels(settings: ReminderSettings, contact: ContactInfo, available: ChannelAvailability): ReminderChannel[] {
  if (contact.optedOut) return [];
  return REMINDER_CHANNELS.filter(channel => {
    if (!settings.channels[channel] || !available[channel]) return false;
    if (channel === "EMAIL") return Boolean(contact.email && /.+@.+\..+/.test(contact.email));
    if (channel === "PUSH") return contact.hasAccount;
    return Boolean(contact.phone && contact.phone.replace(/\D/g, "").length >= 8);
  });
}

export function normalizeSettings(input: Partial<ReminderSettings> & { channels?: Partial<Record<ReminderChannel, boolean>> }): ReminderSettings {
  const clamp = (value: unknown, min: number, max: number, fallback: number) => { const n = Math.round(Number(value)); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback; };
  const d = DEFAULT_REMINDER_SETTINGS;
  return {
    enabled: Boolean(input.enabled),
    mode: input.mode === "DAY_BEFORE_AT" ? "DAY_BEFORE_AT" : "HOURS_BEFORE",
    hoursBefore: clamp(input.hoursBefore ?? d.hoursBefore, 3, 72, d.hoursBefore),
    dayBeforeTime: /^([01]\d|2[0-3]):[0-5]\d$/.test(input.dayBeforeTime ?? "") ? input.dayBeforeTime! : d.dayBeforeTime,
    shortEnabled: Boolean(input.shortEnabled),
    shortHoursBefore: clamp(input.shortHoursBefore ?? d.shortHoursBefore, 1, 6, d.shortHoursBefore),
    channels: Object.fromEntries(REMINDER_CHANNELS.map(c => [c, Boolean(input.channels?.[c] ?? d.channels[c])])) as Record<ReminderChannel, boolean>,
  };
}
