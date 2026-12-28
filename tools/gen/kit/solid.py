"""Solid modelling: booleans, subdivision, displacement, bevels and Geometry Nodes, handed back to the mesh kit with everything its shaders need.

    wall = block((4.5, 6, .9), (0, 3, -.45)).cut(extrude(arch, .7, (0, 0, 0)))
    wall.into(m, 'brick', bevel=.012)

A Solid is a closed Blender mesh in kit space. Operations return the solid itself, so they chain. `into` bevels the hard edges, keeps the
faces flat, and works out normals, UVs in metres and distances to the real edges.

`simplify` derives a level of detail for a viewing distance from any finished Mesh.
"""
import numpy as np
from .mesh import FAR, F, Mesh, _ccw, _edge_dist, _fill_face, _nz, frame, rot

PIXEL = .0009       # height of one pixel on a 1080-line picture at a distance of 1 m


def _bm(V, faces):
    import bpy
    me = bpy.data.meshes.new('s')
    me.from_pydata([tuple(map(float, v)) for v in V], [], [tuple(map(int, f)) for f in faces])
    me.update()
    return me


class Solid:
    def __init__(self, V, faces, pos=(0, 0, 0), r=None):
        V = np.asarray(V, float) @ (np.eye(3) if r is None else r).T + np.asarray(pos, float)
        if r is not None and np.linalg.det(r) < 0:
            faces = [f[::-1] for f in faces]
        self.me = _bm(V, faces)

    # -- plumbing -----------------------------------------------------------------------------------------------
    def _object(self, me=None):
        import bpy
        ob = bpy.data.objects.new('s', me or self.me)
        bpy.context.scene.collection.objects.link(ob)
        return ob

    def _modify(self, kind, objects=(), **props):
        """Apply one Blender modifier."""
        import bpy
        ob = self._object()
        mod = ob.modifiers.new('m', kind)
        for k, v in props.items():
            setattr(mod, k, v)
        me = bpy.data.meshes.new_from_object(ob.evaluated_get(bpy.context.evaluated_depsgraph_get()))
        for o in (ob, *objects):
            bpy.data.objects.remove(o)
        self.me = me
        return self

    def _edit(self, fn):
        import bmesh
        bm = bmesh.new()
        bm.from_mesh(self.me)
        fn(bmesh, bm)
        bm.to_mesh(self.me)
        bm.free()
        return self

    @property
    def points(self):
        v = np.empty(len(self.me.vertices) * 3, np.float32)
        self.me.vertices.foreach_get('co', v)
        return v.reshape(-1, 3).astype(float)

    @points.setter
    def points(self, p):
        self.me.vertices.foreach_set('co', np.asarray(p, np.float32).ravel())
        self.me.update()

    @property
    def normals(self):
        v = np.empty(len(self.me.vertices) * 3, np.float32)
        self.me.vertex_normals.foreach_get('vector', v)
        return v.reshape(-1, 3).astype(float)

    # -- operations ---------------------------------------------------------------------------------------------
    def _boolean(self, others, op):
        for o in others:
            b = o._object()
            self._modify('BOOLEAN', (b,), operation=op, solver='EXACT', object=b)
        return self

    def cut(self, *others):
        return self._boolean(others, 'DIFFERENCE')

    def join(self, *others):
        return self._boolean(others, 'UNION')

    def common(self, *others):
        return self._boolean(others, 'INTERSECT')

    def subdivide(self, levels=2, crease=None):
        """Catmull-Clark. Edges sharper than `crease` degrees keep a fairly tight corner."""
        if crease is not None:
            def mark(bmesh, bm):
                lay = bm.edges.layers.float.get('crease_edge') or bm.edges.layers.float.new('crease_edge')
                for e in bm.edges:
                    e[lay] = .75 if len(e.link_faces) == 2 and np.degrees(e.calc_face_angle()) > crease else 0
            self._edit(mark)
        return self._modify('SUBSURF', levels=levels, render_levels=levels)

    def split(self, size):
        """Cut long edges until none is longer than size, for displacement."""
        def go(bmesh, bm):
            bmesh.ops.triangulate(bm, faces=bm.faces)
            for _ in range(8):
                e = [e for e in bm.edges if e.calc_length() > size]
                if not e:
                    break
                bmesh.ops.subdivide_edges(bm, edges=e, cuts=1)
                bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
        return self._edit(go)

    def displace(self, fn):
        """fn(points, normals) -> metres to move along the normal, or an (n, 3) offset."""
        p, n = self.points, self.normals
        d = np.asarray(fn(p, n), float)
        self.points = p + (n * d[:, None] if d.ndim == 1 else d)
        return self

    def move(self, pos=(0, 0, 0), r=None):
        self.points = self.points @ (np.eye(3) if r is None else r).T + np.asarray(pos, float)
        return self

    def copy(self):
        s = object.__new__(Solid)
        s.me = self.me.copy()
        return s

    # -- result -------------------------------------------------------------------------------------------------
    def into(self, m, mat, bevel=.004, smooth=30, fill=True, col=None, drop=None, **kw):
        """Add to a Mesh. bevel=0 for soft, organic shapes; edges sharper than `smooth` degrees are kept hard.

        col: as in Mesh.add, or a function of points and normals. drop: function of face centres and normals, true for faces nobody can see.
        """
        me = self.me
        if bevel:
            self._edit(lambda bmesh, bm: (bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5),
                                          bmesh.ops.dissolve_limit(bm, angle_limit=np.radians(.3), verts=bm.verts, edges=bm.edges, delimit={'NORMAL'})))
            me.shade_smooth()
            me.set_sharp_from_angle(angle=np.radians(smooth))
            keep = self.me
            keep.materials.clear()
            import bpy
            for i in range(2):
                keep.materials.append(bpy.data.materials.get(f'k{i}') or bpy.data.materials.new(f'k{i}'))
            self._modify('BEVEL', width=bevel, segments=1, limit_method='ANGLE', angle_limit=np.radians(smooth), harden_normals=True, material=1, use_clamp_overlap=True, miter_outer='MITER_SHARP')
            me = self.me
        else:
            me.shade_smooth()
            me.set_sharp_from_angle(angle=np.radians(smooth))
        nl, nf = len(me.loops), len(me.polygons)
        V = self.points
        lv, start, total, mi = (np.empty(k, np.int32) for k in (nl, nf, nf, nf))
        me.loops.foreach_get('vertex_index', lv)
        me.polygons.foreach_get('loop_start', start)
        me.polygons.foreach_get('loop_total', total)
        me.polygons.foreach_get('material_index', mi)
        cn, fn = np.empty(nl * 3, np.float32), np.empty(nf * 3, np.float32)
        me.corner_normals.foreach_get('vector', cn)
        me.polygon_normals.foreach_get('vector', fn)
        cn, fn = cn.reshape(-1, 3), fn.reshape(-1, 3)
        chamfer = (mi == 1) if bevel else np.zeros(nf, bool)
        # A face is flat when all its corners shade like the face itself.
        off = np.zeros(nf)
        np.maximum.at(off, np.repeat(np.arange(nf), total), 1 - (cn * np.repeat(fn, total, 0)).sum(1))
        flat = (off < 2e-3) & ~chamfer & bool(bevel) & fill
        P, N, E, T, A = [], [], [], [], []

        def put(p, n, e, t, axis=None):
            b = sum(len(x) for x in P)
            P.append(p), N.append(n), E.append(e), T.append(np.asarray(t, int).reshape(-1, 3) + b), A.append(np.abs(n).argmax(1) if axis is None else axis)
        for g in _flat_groups(lv, start, total, fn, flat):
            n = fn[g[0]]
            loops3 = _outline(g, lv, start, total)
            R = frame(n)                                                     # local z is the normal
            if loops3 is None:
                flat[g] = False
                continue
            o = V[loops3[0][0]]
            loops = [((V[lp] - o) @ R)[:, :2] for lp in loops3]
            pts, tris, de = _fill_face(loops)
            if not len(tris):
                flat[g] = False
                continue
            e = np.full((len(pts), 4), FAR, F)
            e[:, 0] = de
            put(np.c_[pts, np.zeros(len(pts))] @ R.T + o, np.tile(n, (len(pts), 1)), e, tris)
        rest = np.nonzero(~flat)[0]
        if len(rest):
            me.calc_loop_triangles()
            nt = len(me.loop_triangles)
            tl, tp = np.empty(nt * 3, np.int32), np.empty(nt, np.int32)
            me.loop_triangles.foreach_get('loops', tl)
            me.loop_triangles.foreach_get('polygon_index', tp)
            tl = tl.reshape(-1, 3)[~flat[tp]]
            soft = ~chamfer[tp[~flat[tp]]]
            q = V[lv[tl]]
            ax = np.abs(np.cross(q[:, 1] - q[:, 0], q[:, 2] - q[:, 0])).argmax(1)              # one projection per triangle, or the texture smears
            key = np.round(np.c_[lv[tl.ravel()], cn[tl.ravel()] * 50, np.repeat(soft, 3), np.repeat(ax, 3)]).astype(int)
            uq, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
            src = tl.ravel()[first]
            e = np.full((len(uq), 4), FAR, F)
            e[uq[:, 4] == 0, 0] = 0
            put(V[lv[src]], cn[src], e, inv.reshape(-1, 3), uq[:, 5])
        P, N, E, T, A = (np.concatenate(x) for x in (P, N, E, T, A))
        bad = (T[:, 0] == T[:, 1]) | (T[:, 1] == T[:, 2]) | (T[:, 0] == T[:, 2])
        T = T[~bad]
        if drop:
            fn = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]])
            T = T[~drop(P[T].mean(1), fn / np.maximum(np.linalg.norm(fn, axis=1, keepdims=True), 1e-12))]
        return m.add(P, N, box_uv(P, N, A) + m.rng.random(2) * 7, T, mat, E, col=col(P, N) if callable(col) else col, **kw)


