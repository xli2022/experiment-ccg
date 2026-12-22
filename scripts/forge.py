"""Blender 5 source for Rumble Row's earlier metal-and-slate design.
Pass the name of a texture after -- to render a comparison in .work.
"""
import bpy
import math
import random
import sys
from pathlib import Path
from math import pi, sin, cos, tau
from mathutils import Vector

args = sys.argv[sys.argv.index('--') + 1:]
kind = args[0]
preview = 'draft' in args
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
rng = random.Random(7304)
uniform, pick = rng.uniform, rng.choice
scene.render.engine = 'CYCLES'
scene.cycles.samples = 5 if preview else 28
scene.cycles.use_denoising = True
scene.cycles.max_bounces = 4
scene.cycles.diffuse_bounces = 2
scene.cycles.glossy_bounces = 3
scene.cycles.sample_clamp_indirect = 5
scene.render.film_transparent = True
scene.view_settings.view_transform = 'AgX'
scene.view_settings.look = 'AgX - Medium High Contrast'
prefs = bpy.context.preferences.addons['cycles'].preferences
for backend in ['OPTIX', 'CUDA', 'METAL', 'HIP']:
    try:
        devices = prefs.get_devices_for_type(backend)
        if any(d.type == backend for d in devices):
            prefs.compute_device_type = backend
            for d in devices:
                d.use = d.type == backend
            scene.cycles.device = 'GPU'
            break
    except TypeError:
        continue

def color(hexstr):
    return tuple((v / 255) ** 2.2 for v in bytes.fromhex(hexstr)) + (1,)

def material(name, low, high, metal=0, rough=.6, grain=2.6, bump=.0, emit=0):
    mat = bpy.data.materials.new(name)
    if not mat.node_tree:
        mat.use_nodes = True
    nodes, connect = mat.node_tree.nodes, mat.node_tree.links.new
    bsdf = nodes.get('Principled BSDF')
    bsdf.inputs['Metallic'].default_value = metal
    bsdf.inputs['Roughness'].default_value = rough
    pos = nodes.new('ShaderNodeNewGeometry').outputs['Position']
    def noise(scale):
        tex = nodes.new('ShaderNodeTexNoise')
        tex.inputs['Scale'].default_value = scale
        tex.inputs['Detail'].default_value = 6
        tex.inputs['Roughness'].default_value = .66
        tex.inputs['Distortion'].default_value = .32
        connect(pos, tex.inputs['Vector'])
        return tex.outputs['Fac']
    ramp = nodes.new('ShaderNodeValToRGB')
    for idx, rgb in enumerate((low, high)):
        stop = ramp.color_ramp.elements[idx]
        stop.position = (.31, .68)[idx]
        stop.color = color(rgb)
    connect(noise(grain), ramp.inputs[0])
    connect(ramp.outputs[0], bsdf.inputs['Base Color'])
    if bump:
        relief = nodes.new('ShaderNodeBump')
        relief.inputs['Strength'].default_value = .56
        relief.inputs['Distance'].default_value = bump
        connect(noise(grain * 5), relief.inputs['Height'])
        connect(relief.outputs[0], bsdf.inputs['Normal'])
    if emit:
        bsdf.inputs['Emission Color'].default_value = color(high)
        bsdf.inputs['Emission Strength'].default_value = emit
    return mat

# Batch disconnected components with matching bevel radii in one mesh.
groups = {}
def geometry(verts, faces, mat, bevel=0):
    pts, polys, ids, materials = groups.setdefault(bevel, ([], [], [], []))
    if mat not in materials:
        materials.append(mat)
    index = materials.index(mat)
    first = len(pts)
    pts.extend(verts)
    for face in faces:
        polys.append([i + first for i in face])
        ids.append(index)

def extrude(path, height, material, bevel, bottom=-.13):
    area = sum(x * v - y * u for (x,y), (u,v) in zip(path, path[1:] + path[:1]))
    if area < 0:
        path = path[::-1]
    n = len(path)
    verts = [(x, y, z) for z in [bottom, height] for x, y in path]
    faces = [list(reversed(range(n))), list(range(n, n * 2))]
    faces += [(i, (i + 1) % n, n + (i + 1) % n, i + n) for i in range(n)]
    geometry(verts, faces, material, bevel)

def polar(r, angle):
    return r * cos(angle), r * sin(angle)

