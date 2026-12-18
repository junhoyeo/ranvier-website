# SPDX-License-Identifier: AGPL-3.0-or-later
"""Wide Ranvier atoms with three floating limit instruments. Blender 5 / Cycles.

env DIAL=orbital SIZE=2400 SAMPLES=128 OUTPUT_DIR=qa/dial-concepts \
    blender -b -t 6 --factory-startup --python-exit-code 1 -P tools/studio/glass_dials.py
"""

from math import cos, radians, sin, tau
import os
from pathlib import Path
import sys

import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
from glass_look import backdrop, basis, chrome, configure, emissive, glass, lacquer, lights, studio  # noqa: E402

variant = os.getenv("DIAL", "orbital")
if variant not in ("orbital", "halo", "vector"):
    raise ValueError("DIAL must be orbital, halo or vector")
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
configure(scene, int(os.getenv("SAMPLES", "96")))
scene.render.resolution_x = int(os.getenv("SIZE", "2400"))
scene.render.resolution_y = scene.render.resolution_x // 2
studio(scene)
lights()
camera = bpy.data.objects.new("Camera", bpy.data.cameras.new("Camera"))
bpy.context.collection.objects.link(camera)
scene.camera = camera
camera.location = (0.6, -12.5, 2.6)
camera.rotation_euler = (-camera.location).to_track_quat("-Z", "Y").to_euler()
frame_width = 7.2
camera.data.lens = camera.data.sensor_width * camera.location.length / frame_width
axes = basis(camera)
backdrop(camera, axes)
view, right, up = axes


def group(name, parent=None):
    obj = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(obj)
    obj.parent = parent
    return obj


# Build in the camera's frame. Positive Z is toward the viewer.
stage = group("Atom")
stage.matrix_world = Matrix((right, up, -view)).transposed().to_4x4()
dial = group("Limit", stage)


def finish(obj, parent, material, bevel=0):
    obj.parent = parent
    obj.data.materials.append(material)
    for polygon in obj.data.polygons:
        polygon.use_smooth = True
    if bevel:
        mod = obj.modifiers.new("Edge polish", "BEVEL")
        mod.width = bevel
        mod.segments = 5
        mod.harden_normals = True
        obj.modifiers.new("Plane normals", "WEIGHTED_NORMAL").keep_sharp = True
    return obj


def mesh(name, points, faces, material, bevel=0, parent=dial):
    data = bpy.data.meshes.new(name)
    data.from_pydata(points, [], faces)
    data.update()
    obj = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(obj)
    return finish(obj, parent, material, bevel)


def orb(name, parent, location, radius, material):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=64, ring_count=32, radius=radius, location=location)
    obj = bpy.context.object
    obj.name = name
    return finish(obj, parent, material)


def polar(r, deg, z=0):
    a = radians(deg)
    return (r * cos(a), r * sin(a), z)


def torus(name, r, section, z, material):
    bpy.ops.mesh.primitive_torus_add(
        major_radius=r, minor_radius=section, major_segments=240, minor_segments=40, location=(0, 0, z)
    )
    obj = bpy.context.object
    obj.name = name
    return finish(obj, dial, material)


def solid(name, outline, z0, z1, material, bevel=0):
    n = len(outline)
    points = [(x, y, z) for z in (z0, z1) for x, y in outline]
    faces = [list(reversed(range(n))), list(range(n, n * 2))]
    faces.extend((i, (i + 1) % n, (i + 1) % n + n, i + n) for i in range(n))
    return mesh(name, points, faces, material, bevel)


def disc(name, radius, z0, z1, material, bevel, teeth=0):
    n = teeth * 4 or 240
    xy = [polar(radius - (0.02 if teeth and i % 4 in (1, 2) else 0), 360 * i / n)[:2] for i in range(n)]
    return solid(name, xy, z0, z1, material, bevel)


def arc(name, inner, outer, start, end, z0, z1, material, bevel=0):
    n = max(3, int((end - start) * 0.85))
    angles = [start + (end - start) * i / n for i in range(n + 1)]
    xy = [polar(outer, a)[:2] for a in angles] + [polar(inner, a)[:2] for a in reversed(angles)]
    return solid(name, xy, z0, z1, material, bevel)


