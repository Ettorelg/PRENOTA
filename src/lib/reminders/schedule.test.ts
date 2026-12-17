import { describe, expect, it } from "vitest";
import { DEFAULT_REMINDER_SETTINGS, dueReminderKinds, eligibleChannels, normalizeSettings, reminderDueAt, type ReminderSettings } from "./schedule";

const TZ = "Europe/Rome";
const on = (patch: Partial<ReminderSettings> = {}): ReminderSettings => ({ ...DEFAULT_REMINDER_SETTINGS, enabled: true, ...patch });
const appt = (startsAt: string, extra: Partial<{ status: string; createdAt: string }> = {}) => ({ status: extra.status ?? "BOOKED", startsAt: new Date(startsAt), createdAt: new Date(extra.createdAt ?? "2026-01-01T00:00:00Z"), timezone: TZ });

describe("reminderDueAt", () => {
  it("N ore prima", () => {
    expect(reminderDueAt("MAIN", new Date("2026-08-31T08:00:00Z"), TZ, on()).toISOString()).toBe("2026-08-30T08:00:00.000Z");
  });
  it("giorno prima all'ora locale (estate, UTC+2)", () => {
    // Appuntamento 31/8 ore 10:00 Roma → promemoria 30/8 ore 18:00 Roma = 16:00Z
    expect(reminderDueAt("MAIN", new Date("2026-08-31T08:00:00Z"), TZ, on({ mode: "DAY_BEFORE_AT", dayBeforeTime: "18:00" })).toISOString()).toBe("2026-08-30T16:00:00.000Z");
  });
  it("giorno prima a cavallo del cambio ora (fine ora legale 25/10/2026)", () => {
    // Appuntamento lunedì 26/10 ore 09:00 Roma (UTC+1) → domenica 25/10 ore 18:00 Roma, già in UTC+1 = 17:00Z
    expect(reminderDueAt("MAIN", new Date("2026-10-26T08:00:00Z"), TZ, on({ mode: "DAY_BEFORE_AT", dayBeforeTime: "18:00" })).toISOString()).toBe("2026-10-25T17:00:00.000Z");
  });
  it("giorno prima a cavallo dell'inizio ora legale (29/3/2026)", () => {
    // Appuntamento lunedì 30/3 ore 09:00 Roma (UTC+2) → domenica 29/3 ore 18:00 Roma (UTC+2) = 16:00Z
    expect(reminderDueAt("MAIN", new Date("2026-03-30T07:00:00Z"), TZ, on({ mode: "DAY_BEFORE_AT", dayBeforeTime: "18:00" })).toISOString()).toBe("2026-03-29T16:00:00.000Z");
  });
  it("appuntamento subito dopo mezzanotte locale usa il giorno locale, non quello UTC", () => {
    // 1/9 ore 00:30 Roma = 31/8 22:30Z → giorno prima locale = 31/8 alle 18:00 Roma = 16:00Z
    expect(reminderDueAt("MAIN", new Date("2026-08-31T22:30:00Z"), TZ, on({ mode: "DAY_BEFORE_AT" })).toISOString()).toBe("2026-08-31T16:00:00.000Z");
  });
  it("24 ore prima attraverso il cambio ora sono 24 ore reali", () => {
    expect(reminderDueAt("MAIN", new Date("2026-10-26T08:00:00Z"), TZ, on()).toISOString()).toBe("2026-10-25T08:00:00.000Z");
  });
});

describe("dueReminderKinds", () => {
  const start = "2026-08-31T08:00:00Z";
  it("disattivato di default: niente invii", () => {
    expect(dueReminderKinds(appt(start), DEFAULT_REMINDER_SETTINGS, new Date("2026-08-30T08:05:00Z"))).toEqual([]);
  });
  it("dovuto solo dopo l'istante previsto ed entro il ritardo massimo", () => {
    expect(dueReminderKinds(appt(start), on(), new Date("2026-08-30T07:59:00Z"))).toEqual([]);
    expect(dueReminderKinds(appt(start), on(), new Date("2026-08-30T08:01:00Z"))).toEqual(["MAIN"]);
    expect(dueReminderKinds(appt(start), on(), new Date("2026-08-30T14:30:00Z"))).toEqual([]);
  });
  it("mai per stati chiusi o appuntamenti passati", () => {
    for (const status of ["CANCELLED", "NO_SHOW", "COMPLETED", "ARRIVED"]) expect(dueReminderKinds(appt(start, { status }), on(), new Date("2026-08-30T08:05:00Z"))).toEqual([]);
    expect(dueReminderKinds(appt(start), on({ hoursBefore: 3 }), new Date("2026-08-31T08:01:00Z"))).toEqual([]);
    expect(dueReminderKinds(appt(start, { status: "CONFIRMED" }), on(), new Date("2026-08-30T08:05:00Z"))).toEqual(["MAIN"]);
  });
  it("non invia se prenotato dopo l'istante del promemoria", () => {
    expect(dueReminderKinds(appt(start, { createdAt: "2026-08-30T09:00:00Z" }), on(), new Date("2026-08-30T09:05:00Z"))).toEqual([]);
  });
  it("promemoria breve 2 ore prima, e il principale non parte più quando è l'ora del breve", () => {
    const s = on({ shortEnabled: true, shortHoursBefore: 2 });
    expect(dueReminderKinds(appt(start), s, new Date("2026-08-31T06:05:00Z"))).toEqual(["SHORT"]);
    expect(dueReminderKinds(appt(start), s, new Date("2026-08-30T08:05:00Z"))).toEqual(["MAIN"]);
  });
});

describe("eligibleChannels", () => {
  const all = { EMAIL: true, PUSH: true, WHATSAPP: true, SMS: false };
  const s = on({ channels: { EMAIL: true, PUSH: true, WHATSAPP: true, SMS: true } });
  it("salta i clienti senza recapito (es. clienti DEMO senza email)", () => {
    expect(eligibleChannels(s, { email: null, phone: null, hasAccount: false, optedOut: false }, all)).toEqual([]);
  });
  it("rispetta disiscrizione, disponibilità del provider e recapiti", () => {
    expect(eligibleChannels(s, { email: "a@b.it", phone: "3331234567", hasAccount: true, optedOut: true }, all)).toEqual([]);
    expect(eligibleChannels(s, { email: "a@b.it", phone: "3331234567", hasAccount: true, optedOut: false }, all)).toEqual(["EMAIL", "PUSH", "WHATSAPP"]);
    expect(eligibleChannels(s, { email: "a@b.it", phone: null, hasAccount: false, optedOut: false }, { ...all, EMAIL: false })).toEqual([]);
  });
});

describe("normalizeSettings", () => {
  it("limita i valori e ripiega sui default", () => {
    const n = normalizeSettings({ enabled: true, hoursBefore: 500, dayBeforeTime: "25:99", shortHoursBefore: 0 });
    expect(n.hoursBefore).toBe(72);
    expect(n.dayBeforeTime).toBe("18:00");
    expect(n.shortHoursBefore).toBe(1);
    expect(n.channels.SMS).toBe(false);
  });
});
