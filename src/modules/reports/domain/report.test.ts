import { describe, expect, it } from "vitest";
import { buildReport, reportPeriod, type ReportRow } from "./report";

const row = (over: Partial<ReportRow>): ReportRow => ({ id: "a", customerId: "c1", price: "20.00", startsAt: new Date("2026-03-10T09:00:00Z"), status: "COMPLETED", service: "Taglio", categoryId: "k1", category: "Capelli", staff: "Anna", staffId: "s1", ...over });
const now = new Date("2026-03-20T12:00:00Z");

describe("reportPeriod", () => {
  it("falls back to today on invalid or inverted dates", () => {
    expect(reportPeriod({ from: "x", to: null, timezone: "Europe/Rome", now })).toMatchObject({ from: "2026-03-20", to: "2026-03-20" });
    expect(reportPeriod({ from: "2026-03-10", to: "2026-03-01", timezone: "Europe/Rome", now })).toMatchObject({ from: "2026-03-20", to: "2026-03-20" });
  });
});

describe("buildReport", () => {
  const rows = [
    row({ id: "1" }), row({ id: "2", customerId: "c1", price: "30", startsAt: new Date("2026-03-11T15:00:00Z"), staffId: "s2", staff: "Bea" }),
    row({ id: "3", customerId: "c2", status: "NO_SHOW" }), row({ id: "4", customerId: "c3", status: "CANCELLED" }),
    row({ id: "5", price: "100", startsAt: new Date("2026-02-20T09:00:00Z") }),
  ];
  const report = buildReport(rows, { from: "2026-03-01", to: "2026-03-31", timezone: "Europe/Rome", now });
  it("counts revenue only on completed appointments", () => { expect(report.revenue).toBe(50); expect(report.completed).toBe(2); expect(report.appointments).toBe(4); expect(report.averageTicket).toBe(25); });
  it("compares with the previous period", () => { expect(report.previousRevenue).toBe(100); expect(report.growthPercent).toBe(-50); });
  it("reports outcomes and customers", () => {
    expect(report.outcomes).toEqual({ past: 4, completed: 2, cancelled: 1, noShow: 1, lostPercent: 50 });
    expect(report.customers).toMatchObject({ served: 1, recurring: 1, singleVisit: 0 });
  });
  it("ranks by staff and time band", () => {
    expect(report.byStaff[0]).toEqual({ name: "Bea", count: 1, amount: 30 });
    expect(report.byTimeBand).toEqual([{ band: "Mattina", count: 1 }, { band: "Pomeriggio", count: 1 }, { band: "Sera", count: 0 }]);
  });
});
