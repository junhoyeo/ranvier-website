# SPDX-License-Identifier: AGPL-3.0-or-later
"""Build the DeFi landing preview from the local fonts and cropped Studio render."""

from io import BytesIO
from pathlib import Path

from fontTools.ttLib import TTFont
from PIL import Image, ImageDraw, ImageFont


assets = Path(__file__).resolve().parents[2] / "site/assets"
art = assets / "3d"


def face(name, size, weight=None):
    font = TTFont(assets / "fonts" / (name + ".woff2"))
    font.flavor = None
    raw = BytesIO()
    font.save(raw)
    raw.seek(0)
    result = ImageFont.truetype(raw, size)
    if weight:
        result.set_variation_by_axes([weight])
    return result


with Image.open(assets / "hero-pleated-sheet.png") as folds:
    folds.save(art / "folds.webp", quality=82, method=6)

ivory, orange = "#faf9f6", "#ff7037"
canvas = Image.new("RGB", (1200, 630), "#0b0b0c")
halo = Image.radial_gradient("L").resize((1060, 862))
canvas.paste("#532513", (357, -105, 1417, 757), halo.point(lambda p: max(0, 200 - 1.2 * p)))
draw = ImageDraw.Draw(canvas)
# Use the actual Ranvier mark's three paths.
for points, color in [
    ([(22, 0), (93, 0), (80, 22), (9, 22)], ivory),
    ([(5, 30), (76, 30), (62, 52), (37, 52), (21, 78), (-24, 78)], ivory),
    ([(44, 58), (72, 58), (84, 78), (56, 78)], orange),
]:
    draw.polygon([(81 + x * .48, 70 + y * .48) for x, y in points], color)
draw.text((139, 65), "Ranvier", font=face("Geist", 41, 640), fill=ivory, anchor="lt")
title = face("Geist", 65, 565)
draw.text((65, 227), "Your agent trades.", font=title, fill=ivory, anchor="lt")
draw.text((65, 311), "You set the rules.", font=title, fill=orange, anchor="lt")
draw.text((69, 535), "RANVIER AUTOPILOT", font=face("GoogleSansCode-Regular", 21), fill="#cfb7aa", anchor="lt")
with Image.open(art / "autopilot.webp") as machine:
    machine.thumbnail((480, 506), Image.Resampling.LANCZOS)
    canvas.paste(machine, (906 - machine.width // 2, (630 - machine.height) // 2), machine)
canvas.save(art / "autopilot-share.png", optimize=True)
