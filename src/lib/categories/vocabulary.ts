import { categoryProfile, VOCABULARY_KEYS, type Vocabulary } from "./catalogue";

/** Etichette predefinite: usate quando la categoria non le ridefinisce (o non è impostata). */
export const DEFAULT_VOCABULARY: Vocabulary = {
  customer: "Cliente", customers: "Clienti", service: "Servizio", services: "Servizi",
  staffMember: "Operatore", staff: "Staff", appointment: "Appuntamento", appointments: "Appuntamenti",
  techCard: "Scheda tecnica", bookCta: "Prenota",
};

const LEGACY_TYPE_VOCABULARY: Record<string, Partial<Vocabulary>> = {
  PET_CARE: { service: "Trattamento", services: "Trattamenti", customers: "Clienti e animali" },
  CONSULTING: { service: "Consulenza", services: "Consulenze", staffMember: "Collaboratore", staff: "Collaboratori" },
};

/**
 * Vocabolario dell'attività: predefiniti ← tipo storico ← categoria ← personalizzazioni.
 * Valori vuoti o non stringa vengono ignorati (si torna al predefinito).
 */
export function vocabularyFor(input: { category?: string | null; businessType?: string | null; overrides?: Partial<Record<string, unknown>> | null }): Vocabulary {
  const layers = [LEGACY_TYPE_VOCABULARY[input.businessType ?? ""] ?? {}, categoryProfile(input.category)?.vocabulary ?? {}, input.overrides ?? {}];
  const out = { ...DEFAULT_VOCABULARY };
  for (const layer of layers) for (const key of VOCABULARY_KEYS) {
    const value = (layer as Record<string, unknown>)[key];
    if (typeof value === "string" && value.trim()) out[key] = value.trim().slice(0, 40);
  }
  return out;
}

/** Legge le personalizzazioni salvate (JSON); null se assenti o non valide. */
export function parseVocabularyOverrides(raw: unknown): Partial<Record<string, string>> | null {
  if (typeof raw !== "string" || !raw) return null;
  try { const v = JSON.parse(raw); return v && typeof v === "object" && !Array.isArray(v) ? v : null; } catch { return null; }
}
