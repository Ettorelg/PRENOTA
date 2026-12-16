import { describe, expect, it } from "vitest";
import { appointmentBalance, applyPayment, localParts, preservedPaymentStatus, servicePricingFor, stockDelta } from "./pricing";

const service = { price: "40.00", durationMinutes: 60, repeatPrice: "30.00", repeatPriceEnabled: true, repeatDurationMinutes: 45 };

describe("servicePricingFor", () => {
  it("uses base price and duration for new customers", () => expect(servicePricingFor(service, false)).toEqual({ price: "40.00", durationMinutes: 60 }));
  it("applies repeat price and duration", () => expect(servicePricingFor(service, true)).toEqual({ price: "30.00", durationMinutes: 45 }));
  it("ignores disabled repeat price but keeps repeat duration", () => expect(servicePricingFor({ ...service, repeatPriceEnabled: false }, true)).toEqual({ price: "40.00", durationMinutes: 45 }));
  it("honours duration override", () => expect(servicePricingFor(service, true, 20).durationMinutes).toBe(20));
});

describe("payments", () => {
  it("computes balance with extras and products", () => expect(appointmentBalance({ price: "40", extrasTotal: "10", productsTotal: 5.5, amountPaid: "20" })).toEqual({ total: 55.5, paid: 20, balance: 35.5 }));
  it("rejects overpayment", () => expect(applyPayment({ total: 50, paid: 20, amount: 31 })).toEqual({ ok: false, balance: 30 }));
  it("marks partial and full payments", () => {
    expect(applyPayment({ total: 50, paid: 0, amount: 20 })).toEqual({ ok: true, amountPaid: 20, status: "PARTIALLY_PAID" });
    expect(applyPayment({ total: 50, paid: 20, amount: 30 })).toEqual({ ok: true, amountPaid: 50, status: "PAID" });
  });
  it("never marks as paid on completion without payment", () => {
    expect(preservedPaymentStatus("NOT_DUE")).toBe("UNPAID");
    expect(preservedPaymentStatus("PARTIALLY_PAID")).toBe("PARTIALLY_PAID");
    expect(preservedPaymentStatus("PAID")).toBe("PAID");
  });
});

describe("localParts", () => {
  it("converts to the business timezone", () => expect(localParts(new Date("2026-07-06T07:30:00Z"), "Europe/Rome")).toEqual({ weekday: 1, date: "2026-07-06", minutes: 570 }));
});

describe("stockDelta", () => {
  it("handles load, unload and adjustment", () => {
    expect(stockDelta("CARICO", 5, 2)).toEqual({ delta: 5, next: 7, valid: true });
    expect(stockDelta("SCARICO", 3, 2)).toEqual({ delta: -3, next: -1, valid: false });
    expect(stockDelta("RETTIFICA", 4, 10)).toEqual({ delta: -6, next: 4, valid: true });
  });
});
