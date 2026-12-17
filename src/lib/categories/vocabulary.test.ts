import { describe, expect, it } from "vitest";
import { BUSINESS_CATEGORIES, CATEGORY_PROFILES, VOCABULARY_KEYS } from "./catalogue";
import { DEFAULT_VOCABULARY, parseVocabularyOverrides, vocabularyFor } from "./vocabulary";

describe("vocabolario", () => {
  it("senza categoria usa i predefiniti", () => {
    expect(vocabularyFor({})).toEqual(DEFAULT_VOCABULARY);
    expect(vocabularyFor({ category: "SCONOSCIUTA", businessType: "BEAUTY" })).toEqual(DEFAULT_VOCABULARY);
  });
  it("la categoria sovrascrive solo le voci che definisce", () => {
    const v = vocabularyFor({ category: "TATTOO" });
    expect(v.staffMember).toBe("Artista");
    expect(v.appointment).toBe("Seduta");
    expect(v.customer).toBe("Cliente");
  });
  it("personalizzazioni vuote o non valide tornano al predefinito", () => {
    const v = vocabularyFor({ category: "NAILS", overrides: { customer: "  ", service: 42, staff: "Ragazze" } });
    expect(v.customer).toBe("Cliente");
    expect(v.service).toBe("Servizio");
    expect(v.staff).toBe("Ragazze");
    expect(parseVocabularyOverrides("{rotto")).toBeNull();
    expect(parseVocabularyOverrides("[1]")).toBeNull();
  });
  it("tipo storico ancora supportato", () => {
    expect(vocabularyFor({ businessType: "CONSULTING" }).services).toBe("Consulenze");
  });
  it("ogni profilo è completo e coerente", () => {
    for (const c of BUSINESS_CATEGORIES) {
      const p = CATEGORY_PROFILES[c];
      expect(p.category).toBe(c);
      expect(p.services.length).toBeGreaterThan(3);
      expect(new Set(p.services.map(s => s.key)).size).toBe(p.services.length);
      expect(new Set(p.services.map(s => s.name.toLowerCase())).size).toBe(p.services.length);
      expect(p.techTypes.length).toBeGreaterThan(2);
      for (const k of Object.keys(p.vocabulary)) expect(VOCABULARY_KEYS).toContain(k);
    }
    expect(CATEGORY_PROFILES.TATTOO.services.filter(s => s.requiresConsent).length).toBeGreaterThan(0);
  });
});
