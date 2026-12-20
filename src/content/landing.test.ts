import { describe, expect, it } from "vitest";
import { OPTIONAL_MODULES } from "@/lib/business-settings";
import { isAllowedTrialDestination, isPlanOnSale, parseSignupIntent, trialPath } from "@/lib/public-plans";
import { FAQS, FEATURE_GROUPS, STRENGTHS } from "./landing";

describe("contenuti landing", () => {
  it("ogni funzione fa riferimento solo a moduli esistenti nel catalogo dei piani", () => {
    for (const group of FEATURE_GROUPS) for (const feature of group.features)
      for (const code of feature.modules ?? []) expect(OPTIONAL_MODULES, `${feature.title}: ${code}`).toContain(code);
  });
  it("ha gruppi con id univoci e contenuti non vuoti", () => {
    expect(new Set(FEATURE_GROUPS.map(g => g.id)).size).toBe(FEATURE_GROUPS.length);
    expect(FEATURE_GROUPS.every(g => g.features.length && g.features.every(f => f.title && f.text))).toBe(true);
    expect(STRENGTHS.length).toBeGreaterThanOrEqual(3);
    expect(FAQS.length).toBeGreaterThan(0);
  });
});

describe("piani pubblici e intenzione di acquisto", () => {
  it("considera in vendita solo piani attivi con un prezzo", () => {
    expect(isPlanOnSale({ active: true, monthlyPriceCents: 2900, yearlyPriceCents: null })).toBe(true);
    expect(isPlanOnSale({ active: false, monthlyPriceCents: 2900, yearlyPriceCents: null })).toBe(false);
    expect(isPlanOnSale({ active: true, monthlyPriceCents: null, yearlyPriceCents: null })).toBe(false);
  });
  it("valida piano e intervallo", () => {
    expect(parseSignupIntent({ piano: "pro", intervallo: "year" })).toEqual({ plan: "pro", interval: "year" });
    expect(parseSignupIntent({ piano: "pro", intervallo: "boh" })).toEqual({ plan: "pro", interval: "month" });
    expect(parseSignupIntent({ piano: "../x" })).toBeNull();
    expect(parseSignupIntent({})).toBeNull();
  });
  it("ammette solo destinazioni /prova-gratuita ben formate", () => {
    expect(isAllowedTrialDestination("/prova-gratuita")).toBe(true);
    expect(isAllowedTrialDestination(trialPath({ plan: "pro", interval: "year" }))).toBe(true);
    expect(isAllowedTrialDestination("/prova-gratuita?piano=pro&intervallo=year&x=https://evil")).toBe(false);
    expect(isAllowedTrialDestination("https://evil/prova-gratuita")).toBe(false);
  });
});
