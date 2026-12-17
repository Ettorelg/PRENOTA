import { describe, expect, it } from "vitest";
import { addSavedSalon, readSavedSalons, removeSavedSalon, SAVED_SALONS_KEY } from "./saved-salons";

const memory = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }; };

describe("saloni salvati nell'app clienti", () => {
  it("aggiunge in testa senza duplicati, rimuove e ignora valori non validi", () => {
    const s = memory();
    addSavedSalon("a", s); addSavedSalon("b", s); addSavedSalon("a", s); addSavedSalon("../x", s);
    expect(readSavedSalons(s)).toEqual(["a", "b"]);
    expect(removeSavedSalon("a", s)).toEqual(["b"]);
    s.setItem(SAVED_SALONS_KEY, "{rotto");
    expect(readSavedSalons(s)).toEqual([]);
  });
});
