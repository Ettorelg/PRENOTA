import { describe, expect, it } from "vitest";
import { badgeOf, computeKpis, licenceOfRow, monthlyRevenueCents, type AdminBusinessRow } from "./kpis";

const now = new Date("2026-12-17T12:00:00Z");
const day = 86_400_000;
const at = (offsetDays: number) => new Date(now.getTime() + offsetDays * day).toISOString();
const row = (patch: Partial<AdminBusinessRow>): AdminBusinessRow => ({
  id: crypto.randomUUID(), name: "Salone", slug: "salone", businessType: "BEAUTY", createdAt: at(-100), status: "active", adminOverride: null,
  trialEndsAt: null, currentPeriodEnd: null, pastDueSince: null, cancelAtPeriodEnd: false, billingInterval: "month", stripeCustomerId: null, stripeSubscriptionId: null,
  planId: null, owners: null, stationsActive: 0, stationsTotal: 0, staff: 0, appointments30: 0, lastActivity: null, ...patch,
});
const plans = [{ id: "p1", name: "Base", monthlyPriceCents: 2900, yearlyPriceCents: 29000, maxStations: 2 }];

describe("KPI dashboard super-admin", () => {
  it("classifica i saloni per stato licenza", () => {
    expect(badgeOf(licenceOfRow(row({ status: "trialing", trialEndsAt: at(3) }), now))).toBe("trial");
    expect(badgeOf(licenceOfRow(row({ status: "trialing", trialEndsAt: at(-1) }), now))).toBe("suspended");
    expect(badgeOf(licenceOfRow(row({ status: "legacy" }), now))).toBe("free");
    expect(badgeOf(licenceOfRow(row({ status: "active", adminOverride: "SUSPENDED" }), now))).toBe("suspended");
    expect(badgeOf(licenceOfRow(row({ status: "past_due", pastDueSince: at(-2) }), now))).toBe("grace");
    expect(badgeOf(licenceOfRow(row({ status: null }), now))).toBe("free");
  });

  it("MRR conta solo gli abbonamenti paganti, annuali divisi per 12", () => {
    const paid = row({ planId: "p1" });
    expect(monthlyRevenueCents(paid, plans[0], licenceOfRow(paid, now))).toBe(2900);
    const yearly = row({ planId: "p1", billingInterval: "year" });
    expect(monthlyRevenueCents(yearly, plans[0], licenceOfRow(yearly, now))).toBe(2417);
    const trial = row({ planId: "p1", status: "trialing", trialEndsAt: at(5) });
    expect(monthlyRevenueCents(trial, plans[0], licenceOfRow(trial, now))).toBe(0);
    const suspended = row({ planId: "p1", adminOverride: "SUSPENDED" });
    expect(monthlyRevenueCents(suspended, plans[0], licenceOfRow(suspended, now))).toBe(0);
  });

  it("aggrega i totali", () => {
    const k = computeKpis([
      row({ planId: "p1", stationsActive: 1, stationsTotal: 2 }),
      row({ planId: "p1", billingInterval: "year", createdAt: at(-5) }),
      row({ status: "trialing", trialEndsAt: at(3), createdAt: at(-11), stationsTotal: 1 }),
      row({ status: "trialing", trialEndsAt: at(20) }),
      row({ status: "comped" }),
      row({ status: "canceled" }),
      row({ status: "past_due", pastDueSince: at(-30), planId: "p1" }),
    ], plans, now);
    expect(k).toMatchObject({ total: 7, active: 5, trial: 2, trialsEnding7: 1, free: 1, paid: 2, suspended: 2, pastDue: 1, new30: 2, stationsOnline: 1, stationsTotal: 3, mrrCents: 2900 + 2417 });
    expect(k.arrCents).toBe(k.mrrCents * 12);
  });
});
