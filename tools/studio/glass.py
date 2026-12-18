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

import bpy
from mathutils import Vector

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = "CYCLES"
scene.cycles.samples = int(os.getenv("SAMPLES", "96"))
scene.cycles.use_denoising = True
scene.cycles.max_bounces = 16
scene.cycles.transmission_bounces = 14
scene.cycles.transparent_max_bounces = 12
scene.cycles.glossy_bounces = 8
scene.cycles.caustics_reflective = False
scene.cycles.caustics_refractive = False
scene.cycles.sample_clamp_indirect = 6
scene.render.film_transparent = True
size = int(os.getenv("SIZE", "1400"))
scene.render.resolution_x = size
scene.render.resolution_y = size
scene.render.image_settings.file_format = "PNG"
scene.render.image_settings.color_mode = "RGBA"
scene.view_settings.view_transform = "AgX"
scene.view_settings.look = "AgX - Medium High Contrast"

prefs = bpy.context.preferences.addons["cycles"].preferences
try:
    prefs.compute_device_type = "METAL"
    prefs.get_devices()
    for device in prefs.devices:
        device.use = device.type == "METAL"
    scene.cycles.device = "GPU"
except (TypeError, ValueError):
    scene.cycles.device = "CPU"

# A dark blue studio. The world colors reflections and refraction; the film stays transparent.
world = bpy.data.worlds.new("Studio")
scene.world = world
world.use_nodes = True
nodes = world.node_tree.nodes
links = world.node_tree.links
background = nodes.get("Background")
gradient = nodes.new("ShaderNodeTexGradient")
coords = nodes.new("ShaderNodeTexCoord")
mapping = nodes.new("ShaderNodeMapping")
mapping.inputs["Rotation"].default_value = (0, radians(90), 0)
ramp = nodes.new("ShaderNodeValToRGB")
ramp.color_ramp.elements[0].color = (0.004, 0.006, 0.03, 1)
ramp.color_ramp.elements[1].color = (0.05, 0.08, 0.32, 1)
links.new(coords.outputs["Generated"], mapping.inputs["Vector"])
links.new(mapping.outputs["Vector"], gradient.inputs["Vector"])
links.new(gradient.outputs["Fac"], ramp.inputs["Fac"])
links.new(ramp.outputs["Color"], background.inputs["Color"])
background.inputs["Strength"].default_value = 0.9


def light(name, location, energy, size_x, size_y, color, target=(0, 0, 0)):
    data = bpy.data.lights.new(name, "AREA")
    data.energy = energy
    data.shape = "RECTANGLE"
    data.size = size_x
    data.size_y = size_y
    data.color = color
    obj = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(obj)
    obj.location = location
    obj.rotation_euler = (Vector(target) - obj.location).to_track_quat("-Z", "Y").to_euler()
    return obj


# Long strip lights give the glass its bright bands; the colored rims split into spectra.
light("Key", (-5, -4, 6), 900, 9, 0.5, (0.92, 0.95, 1))
light("Strip", (6, -2, 3), 700, 0.35, 9, (1, 1, 1))
light("Violet rim", (-6, 4, -1), 520, 0.6, 7, (0.55, 0.35, 1))
light("Cyan rim", (5, 5, 1), 520, 0.6, 7, (0.25, 0.75, 1))
light("Ember", (0.5, -3, -4), 260, 3, 0.4, (1, 0.32, 0.08))


def glass(name, tint=(0.9, 0.94, 1), film=(260, 900), roughness=0.02, swirl=1.6, glow=0.0):
    """Clear glass whose thin-film thickness wanders, so it shows soap-bubble spectra."""
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    tree = material.node_tree
    shader = tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (*tint, 1)
    if glow:
        shader.inputs["Emission Color"].default_value = (*tint, 1)
        shader.inputs["Emission Strength"].default_value = glow
    shader.inputs["Roughness"].default_value = roughness
    shader.inputs["IOR"].default_value = 1.5
    shader.inputs["Transmission Weight"].default_value = 1.0
    shader.inputs["Coat Weight"].default_value = 0.4
    shader.inputs["Coat Roughness"].default_value = 0.02
    shader.inputs["Thin Film IOR"].default_value = 1.33
    noise = tree.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = swirl
    noise.inputs["Detail"].default_value = 1.5
    noise.inputs["Distortion"].default_value = 2.2
    span = tree.nodes.new("ShaderNodeMapRange")
    span.inputs["To Min"].default_value = film[0]
    span.inputs["To Max"].default_value = film[1]
    tree.links.new(noise.outputs["Fac"], span.inputs["Value"])
    tree.links.new(span.outputs["Result"], shader.inputs["Thin Film Thickness"])
    return material


