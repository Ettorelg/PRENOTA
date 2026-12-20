import { describe, expect, it } from "vitest";
import { emailLimitExceeded } from "./auth-email-limit";

describe("limite per email", () => {
  it("blocca il sesto codice in 15 minuti e riparte dopo", () => {
    const t = 1_000_000;
    for (let i = 0; i < 5; i++) expect(emailLimitExceeded("/email-otp/send-verification-otp", "A@b.it", t + i)).toBe(false);
    expect(emailLimitExceeded("/email-otp/send-verification-otp", "a@B.it", t + 10)).toBe(true);
    expect(emailLimitExceeded("/email-otp/send-verification-otp", "a@b.it", t + 16 * 60_000)).toBe(false);
  });
  it("ignora altri percorsi", () => {
    expect(emailLimitExceeded("/sign-up/email", "x@y.it")).toBe(false);
  });
});
