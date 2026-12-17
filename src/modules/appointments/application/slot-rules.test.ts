import { describe, expect, it } from "vitest";
import { withinShifts } from "./booking";

describe("withinShifts", () => {
  const split = [{ start: 780, end: 1200 }, { start: 480, end: 780 }];
  it("unisce turni contigui", () => expect(withinShifts(split, 750, 810)).toBe(true));
  it("intero turno", () => expect(withinShifts(split, 480, 1200)).toBe(true));
  it("oltre la chiusura", () => expect(withinShifts(split, 1170, 1230)).toBe(false));
  it("pausa tra turni non contigui", () => expect(withinShifts([{ start: 480, end: 720 }, { start: 840, end: 1200 }], 700, 860)).toBe(false));
  it("prima dell'apertura", () => expect(withinShifts(split, 450, 500)).toBe(false));
  it("nessun turno", () => expect(withinShifts([], 600, 630)).toBe(false));
});
