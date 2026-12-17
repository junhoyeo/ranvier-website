# SPDX-License-Identifier: AGPL-3.0-or-later
"""Render the Autopilot agent above the Ranvier vault using the Studio materials."""

from math import pi
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
from ecosystem import (  # noqa: E402
    Vector, amber, attach, base, body, build_vault, cam, copper, detail, disc,
    edge, hot, ink, mat, orange, platinum, rectangle, render, s, silver,
)

cam.location = (6.7, -9.5, 6.6)
cam.rotation_euler = (Vector((0, 0, 1.14)) - cam.location).to_track_quat("-Z", "Y").to_euler()
cam.data.ortho_scale = 6.0
s.render.resolution_y = s.render.resolution_x
ceramic = mat("Ceramic", (.74, .77, .80), .52, .215, grain=(220, .08))
glass = mat("Display", (.008, .009, .014), .54, .156)
pupil = mat("Pupil", (1, .32, .08), .2, .1, ((1, .33, .12), 9))

build_vault()
# The head is an independent assembly. Its front is the local XY plane.
start = set(s.objects)
for side in (-1, 1):
    x = 1.31 * side
    rectangle(x, -.02, 0, .57, 1.04, .245, .72, base, .13)
    rectangle(x + side * .06, -.02, .01, .43, .92, .21, .69, silver, .1)
    rectangle(x + side * .14, -.02, .01, .31, .72, .15, .725, orange, .08)
    for i in (-1, 0, 1):
        detail(x + side * .133, -.02 + i * .108, .377, .15, .043, .027, ink, .009)

# A short antenna keeps the silhouette recognizable at small sizes.
rectangle(.71, 1.03, -.16, .23, .24, .06, .24, edge)
rectangle(.71, 1.24, -.16, .078, .38, .03, .082, silver)
disc(.71, 1.46, -.16, .126, .19, orange, .066)
disc(.71, 1.46, -.062, .055, .024, hot, .01)
rectangle(0, 0, -.31, 2.64, 2.06, .62, .81, body, .225)
rectangle(0, 0, -.148, 2.686, 2.105, .65, .16, copper, .04)
rectangle(0, 0, .139, 2.72, 2.14, .65, .68, ceramic, .21)
rectangle(0, 0, .292, 2.612, 2.036, .622, .49, platinum, .14)
rectangle(0, .005, .406, 2.534, 1.962, .612, .32, edge, .101)
rectangle(0, .005, .505, 2.465, 1.897, .60, .19, ink, .09)
rectangle(0, 0, .569, 2.391, 1.822, .574, .158, glass, .074)
for side in (-1,1):
    x=side*.513
    rectangle(x, .015, .642, .304, .769, .15, .067, copper, .024)
    rectangle(x, .015, .666, .251, .704, .125, .052, amber, .018)
    rectangle(x, .015, .692, .184, .64, .09, .036, pupil, .016)
for i in range(3):
    disc(-.197+i*.092, -.693, .652, .019, .016, hot if i==0 else silver)
pilot = attach(start, -.19, .226, 2.62, pi/2-.2, .40)
pilot.scale = (.84, .84, .84)
render("autopilot")
