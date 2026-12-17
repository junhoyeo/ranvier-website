# SPDX-License-Identifier: AGPL-3.0-or-later
"""Reusable Blender scene primitives for Ranvier Studio renders.

Run this file directly to render the vault hero. Other studio scripts import
the primitives and call :func:`build_vault` explicitly.
"""

import bpy, math, os
from pathlib import Path
from mathutils import Vector
from math import pi, cos, sin
bpy.ops.wm.read_factory_settings(use_empty=True)
ctx=bpy.context
s=ctx.scene
s.render.engine='CYCLES'
s.cycles.samples=int(os.getenv("SAMPLES","8"))
s.cycles.use_denoising=True
s.cycles.max_bounces=6
s.cycles.transparent_max_bounces=5
s.cycles.sample_clamp_indirect=4
s.cycles.use_adaptive_sampling=True
s.render.resolution_x=int(os.getenv("SIZE","730"))
s.render.resolution_y=int(s.render.resolution_x*.82)
s.render.resolution_percentage=100
s.render.film_transparent=True
s.render.image_settings.file_format='PNG'
s.render.image_settings.color_mode='RGBA'
s.render.filepath=str(Path(os.getenv("OUTPUT_DIR", os.getcwd())) / "core.png")
s.view_settings.view_transform='AgX'
s.view_settings.look='AgX - Medium High Contrast'
world=s.world=bpy.data.worlds.new("Room")
world.use_nodes=True
world.node_tree.nodes.get("Background").inputs[0].default_value=(.18,.18,.20,1)
world.node_tree.nodes.get("Background").inputs[1].default_value=.48
def mat(name,rgb,metal=0,rough=.35,emit=None,grain=None):
    m=bpy.data.materials.new(name)
    m.use_nodes=True
    nodes=m.node_tree.nodes
    links=m.node_tree.links
    bs=nodes.get("Principled BSDF")
    bs.inputs["Base Color"].default_value=(*rgb,1)
    bs.inputs["Metallic"].default_value=metal
    bs.inputs["Roughness"].default_value=rough
    if emit:
        bs.inputs["Emission Color"].default_value=(*emit[0],1)
        bs.inputs["Emission Strength"].default_value=emit[1]
    if grain:
        noise=nodes.new("ShaderNodeTexNoise")
        noise.inputs["Scale"].default_value=grain[0]
        noise.inputs["Detail"].default_value=2.5
        bump=nodes.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value=grain[1]
        bump.inputs["Distance"].default_value=.003
        links.new(noise.outputs["Fac"],bump.inputs["Height"])
        links.new(bump.outputs["Normal"],bs.inputs["Normal"])
    return m


def load_font(curve, path):
    """Use a platform font when present; Blender's bundled font is the portable fallback."""
    if Path(path).is_file():
        curve.font = bpy.data.fonts.load(str(path))
ink=mat('etched',(.004,.004,.005),.65,.42)
edge=mat('Edge',(.165,.165,.17),.93,.24)
silver=mat('Silver',(.6,.615,.63),.94,.22)
body=mat('shell',(.073,.074,.082),.90,.29,grain=(192,.07))
plate=mat('top',(.025,.027,.032),.825,.337,grain=(230,.15))
base=mat('bottom',(.033,.034,.037),.89,.24)
fire=mat('core',(.9,.042,.0004),.29,.13,((1,.048,.0002),3.8))
amber=mat('amber',(.9,.09,.004),.5,.24,((1,.1,.002),6.5))
hot=mat('led',(.92,.15,.002),.35,.16,((1,.24,.012),15))
copper=mat('copper',(.85,.153,.024),.85,.28,((1,.041,.003),.35))
mark=mat('logotype',(.84,.85,.87),.7,.24,((.95,.94,.95),.23))
def obj(name,verts,faces,m):
    mesh=bpy.data.meshes.new(name)
    mesh.from_pydata(verts,[],faces)
    mesh.update()
    o=bpy.data.objects.new(name,mesh)
    ctx.collection.objects.link(o)
    mesh.materials.append(m)
    return o
