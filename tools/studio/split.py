# SPDX-License-Identifier: AGPL-3.0-or-later
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
from art import Vector, build_vault, ctx, s  # noqa: E402
import bpy  # noqa: E402

build_vault()
for o in ctx.scene.objects:
    if o.type not in ('MESH','FONT'): continue
    z=sum((o.matrix_world @ Vector(co)).z for co in o.bound_box)/8
    o['band']='top' if z>.46 or o.type=='FONT' else 'mid' if z>-.24 else 'base'
s.render.resolution_x=900
s.render.resolution_y=738
s.cycles.samples=14
for name in ['top','mid','base']:
    for o in ctx.scene.objects:
        if 'band' in o:o.hide_render=o['band']!=name
    s.render.filepath=str(Path.cwd()/(name+'.png'))
    bpy.ops.render.render(write_still=True)
