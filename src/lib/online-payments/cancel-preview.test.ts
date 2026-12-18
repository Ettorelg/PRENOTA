import { describe, expect, it } from "vitest";
import { cancellationPreview } from "./cancel-preview";

const now = new Date("2026-12-18T10:00:00Z");
const base = { onlineStatus: "PAID", kind: "DEPOSIT", paidCents: 600, refundedCents: 0, now, refundHours: 24, paymentsEnabled: true };
const norm = (s: string) => s.replace(/\u00a0/g, " ");

describe("cancellationPreview", () => {
  it("full refund when enough notice", () => {
    const p = cancellationPreview({ ...base, startsAt: new Date("2026-12-20T10:00:00Z") });
    expect(p.refundCents).toBe(600);
    expect(norm(p.message)).toContain("Riceverai il rimborso di 6,00 €");
  });
  it("exactly at the threshold is still refunded (same rule as refund)", () => {
    expect(cancellationPreview({ ...base, startsAt: new Date("2026-12-19T10:00:00Z") }).refundCents).toBe(600);
  });
  it("deposit kept when late", () => {
    const p = cancellationPreview({ ...base, startsAt: new Date("2026-12-19T09:00:00Z") });
    expect(p.refundCents).toBe(0);
    expect(norm(p.message)).toBe("L’acconto di 6,00 € non è rimborsabile perché mancano meno di 24 ore all’appuntamento.");
  });
  it("partial refund already made only refunds the rest", () => {
    expect(cancellationPreview({ ...base, onlineStatus: "PARTIALLY_REFUNDED", refundedCents: 200, startsAt: new Date("2026-12-25T10:00:00Z") }).refundCents).toBe(400);
  });
  it("no online payment: simple confirmation", () => {
    expect(cancellationPreview({ ...base, onlineStatus: null, paidCents: 0, startsAt: new Date("2026-12-25T10:00:00Z") })).toEqual({ refundCents: 0, message: "Vuoi davvero annullare questo appuntamento?" });
  });
  it("pending checkout: no charge", () => {
    expect(cancellationPreview({ ...base, onlineStatus: "PENDING", startsAt: new Date("2026-12-25T10:00:00Z") }).message).toContain("nessun addebito");
  });
});
