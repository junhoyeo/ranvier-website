# SPDX-License-Identifier: AGPL-3.0-or-later
"""Render an older Studio scene in the /network/ glass look.

    env SAMPLES=96 SIZE=1200 OUTPUT_DIR=/tmp/ranvier-studio blender --background --factory-startup \
      --python-exit-code 1 --python tools/studio/glass_vault.py -- tools/studio/art.py

The scene script runs unchanged. Right before each of its renders, the graphite, silver and
orange materials become glass, iridescent chrome and glowing glass, the gray studio and
softboxes give way to the navy studio and strip lights of `glass.py`, and the output file
gains a `glass-` prefix (in OUTPUT_DIR when set), so the original renders are never overwritten.
"""

from math import atan2
import os
from pathlib import Path
import runpy
import sys

import bpy

sys.path.insert(0, str(Path(__file__).resolve().parent))
from glass_look import (  # noqa: E402
    RIG_CAMERA_AZIMUTH, backdrop, basis, chrome, configure, emissive, glass, lacquer, lights, studio,
)

SIGNAL = (1, 0.2, 0.03)
# Studio material name, lowercased, to its glass counterpart. Names come from art.py, icons.py,
# ecosystem.py and autopilot.py; anything unlisted keeps its original material.
LOOKS = {
    "etched": lambda: lacquer("Glass ink"),
    "display": lambda: lacquer("Glass display", (0.004, 0.006, 0.03)),
    "edge": lambda: chrome("Glass edge", (0.62, 0.68, 0.9), 0.16),
    "silver": lambda: chrome("Glass silver", (0.86, 0.9, 1), 0.1),
    "platinum": lambda: chrome("Glass platinum", (0.86, 0.9, 1), 0.1),
    "shell": lambda: glass("Glass shell", (0.66, 0.76, 1), swirl=1.9),
    "top": lambda: glass("Glass top", (0.82, 0.78, 1), roughness=0.12, swirl=1.3),
    "bottom": lambda: glass("Glass bottom", (0.5, 0.6, 1), swirl=2.4),
    "ceramic": lambda: glass("Glass ceramic", (0.9, 0.93, 1), roughness=0.16, swirl=1.5),
    "azure": lambda: glass("Glass azure", (0.5, 0.62, 1), swirl=1.9),
    "logotype": lambda: glass("Glass logotype", (0.92, 0.95, 1), swirl=1.4, glow=0.5),
    "copper": lambda: glass("Glass copper", SIGNAL, swirl=1.1, glow=0.35),
    "safety orange": lambda: glass("Glass orange", SIGNAL, swirl=1.1, glow=0.35),
    "tangerine": lambda: glass("Glass tangerine", SIGNAL, swirl=1.1, glow=0.35),
    "core": lambda: emissive("Glass core", (1, 0.12, 0.008), 2.2),
    "amber": lambda: emissive("Glass amber", (1, 0.16, 0.02), 3.0),
    "led": lambda: emissive("Glass led", (1, 0.3, 0.08), 8.0),
    "pupil": lambda: emissive("Glass pupil", (1, 0.32, 0.1), 6.0),
}
# Full-width plates in a stack (objects named "Layer", from art.block). Opaque, they hide the
# glowing core; as glass, the core shows through every housing.
STACK = {
    "etched": lambda: glass("Glass smoke", (0.34, 0.4, 0.8), swirl=2.0),
    "silver": lambda: glass("Glass plate", (0.86, 0.9, 1), swirl=1.4),
    "edge": lambda: glass("Glass trim", (0.62, 0.68, 0.9), swirl=2.2),
    "top": lambda: glass("Glass satin", (0.82, 0.8, 1), roughness=0.22, swirl=1.3),
}
RENAMES = {"core.png": "glass-vault.png"}
made = {}


def look(material, stacked):
    key = material.name.lower().split(".")[0]
    table = STACK if stacked and key in STACK else LOOKS
    if key not in table:
        return None
    slot = ("stack:" if table is STACK else "") + key
    if slot not in made or made[slot].name not in bpy.data.materials:
        made[slot] = table[key]()
        made[slot]["glass_look"] = True
    return made[slot]


def restyle(scene):
    configure(scene, int(os.getenv("SAMPLES", "96")))
    for obj in list(scene.objects):
        if obj.type == "LIGHT" and not obj.get("glass_rig"):
            bpy.data.objects.remove(obj, do_unlink=True)
    if scene.world is None or not scene.world.get("glass_look"):
        studio(scene)["glass_look"] = True
    camera = scene.camera
    rig = [obj for obj in scene.objects if obj.get("glass_rig")]
    if not any(obj.type == "LIGHT" for obj in rig):
        azimuth = atan2(camera.location.y, camera.location.x)
        for obj in lights(azimuth - RIG_CAMERA_AZIMUTH):
            obj["glass_rig"] = True
    card = next((obj for obj in rig if obj.type == "MESH"), None)
    if card is None:
        backdrop(camera, basis(camera))["glass_rig"] = True
    else:
        # icons.py parents every mesh, this card included, to a turntable and deletes them after
        # each render. Unparented, the card's identity transform puts it back behind the subject.
        card.parent = None
    for obj in scene.objects:
        stacked = obj.name.startswith("Layer")
        for slot in getattr(obj, "material_slots", ()):
            if slot.material and not slot.material.get("glass_look"):
                replacement = look(slot.material, stacked)
                if replacement:
                    slot.material = replacement
    target = Path(scene.render.filepath)
    if not target.name.startswith("glass-"):
        # icons.py writes to the current directory; OUTPUT_DIR, when set, collects every render.
        folder = Path(os.getenv("OUTPUT_DIR", str(target.parent)))
        folder.mkdir(parents=True, exist_ok=True)
        scene.render.filepath = str(folder / RENAMES.get(target.name, "glass-" + target.name))


class GlassRender:
    """Stands in for bpy.ops.render and restyles the scene before every render."""

    def __init__(self, inner):
        self._inner = inner

    def __getattr__(self, name):
        return getattr(self._inner, name)

    def render(self, *args, **kwargs):
        restyle(bpy.context.scene)
        result = self._inner.render(*args, **kwargs)
        print("wrote", bpy.context.scene.render.filepath)
        return result


script = Path(sys.argv[sys.argv.index("--") + 1]).resolve()
bpy.ops.render = GlassRender(bpy.ops.render)
runpy.run_path(str(script), run_name="__main__")
