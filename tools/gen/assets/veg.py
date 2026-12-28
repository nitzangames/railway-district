"""Vegetation as real geometry: blades, leaves, stems, branches. No alpha cards.

Small plants are the same plant at every level, leaf for leaf, only of simpler parts: a tuft that grows thicker as you come nearer catches the eye."""
import numpy as np
from kit.mesh import *
from kit.registry import generator


def blades(m, r, n, h, w, spread, lean, mat, segs=3, tone=(0, 1)):
    """Curved tapering blades rooted in a disc."""
    a = r.random(n) * 2 * np.pi
    d = spread * np.sqrt(r.random(n))
    root = np.stack([d * np.cos(a), np.zeros(n), d * np.sin(a)], 1)
    out = a + r.normal(size=n) * .8
    H = h * (.45 + .75 * r.random(n))
    ln = lean * (.3 + r.random(n)) * H
    dirv = np.stack([np.cos(out), np.zeros(n), np.sin(out)], 1)
    side = np.stack([-np.sin(out), np.zeros(n), np.cos(out)], 1)
    W = w * (.6 + .7 * r.random(n))
    ids = tone[0] + (tone[1] - tone[0]) * r.random(n)
    P, N, U, C = [], [], [], []
    for k in range(segs + 1):
        t = k / segs
        c = root + dirv * (ln * t ** 2)[:, None] + np.array([0, 1, 0]) * (H * (t - .22 * t ** 2 * lean))[:, None]
        tan = dirv * (2 * ln * t)[:, None] + np.array([0, 1, 0]) * (H * (1 - .44 * t * lean))[:, None]
        nn = np.cross(side, tan)
        nn /= np.linalg.norm(nn, axis=1, keepdims=True)
        ww = W * (1 - t ** 1.6) * .5 + .0004
        for s in (-1, 1):
            P.append(c + side * (ww * s)[:, None])
            # Splayed normals give each blade a soft rounded response.
            q = nn + side * s * .45
            N.append(q / np.linalg.norm(q, axis=1, keepdims=True))
            U.append(np.stack([np.full(n, (s + 1) / 2), np.full(n, t)], 1))
            C.append(np.stack([np.full(n, .35 + .65 * t), np.zeros(n), ids, np.full(n, t)], 1))
    P, N, U, C = (np.stack(q, 1).reshape(-1, np.stack(q, 1).shape[-1]) for q in (P, N, U, C))
    v = 2 * (segs + 1)
    T = []
    for k in range(segs):
        T += [(2 * k, 2 * k + 1, 2 * k + 3), (2 * k, 2 * k + 3, 2 * k + 2)]
    T = (np.array(T)[None] + np.arange(n)[:, None, None] * v).reshape(-1, 3)
    m.add(P, N, U, T, mat, col=C)


LEAF = np.array([(0, 0, 0), (-.30, .02, .30), (0, -.035, .34), (.30, .02, .30), (-.26, .015, .66), (0, -.03, .68), (.26, .015, .66), (0, .0, 1.0)])
# Counter-clockwise from above: the renderer mirrors the normal on back faces, so a wrong turn lights leaves from below.
LEAF_T = np.array([(0, 1, 2), (0, 2, 3), (1, 5, 2), (1, 4, 5), (2, 6, 3), (2, 5, 6), (4, 7, 5), (5, 7, 6)])


def leaves(m, pos, dirs, size, r, mat, width=.55, tone=(0, 1), ao=None, simple=False, droop=.25):
    """Batch of folded leaves; dirs is the growth direction of each."""
    n = len(pos)
    V, T = (LEAF, LEAF_T) if not simple else (LEAF[[0, 1, 3, 7]] * (1.25, 1, 1), np.array([(0, 1, 2), (1, 3, 2)]))
    z = dirs + r.normal(size=(n, 3)) * .55
    z[:, 1] -= droop
    z /= np.linalg.norm(z, axis=1, keepdims=True)
    u = np.array([0, 1.0, 0]) + r.normal(size=(n, 3)) * .5
    x = np.cross(u, z)
    x /= np.linalg.norm(x, axis=1, keepdims=True) + 1e-9
    y = np.cross(z, x)
    s = size * (.6 + .7 * r.random(n))
    B = np.stack([x * width, y, z], 1)
    P = np.einsum('vi,nij->nvj', V, B) * s[:, None, None] + pos[:, None]
    # Rounded normals: a little of the outward direction keeps canopies from sparkling.
    e = np.einsum('vi,nij->nvj', V * np.array([1.0, 0, 0]), np.stack([x, y, z], 1))
    N = y[:, None] + e * .9
    N /= np.linalg.norm(N, axis=2, keepdims=True)
    ids = tone[0] + (tone[1] - tone[0]) * r.random(n)
    occ = np.ones(n) if ao is None else ao
    C = np.stack([np.repeat(occ, len(V)), np.zeros(n * len(V)), np.repeat(ids, len(V)), np.tile(V[:, 2], n)], 1)
    U = np.tile(np.stack([V[:, 0] + .5, V[:, 2]], 1), (n, 1))
    Tn = (T[None] + np.arange(n)[:, None, None] * len(V)).reshape(-1, 3)
    m.add(P.reshape(-1, 3), N.reshape(-1, 3), U, Tn, mat, col=C)