def emissive(name, color, strength):
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    shader = material.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (*color, 1)
    shader.inputs["Emission Color"].default_value = (*color, 1)
    shader.inputs["Emission Strength"].default_value = strength
    shader.inputs["Roughness"].default_value = 0.2
    return material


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


def backdrop(basis, distance=9.0, width=26.0, height=16.0):
    """A bright card behind the subject that glass refracts but the camera never sees."""
    view, right, up = basis
    center = camera.location + view * (camera.location.length + distance)
    corners = [center + right * (sx * width / 2) + up * (sy * height / 2) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    mesh = bpy.data.meshes.new("Backdrop")
    mesh.from_pydata([tuple(c) for c in corners], [], [[0, 1, 2, 3]])
    mesh.update()
    card = bpy.data.objects.new("Backdrop", mesh)
    bpy.context.collection.objects.link(card)
    card.visible_camera = False
    card.visible_shadow = False
    material = bpy.data.materials.new("Backdrop glow")
    material.use_nodes = True
    tree = material.node_tree
    tree.nodes.clear()
    out = tree.nodes.new("ShaderNodeOutputMaterial")
    emit = tree.nodes.new("ShaderNodeEmission")
    coords = tree.nodes.new("ShaderNodeTexCoord")
    gradient = tree.nodes.new("ShaderNodeTexGradient")
    gradient.gradient_type = "SPHERICAL"
    mapping = tree.nodes.new("ShaderNodeMapping")
    mapping.inputs["Location"].default_value = (-0.5, -0.5, 0)
    mapping.inputs["Scale"].default_value = (1.6, 2.2, 1)
    ramp = tree.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.0
    ramp.color_ramp.elements[0].color = (0.01, 0.015, 0.09, 1)
    ramp.color_ramp.elements[1].position = 0.86
    ramp.color_ramp.elements[1].color = (0.95, 0.97, 1, 1)
    violet = ramp.color_ramp.elements.new(0.38)
    violet.color = (0.3, 0.12, 0.95, 1)
    cyan = ramp.color_ramp.elements.new(0.62)
    cyan.color = (0.15, 0.62, 1, 1)
    # Bands across the card turn into streaks when the glass bends them.
    waves = tree.nodes.new("ShaderNodeTexWave")
    waves.inputs["Scale"].default_value = 3.2
    waves.inputs["Distortion"].default_value = 3.5
    waves.inputs["Detail"].default_value = 1.2
    mix = tree.nodes.new("ShaderNodeMix")
    mix.data_type = "FLOAT"
    mix.inputs["Factor"].default_value = 0.4
    tree.links.new(coords.outputs["UV"], mapping.inputs["Vector"])
    tree.links.new(mapping.outputs["Vector"], gradient.inputs["Vector"])
    tree.links.new(coords.outputs["UV"], waves.inputs["Vector"])
    tree.links.new(gradient.outputs["Fac"], mix.inputs["A"])
    tree.links.new(waves.outputs["Fac"], mix.inputs["B"])
    tree.links.new(mix.outputs["Result"], ramp.inputs["Fac"])
    tree.links.new(ramp.outputs["Color"], emit.inputs["Color"])
    emit.inputs["Strength"].default_value = 1.9
    tree.links.new(emit.outputs["Emission"], out.inputs["Surface"])
    mesh.uv_layers.new(name="UV")
    for loop, uv in zip(mesh.uv_layers["UV"].data, ((0, 0), (1, 0), (1, 1), (0, 1))):
        loop.uv = uv
    card.data.materials.append(material)
    return card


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
