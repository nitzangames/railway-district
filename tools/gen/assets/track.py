"""Permanent way: rail, sleepers with fastenings, ballast stones, fishplates, buffer stop."""
import numpy as np
from kit.mesh import *
from kit.registry import generator

GAUGE = 1.435
RAIL_Y0 = .012            # underside of rail foot above sleeper top
RAIL_H = .172
RAIL_X = GAUGE / 2 + .036  # rail centre line
RAIL_TOP = RAIL_Y0 + RAIL_H


def rail_profile(lod=0):
    """UIC 60 half-section mirrored; millimetres to metres. Returns points and a head-polish mask."""
    h = [(0, 172, 1), (12, 171.7, 1), (22, 170.6, 1), (30, 167.5, .9), (34.5, 162.5, .45), (36, 156, .1), (36.8, 143, 0), (35.6, 136.5, 0), (15, 128.5, 0),
         (10.2, 121, 0), (8.6, 105, 0), (8.25, 82, 0), (8.6, 58, 0), (11, 42, 0), (17, 33, 0), (36, 25.5, 0), (74, 13, 0), (75, 11, 0), (75, 1.5, 0), (73.5, 0, 0)]
    if lod:
        h = [h[i] for i in (0, 2, 4, 6, 8, 11, 14, 17, 19)]
    r = [(x, y, p) for x, y, p in h][::-1]      # foot to crown on the right
    l = [(-x, y, p) for x, y, p in h[1:]]       # crown to foot on the left
    a = np.array(r + l, float)
    return a[:, :2] / 1000, a[:, 2]


def lay_rail(m, length, lod=0, nz=1):
    p, pol = rail_profile(lod)
    n = len(p)
    d = np.diff(p, axis=0)
    en = np.stack([d[:, 1], -d[:, 0]], 1)
    en /= np.linalg.norm(en, axis=1, keepdims=True)
    P, N, U, C, T = [], [], [], [], []
    acc = np.concatenate([[0], np.cumsum(np.linalg.norm(d, axis=1))])
    zs = np.linspace(-length / 2, length / 2, nz + 1)
    for z in zs:
        for i in range(n):
            a, b = en[max(i - 1, 0)], en[min(i, n - 2)]
            nn = a + b if a @ b > .5 else b
            nn = nn / np.linalg.norm(nn)
            P.append((p[i, 0], p[i, 1] + RAIL_Y0, z))
            N.append((nn[0], nn[1], 0))
            U.append((z, acc[i]))
            C.append((1, float(p[i, 1] < .04) * .6, .5, pol[i]))
    for k in range(nz):
        for i in range(n - 1):
            a, b, c, e = k * n + i, k * n + i + 1, (k + 1) * n + i + 1, (k + 1) * n + i
            T += [(a, b, c), (a, c, e)]
    m.add(P, N, U, T, 'rail', col=np.array(C, np.float32))


def clip(m, x, side, lod=0):
    """Pandrol-style e-clip on a cast shoulder. side=+1 puts it on the +x side of the rail."""
    y = 0
    with m.push((x + side * .075, y, 0), None if side > 0 else np.diag([-1., 1, 1])):
        m.box((.062, .030, .100), (.052, .016, 0), .006, 'castrust')
        m.box((.040, .008, .085), (-.004, .030, 0), .002, 'nylon')
        if lod == 0:
            m.cyl(.0165, .072, (.060, .040, 0), None, .003, 12, 'castrust', axis='z')
            pts = spline([(.060, .041, -.055), (.060, .041, .036), (.062, .046, .058), (.040, .056, .066), (.010, .050, .052), (-.012, .040, .030),
                          (-.016, .0385, .004), (.004, .046, -.016), (.034, .060, -.018), (.062, .068, -.026), (.086, .056, -.040), (.090, .036, -.050)], 4)
            m.tube(pts, .0085, 7, 'castrust')
        else:
            m.box((.085, .022, .085), (.035, .046, 0), .008, 'castrust')


