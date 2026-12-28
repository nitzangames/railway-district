"""Crossover between two parallel tracks: two turnouts back to back, laid out from the same rules a permanent-way designer uses.
s runs along the track from the toe on the right-hand track (z = ZB) to the toe on the left-hand one (z = ZB - LEN)."""
import numpy as np
from kit.mesh import *
from kit.parts import *
from kit.registry import generator
from assets.track import rail_profile, RAIL_X as X, RAIL_Y0, clip

PITCH, ZB, LEN, END = 4.2, 14.0, 40.0, 4.0
RAD = LEN * LEN / 4 / PITCH
HEAD, FLANGE = .0365, .045
GAP = 2 * HEAD + FLANGE            # centre distance of two rails with a flangeway between them


def centre(s):
    s = np.asarray(s, float)
    a = np.clip(s, 0, LEN / 2) ** 2 / (2 * RAD)
    b = PITCH - np.clip(LEN - s, 0, LEN / 2) ** 2 / (2 * RAD)
    return PITCH - np.where(s < LEN / 2, a, b)


BL, BR = (lambda s: 0 * s + PITCH - X), (lambda s: 0 * s + PITCH + X)
AL, AR = (lambda s: 0 * s - X), (lambda s: 0 * s + X)
CL, CR = (lambda s: centre(s) - X), (lambda s: centre(s) + X)
S1 = np.sqrt(2 * RAD * 2 * X)      # frog on the right-hand track; the other one mirrors it
S2 = LEN - S1
PIECES = []                        # (x function, s0, s1), for laying base plates