def polish(o,b,steps=4):
    if b>0:
        a=o.modifiers.new("Chamfer","BEVEL")
        a.width=b
        a.segments=steps
        a.limit_method='ANGLE'
        a.angle_limit=.27
        a.harden_normals=True
        for poly in o.data.polygons:poly.use_smooth=True
        wn=o.modifiers.new("Normals","WEIGHTED_NORMAL")
        wn.keep_sharp=True
        wn.weight=52
    return o
def pts(w,h,r,n=18):
    return [(dx*(w/2-r)+r*cos((j+i/n)*pi/2),dy*(h/2-r)+r*sin((j+i/n)*pi/2)) for j,(dx,dy) in enumerate(((1,1),(-1,1),(-1,-1),(1,-1))) for i in range(n+1)]
def slab(name,p,z,t,m,b=0):
    n=len(p)
    v=[(x,y,z+dz) for dz in (-t/2,t/2) for x,y in p]
    f=[list(reversed(range(n))),list(range(n,2*n))]
    f+=[[k,(k+1)%n,(k+1)%n+n,k+n] for k in range(n)]
    return polish(obj(name,v,f,m),b)
def block(w,z,t,r,m,b=.01):
    return slab("Layer",pts(w,w,r),z,t,m,b)
def ring(w,r,th,z,m):
    outer=pts(w,w,r)
    inner=pts(w-2*th,w-2*th,r-th)
    n=len(outer)
    return obj('Inlay',[(x,y,z) for x,y in outer+inner],[[k,(k+1)%n,(k+1)%n+n,k+n] for k in range(n)],m)
def detail(x,y,z,w,h,t,m,b=.002,angle=0):
    p=[(x+u*cos(angle)-v*sin(angle),y+u*sin(angle)+v*cos(angle)) for u,v in ((-w/2,-h/2),(w/2,-h/2),(w/2,h/2),(-w/2,h/2))]
    return slab('detail',p,z,t,m,b)
def disc(x,y,z,r,t,m,b=.003):
    return slab("Stud",[(x+r*cos(i*pi/24),y+r*sin(i*pi/24)) for i in range(48)],z,t,m,b)
def light(pos,energy,sx,sy,color=(1,1,1),target=(0,0,0)):
    l=bpy.data.lights.new("Softbox",'AREA')
    l.energy=energy
    l.shape='RECTANGLE'
    l.size=sx
    l.size_y=sy
    l.color=color
    o=bpy.data.objects.new("Softbox",l)
    ctx.collection.objects.link(o)
    o.location=pos
    o.rotation_euler=(Vector(target)-o.location).to_track_quat('-Z','Y').to_euler()
cam=bpy.data.objects.new("Camera",bpy.data.cameras.new("Camera"))
ctx.collection.objects.link(cam)
s.camera=cam
cam.location=(6.7,-9.5,7.4)
cam.rotation_euler=(Vector((0,0,.02))-cam.location).to_track_quat('-Z','Y').to_euler()
cam.data.type="ORTHO"
cam.data.ortho_scale=5.85

light((-3,-4,6),550,5.8,3.2,(.91,.95,1))
light((5,2,4),600,5,.65,(1,.99,.97))
light((-4,5,3),310,5.7,.73,(.96,.97,1))
light((4,-2,5.2),300,.8,4.4)
light((-5,-1,.5),230,3,1,(.88,.9,1))
light((-2,-4.0,-2.0),52,5,.38,(.72,.78,1))
light((3,2,-2.6),150,4,.36,(1,.28,.08))