def _flat_groups(lv, start, total, fn, flat):
    """Coplanar flat faces that touch, as lists of face indices."""
    edge = {}
    parent = list(range(len(start)))

    def root(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i
    for f in np.nonzero(flat)[0]:
        c = lv[start[f]:start[f] + total[f]]
        for a, b in zip(c, np.roll(c, -1)):
            k = (min(a, b), max(a, b))
            g = edge.setdefault(k, f)
            if g != f and fn[f] @ fn[g] > .99999:
                parent[root(f)] = root(g)
    out = {}
    for f in np.nonzero(flat)[0]:
        out.setdefault(root(f), []).append(f)
    return out.values()


def _outline(faces, lv, start, total):
    """Boundary loops of a group of faces, or None where it touches itself in a point."""
    he = set()
    for f in faces:
        c = lv[start[f]:start[f] + total[f]]
        he |= set(zip(c.tolist(), np.roll(c, -1).tolist()))
    nxt = {}
    for a, b in he:
        if (b, a) not in he:
            if a in nxt:
                return None
            nxt[a] = b
    loops = []
    while nxt:
        a, lp = next(iter(nxt)), []
        while a in nxt:
            lp.append(a)
            a = nxt.pop(a)
        loops.append(lp)
    return sorted(loops, key=len)[::-1]


def box_uv(P, N, ax=None):
    """Metres, projected along the main axis of the normal, with V upright on walls; the same convention as Mesh.box."""
    ax = np.abs(N).argmax(1) if ax is None else ax
    sg = np.where(np.take_along_axis(N, ax[:, None], 1)[:, 0] < 0, -1, 1)
    U = np.stack([-sg * P[:, 2], P[:, 1]], 1)
    U[ax == 1] = np.stack([P[:, 0], -sg * P[:, 2]], 1)[ax == 1]
    U[ax == 2] = np.stack([sg * P[:, 0], P[:, 1]], 1)[ax == 2]
    return U


# -- primitives ---------------------------------------------------------------------------------------------------------
def block(size, pos=(0, 0, 0), r=None):
    s = np.asarray(size, float) / 2
    V = [(x, y, z) for x in (-s[0], s[0]) for y in (-s[1], s[1]) for z in (-s[2], s[2])]
    return Solid(V, [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)], pos, r)


