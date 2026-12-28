"""Offline light transport for a laid-out scene, path traced by Cycles on our own geometry.

blender -b --factory-startup --python tools/gen/gi.py -- bake [scale] [quality]     light volume -> public/gen/gi.bin/json
blender -b --factory-startup --python tools/gen/gi.py -- segments [quality] [kind ...]   one volume per stretch of the endless line -> public/gen/gi/
blender -b --factory-startup --python tools/gen/gi.py -- ref cam[,cam] [spp]        reference render -> shots/ref_<cam>.png

Volume content per probe: irradiance along six axes plus sky visibility, and for the haze the mean in-scatter and sun visibility.
"""
import json, os, struct, sys, time
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
from kit.export import ROOT, cycles
from kit.bc import bc7_decode

GEN = os.path.join(ROOT, 'public', 'gen')
SUN_POWER = 3.1                                       # matches the runtime sun intensity
LO, HI = np.array([-15.5, -.75, -150.]), np.array([20.5, 13.25, 18.])
T0 = time.time()
say = lambda *a: print(f'GI {time.time() - T0:6.1f}s', *a, flush=True)
srgb = lambda c: np.where(np.asarray(c, float) <= .04045, np.asarray(c, float) / 12.92, ((np.asarray(c, float) + .055) / 1.055) ** 2.4)
B = lambda p: np.stack([p[..., 0], -p[..., 2], p[..., 1]], -1)      # game space to Blender space


def read_glb(path):
    d = open(path, 'rb').read()
    n = struct.unpack('<I', d[12:16])[0]
    js, o = json.loads(d[20:20 + n]), 28 + n

    def acc(i):
        a = js['accessors'][i]
        v = js['bufferViews'][a['bufferView']]
        c = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}[a['type']]
        t = np.dtype({5126: '<f4', 5125: '<u4', 5122: '<i2', 5121: 'u1', 5123: '<u2'}[a['componentType']])
        k = v.get('byteStride', c * t.itemsize) // t.itemsize
        return np.frombuffer(d, t, a['count'] * k, o + v['byteOffset']).reshape(-1, k)[:, :c]
    return [[(js['materials'][p['material']]['name'], acc(p['attributes']['POSITION']), acc(p['indices']).reshape(-1, 3), acc(p['attributes']['NORMAL'])[:, :3] / 32767.) for p in m['primitives']] for m in js['meshes']]


def mean_colour(name, cache={}):
    if name not in cache:
        m = json.load(open(f'{GEN}/tex/{name}.json'))
        with open(f'{GEN}/tex/{name}.bin', 'rb') as f:
            f.seek(m['chunks']['n'] - 16)
            cache[name] = srgb(np.asarray(bc7_decode(np.frombuffer(f.read(16), 'u1'), 4, 4)).reshape(-1, 4)[:, :3].astype(float).mean(0) / (255. if True else 1))
    return cache[name]


