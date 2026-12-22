"""Run with Blender 5.3: blender -b --factory-startup -P hardware/device.py

Build the editable scene, web asset and transparent fallback render.
Pass -- --assembled to build the wired version in its own .blend file.
All construction dimensions are in mm. This is an exploded concept, not tooling CAD.
"""
from math import cos, sin, pi
from pathlib import Path
import sys
import bpy
from mathutils import Vector

assembled = "--assembled" in sys.argv
stem = 'esp32-assembled' if assembled else 'esp32'

HERE = Path(__file__).resolve().parent
WEB = HERE.parent / "frontend-web" / "public" / "models"
WEB.mkdir(parents=True, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.unit_settings.system = 'METRIC'
scene.unit_settings.scale_length = .001
scene.unit_settings.length_unit = 'MILLIMETERS'
scene.render.engine = 'CYCLES'
scene.cycles.samples = 16
scene.cycles.use_denoising = True
scene.render.film_transparent = True
scene.render.resolution_x, scene.render.resolution_y = (1200, 1000) if assembled else (900, 1440)
scene.render.resolution_percentage = 100
scene.view_settings.view_transform = 'AgX'
scene.view_settings.look = 'AgX - Medium High Contrast'
scene.render.image_settings.file_format = 'WEBP'
scene.render.image_settings.color_mode = 'RGBA'
scene.render.image_settings.quality = 94
scene.render.filepath = str(WEB / (stem + '.webp'))
scene.world = bpy.data.worlds.new("Studio grey")
scene.world.node_tree.nodes.get("Background").inputs[0].default_value = (.67, .72, .8, 1)

def material(name, color, rough=.45, metal=0, transmission=0, emission=0):
    def linear(n):
        s = int(n, 16) / 255
        return s / 12.92 if s <= .04045 else ((s + .055) / 1.055) ** 2.4
    rgba = tuple(linear(color[i:i+2]) for i in (0, 2, 4)) + (1,)
    m = bpy.data.materials.new(name)
    m.diffuse_color = rgba
    shader = m.node_tree.nodes.get('Principled BSDF').inputs
    shader['Base Color'].default_value = rgba
    shader['Metallic'].default_value = metal
    shader['Roughness'].default_value = rough
    shader['Transmission Weight'].default_value = transmission
    shader['IOR'].default_value = 1.49
    if emission:
        shader['Emission Color'].default_value = rgba
        shader['Emission Strength'].default_value = emission
    return m

pla = material("Grey PLA", "A0A5AA", .65)
white = material("White PLA", "F2F4F7", .55)
ivory = material("Breadboard ABS", "ECEBE6", .5)
acrylic = material("Acrylic", "F5FBFF", .03, transmission=1)
steel = material("Brushed stainless", "C8CBD0", .25, 1)
tin = material("Tin", "D8DBDF", .32, .78)
gold = material("Gold", "EDBA59", .31, .83)
pcb = material("Charcoal PCB", "1E2226")
blue = material("Blue PCB", "0F4C81")
teal = material("Accelerometer PCB", "008782")
black = material("ABS black", "1A1A1A")
ink = material("Ink", "344357")
glass = material("OLED glass", "0A0C10", .12)
cyan = material("Phosphor", "38DCEF", emission=1)
band_red = material("Red band","AF201E")
band_brown = material("Brown band","61372B")
resin = material("Metal film", "3B82F6")
guide = material("Projection", "8591A0")

def collection(name):
    c = bpy.data.collections.new(name)
    scene.collection.children.link(c)
    return c

layers = [collection(f"Layer{i}_{name}") for i, name in enumerate(
    ("Cover", "TopShell", "Components", "Boards", "BottomBase"), 1)]
guides = collection("Guides")
studio = collection("Studio")

def link(name, data, xyz, mat=None):
    o = bpy.data.objects.new(name, data)
    layer.objects.link(o)
    o.location = xyz
    if mat:
        data.materials.append(mat)
    return o

def apply(o, mod):
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.modifier_apply(modifier=mod.name)

def finish(o, bevel):
    if bevel:
        b = o.modifiers.new("Edge fillets", 'BEVEL')
        b.width, b.segments, b.harden_normals = bevel, 3, True
        b.limit_method = 'ANGLE'
        apply(o, b)
        for face in o.data.polygons:
            face.use_smooth = True
        apply(o, o.modifiers.new("Normals", 'WEIGHTED_NORMAL'))
    return o

def prism(name, pos, profile, h, mat, edge=0):
    n = len(profile)
    verts = [(x, y, z) for z in (-h/2, h/2) for x, y in profile]
    faces = [list(reversed(range(n))), list(range(n, 2*n))]
    for i in range(n):
        j = (i+1) % n
        faces.append((i, j, j+n, i+n))
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    return finish(link(name, mesh, pos, mat), edge)

def box(name, pos, size, mat=None, radius=0, edge=0):
    w, d, h = size
    profile = []
    for k, (sx, sy) in enumerate(((1,1), (-1,1), (-1,-1), (1,-1))):
        for i in range(9 if radius else 1):
            a = (k+i/8)*pi/2
            profile.append((sx*(w/2-radius)+radius*cos(a), sy*(d/2-radius)+radius*sin(a)))
    return prism(name, pos, profile, h, mat, edge)

def cyl(name, pos, r, h, mat=None, edge=0, n=32):
    return prism(name, pos, [(r*cos(i*2*pi/n), r*sin(i*2*pi/n)) for i in range(n)], h, mat, edge)

def cut(o, tool, union=False):
    b = o.modifiers.new('Fit', 'BOOLEAN')
    b.operation = 'UNION' if union else 'DIFFERENCE'
    b.solver, b.object = 'EXACT', tool
    apply(o, b)
    bpy.data.objects.remove(tool, do_unlink=True)
    assert o.data.vertices, o.name

def tube(name, pos, r, inner, h, mat, edge=.12):
    o = cyl(name, pos, r, h, mat)
    cut(o, cyl('bore', pos, inner, h+2))
    return finish(o, edge)

def label(txt, pos, size, mat=white, front=False):
    data = bpy.data.curves.new(txt, 'FONT')
    data.body, data.size, data.align_x, data.align_y = txt, size, 'CENTER', 'CENTER'
    data.resolution_u = 3
    o = link(txt, data, pos, mat)
    if front:
        o.rotation_euler.x = pi/2

def wire(name, path, r, mat=tin):
    data = bpy.data.curves.new(name, 'CURVE')
    data.dimensions, data.bevel_depth, data.bevel_resolution = '3D', r, 1
    line = data.splines.new('POLY')
    line.points.add(len(path)-1)
    for p, xyz in zip(line.points, path):
        p.co = (*xyz, 1)
    return link(name, data, (0,0,0), mat)

# Breadboard coordinate convention: A is nearest the LEDs, J nearest the sensor.
def hole(code):
    row = "ABCDEFGHIJ".index(code[0])
    col = int(code[1:])
    return (-25.5+(col-9)*2.54, -1+(1 if row>=5 else -1)*(1.5+2.54*(row-4 if row>=5 else 5-row)), 11.5)

def harness():
    red, gnd, sda, scl, violet, orange = [
        material("Wire "+color, color) for color in
        ("DC3539","20252F","16B4D9","EFB726","945AD7","FC7D24")]
    used = set()
    def route(name, start, end, mat, height, via=()):
        ends = []
        for p in (start,end):
            if isinstance(p,str):
                assert p not in used, p
                used.add(p)
                p = hole(p)
            ends.append(p)
        a,b = ends
        path = [a, (*a[:2],height), *via, (*b[:2],height), b]
        # Round wire bends with a short quadratic interpolation at each corner.
        points = [a]
        for i in range(1,len(path)-1):
            p,q,r = map(Vector,path[i-1:i+2])
            radius = min(1.9,(p-q).length*.45,(r-q).length*.45)
            u,v = q+(p-q).normalized()*radius, q+(r-q).normalized()*radius
            for t in (0,.33,.67,1):
                points.append(u.lerp(q,t).lerp(q.lerp(v,t),t))
        points.append(b)
        cable = wire(name, points, .43, mat)
        cable["bundle"] = "Power" if mat in (gnd,red) else "I2C" if mat in (sda,scl) else "Control"

    def esp(index, back=False):
        return (26.4+(index-7)*2.54,16 if back else -8,12.5)
    def adxl(index):
        return (-29+(index-3.5)*2.54,21.75,12.5)
    def screen(index):
        return (16+(index-1.5)*2.54,25.6,27.1)

    # Back spine, four parallel lanes. Turn down into the same numbered strips.
    for i,(pin,code,mat) in enumerate(((14,"F4",red),(13,"G5",gnd),(4,"H10",sda),(1,"I11",scl))):
        x,y,z = -13+2*i, 37-2*i, 18+1.12*i
        route("ESP "+code,esp(pin,True),code,mat,z,
              [(esp(pin)[0],y,z),(x,y,z),(x,hole(code)[1],z)])
    for i,code,mat in [(0,"J4",red),(1,"J5",gnd),(6,"J10",sda),(7,"J11",scl)]:
        route("ADXL345 "+code,adxl(i),code,mat,15)
    for i,code,mat,y in [(2,"I4",red,18.8),(5,"I5",gnd,17)]:
        route("ADXL strap "+code,adxl(i),code,mat,16.5,
              [(adxl(i)[0],y,16.5),(hole(code)[0],y,16.5)])
    for i,code,mat,y in [(0,"H5",gnd,24),(1,"G4",red,22.4),
                         (2,"H11",scl,20.8),(3,"I10",sda,19.2)]:
        route("OLED "+code,screen(i),code,mat,23,
              [(screen(i)[0],y,23),(hole(code)[0],y,23)])
    route("GND link","F5","E5",gnd,14)
    # Front control loom under the LED leads. Isolate the 3V3 supply at the side.
    route("GND emitter",esp(13),"D9",gnd,17,[(esp(13)[0],-14,17),(hole("D9")[0],-14,17)])
    route("GPIO14",esp(10),"B15",violet,15,[(esp(10)[0],hole("B15")[1],15)])
    route("BUZ +","H4",(33,-32,23.5),red,21,[(-49,hole("H4")[1],21),(-49,-33,21),(-43,-33,21),(-43,-40,21),(33,-40,21)])
    route("BUZ -","D11",(27,-32,23.5),violet,18.5,
          [(hole("D11")[0],-9.8,18.5),(17,-9.8,18.5),(17,-27,18.5),(27,-27,18.5)])
    route("MUTE",esp(12),(19.9,-33.8,33.5),orange,19,[(40,-8,19),(40,-25,19),(20,-25,19)])
    route("MUTE return","B9",(12.1,-38.2,33.5),gnd,16,
          [(hole("B9")[0],-17,16),(12.1,-17,16)])

    for contact in ("E9","E10","E11","A15","A10","C10","C5"):
        assert contact not in used, contact
        used.add(contact)
    # E-B-C, flat face toward the front. Put each lead on a separate strip.
    q = hole("E10")
    box("Q1 2N3904", (*q[:2],17), (5,3.6,4.6),black,1,.15)
    label("Q1", (*q[:2],19.35),1.55)
    for i,code in enumerate(("E9","E10","E11")):
        wire("Q1 "+code, [hole(code), (q[0]+1.27*(i-1),q[1],15)],.26)
    for a,b,txt in [("A15","A10","1k"),("C10","C5","10k")]:
        p,q = hole(a),hole(b)
        middle = ((p[0]+q[0])/2,p[1],14.5)
        cyl("R "+txt,middle,1.1,6,resin,.35).rotation_euler.y=pi/2
        label(txt, (*middle[:2],15.62),1)
        wire(txt,[p,(*p[:2],14.5),(*q[:2],14.5),q],.2)
    route("LED common return","A5",(leds[0]-1.27,-36,28),gnd,23,
          [(hole("A5")[0],-36,23)])
    for i,(x,index,color) in enumerate(zip(leds,(7,8,6,9),
                                            ("22C55E","EAB308","F97316","EF4444"))):
        mat = material("LED wire "+str(i),color)
        y = -18.8-1.55*i
        z = 21 if i != 2 else 19.5
        route("L"+str(i),esp(index),(x,-24,27),mat,z,[(esp(index)[0],y,z),(x,y,z)])
        wire("Anode",[(x,-33,27),(x+1.27,-36,27),(x+1.27,-36,28)],.28)["bundle"]="Control"
        if i:
            wire("Cathode",[(x-13.27,-36,28),(x-13.27,-38,28),
                             (x-1.27,-38,28),(x-1.27,-36,28)],.38,gnd)["bundle"]="Power"

def move_from(first, offset):
    if assembled:
        items = list(layer.objects)
        for obj in items[items.index(first):]:
            obj.location += Vector(offset)

corners = [(x,y) for x in (-49,49) for y in (-39,39)]
leds = (-32,-20,-8,4)
layer = layers[4]
base = box("Bottom_Enclosure_Base", (0,0,12), (110,90,24), pla, 6)
cut(base, box("Cavity", (0,0,15), (104,84,24), None, 3))
cut(base, box("USB-C", (54,4,13.1) if assembled else (54,-10,10), (8,12,6)))
finish(base, .65)
for x,y in corners:
    tube("Corner boss", (x,y,13.5), 3.5, 1.4, 21, pla)
mounts = [(3.4,-7.5), (3.4,15.5), (49.4,-7.5), (49.4,15.5), (-38,35), (-20,35)] if assembled else [
    (-44,16), (-2,-6), (10,19), (46,-9), (-40,-17), (-22,-17)]
for x,y in mounts:
    tube("PCB support", (x,y,6.5 if assembled else 5.5), 2.5, 1, 7 if assembled else 5, pla)
    if assembled:
        cyl("M2 fastener", (x,y,12.3),1.65,1.2,steel,.16)
        cyl("M2 shank", (x,y,9),.95,6,steel)

layer = layers[1]
shell = box("Top_Enclosure_Frame", (0,0,144), (110,90,18), white, 6)
cut(shell, box("Interior", (0,0,142), (104,84,16), None, 3))
cut(shell, box("Window", (0,8,151), (88,54,8), None, 2.5))
for x,y in corners:
    cut(shell, cyl("M3", (x,y,151), 1.7, 8))
    tube("Screw sleeve", (x,y,142.5), 3.45, 1.7, 15, white)
for x,txt in zip((*leds,16), ("NORMAL","MINOR","MODERATE","SEVERE","MUTE")):
    cut(shell, cyl("Socket", (x,-36,151), 2 if x==16 else 2.6, 8))
    label(txt, (x,-30.5,153.02), 1.45, ink)
for i in range(-2,3):
    cut(shell, box("Speaker vent", (30+2*i,-32 if assembled else -26,151), (1,10-abs(i)*2,8), None, .48))
finish(shell, .45)
label("ESP32  /  SEISMIC ALERT", (0,-45.03,145), 4.2, ink, True)
label("3-AXIS   +   Wi-Fi      •      AFTERSHOCK", (0,-45.03,140.7), 2.1, ink, True)

move_from(shell, (0,0,-111))
if assembled:
    for x in (5,27):
        box("Display bracket", (x,22,31), (4,40,2),white,.9,.12)
        for y in (3,25):
            tube("OLED spacer", (x,y,32.5),1.75,1,1,white)
            cyl("M2", (x,y,35.15),1.6,1,steel,.18)
    box("Mute carrier", (16,-36,36), (9,12,1),white,1)
    tube("Piezo seat", (30,-32,36.5),6.9,6.05,5,white)
layer = layers[0]
# The 98 x 78 screw pattern extends outside the 96 x 62 pane.
# Offset the pane over the window and integrate four clear mounting ears.
cover = box("Acrylic_Top_Cover", (0,5,181.5), (96,62,3), acrylic, 4)
for x,y in corners:
    inner = 29 if y>0 else -19
    cut(cover, box("Ear", (44.5*x/49,(inner+y)/2,181.5),
                   (17,abs(inner-y)+8,3), acrylic, 3.9), True)
    cut(cover, cyl("M3", (x,y,181.5), 1.7, 6))
    head = cyl("M3_Hex_Socket_Screws", (x,y,199.5), 2.75, 3, steel)
    cut(head, cyl("Hex", (x,y,201), 1.43, 3.1, n=6))
    finish(head, .16)
    length = 28 if assembled else 10
    cyl("M3 core", (x,y,198-length/2), 1.26, length, steel, .1)
    wire("M3 x 0.5", [(x+1.33*cos(t*pi/8),y+1.33*sin(t*pi/8),198.17-length+t/32)
                      for t in range(length*32-10)], .17, steel)
    move_from(head, (0,0,-152.9))
finish(cover, .23)
if assembled:
    cover.location.z = 43.6
    for x,y in corners:
        tube("Washer",(x,y,42.05),3,1.7,.1,pla,0)
layer = guides
for x,y in ([] if assembled else corners):
    for z in range(25,188,4):
        if not 134 <= z <= 153:
            cyl("Axis", (x,y,z), .13, 2, guide, n=6)

layer = layers[2]
for i,(x,color) in enumerate(zip(leds, ("22C55E","EAB308","F97316","EF4444"))):
    lens = material("Lens L"+str(i), color, .18, transmission=.43, emission=.18)
    flange = cyl("LED flange", (x,-36,95.4), 2.86, .8, lens, .12)
    # Lathe the straight body and hemispherical cap as one lens.
    rings = [(2.5,0)] + [(2.5*cos(k*pi/16),6.1+2.5*sin(k*pi/16)) for k in range(8)]
    verts = [(r*cos(j*pi/12), r*sin(j*pi/12), z) for r,z in rings for j in range(24)]
    verts.append((0,0,8.6))
    faces = [list(reversed(range(24)))]
    for j in range(24):
        a,b = j,(j+1)%24
        for k in range(8):
            faces.append((a,b,b+24,a+24))
            a,b = a+24,b+24
        faces.append((a,b,len(verts)-1))
    mesh = bpy.data.meshes.new("Lens")
    mesh.from_pydata(verts, [], faces)
    for f in mesh.polygons:
        f.use_smooth = True
    link("LED_5mm_Array_L"+str(i), mesh, (x,-36,95), lens)
    for s in (-1,1):
        box("Anode / cathode", (x+1.27*s,-36,91.8), (.48,.48,13.6), tin)
    move_from(flange,(0,0,-57))
    resistor = cyl("Resistors_220Ohm", (x,-22,96), 1.15, 6, resin, .4)
    resistor.rotation_euler.x = pi/2
    for y,mat in [(-2,band_red),(-1.4,band_red),(-.5,band_brown),(1.8,gold)]:
        cyl("Band", (x,-22+y,96), 1.17, .31, mat, n=20).rotation_euler.x = pi/2
    wire("Resistor lead", [(x,-26 if assembled else -30,96),(x,-17 if assembled else -14,96)], .23)
    move_from(resistor,(0,-7,-69))
buzzer = cyl("Active_Piezo_Buzzer", (30,-26,99.75), 6, 9.5, black, n=48)
cut(buzzer, cyl("Sound port", (30,-26,104.5), 1.25, 7))
finish(buzzer, .28)
label("+", (33,-26,104.52), 3)
for x in (27,33):
    cyl("Piezo pin", (x,-26,92), .29, 6, tin)
move_from(buzzer,(0,-6,-65.5))
button = box("Tactile_Push_Button", (16,-36,96.75), (6,6,3.5), black, .35, .12)
box("Switch cap", (16,-36,98.5), (6,6,.38), tin, .35)
cyl("Reset", (16,-36,99.7), 1.75, 2, black, .18)
for s,t in ((1,1),(1,-1),(-1,1),(-1,-1)):
    y = -36+2.2*t
    cyl("Rivet", (16+2.2*s,y,98.74), .38, .3, black)
    wire("Bent pin", [(16+s*x,y,z) for x,z in [(2,96),(3.4,96),(3.4,93),(3.9,92),(3.9,91)]], .28)

move_from(button,(0,0,-57.5))
layer = layers[3]
def pad(x,y,z):
    cyl("Solder", (x,y,z+.08), .9, .16, tin, n=16)
    box("Header", (x,y,z-2.5), (.61,.61,7.2), gold)

def smd(x,y,z):
    box("SMD", (x,y,z+.4), (2,1,.8), tin)
    box("Dielectric", (x,y,z+.41), (1.35,1.02,.83), black)

def holes(o,xs,ys,z):
    for x in xs:
        for y in ys:
            cut(o, cyl("Mount", (x,y,z), 1, 5))
            tube("Plating", (x,y,z+.84), 1.66, 1, .08, tin, 0)

esp = box("ESP32_DevKit_V1", (-22,5,55.8), (51,28,1.6), pcb, 1.6)
holes(esp, (-45,1), (-6.5,16.5), 55.8)
for sign in (-1,1):
    y = 5+sign*12
    box("Header rail", (-22,y,54), (38,2.5,2), black)
    for i in range(15):
        x = -22+(i-7)*2.54
        pad(x,y,56.6)
        names = ("23 22 TX RX 21 19 18 5 17 16 4 2 15 GND 3V3" if sign>0 else
                 "EN VP VN 34 35 32 33 25 26 27 14 12 13 GND VIN")
        label(names.split()[i], (x,y-sign*1.85,56.62), 1)
        box("Trace", (x,y-sign*3.5,56.61), (.15,2,.02), ink)
box("RF PCB", (-34,5,57), (25,18,.8), black, .5)
box("RF shield", (-31,5,58.9), (18,16,3), tin, .6, .3)
label("ESPRESSIF", (-31,8,60.43), 1.55, ink)
label("ESP-WROOM-32", (-31,5,60.43), 1.85, ink)
label("Wi-Fi   +   BLE", (-31,2,60.43), 1.15, ink)
wire("Antenna", [(-43.3+2*(1 if i%4 in (1,2) else -1), -2+i//2*1.5,57.5)
                 for i in range(20)], .27, gold)
box("USB-C", (0,5,58.1), (7.5,5,3), tin, .4, .24)
box("USB socket", (3.76,5,58.1), (.06,4.3,2.2), black, edge=.02)
box("USB tongue", (3.8,5,58.1), (.12,3.8,.44), gold)
box("UART", (-12,5,57.2), (6,6,1.2), black, .32, .1)
label("CP2102", (-12,5,57.83), 1.1)
for s in (-1,1):
    for i in range(-3,4):
        box("QFN pad",(-12+i*.75,5+s*3.4,56.78),(.42,1.25,.3),tin)
        box("QFN pad",(-12+s*3.4,5+i*.75,56.78),(1.25,.42,.3),tin)
    y = 5+s*7.7
    box("BOOT / EN", (-2,y,57.4), (4,3,1.6), tin, .2)
    cyl("Switch", (-2,y,58.64), 1, 1, black, .1)
    for x in (-19,-15,-11,-7):
        smd(x,y,56.6)
for y in range(0,12,2):
    smd(-18,y,56.6)
    smd(-6,y,56.6)

move_from(esp,(48.4,-1,-45))
# Lift OLED above the overlapping edges of the ESP32 and breadboard.
oled = box("OLED_Display_096", (0,-22,65.8), (27,27,1.6), blue, 1)
holes(oled, (-11,11), (-33,-11), 65.8)
box("OLED_Display", (0,-22,67.2), (25,14,1.2), glass, .48, .16)
box("Flex", (0,-30.5,66.8), (12,3,.4), gold)
for i in range(4):
    pad((i-1.5)*2.54,-10.4,66.6)
label("GND   VCC   SCL   SDA", (0,-13,66.65), 1.2)
wire("Wave", [(x,-22+y,67.93) for x,y in [(-10,0),(-6,0),(-5,2),(-4,-2),(-2,4),
     (0,-4),(2,2),(3,0),(5,0),(6,1),(7,0),(10,0)]], .22, cyan)

move_from(oled,(16,36,-32))
bread = box("Mini_Breadboard_170", (28,5,59.25), (45,35,8.5), ivory, 1.6)
cut(bread, box("DIP groove", (28,5,63), (43,4,5), None, .6))
finish(bread, .38)
# Recess each tie point in a single boolean pass.
tools = []
for i in range(-8,9):
    for j in range(1,6):
        for s in (-1,1):
            tools.append(box("Contact", (28+2.54*i,5+s*(1.5+2.54*j),63), (1.55,1.55,3)))
def join(objects):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objects:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.object.join()
    return objects[0]
cut(bread, join(tools))
box("Tie contacts", (28,5,61.55), (43,30,.08), ink)

move_from(bread,(-53.5,-6,-52))
# Illustrative ADXL345 breakout. Mounting holes align with the two extra bosses.
sensor = box("ADXL345", (-31,-23,55.8), (23,18,1.6), teal, 1.6)
holes(sensor, (-40,-22), (-17,), 55.8)
box("MEMS", (-31,-22.5,57.25), (5,4,1.3), black, .25, .12)
cyl("Pin 1", (-32.8,-21.35,57.91), .22,.04,tin)
label("ADXL345", (-31,-17,56.63), 2.3)
label("345", (-31,-22.5,57.94), 1, pla)
for i,txt in enumerate(("VCC","GND","CS","INT1","INT2","SDO","SDA","SCL")):
    x = -31+(i-3.5)*2.54
    pad(x,-30.25,56.6)
    label(txt,(x,-28.35,56.64),.87)
    box("Via trace",(x,-26.45,56.62),(.16,2.3,.04),blue)
for y in (-20.5,-22.5,-24.5):
    smd(-24.7,y,56.6)
for s in (-1,1):
    for i in range(-2,3):
        box("LGA pad",(-31+i*.9,-22.5+2.12*s,56.72),(.43,.62,.21),tin)
for path in [[(-38,-20),(-38,-24),(-34.8,-24)],[(-39,-21),(-38,-20),(-37,-21)],
             [(-35.6,-24.8),(-34.8,-24),(-35.6,-23.2)]]:
    wire("Axis mark", [(x,y,56.72) for x,y in path], .11, white)
label("X",(-35.3,-22,56.66),1.25)
label("Y",(-39.8,-21.3,56.66),1.25)
# Keep the module together for inspection in the viewer.
for obj in list(layer.objects)[list(layer.objects).index(sensor):]:
    obj["module"] = "ADXL345"

move_from(sensor,(2,52,-45))
if assembled:
    layer = guides
    layer.name = "Wiring"
    harness()

layer = studio
focus = Vector((0,0,23 if assembled else 100))
def aim(obj):
    obj.rotation_euler = (focus-obj.location).to_track_quat('-Z','Y').to_euler()
camera = link("Camera", bpy.data.cameras.new("Isometric"), (260,-520,500) if assembled else (290,-540,315))
camera.data.type, camera.data.ortho_scale, camera.data.clip_end = 'ORTHO', 150 if assembled else 250, 2000
aim(camera)
scene.camera = camera
for name,loc,power,size in [("Key",(-220,-240,420),1700000,260),
                            ("Fill",(260,-100,210),460000,190),
                            ("Rim",(50,230,300),1200000,210)]:
    light = link(name, bpy.data.lights.new(name,'AREA'), loc)
    light.data.energy, light.data.shape, light.data.size = power, 'DISK', size
    aim(light)
for area in bpy.context.screen.areas:
    if area.type == 'VIEW_3D':
        area.spaces.active.region_3d.view_perspective = 'CAMERA'
        area.spaces.active.overlay.show_overlays = False
        area.spaces.active.shading.color_type = 'MATERIAL'
bpy.ops.object.select_all(action='DESELECT')
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(HERE / (stem.upper() + ".blend")), compress=True)

# Batch within each layer for the web, leaving the editable originals in the .blend.
for group in layers+[guides]:
    for obj in group.objects:
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
bpy.ops.object.convert(target='MESH')
for group in layers+[guides]:
    objects = list(group.objects)
    if group == layers[3]:
        module = [obj for obj in objects if obj.get('module') == 'ADXL345']
        objects = [obj for obj in objects if obj not in module]
        join(module).name = "ADXL345_Sensor"
    if group == guides and assembled:
        for key in ("Power","I2C","Control"):
            bundle = [o for o in objects if o.get("bundle") == key]
            objects = [o for o in objects if o not in bundle]
            join(bundle).name = "Cable_" + key
    join(objects).name = group.name
bpy.ops.object.select_all(action='DESELECT')
for group in layers+[guides]:
    for obj in group.objects:
        obj.select_set(True)
        obj.scale *= .001
        obj.location *= .001
scene.unit_settings.scale_length = 1
bpy.ops.export_scene.gltf(filepath=str(WEB / (stem + '.glb')), export_format='GLB',
                          use_selection=True, export_animations=False, export_texcoords=False)
bpy.ops.wm.open_mainfile(filepath=str(HERE / (stem.upper() + ".blend")))
bpy.ops.render.render(write_still=True)