def extrude(prof, length, pos=(0, 0, 0), r=None):
    """Closed XY profile run along Z, centred."""
    p = _ccw(np.asarray(prof, float))
    n = len(p)
    V = np.concatenate([np.c_[p, np.full(n, z)] for z in (-length / 2, length / 2)])
    return Solid(V, [tuple(range(n))[::-1], tuple(range(n, 2 * n))] + [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)], pos, r)


def drum(rad, h, pos=(0, 0, 0), axis='y', seg=24):
    a = np.arange(seg) * 2 * np.pi / seg
    return extrude(np.stack([rad * np.cos(a), rad * np.sin(a)], 1), h, pos, {'z': None, 'x': rot('y', 90), 'y': rot('x', 90)}[axis])


def hull(points):
    """Convex hull."""
    import bmesh
    bm = bmesh.new()
    for q in points:
        bm.verts.new(q)
    bmesh.ops.convex_hull(bm, input=bm.verts)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.verts.index_update()
    V, T = [tuple(v.co) for v in bm.verts], [tuple(v.index for v in f.verts) for f in bm.faces]
    bm.free()
    return Solid(V, T)


# -- Geometry Nodes -----------------------------------------------------------------------------------------------------
class Nodes:
    """Builds a Geometry Nodes tree in code. Each call adds a node; sockets are named, spaces written as underscores.

        g = Nodes()
        p = g('DistributePointsOnFaces', distribute_method='POISSON', Mesh=g.input, Distance_Min=.04)
        i = g('InstanceOnPoints', Points=p['Points'], Instance=g.object(rock), Rotation=p['Rotation'])
        arrays = g.run(ground, g('RealizeInstances', Geometry=i))
    """

    def __init__(self):
        import bpy
        self.t = bpy.data.node_groups.new('g', 'GeometryNodeTree')
        for d in ('INPUT', 'OUTPUT'):
            self.t.interface.new_socket('Geometry', in_out=d, socket_type='NodeSocketGeometry')
        self.input = _Node(self.t.nodes.new('NodeGroupInput'))
        self.made = []

    def __call__(self, kind, **kw):
        n = self.t.nodes.new(kind if kind.startswith(('Shader', 'Function')) else 'GeometryNode' + kind)
        given = {}
        for k, v in kw.items():
            if hasattr(n, k) and k[0].islower():
                setattr(n, k, v)                                             # options first, they decide which sockets exist
            else:
                given[k] = v
        for k, v in given.items():
            name, _, i = k.partition('__')                                   # Value__1 is the second enabled socket called Value
            s = [s for s in n.inputs if s.enabled and s.name == name.replace('_', ' ')]
            if not s:
                raise KeyError(f'{kind} has no input "{name}"; it has {[s.name for s in n.inputs if s.enabled]}')
            s = s[int(i or 0)]
            if isinstance(v, (_Node, _Out)):
                self.t.links.new(v.socket, s)
            else:
                s.default_value = v
        return _Node(n)

    def math(self, op, a, b=0.0):
        return self('ShaderNodeMath', operation=op, Value__0=a, Value__1=b)

    def object(self, solids):
        """Solids as pickable instances."""
        import bpy
        c = bpy.data.collections.new('pick')
        for i, s in enumerate(solids):
            ob = bpy.data.objects.new(f'{i:03d}', s.me)
            c.objects.link(ob)
            self.made.append(ob)
        return self('CollectionInfo', Collection=c, Separate_Children=True, Reset_Children=True)

    def run(self, solid, result, attributes=()):
        """Evaluate on a solid. Returns the resulting Solid and the named point attributes as arrays."""
        import bpy
        out = self.t.nodes.new('NodeGroupOutput')
        self.t.links.new(result.socket, out.inputs[0])
        ob = solid._object()
        ob.modifiers.new('g', 'NODES').node_group = self.t
        me = bpy.data.meshes.new_from_object(ob.evaluated_get(bpy.context.evaluated_depsgraph_get()))
        for o in (ob, *self.made):
            bpy.data.objects.remove(o)
        s = object.__new__(Solid)
        s.me = me
        got = []
        for a in attributes:
            v = np.empty(len(me.vertices), np.float32)
            me.attributes[a].data.foreach_get('value', v)
            got.append(v)
        return (s, *got)


