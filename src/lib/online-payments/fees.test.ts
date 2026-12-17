import { describe, expect, it } from "vitest";
import { alphaBps, amountDue, applicationFee, bpsAmount, depositCents, effectiveRule, feeRefundTarget, parsePercentage, percentage, policyRefundCents, pricing } from "./fees";

describe("commissione (modello AlphaMenu)", () => {
  it("percentuali in punti base, max due decimali", () => {
    expect(parsePercentage("5")).toBe(500);
    expect(parsePercentage("4,5")).toBe(450);
    expect(parsePercentage("1.25")).toBe(125);
    expect(parsePercentage(0)).toBe(0);
    for (const bad of ["100", "-1", "1.234", "abc", "", "1e2"]) expect(() => parsePercentage(bad)).toThrow();
    expect(percentage(450)).toBe("4,5");
    expect(percentage(500)).toBe("5");
  });

  it("arrotondamento al centesimo ROUND_HALF_UP su interi", () => {
    expect(bpsAmount(1000, 350)).toBe(35);
    expect(bpsAmount(1050, 50)).toBe(5); // 5,25 → 5
    expect(bpsAmount(1100, 50)).toBe(6); // 5,5 → 6
    expect(() => bpsAmount(0, 100)).toThrow();
  });

  it("la quota Alpha è la percentuale di riferimento meno l'1,5% indicativo di Stripe", () => {
    expect(alphaBps(500)).toBe(350);
    expect(applicationFee(2000, 500)).toBe(70);
    expect(() => alphaBps(100)).toThrow();
    expect(pricing(500)).toMatchObject({ valid: true, commissionPercent: "5", alphaPercent: "3,5" });
    expect(pricing(100).valid).toBe(false);
  });
});

describe("importo da pagare online", () => {
  const salon = { mode: "DEPOSIT" as const, depositType: "PERCENT" as const, depositValue: 3000 };
  it("acconto percentuale, fisso, intero e scelta del cliente", () => {
    expect(amountDue(5000, salon)).toEqual({ kind: "DEPOSIT", cents: 1500 });
    expect(amountDue(5000, { ...salon, depositType: "FIXED", depositValue: 1000 })).toEqual({ kind: "DEPOSIT", cents: 1000 });
    expect(amountDue(5000, { ...salon, mode: "FULL" })).toEqual({ kind: "FULL", cents: 5000 });
    expect(amountDue(5000, { ...salon, mode: "CHOICE" }, "FULL")).toEqual({ kind: "FULL", cents: 5000 });
    expect(amountDue(5000, { ...salon, mode: "CHOICE" })).toEqual({ kind: "DEPOSIT", cents: 1500 });
    expect(amountDue(5000, { ...salon, mode: "DEPOSIT" }, "FULL")).toEqual({ kind: "DEPOSIT", cents: 1500 });
  });
  it("nessun pagamento: modalità NONE, prezzo zero o importo sotto il minimo Stripe; acconto mai oltre il prezzo", () => {
    expect(amountDue(5000, { ...salon, mode: "NONE" })).toBeNull();
    expect(amountDue(0, salon)).toBeNull();
    expect(amountDue(100, salon)).toBeNull();
    expect(depositCents(800, { depositType: "FIXED", depositValue: 1000 })).toBe(800);
    expect(amountDue(800, { ...salon, depositType: "FIXED", depositValue: 1000 })).toEqual({ kind: "FULL", cents: 800 });
  });
  it("l'impostazione del servizio prevale su quella del salone", () => {
    expect(effectiveRule({ ...salon, mode: "NONE" }, "FULL").mode).toBe("FULL");
    expect(effectiveRule(salon, null).mode).toBe("DEPOSIT");
  });
});

describe("politica di rimborso", () => {
  const startsAt = new Date("2030-01-10T10:00:00Z");
  it("rimborso completo con il preavviso richiesto, altrimenti trattenuto", () => {
    expect(policyRefundCents({ paidCents: 1500, alreadyRefundedCents: 0, startsAt, now: new Date("2030-01-09T10:00:00Z"), hours: 24 })).toBe(1500);
    expect(policyRefundCents({ paidCents: 1500, alreadyRefundedCents: 0, startsAt, now: new Date("2030-01-09T10:00:01Z"), hours: 24 })).toBe(0);
    expect(policyRefundCents({ paidCents: 1500, alreadyRefundedCents: 500, startsAt, now: new Date("2030-01-01T00:00:00Z"), hours: 24 })).toBe(1000);
  });
  it("commissione Alpha restituita in proporzione (cumulativa)", () => {
    expect(feeRefundTarget(70, 2000, 2000)).toBe(70);
    expect(feeRefundTarget(70, 1000, 2000)).toBe(35);
    expect(feeRefundTarget(71, 1000, 2000)).toBe(36); // 35,5 → 36
    expect(feeRefundTarget(70, 0, 2000)).toBe(0);
  });
});
