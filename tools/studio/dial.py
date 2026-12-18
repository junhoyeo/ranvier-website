# SPDX-License-Identifier: AGPL-3.0-or-later
"""Physical dial for Autopilot. The website adds the accessible scale and readout."""

from math import cos, pi, sin
import os
from pathlib import Path
import sys

import bpy

sys.path.insert(0, str(Path(__file__).resolve().parent))
from art import Vector, cam, light, mat, obj, polish, s, slab  # noqa: E402

for lamp in list(s.objects):
    if lamp.type == "LIGHT":
        bpy.data.objects.remove(lamp, do_unlink=True)
s.render.resolution_y = s.render.resolution_x
cam.location = (0, -3.58, 13)
cam.rotation_euler = (Vector((0, 0, 0.35)) - cam.location).to_track_quat("-Z", "Y").to_euler()
cam.data.ortho_scale = 5.45
s.world.node_tree.nodes["Background"].inputs[0].default_value = (0.30, 0.31, 0.33, 1)
light((-4, 2.3, 6.7), 710, 4.4, 6.5, (1, 0.98, 0.94))
light((4, 2, 3.4), 410, 1.8, 4.5, (0.9, 0.95, 1))
light((0.35, -5, 2), 90, 2.7, 3)
light((-4, -4, 0.3), 180, 2.1, 4.1)
light((4, -3, -0.2), 140, 1.35, 6.0)

steel = mat("Nickel", (0.54, 0.55, 0.56), 0.94, 0.29, grain=(245, 0.095))
polished = mat("Rim", (0.72, 0.72, 0.70), 0.96, 0.185)
black = mat("Black gasket", (0.016, 0.016, 0.017), 0.45, 0.35)
top = mat("Enamel", (0.032, 0.034, 0.035), 0.66, 0.46, grain=(270, 0.17))
edge = mat("Anodized", (0.14, 0.14, 0.145), 0.93, 0.26)


def turn(radius, bottom, height, material, bevel=0.012):
    return slab(
        "Turned disc",
        [(radius * cos(i * pi / 180), radius * sin(i * pi / 180)) for i in range(360)],
        bottom + height / 2,
        height,
        material,
        bevel,
    )


turn(2.33, -0.14, 0.21, black, 0.083)
turn(2.37, 0.049, 0.19, edge, 0.052)
turn(2.375, 0.132, 0.045, polished, 0.013)
turn(2.315, 0.19, 0.108, black, 0.035)
turn(2.21, 0.28, 0.16, steel, 0.045)

# Cut a fine knurl into the outer aluminum grip.
verts, faces = [], []
teeth = 144
for z, r in ((0.37, 2.255), (0.409, 2.312), (0.735, 2.312), (0.794, 2.255)):
    for i in range(teeth * 4):
        angle = i * pi / (teeth * 2)
        radius = r - (0.047 if i % 4 in (1, 2) else 0)
        verts.append((radius * cos(angle), radius * sin(angle), z))
n = teeth * 4
for row in range(3):
    for i in range(n):
        a, b = row * n + i, row * n + (i + 1) % n
        faces.append([a, b, b + n, a + n])
polish(obj("Milled aluminum", verts, faces, steel), 0.008, 2)
turn(2.263, 0.718, 0.124, polished, 0.035)
turn(2.225, 0.786, 0.082, steel, 0.026)
turn(2.092, 0.844, 0.036, black, 0.009)
turn(2.04, 0.871, 0.027, edge, 0.009)
turn(2.023, 0.889, 0.045, top, 0.016)
target = Path(os.environ.get("OUTPUT_DIR", ".")) / "dial.png"
target.parent.mkdir(exist_ok=True, parents=True)
s.render.filepath = str(target)
bpy.ops.render.render(write_still=True)
