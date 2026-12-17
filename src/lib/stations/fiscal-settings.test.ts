import { describe, expect, it } from "vitest";
import { fiscalSettingsSchema, storeFiscalSettings } from "./fiscal-settings";

describe("fiscal.settings", () => {
  it("valida come la dashboard", () => {
    expect(fiscalSettingsSchema.parse({ model: "AXON_DADO", host: " 192.168.1.50 ", port: "8080", vatCode: "2", verified: true })).toEqual({ model: "AXON_DADO", host: "192.168.1.50", port: 8080, vatCode: "2", verified: true });
    expect(fiscalSettingsSchema.parse({ model: null })).toMatchObject({ port: 80, vatCode: "1", verified: false });
    for (const bad of [{ model: "EPSON" }, { port: 0 }, { port: 70000 }, { vatCode: "" }, { vatCode: "12345" }, { host: "x".repeat(101) }])
      expect(() => fiscalSettingsSchema.parse(bad)).toThrow();
  });
  it("modello vuoto = nessun registratore", async () => {
    const calls: unknown[] = [];
    const saved = await storeFiscalSettings({ execute: async q => { calls.push(q); } }, "b", fiscalSettingsSchema.parse({ model: "", host: "" }));
    expect(saved).toEqual({ model: null, host: null, port: 80, vatCode: "1", verified: false });
    expect(calls).toHaveLength(1);
  });
});
