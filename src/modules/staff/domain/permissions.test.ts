import { describe, expect, it } from "vitest";
import { availableStaffActions, canActOnAppointment, canStaffAppTransition, isStaffAppStatus } from "./permissions";

const mine = "11111111-1111-1111-1111-111111111111", other = "22222222-2222-2222-2222-222222222222";

describe("permessi app Staff", () => {
  it("il titolare agisce su qualunque appuntamento", () => {
    expect(canActOnAppointment({}, other)).toBe(true);
  });
  it("l'operatore agisce solo sui propri appuntamenti", () => {
    expect(canActOnAppointment({ staffRestrictionId: mine }, mine)).toBe(true);
    expect(canActOnAppointment({ staffRestrictionId: mine }, other)).toBe(false);
  });
  it("operatore senza profilo collegato (id nullo) non tocca nulla", () => {
    expect(canActOnAppointment({ staffRestrictionId: "00000000-0000-0000-0000-000000000000" }, other)).toBe(false);
  });
  it("nessuna azione sugli appuntamenti dei colleghi", () => {
    expect(availableStaffActions({ staffRestrictionId: mine }, { staffId: other, status: "BOOKED" })).toEqual([]);
    expect(availableStaffActions({ staffRestrictionId: mine }, { staffId: mine, status: "BOOKED" })).toEqual(["ARRIVED", "COMPLETED", "NO_SHOW"]);
  });
  it("niente annullamenti né stati finali modificabili", () => {
    expect(isStaffAppStatus("CANCELLED")).toBe(false);
    expect(canStaffAppTransition("COMPLETED", "NO_SHOW")).toBe(false);
    expect(canStaffAppTransition("ARRIVED", "ARRIVED")).toBe(false);
    expect(availableStaffActions({}, { staffId: mine, status: "ARRIVED" })).toEqual(["COMPLETED", "NO_SHOW"]);
    expect(availableStaffActions({}, { staffId: mine, status: "CANCELLED" })).toEqual([]);
  });
});
