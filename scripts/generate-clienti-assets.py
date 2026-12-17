#!/usr/bin/env python3
"""Genera icone, splash e grafiche Play Store dell'app "Alpha Prenota" (clienti).
Uso: python3 scripts/generate-clienti-assets.py   (richiede Pillow)"""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent / "mobile-clienti"
RES = ROOT / "android/app/src/main/res"
BRAND, LIGHT, ACCENT = (111, 81, 69), (245, 246, 248), (233, 196, 106)
BOLD = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
REG = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"


def glyph(size, color=(255, 255, 255)):
    """Calendario con segno di spunta e puntina di posizione: 'prenota nel tuo salone'."""
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    s = size / 100
    d.rounded_rectangle([20 * s, 26 * s, 80 * s, 82 * s], radius=9 * s, outline=color, width=round(6 * s))
    d.rectangle([20 * s, 26 * s, 80 * s, 40 * s], fill=color)
    for x in (34, 66):
        d.rounded_rectangle([(x - 3.5) * s, 16 * s, (x + 3.5) * s, 32 * s], radius=3 * s, fill=color)
    d.line([(36 * s, 61 * s), (46 * s, 71 * s), (65 * s, 50 * s)], fill=ACCENT, width=round(7 * s), joint="curve")
    return img


def icon(size, rounded=True, pad=0.0):
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    if rounded:
        d.rounded_rectangle([0, 0, size - 1, size - 1], radius=size * 0.22, fill=BRAND)
    else:
        d.rectangle([0, 0, size, size], fill=BRAND)
    inner = round(size * (1 - 2 * pad))
    g = glyph(inner)
    img.alpha_composite(g, ((size - inner) // 2, (size - inner) // 2))
    return img


def round_icon(size):
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    mask = Image.new("L", (size, size), 0)
    ImageDraw.Draw(mask).ellipse([0, 0, size - 1, size - 1], fill=255)
    img.paste(icon(size, rounded=False, pad=0.12), (0, 0), mask)
    return img


def main():
    (ROOT / "assets").mkdir(exist_ok=True)
    (ROOT / "store").mkdir(exist_ok=True)
    icon(1024, pad=0.08).save(ROOT / "assets/icon-only.png")
    # Play Store: icona 512x512 a tutto quadro (Google applica la maschera).
    icon(512, rounded=False, pad=0.1).convert("RGB").save(ROOT / "store/icon-512.png")
    # Launcher
    for density, base in {"mdpi": 48, "hdpi": 72, "xhdpi": 96, "xxhdpi": 144, "xxxhdpi": 192}.items():
        folder = RES / f"mipmap-{density}"
        icon(base, pad=0.1).save(folder / "ic_launcher.png")
        round_icon(base).save(folder / "ic_launcher_round.png")
        fg = round(base * 108 / 48)
        canvas = Image.new("RGBA", (fg, fg), (0, 0, 0, 0))
        g = glyph(round(fg * 0.5))
        canvas.alpha_composite(g, ((fg - g.width) // 2, (fg - g.height) // 2))
        canvas.save(folder / "ic_launcher_foreground.png")
    (RES / "values/ic_launcher_background.xml").write_text('<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#6F5145</color>\n</resources>\n')
    # Splash: sfondo chiaro, icona al centro.
    for folder in RES.glob("drawable*"):
        target = folder / "splash.png"
        if not target.exists():
            continue
        w, h = Image.open(target).size
        splash = Image.new("RGB", (w, h), LIGHT)
        mark = icon(round(min(w, h) * 0.32), pad=0.08)
        splash.paste(mark, ((w - mark.width) // 2, (h - mark.height) // 2), mark)
        splash.save(target)
    Image.open(ROOT / "assets/icon-only.png").resize((512, 512)).save(ROOT / "assets/splash.png")
    Image.open(ROOT / "assets/icon-only.png").resize((192, 192)).save(ROOT / "www/logo.png")
    # Feature graphic 1024x500
    fg = Image.new("RGB", (1024, 500), BRAND)
    d = ImageDraw.Draw(fg)
    for i in range(500):
        shade = tuple(round(c * (1 - 0.25 * i / 500)) for c in BRAND)
        d.line([(0, i), (1024, i)], fill=shade)
    mark = icon(260, pad=0.1)
    d.rounded_rectangle([70, 112, 346, 388], radius=60, fill=(255, 255, 255))
    fg.paste(mark, (78, 120), mark)
    d.text((400, 150), "Alpha Prenota", font=ImageFont.truetype(BOLD, 66), fill=(255, 255, 255))
    d.text((402, 240), "I tuoi saloni in un'unica app", font=ImageFont.truetype(REG, 34), fill=(250, 238, 230))
    d.text((402, 296), "Prenota · Promemoria · Punti fedeltà", font=ImageFont.truetype(REG, 28), fill=ACCENT)
    fg.save(ROOT / "store/feature-graphic-1024x500.png")
    print("Asset generati in", ROOT)


if __name__ == "__main__":
    main()
