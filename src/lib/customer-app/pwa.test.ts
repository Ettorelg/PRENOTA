import { describe, expect, it } from "vitest";
import { DEFAULT_THEME, embeddableLogo, iconPlan, monogram, salonManifest, themeColorFor } from "./pwa";

describe("icone e manifest PWA per salone", () => {
  it("monogramma dalle iniziali significative", () => {
    expect(monogram("Studio Bella Vita")).toBe("SB");
    expect(monogram("Anna")).toBe("AN");
    expect(monogram("La Bottega del Barbiere")).toBe("BB");
    expect(monogram("Àmbra & Co.")).toBe("AC");
    expect(monogram("!!!")).toBe("AP");
  });

  it("colore del tema dalla categoria, con ripiego sul marchio", () => {
    expect(themeColorFor("NAILS")).toBe("#c9184a");
    expect(themeColorFor(null)).toBe(DEFAULT_THEME);
    expect(themeColorFor("SCONOSCIUTA")).toBe(DEFAULT_THEME);
  });

  it("logo incorporato solo se PNG/JPEG", () => {
    expect(embeddableLogo("image/png")).toBe(true);
    expect(embeddableLogo("image/jpeg")).toBe(true);
    expect(embeddableLogo("image/webp")).toBe(false);
    expect(embeddableLogo(undefined)).toBe(false);
  });

  it("piano icona: logo con margine maskable, altrimenti monogramma colorato", () => {
    const logo = iconPlan({ name: "Nails Lab", category: "NAILS", variant: "maskable", logoDataUrl: "data:image/png;base64,AA" });
    expect(logo).toMatchObject({ size: 512, background: "#ffffff", padding: 102, logo: "data:image/png;base64,AA" });
    const fallback = iconPlan({ name: "Nails Lab", category: "NAILS", variant: "192" });
    expect(fallback).toMatchObject({ size: 192, background: "#c9184a", padding: 0, logo: null, initials: "NL" });
    expect(iconPlan({ name: "X", category: null, variant: "apple" }).size).toBe(180);
  });

  it("manifest separato per salone: id/scope/start_url e icone generate", () => {
    const m = salonManifest({ slug: "nails-lab", name: "Nails Lab Trapani", category: "NAILS", version: "123" });
    expect(m).toMatchObject({ id: "/s/nails-lab", scope: "/s/nails-lab", start_url: "/s/nails-lab?source=app", display: "standalone", theme_color: "#c9184a", short_name: "Nails Lab Tr" });
    expect(m.start_url.startsWith(m.scope)).toBe(true);
    expect(m.icons.map(i => [i.src, i.purpose])).toEqual([["/s/nails-lab/icon/192?v=123", "any"], ["/s/nails-lab/icon/512?v=123", "any"], ["/s/nails-lab/icon/maskable?v=123", "maskable"]]);
    expect(salonManifest({ slug: "a", name: "B", category: null }).id).not.toBe(m.id);
  });
});
