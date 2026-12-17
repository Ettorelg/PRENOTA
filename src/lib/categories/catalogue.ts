import type { BusinessModule, BusinessType } from "@/lib/business-settings";

/**
 * Catalogo delle categorie di attività (gruppo A: attività con registratore di cassa; gruppo B: animali).
 * Ogni profilo propone vocabolario, servizi tipici, voci della scheda tecnica, moduli e promemoria:
 * sono suggerimenti modificabili, il titolare sceglie cosa importare. Vedi docs/CATEGORIE.md.
 */
export const BUSINESS_CATEGORIES = ["HAIR", "BARBER", "AESTHETICS", "NAILS", "LASHES", "MASSAGE_SPA", "TATTOO", "GROOMING", "PET_BOARDING"] as const;
export type BusinessCategory = typeof BUSINESS_CATEGORIES[number];

export const VOCABULARY_KEYS = ["customer", "customers", "service", "services", "staffMember", "staff", "appointment", "appointments", "techCard", "bookCta"] as const;
export type VocabularyKey = typeof VOCABULARY_KEYS[number];
export type Vocabulary = Record<VocabularyKey, string>;

export const PET_SIZES = ["TOY", "SMALL", "MEDIUM", "LARGE", "GIANT"] as const;
export type PetSize = typeof PET_SIZES[number];
/** Durata (minuti) e prezzo per taglia, nell'ordine di PET_SIZES. */
export type SizeMatrix = Partial<Record<PetSize, { durationMinutes: number; price: number }>>;
export type ProfileService = { key: string; category: string; name: string; durationMinutes: number; price: number; requiresConsent?: boolean; consentKind?: ConsentKind; sizes?: SizeMatrix };
export type ConsentKind = "TATTOO" | "PIERCING" | "GROOMING";

export type CategoryProfile = {
  category: BusinessCategory;
  label: string;
  businessType: BusinessType;
  vocabulary: Partial<Vocabulary>;
  services: ProfileService[];
  techTypes: string[];
  modules: BusinessModule[];
  /** Promemoria suggerito: ore prima dell'appuntamento. */
  reminderHoursBefore: number;
  /** Testi della pagina di prenotazione. */
  booking: { intro: string; chooseService: string };
  color: string;
  emoji: string;
  consentKinds: ConsentKind[];
  /** Categorie per animali: appuntamenti legati a un animale (GROOMING) o soggiorni in pensione (BOARDING). */
  pet?: { kind: "GROOMING" | "BOARDING"; recallWeeks: number | null };
  /** Promemoria di richiamo suggeriti (testo mostrato al titolare). */
  reminderSuggestions?: string[];
};

/** Matrice taglie: [durata, prezzo] per TOY, SMALL, MEDIUM, LARGE, GIANT. */
const sz = (...values: [number, number][]): SizeMatrix => Object.fromEntries(values.map(([durationMinutes, price], i) => [PET_SIZES[i], { durationMinutes, price }]));
const ps = (key: string, category: string, name: string, sizes: SizeMatrix, consent = false): ProfileService => ({ key, category, name, durationMinutes: sizes.MEDIUM!.durationMinutes, price: sizes.MEDIUM!.price, sizes, ...(consent ? { requiresConsent: true, consentKind: "GROOMING" as const } : {}) });

const s = (key: string, category: string, name: string, durationMinutes: number, price: number, requiresConsent = false): ProfileService => ({ key, category, name, durationMinutes, price, ...(requiresConsent ? { requiresConsent } : {}) });

