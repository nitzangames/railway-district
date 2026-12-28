"""Cycles occlusion bake and GLB writer."""
import json, os, struct
import numpy as np
from .check import check

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..'))
OUT = os.path.join(ROOT, 'public', 'gen', 'mesh')
EDGE_SCALE = 64.0
FLAT = dict(trainbody=.88, traindoor=.72, trainmask=.8, stainless=.6, ashlar=.78, citybrick=.78, renderwall=.78, curtainpanel=.8, stonetrim=.6)      # occlusion floor per material


def cycles(samples=32):
    import bpy
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    p = bpy.context.preferences.addons['cycles'].preferences
    p.compute_device_type = 'CUDA'
    p.get_devices()
    for d in p.devices:
        d.use = d.type == 'CUDA'
    sc.cycles.device = 'GPU'
    sc.cycles.samples = samples
    sc.cycles.use_denoising = False
    return sc


def to_blender(name, groups, uv=False):
    """Create an object from grouped arrays. Kit space (Y up) becomes Blender space (Z up)."""
    import bpy
    pos = np.concatenate([g['pos'] for g in groups.values()])
    off = np.cumsum([0] + [len(g['pos']) for g in groups.values()])
    tri = np.concatenate([g['tri'] + o for g, o in zip(groups.values(), off)])
    me = bpy.data.meshes.new(name)
    me.vertices.add(len(pos))
    me.vertices.foreach_set('co', np.stack([pos[:, 0], -pos[:, 2], pos[:, 1]], 1).ravel())
    me.loops.add(tri.size)
    me.loops.foreach_set('vertex_index', tri.ravel().astype(np.int32))
    me.polygons.add(len(tri))
    me.polygons.foreach_set('loop_start', np.arange(0, tri.size, 3, dtype=np.int32))
    me.update(calc_edges=True)
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    return ob, me, tri


def refine(g, limit):
    """Split edges longer than limit so per-vertex occlusion has somewhere to live on long members.

    The decision depends on the edge alone, so neighbouring triangles always split alike and no cracks open.
    """
    keys = ('pos', 'nrm', 'uv', 'edge', 'col')
    for _ in range(7):
        t = g['tri']
        p = g['pos']
        e = np.stack([t, np.roll(t, -1, 1)], -1)                                  # (n, 3, 2): edge i joins corner i and i+1
        long_ = np.linalg.norm(p[e[..., 0]] - p[e[..., 1]], axis=-1) > limit
        if not long_.any():
            break
        se = np.sort(e[long_], 1)
        uq, inv = np.unique(se, axis=0, return_inverse=True)
        base = len(p)
        mid = np.full(long_.shape, -1, np.int64)
        mid[long_] = base + inv.ravel()
        for k in keys:
            g[k] = np.concatenate([g[k], (g[k][uq[:, 0]] + g[k][uq[:, 1]]) * .5]).astype(np.float32)
        c = long_.sum(1)
        out = [t[c == 0]]
        for i in range(3):
            j, k = (i + 1) % 3, (i + 2) % 3
            m = (c == 1) & long_[:, i]
            A, B, C, M = t[m, i], t[m, j], t[m, k], mid[m, i]
            out += [np.stack([A, M, C], 1), np.stack([M, B, C], 1)]
            m = (c == 2) & ~long_[:, i]
            # Corners i, j joined by the short edge; the two long edges meet at k.
            A, B, C, M, N_ = t[m, i], t[m, j], t[m, k], mid[m, j], mid[m, k]
            out += [np.stack([N_, M, C], 1), np.stack([A, B, M], 1), np.stack([A, M, N_], 1)]
        m = c == 3
        A, B, C, x, y, z = t[m, 0], t[m, 1], t[m, 2], mid[m, 0], mid[m, 1], mid[m, 2]
        out += [np.stack(q, 1) for q in ((A, x, z), (x, B, y), (z, y, C), (x, y, z))]
        g['tri'] = np.concatenate(out)
    return g