PLANT = dict(ao=0, stage='ground')


@generator('vegetation', lods=3, height=(3, 14, 'm'), **PLANT)
def tree(lod=0, seed=100, height=8.5):
    """Recursive branching with gravity, light-seeking and pipe-model radii."""
    m = Mesh(seed)
    r = np.random.default_rng(seed)
    H = height
    tips, tdir = [], []

    def grow(p, d, L, rad, depth):
        k = max(4, int(L / .35)) if depth < 2 else 4
        pts, dd = [p], d
        for i in range(k):
            dd = dd + r.normal(size=3) * (.06 + .05 * depth) + np.array([0, .05 if depth else .02, 0])
            dd = dd / np.linalg.norm(dd)
            pts.append(pts[-1] + dd * L / k)
        pts = np.array(pts)
        t = np.linspace(0, 1, len(pts))
        rr = rad * (1 - .55 * t)
        if depth == 0:
            rr = rr + rad * .55 * np.exp(-t * 14)
        if lod == 0 or depth < 3:
            m.tube(pts, rad, (12, 8, 5, 4)[min(depth, 3)] if lod == 0 else (7, 5, 3, 3)[min(depth, 3)], 'bark', radii=rr, caps=False)
        if depth >= 3:
            for q in np.linspace(.15, 1, 5):
                i = min(int(q * (len(pts) - 1)), len(pts) - 2)
                tips.append(pts[i] + (pts[i + 1] - pts[i]) * (q * (len(pts) - 1) - i))
                tdir.append(dd)
            return
        n = (7, 5, 5)[depth]
        for i in range(n):
            q = (.38 if depth == 0 else .25) + (1 - (.38 if depth == 0 else .25)) * (i + r.random() * .6) / n
            j = min(int(q * (len(pts) - 1)), len(pts) - 2)
            base = pts[j] + (pts[j + 1] - pts[j]) * (q * (len(pts) - 1) - j)
            axis = pts[j + 1] - pts[j]
            axis /= np.linalg.norm(axis)
            a = i * 2.4 + r.random() * .8
            u = np.cross(axis, [.3, .1, 1.0])
            u /= np.linalg.norm(u)
            v = np.cross(axis, u)
            sp = np.radians(38 + r.random() * 26)
            nd = axis * np.cos(sp) + (u * np.cos(a) + v * np.sin(a)) * np.sin(sp)
            grow(base, nd, L * (.62, .58, .50)[depth] * (1.15 - .5 * q) * (.8 + .4 * r.random()), rad * (1 - .55 * q) * .52, depth + 1)
    grow(np.array([0, -.1, 0.]), np.array([.03, 1, .02]), H * .62, .15 * H / 8.5, 0)
    tips, tdir = np.array(tips), np.array(tdir)
    c = tips.mean(0)
    ext = np.linalg.norm((tips - c) / (tips.std(0) * 2.1), axis=1)
    per = (13, 6, 3)[lod]
    k = np.repeat(np.arange(len(tips)), per)
    pos = tips[k] + r.normal(size=(len(k), 3)) * (.13 if lod < 2 else .17)
    occ = np.clip(.35 + .65 * ext[k] ** 1.5, .3, 1)
    # Whole boughs turn together in autumn.
    tone = np.clip(.5 + .5 * np.sin(pos @ np.array([.9, .7, 1.3])) * .8 + r.normal(size=len(k)) * .12, 0, 1)
    leaves(m, pos, tdir[k], (.115, .165, .245)[lod], r, 'leaf', .62, ao=occ, simple=lod > 0)
    p = m.parts[-1]
    nv = 8 if lod == 0 else 4
    p['col'][:, 2] = np.repeat(tone, nv)
    return m


@generator('vegetation', lods=2, height=(.6, 3.5, 'm'), **PLANT)
def shrub(lod=0, seed=90, height=1.7):
    """Buddleia-like railway coloniser: arching canes with paired leaves."""
    m = Mesh(seed)
    r = np.random.default_rng(seed)
    h = height
    P, D = [], []
    for i in range(22):
        a = r.random() * 2 * np.pi
        L = h * (.6 + .6 * r.random())
        out = np.array([np.cos(a), 0, np.sin(a)]) * (.35 + .5 * r.random())
        c = [out * .1, out * .35 + (0, L * .45, 0), out * .85 + (0, L * .85, 0), out * 1.5 + (0, L * .95, 0)]
        s = spline(c, 5)
        m.tube(s, .009, 5 if lod == 0 else 3, 'bark', radii=np.linspace(.011, .003, len(s)), caps=False)
        for q in np.linspace(.22, 1, 15):
            j = min(int(q * (len(s) - 1)), len(s) - 2)
            for sg in (-1, 1):
                t = s[j + 1] - s[j]
                t = t / np.linalg.norm(t)
                sd = np.cross(t, [0, 1, .01])
                sd /= np.linalg.norm(sd)
                P.append(s[j] + (s[j + 1] - s[j]) * (q * (len(s) - 1) - j))
                D.append(t * .5 + sd * sg)
    P, D = np.array(P), np.array(D)
    leaves(m, P, D, .15, r, 'leaf', .38, (.0, .45), np.clip(.4 + P[:, 1] / h * .7, .4, 1), simple=lod > 0)
    return m


