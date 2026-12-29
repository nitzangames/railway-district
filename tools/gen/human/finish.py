"""From draped sheets to parts a renderer can use: hems, linings, panel UVs in metres, seam distances, and one table of everything per point."""
import numpy as np
from kit.implicit import neighbours, vertex_normals
from .garment import rims, tris

FAR = .5


class Part:
    """One surface with one material. P: points as modelled; morphs: name -> points; seam: metres to the nearest seam and along it; col: occlusion, grime, id, extra."""

    def __init__(self, mat, P, F, W, uv, morphs=None, seam=None, col=None, N=None, morphN=None):
        n = len(P)
        self.mat, self.P, self.F, self.W, self.uv = mat, P, tris(F), W, uv
        self.morphs = morphs or {}
        self.seam = np.tile([FAR, 0.], (n, 1)) if seam is None else seam
        self.col = np.tile([1., 0, .5, 0], (n, 1)) if col is None else col
        self.N = vertex_normals(P, self.F) if N is None else N
        self.morphN = morphN if morphN is not None else {k: vertex_normals(p, self.F) for k, p in self.morphs.items()}

    def take(self, faces):
        """The part made of some faces, with its own points."""
        u, f = np.unique(self.F[faces], return_inverse=True)
        q = object.__new__(Part)
        q.__dict__.update(self.__dict__)
        q.F = f.reshape(-1, 3)
        for k in ('P', 'W', 'uv', 'seam', 'col', 'N'):
            setattr(q, k, getattr(self, k)[u])
        q.morphs, q.morphN = {k: v[u] for k, v in self.morphs.items()}, {k: v[u] for k, v in self.morphN.items()}
        return q


def join(parts):
    """Parts of one material as one."""
    a = parts[0]
    names = sorted({k for p in parts for k in p.morphs})
    off = np.cumsum([0] + [len(p.P) for p in parts])
    c = lambda k: np.concatenate([getattr(p, k) for p in parts])
    return Part(a.mat, c('P'), np.concatenate([p.F + o for p, o in zip(parts, off)]), c('W'), c('uv'),
                {k: np.concatenate([p.morphs.get(k, p.P) for p in parts]) for k in names}, c('seam'), c('col'), c('N'),
                {k: np.concatenate([p.morphN.get(k, p.N) for p in parts]) for k in names})


def unwrap(V, F, panel, grain, slit=None):
    """Flatten each panel with little stretch, in metres, with v along the grain. grain: panel -> direction or function of face centres.
    slit: function of points giving a signed distance and where it counts: tubes come apart along its zero line.

    Returns new point list: source index per point, faces, uv.
    """
    import bpy
    half = np.zeros(F.size, int)
    if slit is not None:
        s, on = slit(V)
        half = (on & (np.abs(s) < 5e-4))[F.ravel()] * np.repeat(slit(V[F].mean(1))[0] > 0, 3)
    key = np.stack([F.ravel(), np.repeat(panel, 3), half], 1)
    uq, inv = np.unique(key, axis=0, return_inverse=True)
    F2 = inv.reshape(-1, 3)
    src, pan = uq[:, 0], uq[:, 1]
    P = V[src]
    me = bpy.data.meshes.new('u')
    me.from_pydata(P.tolist(), [], F2.tolist())
    ob = bpy.data.objects.new('u', me)
    bpy.context.scene.collection.objects.link(ob)
    bpy.ops.object.select_all(action='DESELECT')
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    me.uv_layers.new(name='uv')
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.unwrap(method='ANGLE_BASED', fill_holes=True, margin=0)
    try:
        bpy.ops.uv.select_all(action='SELECT')
        bpy.ops.uv.minimize_stretch(fill_holes=True, blend=0, iterations=60)
    except RuntimeError:
        pass
    bpy.ops.object.mode_set(mode='OBJECT')
    b = np.empty(len(me.loops) * 2, np.float32)
    me.uv_layers[0].data.foreach_get('uv', b)
    li = np.empty(len(me.loops), np.int32)
    me.loops.foreach_get('vertex_index', li)
    uv = np.zeros((len(P), 2))
    uv[li] = b.reshape(-1, 2)
    bpy.data.objects.remove(ob)
    out = np.zeros_like(uv)
    fp = pan[F2[:, 0]]
    for k in np.unique(pan):
        T = F2[fp == k]
        a, b_, c = P[T[:, 0]], P[T[:, 1]], P[T[:, 2]]
        ua, ub, uc = uv[T[:, 0]], uv[T[:, 1]], uv[T[:, 2]]
        n = np.cross(b_ - a, c - a)
        A3 = np.linalg.norm(n, axis=1) / 2
        d1, d2 = ub - ua, uc - ua
        A2 = (d1[:, 0] * d2[:, 1] - d1[:, 1] * d2[:, 0]) / 2
        g = grain[k]
        g = g((a + b_ + c) / 3) if callable(g) else np.broadcast_to(np.asarray(g, float), a.shape)
        # The grain in panel coordinates: solve p = s*(b-a) + t*(c-a) for the grain's part in each face.
        E = np.stack([b_ - a, c - a], 2)
        GtG = np.einsum('nki,nkj->nij', E, E) + np.eye(2) * 1e-14
        st = np.linalg.solve(GtG, np.einsum('nki,nk->ni', E, g)[..., None])[..., 0]
        dir_ = st[:, :1] * d1 + st[:, 1:] * d2
        dir_ = (dir_ * A3[:, None]).sum(0)
        th = np.arctan2(dir_[0], dir_[1])
        s = np.sqrt(A3.sum() / max(np.abs(A2).sum(), 1e-12))
        R = np.array([[np.cos(th), -np.sin(th)], [np.sin(th), np.cos(th)]]) * s
        q = uv[pan == k] @ R.T
        if A2.sum() < 0:
            q[:, 0] *= -1
        out[pan == k] = q - q.min(0) + (k * 1.37 % 1, k * .73 % 1)
    return src, F2, out