def bake_ao(groups, dist, ground=None, samples=48):
    """Per-vertex ambient occlusion, multiplied into vertex colour R."""
    import bpy
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = cycles(samples)
    sc.world = bpy.data.worlds.new('w')
    sc.world.light_settings.distance = dist
    ob, me, tri = to_blender('ao', groups)
    nrm = np.concatenate([g['nrm'] for g in groups.values()])
    me.shade_smooth() if hasattr(me, 'shade_smooth') else None
    me.normals_split_custom_set_from_vertices(np.stack([nrm[:, 0], -nrm[:, 2], nrm[:, 1]], 1))
    at = me.color_attributes.new('ao', 'FLOAT_COLOR', 'POINT')
    me.color_attributes.active_color = at
    me.materials.append(bpy.data.materials.new('m'))
    if ground is not None:
        bpy.ops.mesh.primitive_plane_add(size=80, location=(0, 0, ground))
    bpy.ops.object.select_all(action='DESELECT')
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.bake(type='AO', target='VERTEX_COLORS')
    buf = np.empty(len(me.vertices) * 4, np.float32)
    me.color_attributes['ao'].data.foreach_get('color', buf)
    ao = buf[::4]
    o = 0
    for name, g in groups.items():
        n = len(g['pos'])
        # Broad flat panels have vertices tucked under trims; without a floor that darkness bleeds across the sheet.
        g['col'][:, 0] *= np.clip(ao[o:o + n], FLAT.get(name, 0), 1)
        o += n


def on_surface(g, step, most):
    """Points spread over the triangles, about one per step x step, with the triangle each lies on and the area it stands for."""
    a, b, c = (g['pos'][g['tri'][:, i]] for i in range(3))
    area = np.linalg.norm(np.cross(b - a, c - a), axis=1) * .5
    n = np.clip(np.ceil(area / step ** 2), 1, most).astype(int)
    t = np.repeat(np.arange(len(n)), n)
    k = np.arange(len(t)) - np.repeat(np.cumsum(n) - n, n)
    u, v = np.modf((k + .5) * .7548776662)[0], np.modf((k + .5) * .5698402910)[0]      # evenly scattered, the same every time
    over = u + v > 1
    u, v = np.where(over, 1 - u, u), np.where(over, 1 - v, v)
    return t, np.stack([1 - u - v, u, v], 1), (area / n)[t]


def match_shade(fine, coarse, step):
    """Give a coarse level the occlusion of the finest one. Its few corners sit in the darkest places, which would darken whole faces; what counts
    is how dark the detailed surface is on average around each face, so that going from one level to the other does not change the tone."""
    for name, g in coarse.items():
        f = fine.get(name)
        if f is None or not len(g['tri']):
            continue

        def cells(q, t, w, size):
            p = (q['pos'][q['tri'][t]] * w[..., None]).sum(1)
            n = (q['nrm'][q['tri'][t]] * w[..., None]).sum(1)
            ax = np.abs(n).argmax(1)
            side = ax * 2 + (n[np.arange(len(n)), ax] > 0)
            c = np.floor(p / size).astype(np.int64) + 4096
            return ((c[:, 0] * 8192 + c[:, 1]) * 8192 + c[:, 2]) * 6 + side

        ft, fw, fa = on_surface(f, step, 400)
        shade = (f['col'][f['tri'][ft], 0] * fw).sum(1)
        ct, cw, ca = on_surface(g, step, 64)
        got, open_ = np.zeros(len(ct)), np.ones(len(ct), bool)
        for size in (step * 2, step * 5, step * 14, 1e3):
            key, inv = np.unique(cells(f, ft, fw, size), return_inverse=True)
            mean = np.bincount(inv, shade * fa) / np.maximum(np.bincount(inv, fa), 1e-12)
            want = cells(g, ct[open_], cw[open_], size)
            i = np.minimum(np.searchsorted(key, want), len(key) - 1)
            hit = key[i] == want
            at = np.flatnonzero(open_)[hit]
            got[at] = mean[i[hit]]
            open_[at] = False
            if not open_.any():
                break
        got[open_] = (shade * fa).sum() / fa.sum()
        nt = len(g['tri'])
        area = np.bincount(ct, ca, nt)
        face = np.bincount(ct, got * ca, nt) / np.maximum(area, 1e-12)
        # A corner takes the mean of the faces that share it.
        v, w = g['tri'].ravel(), np.repeat(area, 3) + 1e-9
        total = np.bincount(v, w, len(g['pos']))
        new = np.bincount(v, np.repeat(face, 3) * w, len(g['pos'])) / np.maximum(total, 1e-12)
        g['col'][:, 0] = np.where(total > 0, new, g['col'][:, 0])