def _concrete_sleeper(m, lod=0):
    """B70-style monoblock: 2.6 m long, waisted, with raised, canted rail seats. Top of seat at y=0."""
    sect = [(-1.30, .150, .118, -.040), (-1.12, .150, .100, -.012), (-.98, .150, .098, 0), (-.56, .150, .098, 0), (-.42, .145, .092, -.030),
            (0, .118, .078, -.042), (.42, .145, .092, -.030), (.56, .150, .098, 0), (.98, .150, .098, 0), (1.12, .150, .100, -.012), (1.30, .150, .118, -.040)]
    P, N, U, E, T = [], [], [], [], []
    ch = .012
    rows = []
    for x, wb, wt, y in sect:
        rows.append([(x, -.215, -wb), (x, y - ch, -wt - ch * .3), (x, y, -wt + ch), (x, y, wt - ch), (x, y - ch, wt + ch * .3), (x, -.215, wb)])
    rows = np.array(rows)
    k = len(rows)
    for f, (a, b) in enumerate(((0, 1), (2, 3), (4, 5))):
        base = len(P)
        for i in range(k):
            t = rows[min(i + 1, k - 1)] - rows[max(i - 1, 0)]
            e = rows[i, b] - rows[i, a]
            nn = np.cross(e, t[a] + t[b])
            nn /= np.linalg.norm(nn)
            L = np.linalg.norm(e)
            for q, s, dd in ((rows[i, a], 0, (0 if f else FAR, L)), (rows[i, b], L, (L, 0 if f < 2 else FAR))):
                P.append(q)
                N.append(nn)
                U.append((q[0], s + f * .3))
                E.append((dd[0], dd[1], q[0] + 1.3, 1.3 - q[0]))
        for i in range(k - 1):
            q = base + i * 2
            T += [(q, q + 1, q + 3), (q, q + 3, q + 2)]
        if f < 2:
            for i in range(k - 1):
                a0, a1 = base + i * 2 + 1, base + i * 2 + 3
                b0, b1 = a0 + k * 2 - 1, a1 + k * 2 - 1
                T += [(a0, b0, b1), (a0, b1, a1)]
    for sg, r in ((-1, rows[0]), (1, rows[-1])):
        base = len(P)
        for q in r:
            P.append(q + np.array([sg * .004, 0, 0]))
            N.append((sg, 0, 0))
            U.append((q[2], q[1]))
            E.append((.01, FAR, FAR, FAR))
        for i in range(1, 5):
            T.append((base, base + i, base + i + 1) if sg > 0 else (base, base + i + 1, base + i))
    T = np.array(T)
    P = np.array(P)
    # Orient faces outward from the core.
    c = P[T].mean(1)
    g = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]])
    fl = (g * (c - np.stack([c[:, 0] * .98, np.full(len(c), -.12), np.zeros(len(c))], 1))).sum(1) < 0
    T[fl] = T[fl][:, ::-1]
    m.add(P, N, U, T, 'sleeper', E, col=(-1, .25, -1, 0))
    for s in (-1, 1) if lod < 2 else ():
        x = s * RAIL_X
        m.box((.160, .010, .170), (x, .006, 0), .002, 'rubber')
        for d in (-1, 1):
            clip(m, x, d, lod)


def _timber_sleeper(m, lod=0, seed=0):
    r = np.random.default_rng(seed)
    L = 2.6 + r.random() * .05
    n = 1 if lod else 5
    with m.push((r.normal() * .015, 0, 0), rot('y', r.normal() * .6)):
        # Split into lengthwise boards of the same baulk so that ends and checks read as end-grain steps.
        m.box((L, .150, .250), (0, -.075, 0), .010 if lod < 2 else 0, 'sleeperwood', col=(-1, .5, -1, 0))
        for s in (-1, 1) if lod < 2 else ():
            x = s * RAIL_X
            m.box((.36, .016, .19), (x, .006, 0), .003, 'castrust')
            for dx, dz in ((-.125, .06), (.125, -.06), (.125, .06), (-.125, -.06)):
                if lod == 0:
                    m.cyl(.0145, .012, (x + dx, .018, dz), None, .002, 10, 'castrust')
                    m.box((.020, .024, .020), (x + dx, .030, dz), .003, 'castrust', rot('y', r.random() * 90))
            for dx in (-1, 1):
                m.box((.045, .026, .095), (x + dx * .092, .025, 0), .006, 'castrust')
        if lod == 0:
            for e in (-1, 1):
                m.box((.004, .11, .20), (e * L / 2, -.075, 0), .001, 'castrust', col=(-1, .8, -1, 0))


