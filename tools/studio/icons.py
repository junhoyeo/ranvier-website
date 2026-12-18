# SPDX-License-Identifier: AGPL-3.0-or-later
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
from art import (  # noqa: E402
    amber,
    base,
    block,
    body,
    cam,
    ctx,
    copper,
    detail,
    disc,
    edge,
    fire,
    hot,
    ink,
    mark,
    mat,
    load_font,
    pi,
    plate,
    pts,
    s,
    silver,
    slab,
)
import bpy  # noqa: E402
from math import cos, sin  # noqa: E402
s.render.resolution_x=s.render.resolution_y=540
s.cycles.samples=11
cam.location=(3.6,-4.4,12)
cam.rotation_euler=(-cam.location).to_track_quat('-Z','Y').to_euler()
cam.data.ortho_scale=5.0
orange=mat('safety orange',(1,.103,.009),.54,.235,((1,.044,0),.28))
platinum=mat('platinum',(.69,.68,.66),.8,.31)
blue=mat('azure',(.022,.12,.44),.62,.28,((.006,.051,.54),.2))
def plate2(p,z,t,m,b=.03):
    if sum(x*p[(i+1)%len(p)][1]-y*p[(i+1)%len(p)][0] for i,(x,y) in enumerate(p))<0:p=list(reversed(p))
    return slab('face',p,z,t,m,b)
def rect(x,y,w,h,z,t,r,m,b=.03):
    return plate2([(u+x,v+y) for u,v in pts(w,h,r)],z,t,m,b)
def line(p,z,t,m):
    c=bpy.data.curves.new("trace",'CURVE')
    c.dimensions='3D'; c.bevel_depth=t; c.bevel_resolution=5
    sub=c.splines.new('POLY')
    sub.points.add(len(p)-1)
    for v,(x,y) in zip(sub.points,p):v.co=(x,y,z,1)
    l=bpy.data.objects.new("trace",c);ctx.collection.objects.link(l);l.data.materials.append(m)
    return l
def render(name,a=0.4):
    geo=[o for o in ctx.scene.objects if o.type in ('MESH','CURVE','FONT')]
    pivot=bpy.data.objects.new('pivot',None);ctx.collection.objects.link(pivot)
    for o in geo: o.parent=pivot
    pivot.rotation_euler=(.04,-.13,a)
    s.render.filepath=str(Path.cwd()/(name+'.png'))
    bpy.ops.render.render(write_still=True)
    for o in geo+[pivot]:bpy.data.objects.remove(o,do_unlink=True)
def arrow(x,y,k,z,c):
    plate2([(k*xx+x,k*yy+y) for xx,yy in ((-1.44,.27),(.47,.27),(.47,.74),(1.48,0),(.47,-.74),(.47,-.27),(-1.44,-.27))],z,.39,c,.094)
arrow(-.19,.67,1,0,mark)
arrow(.21,-.65,-1,.04,orange)
render('swap')
shield=[(0,1.79),(.85,1.45),(1.54,1.33),(1.53,.29),(1.4,-.49),(1.1,-.97),(.64,-1.39),(0,-1.74),(-.64,-1.39),(-1.1,-.97),(-1.4,-.49),(-1.53,.29),(-1.54,1.33),(-.85,1.45)]
for sc,z,t,c,b in [(1,-.2,.4,edge,.11),(.958,.06,.13,orange,.05),(.93,.17,.11,amber,.04),(.88,.26,.21,body,.07),(.76,.37,.06,plate,.023)]:
    plate2([(x*sc,y*sc) for x,y in shield],z,t,c,b)
plate2([(-.81,.05),(-.55,.32),(-.2,-.02),(.51,.74),(.82,.47),(-.17,-.59)],.53,.18,mark,.04)
render('shield',.38)
for name,m in [('coin',blue),('btc',copper)]:
    for r,z,t,c in [(1.67,-.23,.41,silver),(1.7,-.16,.24,m),(1.67,.00,.15,platinum),(1.59,.10,.15,m),(1.43,.16,.1,m)]:
        disc(0,0,z,r,t,c,.042)
    line([(1.48*cos(i*pi/64),1.48*sin(i*pi/64)) for i in range(129)],.183,.033,mark)
    if name=='btc':
        for u in (-.224,.156):
            rect(u,0,.13,2.21,.265,.10,.052,mark,.025)
    cv=bpy.data.curves.new("coin",'FONT'); cv.body='$' if name=='coin' else 'B'
    load_font(cv, '/System/Library/Fonts/Supplemental/Arial Bold.ttf')
    cv.size=2.37;cv.align_x='CENTER';cv.align_y='CENTER';cv.extrude=.082;cv.bevel_depth=.024
    o=bpy.data.objects.new("Mark",cv);o.location=(0,.10,.32);ctx.collection.objects.link(o);o.data.materials.append(mark)
    render(name,.48 if name=='btc' else .84)

rect(0,.04,3.2,2.54,-.37,.31,.4,body,.10)
rect(0,.16,3.0,2.51,-.15,.27,.32,copper,.08)
rect(-.06,.22,2.95,2.6,.03,.2,.28,platinum,.055)
rect(.02,-.18,3.36,2.21,.20,.36,.33,base,.095)
rect(.05,-.152,3.34,2.19,.416,.17,.32,body,.071)
rect(1.03,-.09,1.47,.9,.63,.24,.27,orange,.057)
disc(.82,-.09,.804,.156,.14,mark,.035)
for i in range(9):rect(-1.176+i*.145,-.839,.066,.21,.521,.066,.022,edge,.009)
render('wallet',.41)
receipt=[(-1.23,1.62),(1.23,1.62),(1.23,-1.65)]
for i in range(8):receipt.append((1.23-2.46*(i+1)/8,-1.65+.19*((i+1)%2)))
plate2(receipt,-.063,.39,platinum,.06)
for i in range(4):
    rect(-.22 if i==3 else -.08,.98-i*.35,1.12 if i==3 else 1.67,.119,.16,.065,.055,base,.018)
disc(.73,-.94,.22,.82,.31,body,.075)
disc(.73,-.94,.429,.73,.16,orange,.054)
plate2([(.21,-.95),(.40,-.75),(.619,-.96),(1.026,-.54),(1.22,-.72),(.624,-1.327)],.552,.13,mark,.02)
render('receipt',.49)
line([(-.9,-.3)]+[(.9*cos(i*pi/36),.62+.9*sin(i*pi/36)) for i in reversed(range(37))]+[(.9,-.3)],.1,.225,silver)
rect(0,-.62,2.77,2.06,.18,.75,.36,body,.14)
rect(0,-.62,2.59,1.91,.554,.20,.32,orange,.08)
disc(0,-.44,.666,.28,.10,ink)
plate2([(-.115,-.44),(.115,-.44),(.194,-1.16),(-.194,-1.16)],.66,.093,ink)
render('lock',.46)
# Stylized hardware agent
for x in (-1.48,1.48):
    rect(x,.0,.48,1.18,-.07,.83,.211,platinum,.11)
    rect(x,.0,.486,.615,-.07,.88,.166,orange,.066)
rect(0,0,2.99,2.41,0,1.04,.6,silver,.16)
rect(0,0,2.81,2.22,.38,.38,.64,edge,.102)
rect(0,0,2.6,1.96,.54,.25,.62,ink,.083)
for x in [-.6,.6]:
    rect(x,0,.31,.75,.706,.127,.15,fire,.052)
    rect(x,0,.17,.65,.76,.047,.085,hot,.013)
render('agent',.66)