export const CATEGORY_PROFILES: Record<BusinessCategory, CategoryProfile> = {
  HAIR: {
    category: "HAIR", label: "Parrucchiere", businessType: "BEAUTY", emoji: "💇", color: "#8a5a44",
    vocabulary: { staffMember: "Parrucchiere", staff: "Parrucchieri" },
    services: [
      s("piega", "Piega", "Piega corta", 30, 18), s("piega-lunga", "Piega", "Piega lunga", 45, 25),
      s("taglio-donna", "Taglio", "Taglio donna", 45, 30), s("taglio-uomo", "Taglio", "Taglio uomo", 30, 20),
      s("colore", "Colore", "Colore", 90, 45), s("meches", "Colore", "Meches / balayage", 150, 90),
      s("trattamento", "Trattamenti", "Trattamento ristrutturante", 30, 20),
    ],
    techTypes: ["Colore", "Tecnica eseguita", "Struttura/stato capello", "Prodotti utilizzati", "Allergie e sensibilità"],
    modules: ["STAFF", "PAYMENTS", "FIDELITY", "STATISTICS", "INVENTORY"], reminderHoursBefore: 24,
    booking: { intro: "Prenota taglio, piega o colore in pochi secondi.", chooseService: "Scegli il servizio" }, consentKinds: [],
  },
  BARBER: {
    category: "BARBER", label: "Barbiere", businessType: "BEAUTY", emoji: "💈", color: "#2f3e46",
    vocabulary: { staffMember: "Barbiere", staff: "Barbieri" },
    services: [
      s("taglio", "Taglio", "Taglio", 30, 18), s("taglio-barba", "Taglio", "Taglio e barba", 45, 25),
      s("barba", "Barba", "Rifinitura barba", 20, 10), s("rasatura", "Barba", "Rasatura tradizionale", 30, 15),
      s("sfumatura", "Taglio", "Sfumatura", 30, 20),
    ],
    techTypes: ["Taglio e sfumatura", "Barba", "Prodotti utilizzati", "Allergie e sensibilità"],
    modules: ["STAFF", "PAYMENTS", "FIDELITY", "STATISTICS"], reminderHoursBefore: 3,
    booking: { intro: "Prenota taglio e barba senza attese.", chooseService: "Scegli il servizio" }, consentKinds: [],
  },
  AESTHETICS: {
    category: "AESTHETICS", label: "Estetista", businessType: "BEAUTY", emoji: "🌸", color: "#b5838d",
    vocabulary: { service: "Trattamento", services: "Trattamenti", staffMember: "Estetista", staff: "Estetiste" },
    services: [
      s("pulizia-viso", "Viso", "Pulizia viso", 60, 45), s("ceretta-gambe", "Epilazione", "Ceretta gambe complete", 45, 30),
      s("ceretta-inguine", "Epilazione", "Ceretta inguine", 20, 15), s("sopracciglia", "Viso", "Sistemazione sopracciglia", 15, 10),
      s("manicure", "Mani e piedi", "Manicure", 30, 18), s("pedicure", "Mani e piedi", "Pedicure estetica", 45, 28),
    ],
    techTypes: ["Tipo di pelle", "Trattamento eseguito", "Prodotti utilizzati", "Allergie e sensibilità", "Controindicazioni"],
    modules: ["STAFF", "PAYMENTS", "FIDELITY", "STATISTICS", "INVENTORY"], reminderHoursBefore: 24,
    booking: { intro: "Prenota il tuo trattamento di bellezza.", chooseService: "Scegli il trattamento" }, consentKinds: [],
  },
  NAILS: {
    category: "NAILS", label: "Centro unghie", businessType: "BEAUTY", emoji: "💅", color: "#c9184a",
    vocabulary: { staffMember: "Onicotecnica", staff: "Onicotecniche" },
    services: [
      s("semipermanente", "Mani", "Semipermanente mani", 45, 25), s("ricostruzione", "Mani", "Ricostruzione gel", 90, 50),
      s("refill", "Mani", "Refill", 75, 38), s("nail-art", "Decorazioni", "Nail art (per unghia)", 10, 3),
      s("semi-piedi", "Piedi", "Semipermanente piedi", 45, 28), s("rimozione", "Mani", "Rimozione", 20, 10),
    ],
    techTypes: ["Forma", "Colore", "Prodotti", "Lunghezza", "Allergie e sensibilità"],
    modules: ["STAFF", "PAYMENTS", "FIDELITY", "STATISTICS", "INVENTORY"], reminderHoursBefore: 24,
    booking: { intro: "Prenota semipermanente, ricostruzione o refill.", chooseService: "Scegli il servizio" }, consentKinds: [],
  },
  LASHES: {
    category: "LASHES", label: "Ciglia e sopracciglia", businessType: "BEAUTY", emoji: "👁️", color: "#6d597a",
    vocabulary: { service: "Trattamento", services: "Trattamenti", staffMember: "Lash artist", staff: "Lash artist" },
    services: [
      s("extension-1-1", "Extension", "Extension one to one", 120, 80), s("volume", "Extension", "Extension volume russo", 150, 100),
      s("refill-ciglia", "Extension", "Refill ciglia", 60, 40), s("laminazione", "Laminazione", "Laminazione ciglia", 60, 45),
      s("brow-lamination", "Sopracciglia", "Laminazione sopracciglia", 45, 40),
    ],
    techTypes: ["Curvatura", "Spessore", "Lunghezza", "Colla", "Allergie e sensibilità"],
    modules: ["STAFF", "PAYMENTS", "FIDELITY", "STATISTICS"], reminderHoursBefore: 24,
    booking: { intro: "Prenota extension, refill o laminazione.", chooseService: "Scegli il trattamento" }, consentKinds: [],
  },
  MASSAGE_SPA: {
    category: "MASSAGE_SPA", label: "Centro massaggi e SPA", businessType: "BEAUTY", emoji: "💆", color: "#2a9d8f",
    vocabulary: { service: "Trattamento", services: "Trattamenti", staffMember: "Massaggiatore", staff: "Operatori" },
    services: [
      s("rilassante", "Massaggi", "Massaggio rilassante 50'", 50, 55), s("decontratturante", "Massaggi", "Massaggio decontratturante 50'", 50, 60),
      s("linfodrenante", "Massaggi", "Linfodrenante", 60, 60), s("pietre", "Massaggi", "Massaggio con pietre calde", 75, 75),
      s("percorso-spa", "SPA", "Percorso SPA 2 ore", 120, 45),
    ],
    techTypes: ["Zone trattate", "Pressione", "Oli e prodotti", "Controindicazioni", "Allergie e sensibilità"],
    modules: ["STAFF", "PAYMENTS", "FIDELITY", "STATISTICS"], reminderHoursBefore: 24,
    booking: { intro: "Prenota il tuo momento di relax.", chooseService: "Scegli il trattamento" }, consentKinds: [],
  },
  TATTOO: {
    category: "TATTOO", label: "Tatuatore e piercing", businessType: "BEAUTY", emoji: "🖋️", color: "#222222",
    vocabulary: { service: "Lavoro", services: "Lavori", staffMember: "Artista", staff: "Artisti", appointment: "Seduta", appointments: "Sedute" },
    services: [
      s("consulenza", "Consulenza", "Consulenza e progetto", 30, 0), s("tatuaggio-piccolo", "Tatuaggi", "Tatuaggio piccolo", 60, 80, true),
      s("tatuaggio-seduta", "Tatuaggi", "Seduta tatuaggio (3 ore)", 180, 250, true), s("ritocco", "Tatuaggi", "Ritocco", 30, 0, true),
      s("piercing-lobo", "Piercing", "Piercing lobo", 20, 30, true), s("piercing-cartilagine", "Piercing", "Piercing cartilagine", 30, 45, true),
    ],
    techTypes: ["Zona", "Dimensione", "Stile", "Inchiostri e lotti", "Sessioni", "Cura e guarigione", "Allergie e sensibilità"],
    modules: ["STAFF", "PAYMENTS", "STATISTICS", "INVENTORY"], reminderHoursBefore: 48,
    booking: { intro: "Prenota una consulenza o la tua seduta.", chooseService: "Scegli il lavoro" }, consentKinds: ["TATTOO", "PIERCING"],
  },
  GROOMING: {
    category: "GROOMING", label: "Toelettatura", businessType: "PET_CARE", emoji: "🐩", color: "#3d7a6b",
    vocabulary: { customer: "Proprietario", customers: "Proprietari", service: "Trattamento", services: "Trattamenti", staffMember: "Toelettatore", staff: "Toelettatori", techCard: "Scheda animale" },
    services: [
      ps("bagno", "Bagno", "Bagno e asciugatura", sz([30, 20], [40, 25], [60, 35], [75, 45], [90, 60]), true),
      ps("tosatura", "Tosatura", "Tosatura completa", sz([45, 30], [60, 40], [75, 50], [90, 65], [120, 80]), true),
      ps("stripping", "Tosatura", "Stripping", sz([60, 40], [75, 50], [90, 60], [120, 75], [150, 95]), true),
      s("unghie", "Cura", "Taglio unghie", 15, 8), s("orecchie", "Cura", "Pulizia orecchie", 15, 8),
      ps("antiparassitario", "Cura", "Bagno antiparassitario", sz([40, 25], [50, 30], [70, 40], [85, 50], [100, 65]), true),
      ps("pacchetto-completo", "Pacchetti", "Pacchetto completo (bagno, tosatura, unghie, orecchie)", sz([75, 45], [90, 55], [105, 70], [135, 90], [165, 110]), true),
    ],
    techTypes: ["Manto / tipo di pelo", "Comportamento", "Allergie e dermatiti", "Prodotti usati", "Note tosatura"],
    modules: ["STAFF", "PAYMENTS", "FIDELITY", "STATISTICS"], reminderHoursBefore: 24,
    booking: { intro: "Prenota la toelettatura del tuo animale.", chooseService: "Scegli il trattamento" }, consentKinds: ["GROOMING"],
    pet: { kind: "GROOMING", recallWeeks: 6 },
    reminderSuggestions: ["Promemoria il giorno prima dell'appuntamento", "Richiamo \"prossima toelettatura consigliata\" ogni 6 settimane (modificabile per animale)"],
  },
  PET_BOARDING: {
    category: "PET_BOARDING", label: "Pensione per animali", businessType: "PET_CARE", emoji: "🏡", color: "#7a5c3d",
    vocabulary: { customer: "Proprietario", customers: "Proprietari", service: "Servizio", services: "Servizi", staffMember: "Operatore", staff: "Operatori", appointment: "Soggiorno", appointments: "Soggiorni", techCard: "Scheda animale" },
    services: [
      s("ingresso", "Pensione", "Accoglienza e visita d'ingresso", 30, 0), s("bagno-uscita", "Extra", "Bagno all'uscita", 60, 30),
      s("passeggiata", "Extra", "Passeggiata individuale", 30, 10), s("somministrazione", "Extra", "Somministrazione farmaci", 15, 5),
    ],
    techTypes: ["Alimentazione", "Comportamento", "Allergie e dermatiti", "Terapie in corso", "Note soggiorno"],
    modules: ["STAFF", "PAYMENTS", "STATISTICS"], reminderHoursBefore: 24,
    booking: { intro: "Richiedi un soggiorno in pensione per il tuo animale.", chooseService: "Scegli il servizio" }, consentKinds: ["GROOMING"],
    pet: { kind: "BOARDING", recallWeeks: null },
    reminderSuggestions: ["Promemoria il giorno prima del check-in", "Verifica vaccinazioni e antiparassitario prima dell'ingresso"],
  },
};

/** True se la categoria lavora con animali (gli appuntamenti richiedono un animale). */
export function isPetCategory(value: unknown) { return Boolean(categoryProfile(value)?.pet); }

export function normalizeCategory(value: unknown): BusinessCategory | null {
  return BUSINESS_CATEGORIES.includes(value as BusinessCategory) ? value as BusinessCategory : null;
}
export function categoryProfile(value: unknown): CategoryProfile | null {
  const category = normalizeCategory(value);
  return category ? CATEGORY_PROFILES[category] : null;
}
