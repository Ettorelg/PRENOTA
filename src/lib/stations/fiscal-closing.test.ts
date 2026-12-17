import { describe, expect, it } from "vitest";
import { fiscalClosingSchema } from "./fiscal-closing";

const base = { closingId: "2b1f0f7e-8a3c-4c55-9d5e-1f2a3b4c5d6e", outcome: "DONE", closingDate: "2026-12-17", total: "123.40", receiptsCount: 5 };

describe("fiscal.closing", () => {
  it("accetta una Z confermata con numero", () => {
    const d = fiscalClosingSchema.parse({ ...base, zNumber: 42, model: "AXON_DADO" });
    expect(d).toMatchObject({ kind: "Z", zNumber: 42, total: 123.4, receiptsCount: 5 });
  });
  it("accetta esito incerto senza numero Z", () => {
    expect(fiscalClosingSchema.parse({ ...base, outcome: "UNCERTAIN" }).zNumber).toBeUndefined();
  });
  it("rifiuta dati non validi", () => {
    for (const bad of [{ outcome: "OK" }, { closingDate: "17/12/2026" }, { zNumber: 0 }, { kind: "X" }, { closingId: "x" }, { total: -1 }])
      expect(() => fiscalClosingSchema.parse({ ...base, ...bad })).toThrow();
  });
});
