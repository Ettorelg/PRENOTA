import { describe, expect, it } from "vitest";
import { splitCash } from "./cash";

describe("splitCash", () => {
  const result = splitCash([
    { source: "APPOINTMENT", method: "CASH", count: 3, amount: 100, reversals: 20 },
    { source: "APPOINTMENT", method: "CARD", count: 1, amount: 40 },
    { source: "APPOINTMENT", method: "PACKAGE", count: 2, amount: 60 },
    { source: "APPOINTMENT", method: "GIFT_CARD", count: 1, amount: 25 },
    { source: "APPOINTMENT", method: "PREPAID", count: 1, amount: 15 },
    { source: "PACKAGE_SALE", method: "CARD", count: 1, amount: 300 },
    { source: "GIFTCARD_SALE", method: "CASH", count: 2, amount: 100 },
    { source: "PREPAID_SALE", method: "TRANSFER", count: 1, amount: 50 },
  ]);
  it("l'incassato comprende solo denaro (servizi + vendite buoni), al netto degli storni", () => {
    expect(result.collected.total).toBe("590.00");
    expect(result.collected.services).toBe("140.00");
    expect(result.collected.byMethod).toEqual([{ method: "CARD", count: 2, amount: "340.00" }, { method: "CASH", count: 5, amount: "200.00" }, { method: "TRANSFER", count: 1, amount: "50.00" }]);
    expect(result.collected.packageSales).toEqual({ count: 1, amount: "300.00" });
    expect(result.collected.giftCardSales).toEqual({ count: 2, amount: "100.00" });
    expect(result.collected.prepaidSales).toEqual({ count: 1, amount: "50.00" });
    expect(result.collected.reversals).toBe("20.00");
  });
  it("le vendite al banco (v10) entrano nell'incassato", () => {
    const withCounter = splitCash([{ source: "APPOINTMENT", method: "CASH", count: 1, amount: 10 }, { source: "COUNTER_SALE", method: "CARD", count: 2, amount: 24.5 }]);
    expect(withCounter.collected.total).toBe("34.50");
    expect(withCounter.collected.counterSales).toEqual({ count: 2, amount: "24.50" });
    expect(withCounter.collected.services).toBe("10.00");
  });
  it("il consumo buoni è separato e non entra nell'incassato", () => {
    expect(result.voucherUsage.total).toBe("100.00");
    expect(result.voucherUsage.byMethod.map(m => m.method)).toEqual(["GIFT_CARD", "PACKAGE", "PREPAID"]);
  });
});
