/** Saloni salvati nell'app clienti (sul dispositivo). */
export const SAVED_SALONS_KEY = "alpha-prenota-saloni";

export function readSavedSalons(storage: Pick<Storage, "getItem"> = localStorage): string[] {
  try {
    const value = JSON.parse(storage.getItem(SAVED_SALONS_KEY) ?? "[]");
    return Array.isArray(value) ? value.filter((s): s is string => typeof s === "string" && /^[a-z0-9-]{1,80}$/.test(s)) : [];
  } catch { return []; }
}

export function addSavedSalon(slug: string, storage: Pick<Storage, "getItem" | "setItem"> = localStorage) {
  if (!/^[a-z0-9-]{1,80}$/.test(slug)) return readSavedSalons(storage);
  const list = [slug, ...readSavedSalons(storage).filter(s => s !== slug)].slice(0, 50);
  storage.setItem(SAVED_SALONS_KEY, JSON.stringify(list));
  return list;
}

export function removeSavedSalon(slug: string, storage: Pick<Storage, "getItem" | "setItem"> = localStorage) {
  const list = readSavedSalons(storage).filter(s => s !== slug);
  storage.setItem(SAVED_SALONS_KEY, JSON.stringify(list));
  return list;
}
