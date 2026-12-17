import { describe, expect, it } from "vitest";
import { reversalOutcome } from "./reversal";

describe("reversalOutcome", () => {
  it("storno totale su completato → in sospeso", () => expect(reversalOutcome({ status: "COMPLETED", amountPaid: 50, amount: 50 })).toEqual({ amountPaid: 0, paymentStatus: "UNPAID" }));
  it("storno parziale → parzialmente pagato", () => expect(reversalOutcome({ status: "COMPLETED", amountPaid: 80, amount: 30 })).toEqual({ amountPaid: 50, paymentStatus: "PARTIALLY_PAID" }));
  it("acconto stornato su appuntamento attivo → non dovuto", () => expect(reversalOutcome({ status: "BOOKED", amountPaid: 20, amount: 20 })).toEqual({ amountPaid: 0, paymentStatus: "NOT_DUE" }));
  it("arrotondamento ai centesimi", () => expect(reversalOutcome({ status: "COMPLETED", amountPaid: 0.3, amount: 0.1 }).amountPaid).toBe(0.2));
});
