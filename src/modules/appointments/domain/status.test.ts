import { describe, expect, it } from "vitest";
import { canTransitionAppointment, canUndoArrival, isAppointmentStatus } from "./status";

describe("appointment status", () => {
  it("allows the simplified service flow", () => {
    expect(canTransitionAppointment("BOOKED", "COMPLETED")).toBe(true);
    expect(canTransitionAppointment("BOOKED", "CANCELLED")).toBe(true);
    expect(canTransitionAppointment("BOOKED", "NO_SHOW")).toBe(true);
  });

  it("does not reopen terminal appointments", () => {
    expect(canTransitionAppointment("COMPLETED", "BOOKED")).toBe(false);
    expect(canTransitionAppointment("CANCELLED", "CONFIRMED")).toBe(false);
    expect(isAppointmentStatus("UNKNOWN")).toBe(false);
  });

  it("undoes an arrival only before any payment", () => {
    expect(canTransitionAppointment("ARRIVED", "CONFIRMED")).toBe(false);
    expect(canUndoArrival("ARRIVED", "CONFIRMED", 0)).toBe(true);
    expect(canUndoArrival("ARRIVED", "CONFIRMED", 10)).toBe(false);
    expect(canUndoArrival("COMPLETED", "CONFIRMED", 0)).toBe(false);
    expect(canUndoArrival("ARRIVED", "BOOKED", 0)).toBe(false);
  });
});
