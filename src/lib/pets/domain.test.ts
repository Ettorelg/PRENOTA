import { describe, expect, it } from "vitest";
import { addWeeks, fitsCapacity, localDay, nextRecallDay, nights, occupancyByNight, priceForSize, recallDue, sizeFromWeight } from "./domain";
import { CATEGORY_PROFILES } from "@/lib/categories/catalogue";

const base = { durationMinutes: 60, price: 40 };
const matrix = [
  { size: "TOY" as const, durationMinutes: 45, price: 30 },
  { size: "MEDIUM" as const, durationMinutes: 75, price: 50 },
  { size: "GIANT" as const, durationMinutes: 120, price: 80 },
];

describe("prezzo e durata per taglia", () => {
  it("usa la variante esatta", () => {
    expect(priceForSize(base, matrix, "TOY")).toMatchObject({ durationMinutes: 45, price: 30, variant: true });
    expect(priceForSize(base, matrix, "GIANT")).toMatchObject({ durationMinutes: 120, price: 80, variant: true });
  });
  it("senza variante per la taglia prende la più vicina, prima verso l'alto", () => {
    expect(priceForSize(base, matrix, "SMALL")).toMatchObject({ durationMinutes: 75, price: 50 });
    expect(priceForSize(base, matrix, "LARGE")).toMatchObject({ durationMinutes: 120, price: 80 });
  });
  it("senza matrice o taglia usa il prezzo base", () => {
    expect(priceForSize(base, [], "GIANT")).toMatchObject({ ...base, variant: false });
    expect(priceForSize(base, matrix, null)).toMatchObject({ ...base, variant: false });
  });
  it("taglia suggerita dal peso", () => {
    expect([2, 8, 20, 30, 60].map(sizeFromWeight)).toEqual(["TOY", "SMALL", "MEDIUM", "LARGE", "GIANT"]);
    expect(sizeFromWeight(null)).toBeNull();
  });
  it("il profilo toelettatura propone la matrice toy 45' 30€ … gigante 120' 80€ per la tosatura", () => {
    const tosatura = CATEGORY_PROFILES.GROOMING.services.find(s => s.key === "tosatura")!;
    expect(tosatura.sizes?.TOY).toEqual({ durationMinutes: 45, price: 30 });
    expect(tosatura.sizes?.GIANT).toEqual({ durationMinutes: 120, price: 80 });
    expect(CATEGORY_PROFILES.GROOMING.vocabulary.customer).toBe("Proprietario");
    expect(CATEGORY_PROFILES.GROOMING.consentKinds).toContain("GROOMING");
  });
});

describe("richiami toelettatura", () => {
  it("prossima toelettatura = ultima visita + intervallo", () => {
    expect(addWeeks("2026-01-01", 6)).toBe("2026-02-12");
    expect(nextRecallDay({ lastVisitDay: "2026-03-20", recallWeeks: 6, hasFutureAppointment: false })).toBe("2026-05-01");
    expect(nextRecallDay({ lastVisitDay: null, recallWeeks: 6, hasFutureAppointment: false })).toBeNull();
  });
  it("scade dal giorno di calendario nel fuso dell'attività, non in UTC", () => {
    const input = { lastVisitDay: "2026-01-01", recallWeeks: 6, hasFutureAppointment: false }; // scadenza 12/02
    // 11/02 23:30 UTC = 12/02 00:30 a Roma: già dovuto a Roma, non a New York (11/02 18:30).
    const now = new Date("2026-02-11T23:30:00Z");
    expect(localDay(now, "Europe/Rome")).toBe("2026-02-12");
    expect(recallDue(input, now, "Europe/Rome")).toBe("2026-02-12");
    expect(recallDue(input, now, "America/New_York")).toBeNull();
    expect(recallDue(input, new Date("2026-02-11T12:00:00Z"), "Europe/Rome")).toBeNull();
  });
  it("non richiama con un appuntamento futuro o oltre 14 giorni dalla scadenza", () => {
    const input = { lastVisitDay: "2026-01-01", recallWeeks: 6, hasFutureAppointment: false };
    expect(recallDue({ ...input, hasFutureAppointment: true }, new Date("2026-02-13T10:00:00Z"), "Europe/Rome")).toBeNull();
    expect(recallDue(input, new Date("2026-02-26T10:00:00Z"), "Europe/Rome")).toBe("2026-02-12");
    expect(recallDue(input, new Date("2026-02-27T10:00:00Z"), "Europe/Rome")).toBeNull();
  });
  it("attraversa il cambio dell'ora legale senza perdere giorni", () => {
    expect(addWeeks("2026-03-20", 1)).toBe("2026-03-27");
    expect(addWeeks("2026-10-20", 1)).toBe("2026-10-27");
  });
});

describe("capienza pensione", () => {
  const stays = [{ checkIn: "2026-07-01", checkOut: "2026-07-05" }, { checkIn: "2026-07-03", checkOut: "2026-07-06" }];
  it("conta le notti: il giorno di uscita libera il posto", () => {
    expect(nights("2026-07-01", "2026-07-05")).toBe(4);
    expect(occupancyByNight(stays, "2026-07-01", "2026-07-07")).toEqual({ "2026-07-01": 1, "2026-07-02": 1, "2026-07-03": 2, "2026-07-04": 2, "2026-07-05": 1, "2026-07-06": 0 });
  });
  it("rifiuta un soggiorno che supera i posti in una qualsiasi notte", () => {
    expect(fitsCapacity(stays, { checkIn: "2026-07-04", checkOut: "2026-07-05" }, 2)).toBe(false);
    expect(fitsCapacity(stays, { checkIn: "2026-07-05", checkOut: "2026-07-08" }, 2)).toBe(true);
    expect(fitsCapacity(stays, { checkIn: "2026-07-06", checkOut: "2026-07-06" }, 5)).toBe(false);
    expect(fitsCapacity(stays, { checkIn: "2026-06-28", checkOut: "2026-07-02" }, 1)).toBe(false);
    expect(fitsCapacity([], { checkIn: "2026-06-28", checkOut: "2026-07-02" }, 0)).toBe(false);
  });
});