@generator('vegetation', lods=2, **PLANT)
def weed(lod=0, seed=80):
    """Low rosette plus a few seed stalks, the sort that roots in ballast fines."""
    m = Mesh(seed)
    r = np.random.default_rng(seed)
    n = 26
    a = np.arange(n) * 2.4
    p = np.stack([np.cos(a), np.zeros(n) + .1, np.sin(a)], 1) * .02
    leaves(m, p, np.stack([np.cos(a), .55 + .5 * r.random(n), np.sin(a)], 1), .15, r, 'leaf', .34, (0, .4), np.full(n, .75), simple=lod > 0, droop=.1)
    for i in range(5):
        b = r.random() * 6.28
        h = .22 + .30 * r.random()
        s = spline([(0, 0, 0), (.03 * np.cos(b), h * .5, .03 * np.sin(b)), (.09 * np.cos(b), h, .09 * np.sin(b))], 4)
        m.tube(s, .0022, 4 if lod == 0 else 3, 'drygrass', caps=False)
        k = 16
        t = r.random(k) ** .6
        q = np.stack([np.interp(.45 + .55 * t, np.linspace(0, 1, len(s)), s[:, j]) for j in range(3)], 1)
        leaves(m, q, r.normal(size=(k, 3)), .022, r, 'leaf', .5, (.3, .9), simple=True)
    return m


@generator('vegetation', lods=2, ao=0, stage='wall', width=(1, 8, 'm'), height=(1, 8, 'm'))
def ivy(lod=0, seed=95, width=3.0, height=3.6):
    """Climber patch for a wall facing +Z: random-walk stems that prefer to go up."""
    m = Mesh(seed)
    r = np.random.default_rng(seed)
    W, H = width, height
    P = []
    for i in range(26):
        x, y = (r.random() - .5) * W * .7, 0.
        h = 0
        pts = []
        L = H * (.35 + .65 * r.random())
        while y < L and abs(x) < W * .62:
            pts.append((x, y, .012))
            h = h * .8 + r.normal() * .35
            x += np.sin(h) * .06
            y += .055
        if len(pts) > 4:
            if lod == 0:
                m.tube(np.array(pts)[::2], .005, 4, 'bark', caps=False)
            P += pts
    P = np.array(P)
    k = np.repeat(np.arange(len(P)), 4)
    pos = P[k] + np.stack([r.normal(size=len(k)) * .075, r.normal(size=len(k)) * .06, .02 + .075 * r.random(len(k))], 1)
    d = np.stack([r.normal(size=len(k)) * .8, -.6 + r.normal(size=len(k)) * .5, np.full(len(k), .7)], 1)
    leaves(m, pos, d, .075, r, 'leaf', .85, (0, .35), np.clip(.35 + (pos[:, 2] - .02) * 9, .35, 1), simple=lod > 0, droop=0)
    return m


@generator('vegetation', lods=2, width=(1, 6, 'm, spread'), count=(20, 600, 'leaves'), **PLANT)
def litter(lod=0, seed=85, width=3.2, count=170):
    """Fallen leaves, thickest in the middle, a few curled up on edge."""
    m = Mesh(seed)
    r = np.random.default_rng(seed)
    W, n = width, count
    p = np.stack([r.normal(size=n) * W * .28, .006 + .012 * r.random(n), r.normal(size=n) * W * .28], 1)
    a = r.random(n) * 6.28
    leaves(m, p, np.stack([np.cos(a), np.full(n, .12), np.sin(a)], 1) * 3, .10, r, 'leaf', .66, (.55, 1), np.full(n, .85), simple=lod > 0, droop=0)
    return m


@generator('vegetation', lods=2, height=(.1, 1.2, 'm'), **PLANT)
def grass(lod=0, seed=70, height=.24):
    """Tuft of green blades with last year's dry ones standing taller."""
    m = Mesh(seed)
    r = np.random.default_rng(seed)
    n = 90
    blades(m, r, n, height, (.0055, .0062)[lod], .16, .75, 'grass', 3 if lod == 0 else 2, (0, .7))
    blades(m, r, n // 2, round(height * 1.4545 - .05, 2), (.004, .0046)[lod], .15, .5, 'drygrass', 3 if lod == 0 else 2)
    return m
