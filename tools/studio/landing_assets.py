# SPDX-License-Identifier: AGPL-3.0-or-later
"""Build the DeFi landing preview from the local fonts and Studio dial."""

from io import BytesIO
from math import cos, radians, sin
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

paper, charcoal, orange = "#f4f3ef", "#1c1c1b", "#f45a1b"
canvas = Image.new("RGB", (1200, 630), paper)
draw = ImageDraw.Draw(canvas)
# Use the actual Ranvier mark's three paths.
for points, color in [
    ([(22, 0), (93, 0), (80, 22), (9, 22)], charcoal),
    ([(5, 30), (76, 30), (62, 52), (37, 52), (21, 78), (-24, 78)], charcoal),
    ([(44, 58), (72, 58), (84, 78), (56, 78)], orange),
]:
    draw.polygon([(81 + x * 0.48, 70 + y * 0.48) for x, y in points], color)
draw.text((139, 65), "Ranvier", font=face("Geist", 41, 640), fill=charcoal, anchor="lt")
draw.text((60, 221), "Autopilot", font=face("Geist", 128, 520), fill=charcoal, anchor="lt")
draw.text(
    (69, 388),
    "Recurring buys with a limit you control.",
    font=face("Geist", 26, 440),
    fill="#494946",
    anchor="lt",
)

with Image.open(art / "dial.webp") as dial:
    dial = dial.resize((540, 540), Image.Resampling.LANCZOS)
    canvas.paste(dial, (620, 45), dial)

cx, cy = 890, 300
for i in range(-60, 61):
    phi = radians(i * 2.625)
    radius = 170 if i % 10 == 0 else 182
    draw.line(
        [(cx + r * sin(phi), cy - r * 0.963 * cos(phi)) for r in (194, radius)],
        fill="#c6c6c3",
        width=2 if i % 5 == 0 else 1,
    )
draw.polygon([(886, 112), (894, 112), (893, 150), (890, 155), (887, 150)], fill=orange)
draw.text((cx, cy - 68), "TRADE LIMIT", font=face("GoogleSansCode-Regular", 16), fill=paper, anchor="mm")
draw.text((cx, cy), "100", font=face("Geist", 99, 460), fill=paper, anchor="mm")
draw.text((cx, cy + 79), "tUSDC", font=face("GoogleSansCode-Regular", 19), fill=paper, anchor="mm")
canvas.save(art / "limit-share.png", optimize=True)
