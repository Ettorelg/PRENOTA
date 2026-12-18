import { describe, expect, it } from "vitest";
import { isCancelledEntry, visibleAgendaEntries } from "./agenda-visibility";

const entries = [
  { id: "cancelled-1245", status: "CANCELLED", startsAt: "2026-12-18T11:45:00Z" },
  { id: "active-1245", status: "CONFIRMED", startsAt: "2026-12-18T11:45:00Z" },
  { id: "cancelled-1255", status: "CANCELLED", startsAt: "2026-12-18T11:55:00Z" },
  { id: "noshow", status: "NO_SHOW", startsAt: "2026-12-18T13:00:00Z" },
];

describe("visibleAgendaEntries", () => {
  it("hides cancelled by default and keeps no-show", () => {
    expect(visibleAgendaEntries(entries, false).map((e) => e.id)).toEqual(["active-1245", "noshow"]);
  });
  it("shows cancelled after active ones at the same time", () => {
    expect(visibleAgendaEntries(entries, true).map((e) => e.id)).toEqual(["active-1245", "cancelled-1245", "cancelled-1255", "noshow"]);
  });
  it("only CANCELLED counts as cancelled", () => {
    expect(isCancelledEntry({ status: "NO_SHOW" })).toBe(false);
    expect(isCancelledEntry({ status: "CANCELLED" })).toBe(true);
  });
});
