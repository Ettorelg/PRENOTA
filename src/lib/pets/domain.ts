import { PET_SIZES, type PetSize } from "@/lib/categories/catalogue";

/** Logica pura dell'anagrafica animali (nessun accesso al DB). */
export { PET_SIZES, type PetSize };
export const PET_SPECIES = ["DOG", "CAT", "OTHER"] as const;
export type PetSpecies = typeof PET_SPECIES[number];
export const SPECIES_LABELS: Record<PetSpecies, string> = { DOG: "Cane", CAT: "Gatto", OTHER: "Altro" };
export const SPECIES_ICONS: Record<PetSpecies, string> = { DOG: "🐕", CAT: "🐈", OTHER: "🐾" };
export const SIZE_LABELS: Record<PetSize, string> = { TOY: "Toy", SMALL: "Piccola", MEDIUM: "Media", LARGE: "Grande", GIANT: "Gigante" };
export const SIZE_SHORT: Record<PetSize, string> = { TOY: "XS", SMALL: "S", MEDIUM: "M", LARGE: "L", GIANT: "XL" };

/** Razze comuni proposte come suggerimento (testo libero comunque ammesso). */
export const COMMON_BREEDS: Record<PetSpecies, string[]> = {
  DOG: ["Meticcio", "Barboncino", "Bichon frisé", "Bassotto", "Beagle", "Border collie", "Bulldog francese", "Cavalier King Charles", "Chihuahua", "Cocker spaniel", "Golden retriever", "Jack Russell terrier", "Labrador retriever", "Lagotto romagnolo", "Maltese", "Pastore tedesco", "Pinscher nano", "Pomerania", "Schnauzer", "Setter inglese", "Shih Tzu", "Spitz", "Terranova", "Volpino italiano", "West Highland white terrier", "Yorkshire terrier"],
  CAT: ["Europeo", "Persiano", "Maine Coon", "British Shorthair", "Siamese", "Ragdoll", "Sacro di Birmania", "Norvegese delle foreste"],
  OTHER: ["Coniglio", "Furetto", "Cavia"],
};

export const normalizeSize = (value: unknown): PetSize => PET_SIZES.includes(value as PetSize) ? value as PetSize : "MEDIUM";
export const normalizeSpecies = (value: unknown): PetSpecies => PET_SPECIES.includes(value as PetSpecies) ? value as PetSpecies : "DOG";

/** Taglia suggerita dal peso (kg) per i cani: toy <4, piccola <10, media <25, grande <45, gigante oltre. */
export function sizeFromWeight(kg: number | null | undefined): PetSize | null {
  if (kg == null || !Number.isFinite(kg) || kg <= 0) return null;
  return kg < 4 ? "TOY" : kg < 10 ? "SMALL" : kg < 25 ? "MEDIUM" : kg < 45 ? "LARGE" : "GIANT";
}

export type SizePrice = { size: PetSize; durationMinutes: number; price: number };
/**
 * Durata e prezzo per la taglia: la variante esatta se presente, altrimenti quella configurata più vicina
 * (prima verso l'alto), infine il prezzo base del servizio.
 */
export function priceForSize(base: { durationMinutes: number; price: number }, variants: SizePrice[], size: PetSize | null | undefined): { durationMinutes: number; price: number; size: PetSize | null; variant: boolean } {
  if (!size || !variants.length) return { ...base, size: size ?? null, variant: false };
  const index = PET_SIZES.indexOf(size);
  const order = [index, ...PET_SIZES.flatMap((_, d) => d ? [index + d, index - d] : [])].filter(i => i >= 0 && i < PET_SIZES.length);
  for (const i of order) {
    const found = variants.find(v => v.size === PET_SIZES[i]);
    if (found) return { durationMinutes: found.durationMinutes, price: found.price, size, variant: true };
  }
  return { ...base, size, variant: false };
}

/** Aggiunge `weeks` settimane a una data "YYYY-MM-DD" (calendario, senza fuso). */
export function addWeeks(day: string, weeks: number) {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + weeks * 7);
  return d.toISOString().slice(0, 10);
}

/** Data di oggi nel fuso dell'attività ("YYYY-MM-DD"). */
export function localDay(now: Date, timeZone: string) {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export type RecallInput = { lastVisitDay: string | null; recallWeeks: number | null; hasFutureAppointment: boolean };
/** Prossima toelettatura consigliata: ultima visita completata + intervallo. Null senza visite o intervallo. */
export function nextRecallDay(input: RecallInput) {
  if (!input.lastVisitDay || !input.recallWeeks) return null;
  return addWeeks(input.lastVisitDay, input.recallWeeks);
}
/** Il richiamo va inviato dal giorno della scadenza (nel fuso dell'attività), al massimo 14 giorni dopo, se non c'è già un appuntamento futuro. */
export function recallDue(input: RecallInput, now: Date, timeZone: string) {
  const due = nextRecallDay(input);
  if (!due || input.hasFutureAppointment) return null;
  const today = localDay(now, timeZone);
  return today >= due && today <= addWeeks(due, 2) ? due : null;
}

/** Notti di soggiorno tra check-in e check-out ("YYYY-MM-DD"). */
export function nights(checkIn: string, checkOut: string) {
  return Math.round((Date.parse(`${checkOut}T12:00:00Z`) - Date.parse(`${checkIn}T12:00:00Z`)) / 86_400_000);
}

export type StayRange = { checkIn: string; checkOut: string };
/** Occupazione per notte: la notte "d" è occupata se checkIn <= d < checkOut (il giorno di uscita libera il posto). */
export function occupancyByNight(stays: StayRange[], from: string, to: string) {
  const out: Record<string, number> = {};
  for (let d = from; d < to; d = addDays(d, 1)) out[d] = stays.filter(s => s.checkIn <= d && d < s.checkOut).length;
  return out;
}
export function addDays(day: string, days: number) {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
/** True se un nuovo soggiorno entra nei posti disponibili per ogni notte. */
export function fitsCapacity(stays: StayRange[], candidate: StayRange, places: number) {
  if (nights(candidate.checkIn, candidate.checkOut) < 1) return false;
  const occ = occupancyByNight(stays, candidate.checkIn, candidate.checkOut);
  return Object.values(occ).every(n => n < places);
}