class Scene:
    def __init__(self, lod=9, layout=None):
        bpy.ops.wm.read_factory_settings(use_empty=True)
        self.sc = cycles(32)
        c = self.sc.cycles
        c.max_bounces, c.diffuse_bounces, c.glossy_bounces, c.transmission_bounces = 5, 5, 2, 0
        c.sample_clamp_indirect = 8
        c.caustics_reflective = c.caustics_refractive = False
        c.use_fast_gi = False
        d = json.load(open(os.path.join(ROOT, 'shots', 'bake-inputs.json')))
        self.data = d
        self.knobs = {}
        self.mats = {k: self.material(k, v) for k, v in d['materials'].items()}
        meshes = {}
        col = bpy.context.collection
        for i, it in enumerate(layout or d['layout']):
            a = it['a']
            if a.startswith(('grass', 'weed', 'ballast', 'cone', 'feeder', 'catenary')) and lod > 3:
                continue
            if a not in meshes:
                meshes[a] = self.mesh(a, lod)
            ob = bpy.data.objects.new(f'{a}.{i}', meshes[a])
            k, ry = it['k'], it['r'][1]
            ob.location = B(np.array(it['p'], float))
            ob.rotation_euler = (0, 0, ry)
            ob.scale = (k,) * 3
            col.objects.link(ob)
        self.world()
        s = json.load(open(f'{GEN}/sky.json'))
        L = bpy.data.lights.new('sun', 'SUN')
        L.color, L.energy, L.angle = s['sunColor'], SUN_POWER, np.radians(1.2)
        self.sun = bpy.data.objects.new('sun', L)
        import mathutils
        self.sundir = np.array(s['sun'])
        self.sun.rotation_euler = mathutils.Vector(B(self.sundir)).to_track_quat('Z', 'Y').to_euler()
        col.objects.link(self.sun)
        say(len(bpy.data.objects), 'objects', len(meshes), 'meshes')

    def material(self, name, b):
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        t, L = m.node_tree, m.node_tree.links
        t.nodes.clear()
        if 'color' in b:
            c = srgb(b['color'])
        else:
            c = mean_colour(b['base']).copy()
            tint = np.mean([srgb(p) for p in b['palette']], 0) if b.get('palette') else srgb(b['tint']) if b.get('tint') else 1
            c = c * tint * .85                       # weathering darkens the clean recipe by about this much
        self.mean = c
        out = t.nodes.new('ShaderNodeOutputMaterial')
        dif = t.nodes.new('ShaderNodeBsdfDiffuse')
        dif.inputs[0].default_value = (*np.clip(c, 0, .9), 1)
        add = t.nodes.new('ShaderNodeAddShader')
        em = t.nodes.new('ShaderNodeEmission')
        back = t.nodes.new('ShaderNodeEmission')
        back.inputs[0].default_value = (1, 0, 0, 1)
        geo = t.nodes.new('ShaderNodeNewGeometry')
        mul = t.nodes.new('ShaderNodeMath')
        mul.operation = 'MULTIPLY'
        mul.inputs[1].default_value = 0
        add2 = t.nodes.new('ShaderNodeAddShader')
        em.inputs[0].default_value = (*srgb(b.get('emit', [0, 0, 0])), 1)
        em.inputs[1].default_value = b.get('power', 0)
        L.new(geo.outputs['Backfacing'], mul.inputs[0])
        L.new(mul.outputs[0], back.inputs[1])
        for a, x, y in ((add, dif, em), (add2, add, back)):
            L.new(x.outputs[0], a.inputs[0])
            L.new(y.outputs[0], a.inputs[1])
        L.new(add2.outputs[0], out.inputs[0])
        self.knobs[name] = (dif, tuple(dif.inputs[0].default_value), em, b.get('power', 0), mul, bool(b.get('twoSided')))
        return m

    def mode(self, emit=0., albedo=1., back=0.):
        for d, c, e, p, k, two in self.knobs.values():
            d.inputs[0].default_value = (c[0] * albedo, c[1] * albedo, c[2] * albedo, 1)
            e.inputs[1].default_value = p * emit
            k.inputs[1].default_value = 0 if two else back

    def mesh(self, a, lod):
        prims = read_glb(f'{GEN}/mesh/{a}.glb')
        prims = prims[min(lod, len(prims) - 1)]
        off = np.cumsum([0] + [len(p[1]) for p in prims])
        pos = B(np.concatenate([p[1] for p in prims]))
        tri = np.concatenate([p[2].astype(np.int64) + o for p, o in zip(prims, off)])
        me = bpy.data.meshes.new(a)
        me.vertices.add(len(pos))
        me.vertices.foreach_set('co', pos.astype(np.float32).ravel())
        me.loops.add(tri.size)
        me.loops.foreach_set('vertex_index', tri.ravel().astype(np.int32))
        me.polygons.add(len(tri))
        me.polygons.foreach_set('loop_start', np.arange(0, tri.size, 3, dtype=np.int32))
        me.polygons.foreach_set('material_index', np.concatenate([np.full(len(p[2]), i, np.int32) for i, p in enumerate(prims)]))
        for p in prims:
            me.materials.append(self.mats[p[0]])
        me.update(calc_edges=True)
        if lod < 3:
            me.normals_split_custom_set_from_vertices(B(np.concatenate([p[3] for p in prims])))
        return me

    def world(self):
        s = json.load(open(f'{GEN}/sky.json'))
        q = np.fromfile(f'{GEN}/sky.bin', '<u4').reshape(s['h'], s['w'])
        e = np.exp2((q >> 27).astype(np.float32) - 24)
        px = np.stack([(q & 511) * e, (q >> 9 & 511) * e, (q >> 18 & 511) * e, np.ones_like(e)], -1)
        px = px.reshape(s['h'] // 4, 4, s['w'] // 4, 4, 4).mean((1, 3)) if s['w'] > 1024 else px
        im = bpy.data.images.new('sky', px.shape[1], px.shape[0], float_buffer=True, is_data=True)
        im.pixels.foreach_set(px.astype(np.float32).ravel())
        im.pack()
        w = self.sc.world = bpy.data.worlds.new('w')
        w.use_nodes = True
        t = w.node_tree
        t.nodes.clear()
        out, self.bg = t.nodes.new('ShaderNodeOutputWorld'), t.nodes.new('ShaderNodeBackground')
        self.env = t.nodes.new('ShaderNodeTexEnvironment')
        self.env.image = im
        t.links.new(self.env.outputs[0], self.bg.inputs[0])
        t.links.new(self.bg.outputs[0], out.inputs[0])

    def sky(self, strength, flat=None):
        t = self.sc.world.node_tree
        for l in list(self.bg.inputs[0].links):
            t.links.remove(l)
        if flat:
            self.bg.inputs[0].default_value = (*flat, 1)
        else:
            t.links.new(self.env.outputs[0], self.bg.inputs[0])
        self.bg.inputs[1].default_value = strength


AXES = [(0, 1), (0, -1), (1, 1), (1, -1), (2, 1), (2, -1)]


def probe_mesh(X):
    """One 1 mm triangle per probe and axis. Each corner is an independent estimate, so spp counts three times.

    Tiny on purpose: joined-up sheets are cheaper to store, but every ray would have to cross and reject all of them.
    """
    P = np.stack(np.meshgrid(*X, indexing='ij'), -1).reshape(-1, 3)
    V = []
    for axis, sign in AXES:
        o = np.zeros((3, 3))
        a, b = (axis + 1) % 3, (axis + 2) % 3
        o[1, a if sign > 0 else b] = o[2, b if sign > 0 else a] = .001
        V.append(P[:, None] + o[None])
    V = B(np.concatenate(V)).reshape(-1, 3).astype(np.float32)
    me = bpy.data.meshes.new('probes')
    me.vertices.add(len(V))
    me.vertices.foreach_set('co', V.ravel())
    me.loops.add(len(V))
    me.loops.foreach_set('vertex_index', np.arange(len(V), dtype=np.int32))
    me.polygons.add(len(V) // 3)
    me.polygons.foreach_set('loop_start', np.arange(0, len(V), 3, dtype=np.int32))
    me.update(calc_edges=True)
    me.color_attributes.active_color = me.color_attributes.new('v', 'FLOAT_COLOR', 'POINT')
    me.materials.append(bpy.data.materials.new('probe'))
    ob = bpy.data.objects.new('probes', me)
    bpy.context.collection.objects.link(ob)
    for k in ('camera', 'diffuse', 'glossy', 'transmission', 'volume_scatter', 'shadow'):
        setattr(ob, 'visible_' + k, False)
    return ob


def dilate(v, ok, rounds=6):
    """Fill probes buried in solids from their valid neighbours so interpolation never drags darkness through walls."""
    ok = ok.copy()
    for _ in range(rounds):
        acc, w = np.zeros_like(v), np.zeros(ok.shape)
        for ax in range(3):
            for s in (1, -1):
                o = np.roll(ok, s, ax).astype(float)
                sl = [slice(None)] * 3
                sl[ax] = 0 if s == 1 else -1
                o[tuple(sl)] = 0
                acc += np.roll(v, s, ax) * o[..., None]
                w += o
        new = ~ok & (w > 0)
        v[new] = acc[new] / w[new][:, None]
        ok |= new
    return v


SEG_LO, SEG_HI, SEG_N, SEG_LAP = (-15.5, -.75, -76.5), (20.5, 13.25, 4.5), (39, 20, 90), 5     # 0.9 m slices, five of them beyond each end


def segments(quality=.6, *kinds):
    global LO, HI
    LO, HI = np.array(SEG_LO), np.array(SEG_HI)
    d = json.load(open(os.path.join(ROOT, 'shots', 'bake-inputs.json')))['segments']
    os.makedirs(f'{GEN}/gi', exist_ok=True)
    for k in kinds or d:
        say('---', k)
        bake(1, quality, k, d[k])
    with open(f'{GEN}/gi/segments.json', 'w') as f:
        json.dump(dict(res=SEG_N, lap=SEG_LAP, min=SEG_LO, max=SEG_HI, kinds=list(d)), f)


def bake(scale=1.0, quality=1.0, name=None, layout=None):
    S = Scene(layout=layout)
    n = np.array(SEG_N) if name else np.maximum(4, np.round(np.array([56, 28, 265]) * scale)).astype(int)
    cell = (HI - LO) / n
    X = [LO[i] + cell[i] * (np.arange(n[i]) + .5) for i in range(3)]
    sc = S.sc
    spp = lambda k: max(2, int(k * quality / 3))
    ob = probe_mesh(X)
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    buf = np.empty(int(n.prod()) * 6 * 3 * 4, np.float32)
    R = {}

    def run(name, passes, samples):
        sc.cycles.samples = samples
        bpy.ops.object.bake(type='DIFFUSE', pass_filter=passes, target='VERTEX_COLORS')
        ob.data.color_attributes['v'].data.foreach_get('color', buf)
        v = buf.reshape(6, *n, 3, 4)[..., :3].mean(-2)
        if name == 'direct':
            R[name] = v[2]
        else:
            R.update({f'{name}{i}': v[i] for i in range(6)})
        say(name, samples, 'spp, mean', v.mean((1, 2, 3, 4)).round(4))
    S.sun.hide_render = True
    S.mode()
    S.sky(1)
    run('sky', {'DIRECT', 'INDIRECT'}, spp(64))
    S.sky(0)
    S.mode(emit=1)
    run('lamp', {'DIRECT', 'INDIRECT'}, spp(96))
    S.mode(albedo=0, back=1)
    S.sky(1, (0, 1, 0))
    run('vis', {'DIRECT', 'INDIRECT'}, spp(32))
    S.mode()
    S.sky(0)
    S.sun.hide_render = False
    run('sun', {'INDIRECT'}, spp(64))
    run('direct', {'DIRECT'}, spp(32))
    R['sundir'] = S.sundir
    if name:
        return compose(raw=dict(n=n, **R), name=name)
    np.savez(os.path.join(ROOT, 'shots', 'gi_raw.npz'), n=n, **R)
    compose()


def compose(sky=1.0, sun=1.0, lamp=1.6, raw=None, name=None):
    d = raw or np.load(os.path.join(ROOT, 'shots', 'gi_raw.npz'))
    n = d['n']
    back = np.mean([d[f'vis{i}'][..., 0] for i in range(6)], 0)
    ok = back < .22
    cube = []
    for i in range(6):
        e = np.pi * (d[f'sky{i}'] * sky + d[f'sun{i}'] * sun + d[f'lamp{i}'] * lamp)
        v = np.concatenate([e, d[f'vis{i}'][..., 1:2].clip(0, 1)], -1)
        cube.append(dilate(v, ok))
    s = json.load(open(f'{GEN}/sky.json'))
    vis = d['direct'].sum(-1, keepdims=True) / (SUN_POWER * sum(s['sunColor']) * d['sundir'][1] / np.pi)
    fog = dilate(np.concatenate([sum(c[..., :3] for c in cube) / 6, vis.clip(0, 1)], -1), ok)
    order = lambda v: v.transpose(2, 1, 0, 3)           # x fastest, then y, then z
    if name:
        # Slice after slice along the line, so that the game can hand them to the card as they are: six directions one above the other, then the haze.
        with open(f'{GEN}/gi/{name}.bin', 'wb') as f:
            f.write(np.concatenate([order(c) for c in cube], 1).astype('<f2').tobytes())
            f.write(np.ascontiguousarray(order(fog)).astype('<f2').tobytes())
        return say(name, 'buried', f'{1 - ok.mean():.2f}', 'mean up', cube[2][..., :3].mean().round(3), 'sun visible', f'{vis.mean():.2f}')
    with open(f'{GEN}/gi.bin', 'wb') as f:
        for c in cube + [fog]:
            f.write(np.ascontiguousarray(order(c)).astype('<f2').tobytes())
    json.dump(dict(res=[int(x) for x in n], min=LO.tolist(), max=HI.tolist()), open(f'{GEN}/gi.json', 'w'))
    say('probes', int(n.prod()), 'buried', f'{1 - ok.mean():.2f}', 'mean up', cube[2][..., :3].mean().round(3), 'sun visible', f'{vis.mean():.2f}')


def reference(cams, spp=128, w=1280, h=720):
    S = Scene(lod=1)
    S.mode(emit=1)
    sc = S.sc
    sc.cycles.samples = spp
    sc.cycles.use_denoising = True
    sc.cycles.time_limit = 45                         # seconds per view: this runs on the CPU with older drivers
    sc.render.resolution_x, sc.render.resolution_y = w, h
    sc.view_settings.view_transform = 'AgX'
    cd = bpy.data.cameras.new('c')
    cam = sc.camera = bpy.data.objects.new('c', cd)
    bpy.context.collection.objects.link(cam)
    import mathutils
    for name in cams:
        c = S.data['cameras'][name]
        p, t = B(np.array(c['p'], float)), B(np.array(c['t'], float))
        cd.sensor_fit = 'VERTICAL'
        cd.angle = np.radians(c['fov'])
        cd.clip_start = .05
        cam.location = p
        cam.rotation_euler = mathutils.Vector(t - p).to_track_quat('-Z', 'Y').to_euler()
        sc.render.filepath = os.path.join(ROOT, 'shots', f'ref_{name}.png')
        bpy.ops.render.render(write_still=True)
        say('reference', name)


if __name__ == '__main__':
    a = sys.argv[sys.argv.index('--') + 1:]
    if a[0] == 'compose':
        compose(*map(float, a[1:]))
    elif a[0] == 'segments':
        segments(*map(float, a[1:2]), *a[2:])
    elif a[0] == 'bake':
        bake(*map(float, a[1:]))
    else:
        reference(a[1].split(','), *map(int, a[2:]))