def write_glb(path, lods, extras=None):
    """lods: {node name: {material: arrays}}."""
    bin_, views, accs, meshes, nodes, mats = bytearray(), [], [], [], [], []

    def acc(a, ctype, typ, target, norm=False, mm=False):
        while len(bin_) % 4:
            bin_.append(0)
        a = np.ascontiguousarray(a)
        stride = a.strides[0] if a.ndim > 1 else None
        v = dict(buffer=0, byteOffset=len(bin_), byteLength=a.nbytes, target=target)
        n = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}[typ]
        if stride and stride != n * a.itemsize:
            v['byteStride'] = stride
        views.append(v)
        bin_.extend(a.tobytes())
        d = dict(bufferView=len(views) - 1, componentType=ctype, count=len(a), type=typ)
        if norm:
            d['normalized'] = True
        if mm:
            d['min'], d['max'] = a.min(0).tolist(), a.max(0).tolist()
        accs.append(d)
        return len(accs) - 1

    for name, groups in lods.items():
        prims = []
        for m, g in groups.items():
            if m not in mats:
                mats.append(m)
            nn = g['nrm'] / np.maximum(np.linalg.norm(g['nrm'], axis=1, keepdims=True), 1e-9)
            n4 = np.zeros((len(nn), 4), '<i2')
            n4[:, :3] = np.round(nn * 32767)
            attrs = dict(
                POSITION=acc(g['pos'].astype('<f4'), 5126, 'VEC3', 34962, mm=True),
                NORMAL=acc(n4, 5122, 'VEC3', 34962, True),
                TEXCOORD_0=acc(g['uv'].astype('<f4'), 5126, 'VEC2', 34962),
                COLOR_0=acc(np.round(np.clip(g['col'], 0, 1) * 255).astype('u1'), 5121, 'VEC4', 34962, True),
                _EDGE=acc(np.round(np.clip(g['edge'] / EDGE_SCALE, 0, 1) * 65535).astype('<u2'), 5123, 'VEC4', 34962, True))
            prims.append(dict(attributes=attrs, indices=acc(g['tri'].astype('<u4').ravel(), 5125, 'SCALAR', 34963), material=mats.index(m)))
        meshes.append(dict(primitives=prims, name=name))
        nodes.append(dict(mesh=len(meshes) - 1, name=name))
    js = dict(asset=dict(version='2.0', generator='railway kit'), extensionsUsed=['KHR_mesh_quantization'], extensionsRequired=['KHR_mesh_quantization'],
              scene=0, scenes=[dict(nodes=list(range(len(nodes))), extras=extras or {})], nodes=nodes, meshes=meshes, materials=[dict(name=m) for m in mats],
              accessors=accs, bufferViews=views, buffers=[dict(byteLength=len(bin_))])
    j = json.dumps(js, separators=(',', ':')).encode()
    j += b' ' * (-len(j) % 4)
    while len(bin_) % 4:
        bin_.append(0)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'wb') as f:
        f.write(struct.pack('<4sIIII', b'glTF', 2, 28 + len(j) + len(bin_), len(j), 0x4E4F534A) + j + struct.pack('<II', len(bin_), 0x004E4942) + bytes(bin_))


def save(name, lods, ao=0.6, ground=None, extras=None, refine_to=None):
    """lods: list of Mesh, highest detail first. Writes the GLB and returns what the catalogue records about it."""
    out, info = {}, []
    for i, m in enumerate(lods):
        g = m.grouped()
        if refine_to:
            for q in g.values():
                refine(q, refine_to * (1, 2, 6, 6)[i])
        if ao:
            bake_ao(g, ao, ground, 6 if os.environ.get('FAST') else (40 if i == 0 else 16))
        if i:
            match_shade(out['LOD0'], g, (.05, .06, .14, .25)[i])
        out[f'LOD{i}'] = g
        info.append(sum(len(x['tri']) for x in g.values()))
    path = os.path.join(OUT, name + '.glb')
    write_glb(path, out, extras)
    full = out['LOD0'].values()
    lo, hi = np.min([g['pos'].min(0) for g in full], 0), np.max([g['pos'].max(0) for g in full], 0)
    return dict(tris=info, min=np.round(lo, 3).tolist(), max=np.round(hi, 3).tolist(), bytes=os.path.getsize(path), materials=sorted(out['LOD0']), warnings=check(name, out, info))