def arc(inside, outside, start, stop, z, mat, bevel=.01, base=-.1):
    steps = max(3, int((stop - start) * outside * 9))
    rim = [start + i * (stop - start) / steps for i in range(steps + 1)]
    extrude([polar(outside, a) for a in rim] + [polar(inside, a) for a in rim[::-1]], z, mat, bevel, base)

def ribbon(sections, mat, bevel=0):
    m, n = len(sections), len(sections[0])
    verts = [v for section in sections for v in section]
    faces = [(j*n+i, j*n+(i+1)%n, ((j+1)%m)*n+(i+1)%n, ((j+1)%m)*n+i)
             for j in range(m) for i in range(n)]
    geometry(verts, faces, mat, bevel)

def hoop(r, w, top, mat, bevel=.008):
    n = max(64, int(72*r))
    ribbon([[(*polar(radius, tau*i/n), z) for i in range(n)]
            for radius, z in [(r-w/2, top), (r+w/2, top), (r+w/2, -.03), (r-w/2, -.03)]], mat, bevel)

def motif(points, angle, z, mat, bevel=.005, base=-.01):
    extrude([(x*cos(angle) - y*sin(angle), y*cos(angle) + x*sin(angle))
             for x,y in points], z, mat, bevel, base)

def diamond(x,y,w,h,z,mat,bevel=.008,base=-.01):
    extrude([(x-w, y), (x, y-h), (x+w,y), (x,y+h)], z, mat, bevel, base)

def gem(x,y,w,h,z,d,mat,n=8):
    pts = [(x + w*r*cos(tau*i/n), y + h*r*sin(tau*i/n), z+t*d)
           for r, t in [(1, 0), (.86, .4), (.43, .92)] for i in range(n)]
    faces = [(j*n+i, j*n+(i+1)%n, (j+1)*n+(i+1)%n, (j+1)*n+i)
             for j in [0,1] for i in range(n)] + [tuple(range(2*n,3*n))]
    geometry(pts, faces, mat)

def build():
    for bevel, (verts, faces, ids, mats) in groups.items():
        mesh = bpy.data.meshes.new('Inlay')
        mesh.from_pydata(verts, [], faces)
        mesh.update()
        for mat in mats:
            mesh.materials.append(mat)
        mesh.polygons.foreach_set('material_index', ids)
        obj = bpy.data.objects.new('Carving', mesh)
        scene.collection.objects.link(obj)
        if bevel:
            edge = obj.modifiers.new('Chiselled edges', 'BEVEL')
            edge.width = bevel
            edge.segments = 3
            edge.limit_method = 'ANGLE'
            edge.angle_limit = .31
            edge.harden_normals = True
            edge.use_clamp_overlap = False

