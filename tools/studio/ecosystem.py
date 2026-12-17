# SPDX-License-Identifier: AGPL-3.0-or-later
"""Render the Move core, its four application modules and the lending icon."""

from math import pi
import os
from pathlib import Path
import sys

import bpy

sys.path.insert(0, str(Path(__file__).resolve().parent))
from art import (  # noqa: E402
    Vector, amber, base, block, body, build_vault, cam, copper, ctx, detail,
    disc, edge, fire, hot, ink, mark, mat, plate, pts, ring, s, silver, slab,
)

out = Path(os.environ.get("OUTPUT_DIR", "."))
out.mkdir(exist_ok=True, parents=True)
s.render.resolution_x = int(os.environ.get("SIZE", "1500"))
s.render.resolution_y = round(s.render.resolution_x * 0.81)
cam.location = (8, -9.5, 9.8)
cam.rotation_euler = (Vector((0, 0, .10)) - cam.location).to_track_quat("-Z", "Y").to_euler()
cam.data.ortho_scale = 9.15
orange = mat("Tangerine", (1, .11, .013), .56, .23, ((1, .035, .001), .36))
platinum = mat("Platinum", (.76, .76, .74), .75, .28)


def attach(start, x, y, z, tilt=0, turn=0):
    parent = bpy.data.objects.new("Mount", None)
    ctx.collection.objects.link(parent)
    for obj in set(s.objects) - start - {parent}:
        if obj.parent is None:
            obj.parent = parent
    parent.location = (x, y, z)
    parent.rotation_euler = (tilt, 0, turn)
    return parent


def rectangle(x, y, z, width, height, radius, t, metal, bevel=.025):
    return slab("Key", [(x + a, y + b) for a, b in pts(width, height, radius)], z, t, metal, bevel)


def bank():
    for x in (-.35, 0, .35):
        rectangle(x, -.02, .10, .17, .58, .03, .18, platinum)
        rectangle(x, -.02, .20, .06, .48, .02, .04, mark, .01)
    rectangle(0, -.35, .11, 1.14, .125, .03, .22, orange)
    rectangle(0, -.46, .1, 1.28, .09, .02, .16, silver)
    slab("Pediment", [(-.68, .24), (.68, .24), (.68, .34), (0, .63), (-.68, .34)], .12, .19, mark, .026)
    disc(0, .4, .215, .069, .055, copper)


def swap():
    for sign, metal in [(1, mark), (-1, orange)]:
        arrow = [(-.57, .09), (.13, .09), (.13, -.04), (.62, .22),
                 (.13, .51), (.13, .35), (-.57, .35)]
        slab("Trade", [(x * sign, y * sign) for x, y in arrow], .12, .22, metal, .044)


def wallet():
    rectangle(0, .085, .045, 1.19, .86, .15, .14, copper)
    rectangle(0, .178, .10, 1.07, .60, .12, .12, mark)
    rectangle(0, -.07, .19, 1.24, .72, .128, .22, body, .06)
    rectangle(.38, -.04, .30, .57, .33, .09, .115, orange)
    disc(.24, -.035, .365, .059, .032, mark)


def agent():
    for x in (-.57, .57):
        rectangle(x, 0, .13, .22, .54, .10, .4, orange, .055)
    rectangle(0, .02, .19, 1.13, .94, .24, .44, platinum, .11)
    rectangle(0, .02, .36, .99, .78, .22, .21, ink, .08)
    for x in (-.226, .226):
        rectangle(x, .01, .48, .14, .334, .07, .08, amber)
        rectangle(x, .01, .52, .083, .277, .04, .03, hot, .009)


def module(draw, x, y):
    start = set(s.objects)
    block(1.8, -.47, .24, .28, base, .052)
    block(1.78, -.39, .08, .28, silver, .014)
    block(1.61, -.305, .115, .26, fire, .025)
    block(1.77, -.15, .288, .30, body, .06)
    block(1.73, -.018, .058, .27, edge, .017)
    block(1.65, .018, .052, .235, plate, .018)
    ring(1.5, .217, .012, .046, silver)
    for i in range(12):
        detail(.166 + .042 * i, -.886, -.13, .019, .013, .10, ink if i < 9 else amber)
    icon = set(s.objects)
    draw()
    attach(icon, 0, 0, .033, .08, .24)
    attach(start, x, y, 0)


def wires(axis, sign):
    # Parallel optical links underneath each module.
    for track in range(-3, 4):
        x, y = 2.39 * sign, track * .117
        if axis:
            x, y = y, x
        angle = pi / 2 if axis else 0
        detail(x, y, -.31, 1.7, .063, .045, base, .01, angle)
        detail(x, y, -.28, 1.7, .026, .01, amber if track in (-2, 1) else copper, .003, angle)
        if track in (-2, 1):
            detail(x, y, -.27, .175, .034, .02, hot, .003, angle)


def render(name):
    s.render.filepath = str(out / (name + ".png"))
    bpy.ops.render.render(write_still=True)


if __name__ == "__main__":
    start = set(s.objects)
    bank()
    icon = attach(start, 0, 0, 0, .12, .51)
    cam.data.ortho_scale = 1.64
    s.render.resolution_percentage = 38
    render("lending")
    for part in list(icon.children) + [icon]:
        bpy.data.objects.remove(part, do_unlink=True)

    s.render.resolution_percentage = 100
    cam.data.ortho_scale = 9.15
    build_vault()
    for draw, x, y in [(agent, -3.28, 0), (swap, 0, 3.28), (bank, 3.28, 0), (wallet, 0, -3.28)]:
        module(draw, x, y)
        wires(y != 0, 1 if x + y > 0 else -1)
    render("ecosystem")