def bar(name, angle, start, end, width, z, height, material, bevel=0):
    w = width / 2
    obj = solid(name, [(start, -w), (end, -w), (end, w), (start, w)], z, z + height, material, bevel)
    obj.rotation_euler.z = radians(angle)
    return obj


ice = glass("Crystal", swirl=1.3)
blue = glass("Blue topaz", tint=(0.66, 0.76, 1), swirl=1.9)
iris = glass("Iris", tint=(0.82, 0.74, 1), swirl=2.4)
steel = chrome("Palladium", roughness=0.15)
ink = lacquer("Midnight enamel", (0.004, 0.008, 0.038))
white = emissive("Porcelain", (0.76, 0.87, 1), 0.75)
orange = emissive("Signal orange", (1, 0.073, 0.003), 1.35)
amber = glass("Amber", tint=(1, 0.145, 0.015), swirl=1.1, glow=0.38)


def orbit(name, length, width, slope, depth, turn, radius, material):
    """A round tube on an ellipse, with perspective compensated along its centerline."""
    n, sides = 416, 48
    a = radians(slope)
    centers = []
    for i in range(n):
        t = tau * i / n
        x, y = length * cos(t), width * sin(t)
        z = depth * sin(t + radians(turn))
        s = 1 - z / camera.location.length
        centers.append(Vector(((x * cos(a) - y * sin(a)) * s, (x * sin(a) + y * cos(a)) * s, z)))
    points, faces = [], []
    for i, center in enumerate(centers):
        tangent = (centers[(i + 1) % n] - centers[i - 1]).normalized()
        u = tangent.cross(Vector((0, 0, 1))).normalized()
        v = tangent.cross(u)
        for j in range(sides):
            t = tau * j / sides
            points.append(center + radius * (cos(t) * u + sin(t) * v))
            h = i * sides + j
            k = i * sides + (j + 1) % sides
            faces.append((h, k, (k + sides) % (n * sides), (h + sides) % (n * sides)))
    mesh(name, points, faces, material, parent=stage)


def face_glass():
    mat = glass("Smoked sapphire", tint=(0.42, 0.55, 0.98), roughness=0.055, swirl=1.4)
    tree = mat.node_tree
    mix = tree.nodes.new("ShaderNodeMixShader")
    shade = tree.nodes.new("ShaderNodeBsdfTransparent")
    shade.inputs[0].default_value = (0.49, 0.58, 0.88, 1)
    mix.inputs[0].default_value = 0.83
    tree.links.new(tree.nodes.get("Principled BSDF").outputs[0], mix.inputs[1])
    tree.links.new(shade.outputs[0], mix.inputs[2])
    tree.links.new(mix.outputs[0], tree.nodes.get("Material Output").inputs[0])
    return mat


def scale(outer, z, start, end, count, every, stop):
    for i in range(count + 1):
        angle = start + (end - start) * i / count
        major = i % every == 0
        material = orange if angle < stop else white
        bar(
            "Baton",
            angle,
            outer - (0.145 if major else 0.073),
            outer,
            0.032 if major else 0.014,
            z,
            0.022,
            material,
            0.005,
        )


def needle(angle, reach, z):
    blade = [
        (-0.26, -0.028),
        (0, -0.054),
        (reach, -0.009),
        (reach + 0.072, 0),
        (reach, 0.009),
        (0, 0.054),
        (-0.26, 0.028),
    ]
    solid("Hand", blade, z, z + 0.046, orange, 0.006).rotation_euler.z = radians(angle)
    disc("Collet", 0.135, z - 0.04, z + 0.07, steel, 0.018)
    disc("Spindle", 0.098, z + 0.07, z + 0.098, ink, 0.01)
    disc("Jewel", 0.046, z + 0.098, z + 0.112, orange, 0.006)


def inlay(z):
    # Raised Ranvier insignia, traced from site/assets/ranvier.svg.
    for points, finish in (
        ([(22, 0), (93, 0), (80, 22), (9, 22)], white),
        ([(5, 30), (76, 30), (62, 52), (37, 52), (21, 78), (-24, 78)], white),
        ([(44, 58), (72, 58), (84, 78), (56, 78)], orange),
    ):
        xy = [((x - 34.5) * 0.0022, -0.53 + (39 - y) * 0.0022) for x, y in reversed(points)]
        solid("Insignia", xy, z, z + 0.009, finish, 0.002)