def seams(lines, V):
    """Nearest seam per point: metres to it, and metres along it."""
    d, a = np.full(len(V), FAR), np.zeros(len(V))
    for n, (s, along, on) in lines(V).items():
        s = np.where(on | (np.abs(s) < 1e-5), np.abs(s), FAR)
        m = s < d
        d, a = np.where(m, s, d), np.where(m, along, a)
    return np.stack([d, a], 1)


def hem(X_, F, loops, t=.0024, depth=.016):
    """Turn open edges in: a rounded edge of thickness t and a strip that runs back inside. X_: dict of shapes (n x 3), all treated alike.

    Returns shapes, faces, and for each new point the point it came from.
    """
    n = len(next(iter(X_.values())))
    src, newF = [], []
    e = neighbours(n, F)
    out = {k: [v] for k, v in X_.items()}
    base = n
    for lp in loops:
        m = len(lp)
        on = np.zeros(n, bool)
        on[lp] = True
        pos = np.full(n, -1)
        pos[lp] = np.arange(m)
        for k, V in X_.items():
            N = vertex_normals(V, F)[lp]
            tan = V[np.roll(lp, -1)] - V[np.roll(lp, 1)]
            tan /= np.maximum(np.linalg.norm(tan, axis=1, keepdims=True), 1e-9)
            for _ in range(3):
                N = (N + np.roll(N, 1, 0) + np.roll(N, -1, 0)) / 3
            N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9)
            inw = np.cross(N, tan)                                           # rims follow the winding, so this points into the cloth
            inw /= np.maximum(np.linalg.norm(inw, axis=1, keepdims=True), 1e-9)
            p = V[lp]
            out[k] += [p - inw * t * .30 - N * t * .22, p - inw * t * .30 - N * t * .78, p + inw * t * .2 - N * t, p + inw * depth - N * (t + .0006)]
        for r in range(4):
            a = lp if r == 0 else base + (r - 1) * m + np.arange(m)
            b = base + r * m + np.arange(m)
            newF += [np.stack([np.roll(a, -1), a, b], 1), np.stack([np.roll(a, -1), b, np.roll(b, -1)], 1)]
        src.append(np.tile(lp, 4))
        base += 4 * m
    return {k: np.concatenate(v) for k, v in out.items()}, np.concatenate([F] + newF), np.concatenate(src)


def facing(W, M, V, F):
    """Normals of a surface as they have to be stored to come out right once it is bent into the pose M."""
    B = np.einsum('vb,bij->vij', W, M)
    n = np.linalg.solve(B[:, :3, :3], vertex_normals(np.einsum('vij,vj->vi', B[:, :3, :3], V) + B[:, :3, 3], F)[..., None])[..., 0]
    return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)