def rock_library(k, seed, points=(9, 14)):
    """Crushed-stone hulls: convex, blocky, sharp but slightly worn arrises. points: corners to draw each hull from."""
    import bmesh
    r = np.random.default_rng(seed)
    lib = []
    while len(lib) < k:
        n = r.integers(*points)
        p = r.normal(size=(n, 3))
        p /= np.linalg.norm(p, axis=1, keepdims=True)
        p = np.sign(p) * np.abs(p) ** .62
        p *= np.array([1, .72, .86]) * (1 + r.normal(size=(1, 3)) * .12) * (.86 + .14 * r.random((n, 1)))
        bm = bmesh.new()
        for q in p:
            bm.verts.new(q)
        bmesh.ops.convex_hull(bm, input=bm.verts)
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
        bmesh.ops.triangulate(bm, faces=bm.faces)
        bm.normal_update()
        bm.verts.index_update()
        V = np.array([v.co for v in bm.verts])
        # Crushed stone comes blocky: no needles and no lone points.
        ext, rad = np.linalg.norm(np.linalg.svd(V - V.mean(0), full_matrices=False)[1][:, None], axis=1), np.linalg.norm(V - V.mean(0), axis=1)
        if ext[0] > 1.75 * ext[2] or rad.max() > 1.42 * np.median(rad):
            bm.free()
            continue
        T = np.array([[v.index for v in f.verts] for f in bm.faces])
        bm.free()
        fn = np.cross(V[T[:, 1]] - V[T[:, 0]], V[T[:, 2]] - V[T[:, 0]])
        fn /= np.linalg.norm(fn, axis=1, keepdims=True)
        if ((V[T].mean(1) * fn).sum(1) < 0).mean() > .5:
            T, fn = T[:, ::-1], -fn
        vn = V / np.linalg.norm(V, axis=1, keepdims=True)
        nn = fn[:, None] * .78 + vn[T] * .22
        nn /= np.linalg.norm(nn, axis=2, keepdims=True)
        lib.append((V[T].reshape(-1, 3) * .5, nn.reshape(-1, 3), fn))
    return lib


def scatter_rocks(m, lib, pts, dia, r, mat='ballast', tilt=.6, cull=-.25):
    """Batch-instantiate rocks; faces pointing into the bed are dropped."""
    which = r.integers(0, len(lib), len(pts))
    for w in range(len(lib)):
        sel = np.nonzero(which == w)[0]
        if not len(sel):
            continue
        V, N, FN = lib[w]
        k = len(sel)
        ang = r.random(k) * 2 * np.pi
        ca, sa = np.cos(ang), np.sin(ang)
        tx, tz = r.normal(size=k) * tilt * .5, r.normal(size=k) * tilt * .5
        Ry = np.zeros((k, 3, 3))
        Ry[:, 0, 0], Ry[:, 0, 2], Ry[:, 1, 1], Ry[:, 2, 0], Ry[:, 2, 2] = ca, sa, 1, -sa, ca
        Rx = np.zeros((k, 3, 3))
        Rx[:, 0, 0], Rx[:, 1, 1], Rx[:, 1, 2], Rx[:, 2, 1], Rx[:, 2, 2] = 1, np.cos(tx), -np.sin(tx), np.sin(tx), np.cos(tx)
        Rz = np.zeros((k, 3, 3))
        Rz[:, 2, 2], Rz[:, 0, 0], Rz[:, 0, 1], Rz[:, 1, 0], Rz[:, 1, 1] = 1, np.cos(tz), -np.sin(tz), np.sin(tz), np.cos(tz)
        R = Ry @ Rx @ Rz
        s = dia[sel] * (.9 + .25 * r.random(k))
        P = np.einsum('kij,vj->kvi', R, V) * s[:, None, None] + pts[sel][:, None]
        Q = np.einsum('kij,vj->kvi', R, N)
        ny = np.einsum('kij,fj->kfi', R, FN)[..., 1]
        keep = np.repeat(ny > cull, 3, 1).ravel()
        P, Q = P.reshape(-1, 3)[keep], Q.reshape(-1, 3)[keep]
        # A stone's shade goes by where it lies, so that it is the same at every level of detail.
        ids = np.repeat(np.modf(np.abs(np.sin(pts[sel][:, 0] * 911.7 + pts[sel][:, 2] * 357.3)) * 4375.85)[0], len(V))[keep]
        dep = np.repeat(pts[sel][:, 1], len(V))[keep]
        C = np.stack([np.ones(len(P)), np.zeros(len(P)), ids, np.zeros(len(P))], 1)
        m.add(P, Q, P[:, [0, 2]] + ids[:, None] * 5, np.arange(len(P)).reshape(-1, 3), mat, col=C)


def bed_height(x):
    """Ballast profile across one 4.2 m track module, relative to sleeper top."""
    ax = np.abs(x)
    return -.035 - .05 * np.exp(-((ax - 0) / .35) ** 2) - np.clip(ax - 1.52, 0, None) * .30