class _Out:
    def __init__(self, socket):
        self.socket = socket


class _Node:
    def __init__(self, n):
        self.n = n

    @property
    def socket(self):
        return next(s for s in self.n.outputs if s.enabled)

    def __getitem__(self, name):
        return _Out(next(s for s in self.n.outputs if s.enabled and s.name == name))


# -- automatic levels of detail -----------------------------------------------------------------------------------------
def simplify(mesh, distance):
    """What is left of a Mesh when seen from a distance: parts below a pixel go, and vertices closer than about a pixel close up.

    Vertices move but keep their own normal, colour and edge distances, so a chamfered box ends up as a plain box that still shades flat, and
    a thin-walled tube loses segments. Because the move depends on position alone, no cracks open inside a part.
    """
    px = PIXEL * distance
    out = Mesh()
    for p in mesh.parts:
        e = np.sort(np.ptp(p['pos'], axis=0))[::-1]
        if e[0] < 1.6 * px or e[1] < .3 * px:
            continue
        if p['mat'].startswith('decal') or p['mat'] == 'screenlight':
            # Lettering is unreadable once its strokes merge: it stays whole while they are visible, then goes.
            v = p['pos'][p['tri']]
            if np.median(np.linalg.norm(v - np.roll(v, 1, 1), axis=2).min(1)) > .4 * px:
                out.parts.append(p)
            continue
        q = _thin_out(_close_up(p, px * .8), px * 14, px * .6)
        if len(q['tri']):
            out.parts.append(q)
    return out