def softbox(loc, watt, size, tint, aim=(0,0,0), height=None):
    data = bpy.data.lights.new('Softbox', 'AREA')
    data.energy = watt
    data.color = color(tint)[:3]
    data.shape = 'RECTANGLE'
    data.size = size
    data.size_y = height or size
    light = bpy.data.objects.new('Softbox', data)
    light.location = loc
    light.rotation_euler = (Vector(aim) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    scene.collection.objects.link(light)

def setup(span, width, height):
    data = bpy.data.cameras.new('Orthographic')
    cam = bpy.data.objects.new('Baker', data)
    scene.collection.objects.link(cam)
    cam.location = (0,0,25)
    data.type = 'ORTHO'
    data.ortho_scale = span
    scene.camera = cam
    scene.render.resolution_x = width
    scene.render.resolution_y = height
    scene.render.resolution_percentage = 50 if preview else 100
    scene.world = bpy.data.worlds.new('Skylight')
    scene.world.color = (.29,.32,.5)
    scene.render.image_settings.file_format = 'WEBP'
    scene.render.image_settings.color_mode = 'RGBA'
    scene.render.image_settings.quality = 96 if kind == 'frame' else 92

def court():
    setup(16, 2816, 2816)
    slate = [material('Lapis', lo, hi, .09,.62,1.75,.021) for lo,hi in [
        ('34435b','657999'), ('354866','6b87a5'), ('334360','6b809d'),
        ('3e4b63','7886a1'), ('2d405b','607696'), ('3e5168','7489a1')]]
    blue = material('Indigo', '0c192d', '38567d', .29,.43,2.5,.012)
    shadow = material('Mortar', '080e1d','1b2637')
    gold = material('Antique brass', '82441e','f4c677', .68,.35,3.7,.009)
    pale = material('Silvered brass', 'b68243','ffd891', .68,.31,3.5,.005)
    cyan = material('Moonstone', '194775','3ca9d7', .36,.28,3.4,.003,.18)
    # Concentric slate vaulting. Each stone has its own chamfer, elevation and cut.
    extrude([(-9,-9),(9,-9),(9,9),(-9,9)],-.092,shadow,0)
    for inside, outside, n, phase in [
        (.50,1.46,8,.5),(1.47,2.21,16,0), (2.54,3.41,16,.5), (3.42,4.30,20,0),
        (4.43,5.34,24,.5),(5.35,6.25,28,0),(6.54,7.5,32,.5),(7.51,8.70,36,0),
        (8.71,9.95,40,.5),(9.96,11.5,44,0)]:
        cuts = [(i + phase + uniform(-.047,.047)) * tau/n for i in range(n)]
        cuts += [cuts[0]+tau]
        for a,b in zip(cuts, cuts[1:]):
            gap = uniform(.008,.017)/inside
            arc(inside+.004, outside-.004, a+gap, b-gap, uniform(-.011,.012), pick(slate), .026)
    # Compass with fluted azure enamel, sun rays, a raised jewel and gold-wire details.
    extrude([polar(.57,i*tau/96) for i in range(96)], .011, blue, .01)
    for r,w in [(2.37,.34),(4.365,.15),(6.39,.31)]: hoop(r, w, .014, blue)
    for r,w in [(.21,.034),(.51,.068),(1.44,.028),(2.17,.021),(2.23,.053),(2.49,.051),
                (2.56,.022),(4.30,.041),(4.43,.021),(6.26,.041),(6.54,.046)]:
        hoop(r,w,.041,pale if r<2.4 else gold)
    for i in range(16):
        a = i*pi/8
        l = .96 if i%2 else (2.03 if i%4==0 else 1.55)
        w = .105 if i%2 else .187
        motif([(.27,0),(.56,-w),(l,0),(.56,w)],a,.053,gold)
        motif([(.46,0),(.56,w*.74),(l-.08,0)],a,.063,pale)
        if i%2==0:
            motif([(.58,0),(.68,-.05),(l-.37,0),(.68,.05)],a,.069,blue)
            motif([(1.91,0),(2.32,-.139),(2.68,0),(2.32,.139)],a,.062,pale)
            motif([(2.05,0),(2.325,-.093),(2.57,0),(2.325,.093)],a,.079,blue)
            gem(*polar(2.32,a),.07,.07,.082,.065,cyan,6)
    gem(0,0,.17,.17,.03,.14,cyan)
    for i in range(64):
        a = i*tau/64
        if i%8:
            motif([(2.285,0),(2.36,-.061),(2.426,0),(2.36,.061)],a,.045,gold)
        for d in [-1,1]:
            motif([(6.32,d*.021),(6.472,d*.157),(6.43,d*.23),(6.32,d*.08)],a,.03,gold)
        if i%4==0:
            motif([(4.17,0),(4.37,-.109),(4.57,0),(4.37,.109)],a,.052,gold)
            gem(*polar(4.37,a),.049,.049,.054,.041,cyan,6)
    # Raking key and a pair of warm pools around the rear braziers.
    softbox((-4,5,8), 1160, 5, 'fff1d5')
    softbox((5,-4,7), 550, 5, 'aac9ff')
    softbox((0,7,3), 390, 10, '83c4ff', height=1.6)
    for s in (-1,1):
        softbox((s*4.8,4,1.45), 148, 1.55, 'ff9037',(s*4.7,3,0))


def frame():
    # 190 by 244 logical units. The cut-out is left transparent for the unit art.
    setup(2.44, 1140, 1464)
    scene.world.color = (.26,.25,.3)
    gilt = material('Gilding', 'cb7020','ffca59', .86,.27,9,.002)
    shine = material('Edge light', 'ecaa43','ffe398', .83,.23,11,.0009)
    shadow = material('Copper', '51200b','b46828', .8,.38,12,.0026)
    night = material('Onyx', '020720','132445', .65,.69,5,.001)
    navy = material('Enamel', '081431','122e59', .56,.63,6,.0015)
    blue = material('Sapphire', '051a62','007bf3', .54,.2,9,.0003,.12)
    ice = material('Facet', '2166ee','29f8ff', .5,.24,5,.0,.47)
    def outline(inset):
        x,y = .948-inset,1.218-inset
        path = [(0,y),(-x+.18,y-.01),(-x+.085,y-.02),(-x,y-.11),(-x,-y+.12),
                (-x+.105,-y+.028),(-.28,-y+.028),(0,-y)]
        return path + [(-a,b) for a,b in path[-2:0:-1]]
    def border(start,end,z,m,b):
        ribbon([[(x,y,t) for x,y in outline(k)] for k,t in
                [(end,z), (start,z), (start,-.08), (end,-.08)]], m,b)
    border(0,.091,.001,night,.005)
    border(.009,.069,.034,gilt,.011)
    border(.035,.065,.042,shadow,.005)
    border(.048,.06,.051,shine,.0045)
    border(.077,.084,.011,gilt,.0025)
    # Segmented lower shield with a raised nameplate and a vertical bezel.
    def mirrorline(points):
        return points+[(-x,y) for x,y in points[::-1]]
    extrude(mirrorline([(-.903,-.33),(-.89,-1.067),(-.806,-1.162),(-.049,-1.184)]),
            .008, night,.009)
    for s in [-1,1]:
        def relief(points,z,m,b=.007):
            extrude([(s*x,y) for x,y in points],z,m,b)
        relief([(.023,-.74),(.862,-.74),(.862,-1.017),(.764,-1.112),(.12,-1.112),(.023,-1.034)],.018,navy)
        relief([(.053,-.774),(.825,-.774),(.825,-1.006),(.735,-1.087),(.135,-1.087),(.053,-1.021)],.025,night)
        relief([(.14,-1.129),(.744,-1.129),(.881,-.993),(.881,-1.049),(.80,-1.147),(.2,-1.147)],.038,gilt,.005)
        # Cast corner plates and nested falcon feathers.
        relief([(.917,-.71),(.915,-1.084),(.822,-1.175),(.564,-1.15),(.765,-1.097)],.062,gilt,.012)
        relief([(.892,-.855),(.898,-1.073),(.797,-1.15),(.739,-1.138),(.83,-1.07)],.078,shine)
        relief([(.904,-.875),(.819,-1.075),(.759,-1.084),(.857,-.932)],.055,shadow)
        relief([(.92,1.016),(.909,.672),(.831,.893),(.854,.997),(.615,1.134),(.806,1.152)],.046,gilt)
        relief([(.909,1.053),(.84,.89),(.836,1.004),(.546,1.154),(.807,1.182)],.06,shadow)
        relief([(.906,1.046),(.76,1.10),(.523,1.159),(.815,1.162)],.079,shine)
        relief([(.929,1.032),(.877,.74),(.868,.955)],.069,shine)
        diamond(s*.842,1.074,.081,.089,.085,gilt,.009)
        gem(s*.842,1.074,.047,.054,.083,.052,blue,4)
        gem(s*.842,1.074,.022,.024,.128,.018,ice,4)
        for x in [.28,.37,.46,.55]:
            gem(s*x,1.182,.012,.011,.043,.009,shine)
    # Use an inward-facing scallop to frame the portrait above the lettering.
    def plaque(w,y,h):
        return mirrorline([(-.04,y+.014),(-w+.15,y+.014),(-w,y+.092),
                           (-w,y-h+.048),(-w+.112,y-h),(-.095,y-h)])
    extrude(plaque(.912,-.33,.414), .059, gilt, .009)
    extrude(plaque(.892,-.347,.38), .071, night,.008)
    extrude(plaque(.878,-.364,.346), .082, navy,.008)
    for s in (-1,1):
        extrude([(s*x,y) for x,y in [(.928,-.2),(.927,-.668),(.808,-.757),(.89,-.585),(.89,-.36),
                                      (.66,-.313),(.84,-.309)]], .092, gilt,.009)
        diamond(.903*s,-.495,.034,.078,.103,shine,.004)
        for t in [-.333,-.716]:
            extrude([(s*x,y) for x,y in [(.068,t),(.70,t),(.75,t+.012),(.11,t+.012)]], .093,shine,.003)
    diamond(0,-.927,.018,.202,.046,shadow,.004)
    diamond(0,-.918,.016,.091,.057,shine,.004)
    for y, w, h in [(-1.114,.113,.088),(1.147,.123,.071),(-.33,.058,.041)]:
        diamond(0,y,w*1.73,h*.74,.092,gilt,.006)
        diamond(0,y,w,h,.111,shine,.006)
        diamond(0,y,w*.82,h*.82,.12,shadow,.004)
        gem(0,y,w*.71,h*.68,.12,.038,blue,4)
        gem(0,y,w*.34,h*.34,.151,.021,ice,4)
    softbox((-.9,1.55,2.12), 91, 1.1,'fff3da')
    softbox((1.1,-1.2,1.5), 45, 1.3, 'ffe1bd', height=.65)
    softbox((-2.3,-1,.75), 79,.25,'a3ceff',height=2.8)
    softbox((2.2,1,.55), 80,.4,'fff7ed', height=1.9)
    softbox((.13,-2,.74), 45,1.4,'ffc970', height=.29)


def metalwork(command=False):
    # Transparent inlays. The browser supplies live highlights, labels and glass.
    if command:
        setup(2.72, 1088, 296)
        width, height = 1.356,.367
    else:
        setup(2.44, 760, 976)
        width, height = .94,1.21
    scene.world.color = (.24,.27,.35)
    brass = material('Cast metal','8f4819','fabb50',.81,.33,7,.001)
    bright = material('Edge','f8b655','ffedb1',.78,.22,6,.001)
    shade = material('Leather','20122a','431d0b',.44,.53,5,.004)
    rim = material('Armour','162138','2e4761',.68,.38,7,.001)
    blue = material('Blued steel','416390','7098ba',.74,.34,7,.001)
    silver = material('Pale silver','9a9692','ffe5bb',.77,.34,5,.005)
    def profile(k, z):
        x,y = width-k, height-k
        cut = .087-k*.43
        return [(x-cut,y,z),(-x+cut,y,z),(-x,y-cut,z),(-x,-y+cut,z),
                (-x+cut,-y,z),(x-cut,-y,z),(x,-y+cut,z),(x,y-cut,z)]
    def rail(a,b,z,mat,bevel):
        ribbon([profile(b,z),profile(a,z),profile(a,-.08),profile(b,-.08)],mat,bevel)
    if command:
        rail(.0,.076,.003,shade,.007)
        rail(.012,.069,.018,brass,.011)
        rail(.019,.043,.032,bright,.009)
        rail(.053,.069,.025,bright,.005)
        rail(.087,.093,.001,bright,.002)
        for d in (-1,1):
            for s in (-1,1):
                def leaf(points,z,m,b=.007):
                    extrude([(x*s,y*d) for x,y in points],z,m,b)
                leaf([(1.06,.34),(1.261,.351),(1.341,.265),(1.326,.074),
                      (1.261,.218),(1.21,.28)],.045,brass)
                leaf([(1.163,.324),(1.252,.341),(1.322,.256),(1.309,.179),(1.26,.235)],.06,bright)
                leaf([(1.03,.313),(1.213,.3),(1.255,.254),(1.134,.281)],.052,bright,.003)
            diamond(1.301*d,0,.051,.146,.052,shade)
            diamond(1.301*d,0,.042,.106,.062,brass)
            gem(1.301*d,0,.026,.068,.064,.023,bright,4)
    else:
        rail(0,.095,.005,rim,.013)
        rail(.014,.034,.031,blue,.007)
        rail(.069,.092,.032,silver,.007)
        rail(.106,.118,.014,blue,.004)
        for s in (-1,1):
            for d in (-1,1):
                def leaf(points,z,m,b=.007):
                    extrude([(x*s,y*d) for x,y in points],z,m,b)
                leaf([(.427,1.142),(.813,1.158),(.887,1.081),(.875,.704),(.819,.985),(.72,1.087)],.04,blue)
                leaf([(.617,1.14),(.794,1.144),(.864,1.061),(.865,.889),(.791,1.04)],.05,silver)
                leaf([(.491,1.09),(.737,1.049),(.8,.981),(.814,.722),(.759,.956),(.704,1.01)],.04,blue)
                gem(.788*s,1.057*d,.041,.041,.062,.034,silver,4)
                leaf([(.274,.049),(.416,.092),(.721,.303),(.616,.139),(.41,.047)],.03,blue)
                leaf([(.33,-.014),(.536,.039),(.642,.108),(.544,-.006),(.31,-.055)],.009,blue)
            diamond(0,s*1.114,.19,.077,.043,rim)
            diamond(0,s*1.114,.136,.055,.061,silver)
            gem(0,s*1.114,.083,.034,.064,.029,blue,4)
            diamond(0,s*.522,.037,.164,.024,blue)
            gem(0,s*.74,.022,.036,.027,.025,silver,4)
        # Thin compass around the recruit symbol. Repeat the floor motif.
        hoop(.257,.029,.024,blue)
        hoop(.304,.009,.017,silver,.003)
        for i in range(8):
            angle = i*pi/4
            motif([(.229,0),(.3,-.065),(.392 if i%2==0 else .352,0),(.3,.065)],angle,.045,blue)
            gem(*polar(.292,angle),.033,.033,.045,.026,silver,4)
    softbox((-.77,1.36,1.7),75,1.45,'fff7df',height=.55)
    softbox((1,-1.92,.92),62,1.84,'ffcc78',height=.61)
    softbox((2,1,.73),57,.46,'b5d9ff',height=1.68)
    softbox((-2.4,-1.31,.7),41,.53,'f3cb85',height=1.9)


def medal():
    setup(3.48, 1392, 640)
    scene.world.color = (.29,.24,.31)
    bronze = material('Bronze', '69200a','e87711',.74,.34,7,.004)
    gold = material('Gold', 'd9850e','ffd365',.81,.25,8,.002)
    edge = material('Polished', 'ffc653','fff6ab',.76,.23,6,.001)
    blue = material('Navy', '04102a','093669',.65,.58,7,.003)
    pin = material('Ice', '0655ff','44f5ff',.2,.21,6,.0,.72)
    # Each feather has a separate raised spine and two sloping faces.
    for s in (1,-1):
        for i in range(4):
            start = (.36,-.45 + i*.185)
            mid = (.813+i*.146,-.29+i*.196)
            tip = (1.082+i*.204,-.086+i*.231)
            def vertex(p, dx=0, dy=0):
                return (s*(p[0]+dx),p[1]+dy)
            root = vertex(start)
            top = vertex(mid,-.08,.161)
            joint = vertex(mid)
            low = vertex(mid,.08,-.061)
            end = vertex(tip)
            z = .007+i*.022
            extrude([root, top, end, low, vertex(start,0,-.177)],z,bronze,.016)
            extrude([root, top, end, joint],z+.02,gold,.01)
            extrude([root, vertex(mid,-.083,.162),end,vertex(mid,-.051,.082)],z+.028,edge,.008)
            extrude([root, joint, end, vertex(mid,.053,-.034),vertex(start,0,-.1)],z+.012,gold,.007)
        for i in range(5):
            x, y = .385+i*.129,-.583+i*.061
            extrude([(s*x,y),(s*(x+.04),y+.15),(s*(x+.23),y+.162),(s*(x+.134),y+.04)],.112,gold,.016)
            extrude([(s*x,y),(s*(x+.23),y+.162),(s*(x+.164),y+.05)],.125,edge,.005)
    extrude([polar(.639,tau*i/72) for i in range(72)],.135,blue,.032)
    for r, w, z, mat in [(.614,.078,.163,bronze),(.62,.041,.184,gold),(.545,.068,.156,gold),
                         (.502,.016,.16,edge),(.467,.016,.154,bronze)]:
        hoop(r,w,z,mat)
    for i in range(32):
        a = i*tau/32
        motif([(.516,0),(.571,-.053),(.571,.018),(.516,.05)],a,.171,edge,.004)
        if i%8==0:
            motif([(.493,0),(.614,-.163),(.756,0),(.614,.163)],a,.206,gold,.01)
            motif([(.533,0),(.614,-.105),(.711,0),(.614,.105)],a,.225,bronze,.009)
            gem(*polar(.617,a),.067,.069,.226,.055,pin,4)
        elif i%2==0:
            gem(*polar(.616,a),.02,.02,.184,.03,edge)
    softbox((-.96,1.72,2.04), 122,1.12,'fff3da')
    softbox((1.51,-1.33,1.54),52,.79,'ffbe73')
    softbox((2.42,.97,.82),73,.5,'fff9ed',height=1.8)
    softbox((-1.32,-1.66,.6),81,1.02,'91beff',height=.4)

bakes = {'floor': court, 'frame': frame, 'inlay': metalwork, 'trim': lambda: metalwork(True), 'medal': medal}
bakes[kind]()

build()
out = Path.cwd() / ('.work' if preview else '.work/classic/public/art')
out.mkdir(parents=True,exist_ok=True)
scene.render.filepath = str(out / (kind+'.webp'))
bpy.ops.render.render(write_still=True)