def _build_vault_scene():
    # machined graphite housing and floating heat exchanger
    block(3.22,-.81,.20,.43,base,.072)
    block(3.36,-.65,.23,.47,body,.064)
    block(3.37,-.575,.032,.47,edge,.011)
    block(3.15,-.495,.116,.39,ink,.031)
    block(2.84,-.414,.083,.36,copper,.016)
    block(2.72,-.350,.075,.32,fire,.02)
    block(2.65,-.27,.074,.30,amber,.02)
    block(2.6,-.198,.07,.29,fire,.02)
    block(2.75,-.120,.063,.31,copper,.022)
    block(3.16,-.04,.14,.38,base,.04)
    block(3.32,.07,.18,.45,body,.045)
    block(3.34,.12,.022,.45,edge,.006)
    block(3.242,.199,.059,.41,ink,.013)
    block(2.81,.255,.066,.34,copper,.018)
    block(2.72,.351,.14,.32,fire,.02)
    block(2.72,.338,.017,.32,hot,.004)
    block(2.90,.45,.080,.38,copper,.018)
    block(3.22,.52,.12,.415,base,.02)
    block(3.42,.71,.318,.47,body,.068)
    block(3.39,.705,.013,.46,ink,.003)
    block(3.28,.859,.035,.41,silver,.012)
    block(3.242,.878,.054,.394,base,.016)
    block(3.169,.904,.034,.358,plate,.015)
    ring(3.059,.321,.009,.922,edge)
    ring(2.63,.293,.005,.922,edge)
    # vents
    for i in range(38):
        x=(i-18.5)*.059
        detail(x,-1.708,.714,.024,.018,.104,ink,.006)
        detail(x,-1.707,.139,.024,.013,.065,ink,.003)
        if i>29:
            detail(x,-1.72,.729,.022,.008,.062,amber,.002)
    for i in range(22):
        y=(i-10.5)*.075
        detail(1.709,y+.21,.708,.02,.028,.114,ink,.007)
    for i in range(8):
        detail(1.709,-1.132+.048*i,.718,.015,.024,.043,hot if i<4 else silver,.003)
    # corner hex bolts and face grid
    for x in [-1.32,1.32]:
        for y in [-1.32,1.32]:
            disc(x,y,.923,.092,.006,ink)
            disc(x,y,.929,.068,.012,edge)
            slab("hex",[(x+.028*cos(i*pi/3),y+.028*sin(i*pi/3)) for i in range(6)],.936,.003,ink)
    for i in range(29):
        for j in (0,1):
            x=(i-14)*.071
            detail(x,1.399-j*.055,.925,.041,.020,.004,silver if i%7==0 else edge,0)
    # mirrored isometric logo, diagonal interrupted folded R
    def logo(p,ma,z=.944,bevel=.006):
        return slab('Symbol',[(u*.013-0.54,.54-v*.013) for u,v in reversed(p)],z,.038,ma,bevel)
    logo([(22,0),(93,0),(80,22),(9,22)],mark)
    logo([(5,30),(76,30),(62,52),(37,52),(21,78),(-24,78)],mark)
    logo([(44,58),(72,58),(84,78),(56,78)],amber)
    for i in range(12):
        detail(-.99+i*.039,-1.394,.925,.018,.088,.005,copper if i>3 else amber,.001,-.26)
    def tag(content,size,x,y):
        cv=bpy.data.curves.new("Mark",'FONT')
        cv.body=content
        cv.size=size
        cv.extrude=.0009
        cv.space_character=1.29
        load_font(cv, "/System/Library/Fonts/Supplemental/Andale Mono.ttf")
        t=bpy.data.objects.new("Mark",cv)
        t.location=(x,y,.923)
        ctx.collection.objects.link(t)
        t.data.materials.append(silver)
    tag("RV — 01",.113,.526,-1.438)
    tag("RANVIER   /   VAULT",.080,-.55,-.894)


def build_vault():
    """Populate the current Blender scene with the vault assembly."""
    _build_vault_scene()


if __name__ == "__main__":
    build_vault()
    bpy.ops.render.render(write_still=True)
