import { describe, expect, it } from "vitest";
import { isValidTimeZone, zonedLocalToUtc } from "./timezone";

describe("zonedLocalToUtc", () => {
  it("uses the winter Rome offset", () => expect(zonedLocalToUtc("2026-01-15T10:30", "Europe/Rome").toISOString()).toBe("2026-01-15T09:30:00.000Z"));
  it("uses the summer Rome offset", () => expect(zonedLocalToUtc("2026-07-15T10:30", "Europe/Rome").toISOString()).toBe("2026-07-15T08:30:00.000Z"));
});

describe("isValidTimeZone", () => {
  it("accetta fusi IANA", () => { for (const tz of ["Europe/Rome", "America/Argentina/Buenos_Aires", "UTC", "Etc/GMT+1"]) expect(isValidTimeZone(tz)).toBe(true); });
  it("rifiuta valori non IANA o inesistenti", () => { for (const tz of ["", "Roma", "Europe/Atlantide", "+01:00", "GMT+1; drop", null, 3]) expect(isValidTimeZone(tz)).toBe(false); });
});
