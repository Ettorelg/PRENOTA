import { categoryProfile } from "@/lib/categories/catalogue";

/** Colore del marchio usato quando l'attività non ha una categoria. */
export const DEFAULT_THEME = "#6f5145";
export const ICON_VARIANTS = { "192": { size: 192, maskable: false }, "512": { size: 512, maskable: false }, maskable: { size: 512, maskable: true }, apple: { size: 180, maskable: false } } as const;
export type IconVariant = keyof typeof ICON_VARIANTS;
export const isIconVariant = (value: string): value is IconVariant => Object.hasOwn(ICON_VARIANTS, value);

export function themeColorFor(category: unknown) {
  return categoryProfile(category)?.color ?? DEFAULT_THEME;
}

/** Iniziali per l'icona di riserva: "Studio Bella Vita" → "SB", "Anna" → "AN". */
export function monogram(name: string) {
  const words = name.normalize("NFKD").replace(/\p{M}/gu, "").replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter(Boolean);
  const skip = new Set(["di", "da", "del", "della", "il", "la", "lo", "le", "e", "the", "de"]);
  const meaningful = words.filter(w => !skip.has(w.toLowerCase()));
  const list = meaningful.length ? meaningful : words;
  if (!list.length) return "AP";
  const letters = list.length === 1 ? list[0].slice(0, 2) : list[0][0] + list[1][0];
  return letters.toUpperCase();
}

/** Formati logo che il generatore di icone sa incorporare. */
export function embeddableLogo(contentType: string | null | undefined) {
  return contentType === "image/png" || contentType === "image/jpeg" || contentType === "image/jpg";
}

export type IconPlan = { size: number; background: string; padding: number; logo: string | null; initials: string };

/** Disegno dell'icona: logo (data URL) centrato, con margine di sicurezza per le icone "maskable", oppure monogramma. */
export function iconPlan(input: { name: string; category: unknown; variant: IconVariant; logoDataUrl?: string | null }): IconPlan {
  const { size, maskable } = ICON_VARIANTS[input.variant];
  const logo = input.logoDataUrl ?? null;
  return {
    size,
    background: logo ? "#ffffff" : themeColorFor(input.category),
    padding: Math.round(size * (maskable ? 0.2 : logo ? 0.08 : 0)),
    logo,
    initials: monogram(input.name),
  };
}

/** Manifest PWA del singolo salone: id e scope separati fanno sì che ogni salone sia un'app installata distinta. */
export function salonManifest(input: { slug: string; name: string; category: unknown; version?: string }) {
  const base = `/s/${input.slug}`;
  const v = input.version ? `?v=${encodeURIComponent(input.version)}` : "";
  const theme = themeColorFor(input.category);
  return {
    id: base,
    name: input.name,
    short_name: input.name.length > 12 ? input.name.slice(0, 12).trim() : input.name,
    description: `Prenota online da ${input.name}`,
    start_url: `${base}?source=app`,
    scope: `${base}`,
    display: "standalone",
    orientation: "portrait",
    background_color: "#f5f6f8",
    theme_color: theme,
    lang: "it",
    categories: ["lifestyle", "beauty"],
    icons: [
      { src: `${base}/icon/192${v}`, sizes: "192x192", type: "image/png", purpose: "any" },
      { src: `${base}/icon/512${v}`, sizes: "512x512", type: "image/png", purpose: "any" },
      { src: `${base}/icon/maskable${v}`, sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
