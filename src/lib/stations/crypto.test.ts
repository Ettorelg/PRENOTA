import { pbkdf2Sync } from "node:crypto";
import { describe, expect, it } from "vitest";
import { hashPin, PIN_ITERATIONS } from "./crypto";

describe("hashPin", () => {
  it("usa 600k iterazioni PBKDF2-SHA256 con salt casuale, entro il limite accettato dalla postazione (1M)", () => {
    expect(PIN_ITERATIONS).toBe(600_000);
    const a = hashPin("482913"), b = hashPin("482913");
    expect(a.iterations).toBe(600_000);
    expect(a.salt).not.toBe(b.salt);
    expect(pbkdf2Sync("482913", Buffer.from(a.salt, "base64"), a.iterations, 32, "sha256").toString("base64")).toBe(a.hash);
  });
});
