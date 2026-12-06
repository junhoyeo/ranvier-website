#!/usr/bin/env python3
# SPDX-License-Identifier: AGPL-3.0-or-later
"""Build the web fonts and logo tiles the landing page serves.

Usage:
    python3 tools/make_web_assets.py <GoogleSans[GRAD,opsz,wght].ttf> \
        <GoogleSansCode[wght].ttf> <GoogleSansCode-Italic[wght].ttf> <site-dir>

The fonts are the variable fonts from https://github.com/google/fonts (ofl/googlesans and
ofl/googlesanscode, SIL Open Font License 1.1). Each output is one static instance, cut to
the same character ranges as the deck fonts (see make_fonts.py) and saved as WOFF2.

The logo tiles are the deck logos in assets/logos, flattened onto white, converted to
grayscale, dimmed to 90% so the tiles do not glare on the dark page, and saved as 96-pixel
WebP files.

The staircase behind the hero is an ordered (8 by 8 Bayer) dither with one image pixel per
CSS pixel; the page shows it unscaled with pixelated rendering. It is decorative and encodes
no data. Requires fontTools with Brotli, and Pillow.
"""
import shutil
import sys
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
from make_fonts import unicodes  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
LOGOS = ["aave.png", "aptos.png", "bittensor.png", "ethereum.png", "flowx.jpg", "move.jpg", "sqlite.jpg", "succinct.png"]
TILE = 96


def font(source, limits, target):
    static = instancer.instantiateVariableFont(TTFont(source), limits, updateFontNames=True)
    options = subset.Options()
    options.layout_features = ["*"]
    options.name_IDs = ["*"]
    options.name_languages = ["*"]
    options.notdef_outline = True
    options.glyph_names = False
    options.hinting = False
    options.legacy_kern = False
    options.flavor = "woff2"
    subsetter = subset.Subsetter(options=options)
    subsetter.populate(unicodes=unicodes())
    subsetter.subset(static)
    static.flavor = "woff2"
    static.save(target)
    print(f"{target.name}: {target.stat().st_size} bytes")


def wordmark(source, target):
    """Google Sans Bold cut to the seven letters of the wordmark, as in the deck."""
    static = instancer.instantiateVariableFont(TTFont(source), {"wght": 700, "opsz": 18, "GRAD": 0}, updateFontNames=True)
    options = subset.Options()
    options.layout_features = ["kern"]
    options.notdef_outline = True
    options.hinting = False
    options.flavor = "woff2"
    subsetter = subset.Subsetter(options=options)
    subsetter.populate(text="Ranvier")
    subsetter.subset(static)
    static.flavor = "woff2"
    static.save(target)
    print(f"{target.name}: {target.stat().st_size} bytes")


def logo(source, target):
    image = Image.open(source).convert("RGBA")
    tile = Image.new("RGBA", image.size, (255, 255, 255, 255))
    tile.alpha_composite(image)
    gray = tile.convert("L").point(lambda v: round(v * 0.9))
    gray.resize((TILE, TILE), Image.LANCZOS).save(target, "WEBP", quality=92, method=6)
    print(f"{target.name}: {target.stat().st_size} bytes")


def bayer(size):
    if size == 1:
        return [[0]]
    half = size // 2
    smaller = bayer(half)
    matrix = [[0] * size for _ in range(size)]
    for y in range(half):
        for x in range(half):
            value = 4 * smaller[y][x]
            matrix[y][x] = value
            matrix[y][x + half] = value + 2
            matrix[y + half][x] = value + 3
            matrix[y + half][x + half] = value + 1
    return matrix


def staircase(target, width=1040, height=400, steps=7, gray=54):
    matrix = bayer(8)
    image = Image.new("LA", (width, height), (0, 0))
    pixels = image.load()
    for x in range(width):
        step = min(steps - 1, x * steps // width)
        top = round(height * (1 - (step + 1) / steps))
        for y in range(top, height):
            depth = (y - top) / max(1, height - top)
            level = 0.62 * (1 - depth) ** 1.4 + 0.05
            if level > (matrix[y % 8][x % 8] + 0.5) / 64:
                pixels[x, y] = (gray, 255)
    image.save(target, optimize=True)
    print(f"{target.name}: {target.stat().st_size} bytes")


def main():
    if len(sys.argv) != 5:
        sys.exit(__doc__)
    sans, code, italic, site = (Path(arg) for arg in sys.argv[1:])
    fonts = site / "assets" / "fonts"
    logos = site / "assets" / "logos"
    fonts.mkdir(parents=True, exist_ok=True)
    logos.mkdir(parents=True, exist_ok=True)
    font(sans, {"wght": 400, "opsz": 18, "GRAD": 0}, fonts / "GoogleSans-Regular.woff2")
    font(sans, {"wght": 500, "opsz": 18, "GRAD": 0}, fonts / "GoogleSans-Medium.woff2")
    font(code, {"wght": 400}, fonts / "GoogleSansCode-Regular.woff2")
    font(italic, {"wght": 400}, fonts / "GoogleSansCode-Italic.woff2")
    wordmark(sans, fonts / "GoogleSans-Bold-Wordmark.woff2")
    for name in ("OFL-GoogleSans.txt", "OFL-GoogleSansCode.txt"):
        shutil.copyfile(ROOT / "assets" / "fonts" / name, fonts / name)
    for name in LOGOS:
        logo(ROOT / "assets" / "logos" / name, logos / (Path(name).stem + ".webp"))
    staircase(site / "assets" / "staircase.png")


if __name__ == "__main__":
    main()
