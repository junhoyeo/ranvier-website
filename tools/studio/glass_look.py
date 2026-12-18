# SPDX-License-Identifier: AGPL-3.0-or-later
"""The /network/ glass look: Cycles settings, a navy studio, strip lights and glass materials.

`glass.py` builds the rings and the glass mark with it. `glass_vault.py` applies it to the
older Studio scenes, so the vault, the agent and the icons match the glass art.
"""

from math import atan2, radians

import bpy
from mathutils import Matrix, Vector


def configure(scene, samples):
    """Cycles settings for glass: deep transmission, no caustics, transparent film."""
    scene.render.engine = "CYCLES"
    scene.cycles.samples = samples
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 16
    scene.cycles.transmission_bounces = 14
    scene.cycles.transparent_max_bounces = 12
    scene.cycles.glossy_bounces = 8
    scene.cycles.caustics_reflective = False
    scene.cycles.caustics_refractive = False
    scene.cycles.sample_clamp_indirect = 6
    scene.render.film_transparent = True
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


def studio(scene):
    """A dark blue world. It colors reflections and refraction; the film stays transparent."""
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
    return world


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


RIG = (
    ("Key", (-5, -4, 6), 900, 9, 0.5, (0.92, 0.95, 1)),
    ("Strip", (6, -2, 3), 700, 0.35, 9, (1, 1, 1)),
    ("Violet rim", (-6, 4, -1), 520, 0.6, 7, (0.55, 0.35, 1)),
    ("Cyan rim", (5, 5, 1), 520, 0.6, 7, (0.25, 0.75, 1)),
    ("Ember", (0.5, -3, -4), 260, 3, 0.4, (1, 0.32, 0.08)),
)
# The rig was lit for a camera at (0.6, -12.5); `turn` swings it to another camera's side.
RIG_CAMERA_AZIMUTH = atan2(-12.5, 0.6)


def lights(turn=0.0):
    """Long strip lights give the glass its bright bands; the colored rims split into spectra."""
    spin = Matrix.Rotation(turn, 3, "Z")
    return [light(name, tuple(spin @ Vector(location)), *rest) for name, location, *rest in RIG]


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


def chrome(name, tint=(0.78, 0.82, 0.95), roughness=0.12):
    """Polished metal with the same thin-film sheen as the glass."""
    material = glass(name, tint=tint, film=(300, 760), roughness=roughness, swirl=2.2)
    shader = material.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Transmission Weight"].default_value = 0.0
    shader.inputs["Metallic"].default_value = 1.0
    return material


def lacquer(name, color=(0.006, 0.01, 0.045)):
    """Opaque deep navy under a clear coat, for screens, slots and engraving."""
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    shader = material.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (*color, 1)
    shader.inputs["Metallic"].default_value = 0.3
    shader.inputs["Roughness"].default_value = 0.2
    shader.inputs["Coat Weight"].default_value = 1.0
    shader.inputs["Coat Roughness"].default_value = 0.03
    return material


def basis(camera):
    """The view, right and up directions of a camera, whatever its type."""
    # A script that just moved the camera has not updated matrix_world yet.
    bpy.context.view_layer.update()
    view = (camera.matrix_world.to_3x3() @ Vector((0, 0, -1))).normalized()
    right = view.cross(Vector((0, 0, 1))).normalized()
    return view, right, right.cross(view).normalized()


def card_corners(camera, basis, distance=9.0, width=26.0, height=16.0):
    """Corners of the backdrop card, `distance` behind the origin as the camera sees it."""
    view, right, up = basis
    center = camera.location + view * (camera.location.length + distance)
    return [center + right * (sx * width / 2) + up * (sy * height / 2) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))]


def backdrop(camera, basis, distance=9.0, width=26.0, height=16.0):
    """A bright card behind the subject that glass refracts but the camera never sees."""
    corners = card_corners(camera, basis, distance, width, height)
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
