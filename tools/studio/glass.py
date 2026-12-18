# SPDX-License-Identifier: AGPL-3.0-or-later
"""Iridescent glass art for the /network page.

Renders on a transparent background so the page supplies its own navy field.
`SCENE=rings` draws three interlocked glass rings with a signal-orange core, the
hero object; `SCENE=mark` draws the Ranvier mark as a thick glass solid.

    env SCENE=rings SAMPLES=96 SIZE=1400 OUTPUT_DIR=/tmp/ranvier-studio \
      blender --background --factory-startup --python-exit-code 1 --python tools/studio/glass.py
"""

from math import cos, radians, sin
import os
from pathlib import Path
import sys

import bpy
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
from glass_look import backdrop as glow_card, configure, emissive, glass, lights, studio  # noqa: E402

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
configure(scene, int(os.getenv("SAMPLES", "96")))
size = int(os.getenv("SIZE", "1400"))
scene.render.resolution_x = size
scene.render.resolution_y = size
studio(scene)
lights()


def smooth(obj, levels=2):
    for polygon in obj.data.polygons:
        polygon.use_smooth = True
    modifier = obj.modifiers.new("Subdivide", "SUBSURF")
    modifier.levels = levels
    modifier.render_levels = levels
    return obj


def ring(name, major, minor, normal, material):
    """A torus whose axis points along `normal`."""
    bpy.ops.mesh.primitive_torus_add(
        major_radius=major,
        minor_radius=minor,
        major_segments=180,
        minor_segments=56,
    )
    obj = bpy.context.active_object
    obj.name = name
    obj.rotation_euler = Vector(normal).to_track_quat("Z", "Y").to_euler()
    obj.data.materials.append(material)
    return smooth(obj, 1)


camera = bpy.data.objects.new("Camera", bpy.data.cameras.new("Camera"))
bpy.context.collection.objects.link(camera)
scene.camera = camera
camera.data.lens = 85


def aim(location, target=(0, 0, 0)):
    camera.location = location
    camera.rotation_euler = (Vector(target) - camera.location).to_track_quat("-Z", "Y").to_euler()
    view = (Vector(target) - camera.location).normalized()
    right = view.cross(Vector((0, 0, 1))).normalized()
    return view, right, right.cross(view).normalized()


def backdrop(basis):
    return glow_card(camera, basis)


def tilted(basis, tilt, turn):
    """A ring normal `tilt` degrees off the view axis, turned `turn` degrees around it."""
    view, right, up = basis
    t, p = radians(tilt), radians(turn)
    return view * cos(t) + (right * cos(p) + up * sin(p)) * sin(t)


kind = os.getenv("SCENE", "rings")
if kind == "rings":
    basis = aim((0.6, -12.5, 2.6))
    backdrop(basis)
    # Three limits around one agent: each ring is a different glass, tilt and turn.
    ring("Orbit A", 2.0, 0.24, tilted(basis, 74, 18), glass("Clear glass", swirl=1.3))
    ring("Orbit B", 2.0, 0.24, tilted(basis, 68, 128), glass("Blue glass", tint=(0.66, 0.76, 1), swirl=1.9))
    ring("Orbit C", 2.0, 0.24, tilted(basis, 79, 246), glass("Violet glass", tint=(0.82, 0.74, 1), swirl=2.4))
    bpy.ops.mesh.primitive_uv_sphere_add(radius=0.2, segments=64, ring_count=32)
    core = bpy.context.active_object
    core.data.materials.append(emissive("Signal core", (1, 0.12, 0.008), 2.2))
    smooth(core, 1)
    output = "glass-rings.png"
elif kind == "mark":
    # The Ranvier mark: a folded R in three planes. Coordinates match ranvier.svg.
    shapes = (
        ([(22, 0), (93, 0), (80, 22), (9, 22)], glass("Mark glass", swirl=1.4)),
        ([(5, 30), (76, 30), (62, 52), (37, 52), (21, 78), (-24, 78)], glass("Mark glass 2", tint=(0.7, 0.78, 1), swirl=2.0)),
        ([(44, 58), (72, 58), (84, 78), (56, 78)], glass("Mark signal", tint=(1, 0.2, 0.03), swirl=1.1, glow=0.35)),
    )
    for points, material in shapes:
        outline = [((x - 34.5) * 0.03, (39 - y) * 0.03) for x, y in points]
        depth = 0.5
        n = len(outline)
        full = [(x, -depth / 2, z) for x, z in outline] + [(x, depth / 2, z) for x, z in outline]
        faces = [list(range(n)), list(reversed(range(n, 2 * n)))]
        faces += [[k, (k + 1) % n, (k + 1) % n + n, k + n] for k in range(n)]
        mesh = bpy.data.meshes.new("Mark")
        mesh.from_pydata(full, [], faces)
        mesh.update()
        obj = bpy.data.objects.new("Mark", mesh)
        bpy.context.collection.objects.link(obj)
        obj.data.materials.append(material)
        bevel = obj.modifiers.new("Bevel", "BEVEL")
        bevel.width = 0.07
        bevel.segments = 8
        for polygon in obj.data.polygons:
            polygon.use_smooth = True
        obj.rotation_euler = (radians(10), radians(-22), radians(-24))
    backdrop(aim((0, -13, 0.8)))
    output = "glass-mark.png"
else:
    raise SystemExit(f"Unknown SCENE {kind!r}; use rings or mark")

target = Path(os.getenv("OUTPUT_DIR", ".")) / output
target.parent.mkdir(parents=True, exist_ok=True)
scene.render.filepath = str(target)
bpy.ops.render.render(write_still=True)
print("wrote", target)