def garment_parts(gm, mats, grain, lining=None, colour=None, t=.0024, id_=.5, tubes={}, slit=None, inside=None, bends={}):
    """A cut garment as Parts. mats: function of panel number -> material. lining: panels whose inside shows; inside: which faces of the others do, by their centres.
    tubes: panel -> (function of points giving angle and metres along, girth of the pattern), for knitted bands without a seam.
    bends: fold shape -> one matrix per bone, the pose it is for. Which way its surface faces has to be found there: unbent, cloth that is stretched over a knee overlaps itself."""
    g = gm.g
    shapes = {'': g.V, **g.poses}
    F0 = g.F
    seam = seams(gm.lines, g.sewn)
    colr = np.tile([1., 0, id_, 0], (len(g.V), 1)) if colour is None else colour(g.sewn)
    X_, F, src = hem(shapes, F0, rims(F0), t)
    allsrc = np.r_[np.arange(len(g.V)), src]
    N = {k: vertex_normals(v, F) for k, v in X_.items()}
    N.update({k: facing(g.W[allsrc], M, X_[k], F) for k, M in bends.items()})
    # Panels for the strips: whatever panel their edge belongs to.
    pf = np.zeros(len(F), int)
    pf[:len(F0)] = g.panel
    own = np.zeros(len(g.V), int)
    own[F0.ravel()] = np.repeat(g.panel, 3)
    pf[len(F0):] = own[allsrc[F[len(F0):, 0]]]
    flat = g.sewn
    s2, F2, uv = unwrap(flat, F0, g.panel, grain, slit)
    for k, (fn, girth) in tubes.items():
        on = g.panel == k
        if not on.any():
            continue
        A, along = fn(flat)
        c = F0[on]
        a = A[c]
        turn = np.round((a[:, :1] - a) / (2 * np.pi)).astype(int)            # corners on the far side of the wrap
        key, i = np.unique(c * 3 + turn + 1, return_inverse=True)
        v = key // 3
        F2[on] = len(s2) + i.reshape(-1, 3)
        s2 = np.r_[s2, v]
        uv = np.concatenate([uv, np.stack([(A[v] / (2 * np.pi) + key % 3 - 1) * girth, along[v]], 1)])
    lut = {(int(a), int(b)): i for i, (a, b) in enumerate(zip(s2, _panel_of(F2, g.panel, len(s2))))}
    parts = {}

    def add(mat, idx, faces, uvs, flip=False, off=0.0, seam_=None):
        sh = {k: X_[k][idx] - N[k][idx] * off for k in X_}
        nn = {k: N[k][idx] * (-1 if flip else 1) for k in X_}
        s = allsrc[idx]
        parts.setdefault(mat, []).append(Part(mat, sh[''], faces[:, ::-1] if flip else faces, g.W[s], uvs, {k: v for k, v in sh.items() if k}, seam[s] if seam_ is None else seam_, colr[s], nn[''], {k: v for k, v in nn.items() if k}))
    fp = g.panel
    for k in np.unique(fp):
        f = F2[fp == k]
        u, i = np.unique(f, return_inverse=True)
        add(mats(k), s2[u], i.reshape(-1, 3), uv[u])
        if inside is not None and not (lining and k in lining):
            f = f[inside(flat[F0[fp == k]].mean(1))]
            u, i = np.unique(f, return_inverse=True)
        elif not (lining and k in lining):
            continue
        if len(f):
            add(mats(k), s2[u], i.reshape(-1, 3), uv[u] + .31, True, t, np.tile([FAR, 0], (len(u), 1)))
    # Turned edges.
    for k in np.unique(pf[len(F0):]):
        f = F[len(F0):][pf[len(F0):] == k]
        u, i = np.unique(f, return_inverse=True)
        base = np.array([uv[lut.get((int(allsrc[j]), int(k)), 0)] for j in u])
        inner = np.where(u >= len(g.V), ((u - len(g.V)) % 7 + 1) * .001, 0)
        add(mats(k), u, i.reshape(-1, 3), base + inner[:, None] * (0, 1), seam_=np.tile([FAR, 0], (len(u), 1)))
    return [join(v) for v in parts.values()]


def _panel_of(F2, panel, n):
    p = np.zeros(n, int)
    p[F2.ravel()] = np.repeat(panel, 3)
    return p