def pose(tilt, yaw, roll, z):
    dial.rotation_euler = tuple(map(radians, (-tilt, yaw, roll)))
    dial.location = (0, 0, z)
    dial.scale = (1 - z / camera.location.length,) * 3


if variant == "orbital":
    orbit("Equator", 3.28, 0.68, -4, 0.98, 0, 0.141, blue)
    orbit("Ascending", 2.93, 0.89, 24, 1.12, 162, 0.154, ice)
    orbit("Descending", 2.54, 0.85, -31, 1.32, 38, 0.134, iris)
    pose(23, -20, -11, 1.82)
    disc("Sapphire crystal", 1.09, -0.095, 0.055, face_glass(), 0.052)
    torus("Rounded bezel", 1.102, 0.083, -0.005, ice)
    torus("Rear seal", 1.06, 0.044, -0.119, steel)
    scale(0.994, 0.062, 225, -45, 60, 5, 47)
    arc("Limit zone", 0.76, 0.803, -45, 47, 0.065, 0.093, amber, 0.009)
    arc("Range", 0.766, 0.782, 49, 225, 0.066, 0.081, ice, 0.006)
    bar("Limit post", 47, 0.705, 1.015, 0.043, 0.092, 0.06, orange, 0.01)
    needle(58, 0.79, 0.139)
    inlay(0.065)
elif variant == "halo":
    orbit("Skew", 3.33, 0.80, 12, 1.17, 170, 0.155, ice)
    orbit("Counterweight", 2.98, 0.98, -24, 1.09, 34, 0.128, blue)
    orbit("Meridian", 1.85, 1.24, 41, 0.96, 204, 0.14, iris)
    pose(15, 27, -6, 1.82)
    torus("Sapphire rim", 1.063, 0.156, 0, ice)
    torus("Outer rail", 1.208, 0.027, 0.01, steel)
    torus("Inner rail", 0.954, 0.024, 0.096, steel)
    torus("Rear rim", 1.045, 0.056, -0.17, blue)
    arc("Chapter ring", 0.826, 0.979, -49, 229, 0.08, 0.124, ink, 0.016)
    scale(0.955, 0.126, 227, -47, 48, 4, -48)
    arc("Stop band", 0.959, 1.036, 11, 41, 0.16, 0.205, orange, 0.014)
    bar("Limit post", 41, 0.765, 1.043, 0.053, 0.17, 0.08, orange, 0.012)
    needle(51, 0.706, 0.195)
    orb("Counterweight", dial, polar(0.35, 230, 0.216), 0.066, orange)
    bar("Tail", 230, 0.18, 0.318, 0.037, 0.20, 0.035, steel)
else:
    orbit("Ecliptic", 3.32, 0.51, 18, 1.5, 13, 0.12, ice)
    orbit("Crossing", 3.01, 0.98, -13, 1.42, 190, 0.175, blue)
    orbit("Apogee", 2.25, 0.73, 39, 1.33, 153, 0.14, iris)
    pose(47, -19, 19, 2.1)
    disc("Fluted drum", 1.132, -0.60, -0.37, blue, 0.012, 108)
    torus("Base", 1.039, 0.076, -0.61, ice)
    torus("Lower rail", 1.085, 0.031, -0.37, steel)
    disc("Mechanism", 0.941, -0.38, -0.29, ink, 0.036)
    torus("Gasket", 0.82, 0.021, -0.288, steel)
    disc("Axle", 0.126, -0.30, 0.32, steel, 0.02)
    disc("Glass table", 1.05, 0, 0.084, face_glass(), 0.035)
    torus("Reflector", 1.072, 0.051, 0.052, ice)
    scale(1.006, 0.107, 226, -46, 56, 4, 27)
    arc("Opal scale", 0.663, 0.75, 29, 226, 0.11, 0.161, iris, 0.017)
    arc("Ember scale", 0.663, 0.75, -46, 24, 0.11, 0.161, orange, 0.017)
    bar("Limit post", 27, 0.623, 1.155, 0.065, 0.166, 0.151, amber, 0.018)
    needle(46, 0.785, 0.315)
    inlay(0.095)

target = Path(os.getenv("OUTPUT_DIR", ".")) / f"{variant}.png"
target.parent.mkdir(exist_ok=True, parents=True)
scene.render.filepath = str(target.resolve())
bpy.ops.render.render(write_still=True)
print("wrote", target)
