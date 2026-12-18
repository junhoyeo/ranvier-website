#!/usr/bin/env python3
# SPDX-License-Identifier: AGPL-3.0-or-later
"""Export the responsive /network/ hero and Open Graph image from the Vector render."""

from io import BytesIO
from pathlib import Path
import sys

from fontTools.ttLib import TTFont
from PIL import Image, ImageDraw, ImageFilter, ImageFont


ROOT = Path(__file__).resolve().parents[2]
OUTPUT = ROOT / "site/assets/3d"
FONTS = ROOT / "site" / "assets" / "fonts"
SIZE = (1200, 630)


def font(name, size, weight=None):
    source = TTFont(FONTS / f"{name}.woff2")
    source.flavor = None
    raw = BytesIO()
    source.save(raw)
    raw.seek(0)
    result = ImageFont.truetype(raw, size)
    if weight:
        result.set_variation_by_axes([weight])
    return result


if len(sys.argv) != 2:
    raise SystemExit("Usage: python3 tools/studio/network_assets.py /path/to/vector.png")
with Image.open(sys.argv[1]) as render:
    if render.size != (2560, 1280) or render.mode != "RGBA":
        raise SystemExit("Expected the full 2560 x 1280 transparent Vector render")
    for width in (1024, 1600, 2560):
        hero = render.resize((width, width // 2), Image.Resampling.LANCZOS)
        hero.save(OUTPUT / f"glass-vector-{width}.webp", quality=90, method=6)
    artwork = render.resize((900, 450), Image.Resampling.LANCZOS)


canvas = Image.new("RGB", SIZE, "#030520")
pixels = canvas.load()
for y in range(SIZE[1]):
    for x in range(SIZE[0]):
        dx = (x - SIZE[0] * 0.5) / (SIZE[0] * 0.64)
        dy = (y - SIZE[1] * 0.73) / (SIZE[1] * 0.53)
        glow = max(0, 1 - (dx * dx + dy * dy) ** 0.5)
        pixels[x, y] = (
            round(3 + 12 * glow),
            round(5 + 24 * glow),
            round(32 + 102 * glow),
        )

grid = Image.new("RGBA", SIZE, (0, 0, 0, 0))
grid_draw = ImageDraw.Draw(grid)
for x in range(0, SIZE[0], 48):
    grid_draw.line((x, 0, x, SIZE[1]), fill=(185, 200, 255, 17))
for y in range(0, SIZE[1], 48):
    grid_draw.line((0, y, SIZE[0], y), fill=(185, 200, 255, 17))
mask = Image.new("L", SIZE, 0)
mask_draw = ImageDraw.Draw(mask)
mask_draw.ellipse((100, 100, 1100, 740), fill=255)
mask = mask.filter(ImageFilter.GaussianBlur(105))
grid.putalpha(Image.composite(grid.getchannel("A"), Image.new("L", SIZE), mask))
canvas = Image.alpha_composite(canvas.convert("RGBA"), grid)

draw = ImageDraw.Draw(canvas)
eyebrow = font("GoogleSansCode-Regular", 17)
headline = font("Geist", 52, 380)
orange, glass, white = "#f45a1b", "#b9c8ff", "#ffffff"
label = "{RANVIER NETWORK}"
label_width = draw.textbbox((0, 0), label, font=eyebrow)[2]
label_x = (SIZE[0] - label_width) / 2
draw.text((label_x, 29), label, font=eyebrow, fill=glass)
draw.text((label_x, 29), "{", font=eyebrow, fill=orange)
draw.text((label_x + label_width - draw.textbbox((0, 0), "}", font=eyebrow)[2], 29), "}", font=eyebrow, fill=orange)
draw.text((600, 64), "Move execution for", font=headline, fill=white, anchor="ma")
draw.text((600, 121), "agents that move money", font=headline, fill=white, anchor="ma")
canvas.alpha_composite(artwork, ((SIZE[0] - artwork.width) // 2, 182))
canvas.convert("RGB").save(OUTPUT / "network-vector-share.png", optimize=True)