def sweep(m, fx, s0, s1, lo=None, hi=None, polish=1.0, step=.3, drop=None, lod=0):
    """Rail along x = fx(s). lo/hi plane the section away where it lies against a stock rail."""
    PIECES.append((fx, s0, s1))
    p, pol = rail_profile(lod)
    n = len(p)
    k = max(2, int(np.ceil((s1 - s0) / step)) + 1)
    s = np.linspace(s0, s1, k)[::-1]                       # ascending z
    x = fx(s)
    dx = np.gradient(x, -s) if k > 2 else np.full(k, (x[1] - x[0]) / (s[0] - s[1]))
    d = np.diff(p, axis=0)
    en = np.stack([d[:, 1], -d[:, 0]], 1)
    en /= np.linalg.norm(en, axis=1, keepdims=True)
    nn = np.array([(a + b if a @ b > .5 else b) for a, b in ((en[max(i - 1, 0)], en[min(i, n - 2)]) for i in range(n))])
    nn /= np.linalg.norm(nn, axis=1, keepdims=True)
    acc = np.concatenate([[0], np.cumsum(np.linalg.norm(d, axis=1))])
    P = np.empty((k, n, 3))
    P[..., 0] = x[:, None] + p[:, 0] * np.sqrt(1 + dx * dx)[:, None]
    P[..., 1] = p[:, 1] + RAIL_Y0
    P[..., 2] = (ZB - s)[:, None]
    if lo is not None:
        P[..., 0] = np.maximum(P[..., 0], lo(s)[:, None])
    if hi is not None:
        P[..., 0] = np.minimum(P[..., 0], hi(s)[:, None])
    if drop is not None:
        P[..., 1] -= drop(s)[:, None] * (p[:, 1] > .1)
    N = np.zeros((k, n, 3))
    N[..., 0], N[..., 1], N[..., 2] = nn[:, 0], nn[:, 1], -nn[:, 0] * dx[:, None]
    N /= np.linalg.norm(N, axis=-1, keepdims=True)
    U = np.stack([np.broadcast_to(P[..., 2], (k, n)), np.broadcast_to(acc, (k, n))], -1)
    C = np.stack(np.broadcast_arrays(1.0, (p[:, 1] < .04) * .6, .5, pol * polish), -1)
    C = np.broadcast_to(C, (k, n, 4))
    a = (np.arange(k - 1)[:, None] * n + np.arange(n - 1)).ravel()
    T = np.concatenate([np.stack([a, a + 1, a + n + 1], 1), np.stack([a, a + n + 1, a + n], 1)])
    m.add(P.reshape(-1, 3), N.reshape(-1, 3), U.reshape(-1, 2), T, 'rail', col=C.reshape(-1, 4).astype(np.float32))
    # Sawn ends.
    i = np.arange(n // 2)
    Q = np.concatenate([np.stack([i, i + 1, n - 2 - i], 1), np.stack([i, n - 2 - i, n - 1 - i], 1)])
    Q = Q[(Q[:, 0] != Q[:, 1]) & (Q[:, 1] != Q[:, 2]) & (Q[:, 0] != Q[:, 2])]
    for e, tri, z in ((k - 1, Q, 1.0), (0, Q[:, ::-1], -1.0)):
        m.add(P[e], np.tile([0, 0, z], (n, 1)), p * 1.0, tri, 'castrust')


@generator('track', lods=2, ao=.15, stage='open')
def turnout(lod=0):
    """Crossover between two parallel tracks: planed blades, frogs, wing and check rails, point machines."""
    m = Mesh(90)
    PIECES.clear()
    step = .3 if lod == 0 else .8
    kw = dict(step=step, lod=lod)
    fine = dict(step=.12 if lod == 0 else .5, lod=lod)
    sg = np.linspace(0, LEN, 8001)
    throat = sg[np.argmax((CR(sg) - BL(sg)) < GAP)]
    wing, nose = S1 + .85, S1 + .07
    flare = lambda s, a: np.clip(s - a, 0, None) ** 2 * .35
    toe = lambda s: .013 * np.clip(1 - s / 1.6, 0, 1)

    def half(mir):
        """One turnout. mir maps it onto the other end by point symmetry of the whole crossover."""
        f = (lambda g: g) if not mir else (lambda g: (lambda s: PITCH - g(LEN - s)))
        r = (lambda a, b: (a, b)) if not mir else (lambda a, b: (LEN - b, LEN - a))
        def go(g, a, b, lo=None, hi=None, drop=None, polish=1.0, **k):
            if mir:
                lo, hi = (f(hi) if hi else None), (f(lo) if lo else None)
            sweep(m, f(g), *r(a, b), lo=lo, hi=hi, polish=polish, drop=(None if drop is None else (drop if not mir else (lambda s: drop(LEN - s)))), **k)
        # Blades planed to lie against their stock rails, running up to the throat, then bent out as wing rails.
        a_ = lambda s: np.where(s < throat, BL(s), CR(s) - GAP - flare(s, S1 + .35))
        b_ = lambda s: np.where(s < throat, CR(s), BL(s) + GAP + flare(s, S1 + .35))
        go(a_, 0, 6, lo=lambda s: CL(s) + HEAD, drop=toe, **fine)
        go(b_, 0, 6, hi=lambda s: BR(s) - HEAD, drop=toe, polish=.8, **fine)
        go(a_, 6, throat, **kw)
        go(b_, 6, throat, polish=.8, **kw)
        go(a_, throat, wing, polish=.75, **fine)
        go(b_, throat, wing, polish=.75, **fine)
        # Check rails hold the wheel off the nose from the far side.
        for g, sg_ in ((BR, -1), (CL, 1)):
            go(lambda s, g=g, q=sg_: g(s) + q * (GAP + np.clip(np.abs(s - S1) - .8, 0, None) ** 2 * .16), S1 - 1.5, S1 + 1.5, polish=.35, **fine)
        # Stretcher bars tie the blades together.
        if lod == 0:
            for s in (.25, 1.6, 3.2):
                x0, x1 = (float(f(q)(np.array(s if not mir else LEN - s))) for q in (CL, BR))
                z = ZB - (s if not mir else LEN - s)
                m.box((abs(x1 - x0) - .02, .012, .05), ((x0 + x1) / 2, .035, z), .002, 'castrust', col=(-1, .8, -1, 0))
    half(False)
    half(True)
    # Running rails outside the blades, and everything behind the frog noses.
    sweep(m, BR, -END, LEN + END, **kw)
    sweep(m, AL, -END, LEN + END, **kw)
    sweep(m, BL, nose, LEN + END, **kw)
    sweep(m, AR, -END, LEN - nose, **kw)
    sweep(m, CL, -END, LEN - nose, polish=.85, **kw)
    sweep(m, CR, nose, LEN + END, polish=.85, **kw)
    # Solid crossing noses.
    for s, sg_ in ((S1, 1), (S2, -1)):
        x = float((BL if sg_ > 0 else AR)(np.array(s)))
        q = [s + sg_ * t for t in (.12, .95)]
        w = [abs(float(centre(np.array(t)) - centre(np.array(s)))) for t in q]
        z = [ZB - t for t in q]
        lp = [(x - 0, z[0]), (x - sg_ * w[1], z[1]), (x, z[1])]
        A = np.array([(a, RAIL_Y0 + .150, b) for a, b in lp])
        t = [(0, 1, 2)] if np.cross(A[1] - A[0], A[2] - A[0])[1] > 0 else [(0, 2, 1)]
        m.add(A, np.tile([0, 1.0, 0], (3, 1)), A[:, [0, 2]], t, 'castrust')
    # Bearers: long ones carry both tracks through the middle, ordinary length at the toes.
    r = np.random.default_rng(4)
    for i in range(80):
        z = 17.7 - .6 * i
        s = ZB - z
        if not -.6 <= s <= LEN + .6:
            continue
        off = PITCH - float(centre(np.array(s)))
        x0, x1 = (-1.32, 5.52) if .3 < off < 3.9 else ((2.88, 5.52) if off <= .3 else (-1.32, 1.32))
        j = r.normal(size=2) * .025
        m.box((x1 - x0, .24, .25), ((x0 + x1) / 2 + j[0], -.12 + r.normal() * .002, z), .010 if lod == 0 else 0, 'sleeperwood', rot('y', r.normal() * .15), col=(-1, .5, -1, 0))
        xs = sorted(float(g(np.array(s))) for g, a, b in PIECES if a - .01 <= s <= b + .01)
        xs = [x for x in xs if x0 < x < x1]
        while xs:
            g = [xs.pop(0)]
            while xs and xs[0] - g[-1] < .30:
                g.append(xs.pop(0))
            a, b = g[0] - .17, g[-1] + .17
            m.box((b - a, .016, .19), ((a + b) / 2, .006, z), .003 if lod == 0 else 0, 'castrust', col=(-1, .7, -1, 0))
            if lod == 0:
                for x in (a + .04, b - .04):
                    for dz in (-.06, .06):
                        m.box((.022, .026, .022), (x, .026, z + dz), .003, 'castrust', rot('y', r.random() * 90))
                for x, q in ((g[0], -1), (g[-1], 1)):
                    m.box((.045, .026, .095), (x + q * .092, .025, z), .006, 'castrust')
    # Point machine and drive rod at the far toe, beside the siding.
    zt = ZB - LEN + .25
    with m.push((-2.02, .02, zt)):
        m.box((.46, .24, .92), (0, .16, 0), .018, 'cabinetgrey')
        m.box((.50, .035, .96), (0, .295, 0), .010, 'cabinetgrey')
        m.box((.62, .05, .16), (0, .02, -.32), .006, 'castrust')
        m.box((.62, .05, .16), (0, .02, .32), .006, 'castrust')
        if lod == 0:
            for z in (-.30, .30):
                m.bolt((.0, .312, z), (0, 1, 0), .022, 'castrust', stud=.01)
            m.box((.012, .08, .16), (.235, .19, .18), .002, 'plate_white')
    m.rod((-1.80, .10, zt), (X - .1, .05, zt), .018, 10, 'galvold')
    m.tube(spline([(-2.02, .10, zt - .46), (-2.05, .02, zt - .62), (-2.25, -.10, zt - .9), (-2.3, -.2, zt - 1.3)], 5), .022, 8, 'rubberhose')
    return m