def _ballast_patch(m, lod, seed, length=1.2, half=2.1, sleepers=(-.3, .3)):
    r = np.random.default_rng(seed)
    # Further away the very same stones lie in the same places, cut with fewer faces; those that others hide are left out.
    lib = rock_library(14, 77) if lod == 0 else rock_library(8, 78, (6, 7)) if lod == 1 else rock_library(6, 79, (4, 5))
    sp = .036
    nx, nz = int(2 * half / sp), int(length / sp)
    gx, gz = np.meshgrid((np.arange(nx) + .5) / nx * 2 * half - half, (np.arange(nz) + .5) / nz * length - length / 2)
    layers = []
    for layer, (dy, keep) in enumerate(((-.022, 1.0), (.004, .62))):
        x = gx.ravel() + (r.random(gx.size) - .5) * sp * 1.1
        z = gz.ravel() + (r.random(gx.size) - .5) * sp * 1.1
        ok = r.random(gx.size) < keep
        # Keep the baulks clear, apart from the odd kicked-up stone.
        for s in sleepers:
            on = (np.abs(z - s) < .135) & (np.abs(x) < 1.32)
            ok &= ~on | ((r.random(gx.size) < .010) & (layer > 0) & (np.abs(np.abs(x) - RAIL_X) > .2))
        # And the space right under the rail foot.
        ok &= ~((np.abs(np.abs(x) - RAIL_X) < .085) & (r.random(gx.size) < .7))
        x, z = x[ok], z[ok]
        d = .030 + .034 * r.random(len(x)) ** 1.5
        y = bed_height(x) + dy + (r.random(len(x)) - .5) * .016
        for s in sleepers:
            on = (np.abs(z - s) < .135) & (np.abs(x) < 1.32)
            y = np.where(on, d * .32, y)
        layers.append((np.stack([x, y, z], 1), d))
    pts = np.concatenate([a for a, _ in layers])
    dia = np.concatenate([b for _, b in layers])
    # Stones that lie under others are left out; close up only those that are well covered.
    low = len(layers[0][1])
    hidden = np.zeros(len(pts), bool)
    for i in range(0, low, 512):
        q = pts[i:min(i + 512, low), None, ::2]
        hidden[i:i + len(q)] = (np.linalg.norm(q - pts[None, low:, ::2], axis=2) - dia[low:] * (.42 if lod else .33)).min(1) < 0
    pts, dia = pts[~hidden], dia[~hidden] * (1.10 if lod else 1.03)
    if lod == 2:                                                             # the bigger half of them, a little fuller for those that are missing
        big = dia > np.quantile(dia, .50)
        pts, dia = pts[big], dia[big] * 1.34
    scatter_rocks(m, lib, pts, dia, r, cull=-.25 if lod == 0 else .16)


def _fishplate(m):
    """Bolted joint for the jointed siding track."""
    for s in (-1, 1):
        m.prism([(0, -.036), (.016, -.044), (.030, -.040), (.018, -.020), (.017, .026), (.028, .040), (.018, .046), (0, .036)], .62, (s * .009, RAIL_Y0 + .082, 0), .002, 'castrust',
                None if s > 0 else np.diag([-1., 1, 1]), col=(-1, .7, -1, 0))
        for z in (-.23, -.09, .09, .23):
            m.bolt((s * .030, RAIL_Y0 + .082, z), (s, 0, 0), .026, 'castrust', stud=.018, col=(-1, .9, -1, 0))


@generator('track', lods=2, ao=.15, stage='open', length=(1, 25, 'm'))
def rail(lod=0, length=6.0):
    """Flat-bottom rail with a traffic-polished head."""
    m = Mesh(1)
    lay_rail(m, length, lod, max(1, int(round(length))) if lod == 0 else 1)
    return m


@generator('track', lods=3, ao=.15, stage='open')
def concrete_sleeper(lod=0):
    """Prestressed monoblock sleeper with pads and spring clips."""
    m = Mesh(2)
    _concrete_sleeper(m, lod)
    return m


@generator('track', lods=3, ao=.15, stage='open')
def timber_sleeper(lod=0, seed=0):
    """Creosoted timber sleeper with baseplates and screws."""
    m = Mesh(3 + seed)
    _timber_sleeper(m, lod, seed)
    return m


@generator('track', ao=.1, stage='open')
def fishplate():
    """Bolted rail joint."""
    m = Mesh(9)
    _fishplate(m)
    return m


@generator('track', lods=3, ao=.09, stage='open', length=(.6, 3, 'm along the track'))
def ballast(lod=0, seed=0, length=1.2):
    """Crushed stone around two sleepers, every stone modelled."""
    m = Mesh(20 + seed)
    _ballast_patch(m, lod, 100 + seed, length)
    return m