def _close_up(p, r):
    from mathutils.kdtree import KDTree
    u, inv = np.unique(np.round(p['pos'], 5), axis=0, return_inverse=True)
    inv = inv.ravel()
    kd = KDTree(len(u))
    for i, v in enumerate(u):
        kd.insert(v, i)
    kd.balance()
    # Outermost points first, so that corners stay where they are and the shape does not shrink.
    lead = np.full(len(u), -1)
    for i in np.argsort(-np.linalg.norm(u - u.mean(0), axis=1), kind='stable'):
        if lead[i] < 0:
            for _, j, _ in kd.find_range(u[i], r):
                if lead[j] < 0:
                    lead[j] = i
    at = lead[inv]
    t = at[p['tri']]
    keep = (t[:, 0] != t[:, 1]) & (t[:, 1] != t[:, 2]) & (t[:, 0] != t[:, 2])
    pos = u[at].astype(F)
    tri = p['tri'][keep]
    if not len(tri):
        return dict(p, tri=tri)
    c = np.cross(pos[tri[:, 1]] - pos[tri[:, 0]], pos[tri[:, 2]] - pos[tri[:, 0]])
    ok = np.linalg.norm(c, axis=1) > 1e-9
    # A sliver that turned over while its corners moved would show as a dark speck.
    ok &= (c * p['nrm'][tri].sum(1)).sum(1) > 0
    tri = tri[ok]
    # Corners that now agree in place and direction become one.
    key = np.c_[at, np.round(p['nrm'] * 3)].astype(int)
    _, first, same = np.unique(key, axis=0, return_index=True, return_inverse=True)
    tri = first[same.ravel()][tri]
    tri = tri[(tri[:, 0] != tri[:, 1]) & (tri[:, 1] != tri[:, 2]) & (tri[:, 0] != tri[:, 2])]
    tri = np.unique(tri, axis=0)
    used, back = np.unique(tri, return_inverse=True)
    return dict(pos=pos[used], nrm=p['nrm'][used], uv=p['uv'][used], edge=p['edge'][used], col=p['col'][used], mat=p['mat'], tri=back.reshape(-1, 3))


def _thin_out(p, reach, slip):
    """Collapse points into a neighbour where that moves the surface by less than `slip` and turns no triangle over.

    Works on flat areas, whose inner points only carry edge distances, and on gently curved ones. Edges and open borders stay.
    """
    t = p['tri']
    if len(t) < 24:
        return p
    pos, nrm = p['pos'].astype(float), p['nrm'].astype(float)
    e = np.sort(np.concatenate([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]]), 1)
    uq, n = np.unique(e, axis=0, return_counts=True)
    free = np.zeros(len(pos), bool)
    free[t.ravel()] = True
    free[uq[n != 2].ravel()] = False
    if not free.any():
        return p
    tris = {i: tuple(x) for i, x in enumerate(t.tolist())}
    at = {}
    for i, x in tris.items():
        for v in x:
            at.setdefault(v, set()).add(i)
    moved = np.zeros(len(pos))                                               # error a point has already taken over from others
    for limit in (.35, 1.0):
        for v in np.nonzero(free)[0].tolist():
            mine = [tris[i] for i in at.get(v, ())]
            if not mine:
                continue
            near = np.array(sorted({w for x in mine for w in x if w != v}))
            d = pos[near] - pos[v]
            far = np.linalg.norm(d, axis=1)
            err = np.maximum(np.abs((d * nrm[near]).sum(1)), np.abs(d @ nrm[v])) + moved[v]
            ok = (far < reach) & (err < slip * limit) & (nrm[near] @ nrm[v] > .8)
            for w in near[ok][np.argsort(err[ok] + far[ok] * 1e-3)].tolist():
                q = np.array([[pos[w if a == v else a] for a in x] for x in mine if w not in x])
                if len(q):
                    c = np.cross(q[:, 1] - q[:, 0], q[:, 2] - q[:, 0])
                    if ((c @ nrm[v]) < .5 * np.linalg.norm(c, axis=1) + 1e-12).any():
                        continue
                for i in list(at[v]):
                    x = tris[i]
                    if w in x:
                        for a in x:
                            at[a].discard(i)
                        del tris[i]
                    else:
                        tris[i] = tuple(w if a == v else a for a in x)
                        at[w].add(i)
                at[v] = set()
                moved[w] = max(moved[w], abs((pos[w] - pos[v]) @ nrm[w]) + moved[v])
                break
    tri = np.array(list(tris.values()), int).reshape(-1, 3)
    used, back = np.unique(tri, return_inverse=True)
    return dict({k: p[k][used] for k in ('pos', 'nrm', 'uv', 'edge', 'col')}, mat=p['mat'], tri=back.reshape(-1, 3))
