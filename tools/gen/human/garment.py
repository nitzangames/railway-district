"""Clothes: a loose volume round the body becomes a sheet, is cut into panels along seam lines, and draped.

A Garment keeps two shapes: `sewn`, as cut on the stand, from which panels and seam distances are measured, and `V`, as it hangs.
"""
import numpy as np
from kit.implicit import Vox, ball, cone, ell, neighbours, smooth, sweep, trim, vertex_normals
from .rig import Neighbours, arm_side, between, bind, lbs, pose, unpose, _n
from .skeleton import SIDES, X, Y, Z, rot

# Poses clothes are fitted in: bone -> (axis, degrees), in neutral axes.
STAND = {'forearm_r': (X, 14), 'forearm_l': (X, 14), 'upperarm_r': (Z, 7), 'upperarm_l': (Z, -7)}
ELBOWS = {**STAND, 'forearm_r': (X, 105), 'forearm_l': (X, 105)}


class Garment:
    def __init__(self, name, V, F, rims=None):
        self.name, self.sewn, self.V, self.F = name, V, V.copy(), F
        self.rim = rims
        self.poses, self.extra = {}, {}

    def edges(self):
        return neighbours(len(self.V), tris(self.F))

    def cut(self, lines, names):
        """Cut panels after draping: every shape and every weight is carried along. lines(points) -> {name: (distance, along, where)}."""
        P = [self.sewn, self.V] + [self.poses[k] for k in self.poses] + [self.W] + [np.asarray(v, float).reshape(len(self.V), -1) for v in self.extra.values()]
        w = np.cumsum([0] + [p.shape[1] for p in P])
        T, F = np.concatenate(P, 1).astype(float), tris(self.F)
        for n in names:
            s, _, on = lines(T[:, :3])[n]
            T, F = mesh_cut(T, F, s, on)
        P = [T[:, w[i]:w[i + 1]] for i in range(len(P))]
        self.sewn, self.V, self.F, self.W = P[0], P[1], F, P[2 + len(self.poses)]
        self.extra = {k: P[3 + len(self.poses) + i] for i, k in enumerate(self.extra)}
        self.poses = {k: P[2 + i] for i, k in enumerate(self.poses)}
        nb = Neighbours(len(self.V), self.edges())
        edge = np.unique(np.concatenate(rims(self.F)))
        for a in (.5, -.52, .5, -.52):
            self.V = nb.smooth(self.V, 1, a, edge)
            self.poses = {k: nb.smooth(p, 1, a, edge) for k, p in self.poses.items()}


def limb(P, joints):
    """Coordinates along a chain of joints: metres from the first, and offsets sideways and frontways from its axis."""
    best, s, ax = np.full(len(P), 9.), np.zeros(len(P)), np.zeros((len(P), 3))
    run = 0
    for i in range(len(joints) - 1):
        a, b = joints[i], joints[i + 1]
        ln = np.linalg.norm(b - a)
        d = (b - a) / ln
        t = (P - a) @ d
        lo, hi = (-9 if i == 0 else 0), (9 if i == len(joints) - 2 else ln)
        c = a + np.clip(t, lo, hi)[:, None] * d
        q = np.linalg.norm(P - c, axis=1)
        m = q < best
        best[m], s[m], ax[m] = q[m], (run + np.clip(t, lo, hi))[m], (P - c)[m]
        run += ln
    return s, ax


def mesh_cut(X_, F, s, on=None, near=.5):
    """Make mesh edges run exactly along s = 0. X_: any values per point, positions included, all of which move and split alike. on: points the line may touch.

    The nearest point of every crossing edge slides onto the line; what still crosses after that is split.
    """
    X_, s = X_.copy(), s.copy()
    act = np.ones(len(X_), bool) if on is None else on
    for _ in range(3):
        a, b = neighbours(len(X_), F).T
        m = (s[a] * s[b] < 0) & act[a] & act[b]
        a, b = a[m], b[m]
        if not len(a):
            break
        t = s[a] / (s[a] - s[b])
        w, o, tt = np.where(t < .5, a, b), np.where(t < .5, b, a), np.minimum(t, 1 - t)
        i = np.argsort(tt)
        i = i[np.unique(w[i], return_index=True)[1]]                         # each point follows its closest crossing
        i = i[tt[i] <= near]
        X_[w[i]] += (X_[o[i]] - X_[w[i]]) * tt[i][:, None]
        s[w[i]] = 0
    a, b = neighbours(len(X_), F).T
    m = (s[a] * s[b] < 0) & act[a] & act[b]
    a, b = a[m], b[m]
    t = s[a] / (s[a] - s[b]) if len(a) else np.zeros(0)
    lut = {(int(x), int(y)): len(X_) + i for i, (x, y) in enumerate(zip(a, b))}
    X_ = np.concatenate([X_, X_[a] + (X_[b] - X_[a]) * t[:, None]])
    out, keep = [], np.ones(len(F), bool)
    key = np.sort(np.stack([F, np.roll(F, -1, 1)], -1), -1)                  # edge i: corners i, i+1
    big = int(len(X_)) + 1
    have = np.isin(key[..., 0] * big + key[..., 1], np.array([x * big + y for x, y in lut], np.int64))
    for f in np.nonzero(have.any(1))[0]:
        keep[f] = False
        c = F[f]
        mid = [lut[(int(key[f, i, 0]), int(key[f, i, 1]))] if have[f, i] else -1 for i in range(3)]
        n = have[f].sum()
        if n == 1:
            i = int(np.nonzero(have[f])[0][0])
            j, k = (i + 1) % 3, (i + 2) % 3
            out += [(c[i], mid[i], c[k]), (mid[i], c[j], c[k])]
        elif n == 2:
            i = [q for q in range(3) if not have[f, q]][0]                   # the whole edge
            j, k = (i + 1) % 3, (i + 2) % 3
            out += [(mid[k], mid[j], c[k]), (c[i], c[j], mid[j]), (c[i], mid[j], mid[k])]
        else:
            out += [(c[0], mid[0], mid[2]), (mid[0], c[1], mid[1]), (mid[2], mid[1], c[2]), (mid[0], mid[1], mid[2])]
    return X_, np.concatenate([F[keep], np.array(out, F.dtype).reshape(-1, 3)])


def tris(Q):
    Q = np.asarray(Q)
    if Q.shape[1] == 3:
        return Q
    return np.concatenate([Q[:, :3], Q[Q[:, 3] != Q[:, 2]][:, [0, 2, 3]]])


def rims(F):
    """Open edges as closed loops of point indices, following the winding."""
    e = np.concatenate([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 0]]])
    k = e[:, 0].astype(np.int64) * (F.max() + 1) + e[:, 1]
    r = e[:, 1].astype(np.int64) * (F.max() + 1) + e[:, 0]
    e = e[~np.isin(k, r)]
    nxt = dict(map(tuple, e.tolist()))
    loops = []
    while nxt:
        a, lp = next(iter(nxt)), []
        while a in nxt:
            lp.append(a)
            a = nxt.pop(a)
        loops.append(np.array(lp))
    return sorted(loops, key=len)[::-1]


class Hoodie:
    """Pullover with set-in sleeves, ribbed hem and cuffs. ease: extra girth in metres; length: hem below the hip joint."""

    def __init__(self, sk, body, h=.0085, ease=.024, length=.055):
        self.sk, k = sk, sk.k
        J = sk.J
        dy = J['thigh_r'][1] - .916 * k
        P = lambda x, y, z: np.array([x, y, z]) * k + (0, dy, 0)
        self.hem_y = J['thigh_r'][1] - length * k
        self.rib_h, self.rib_c = .062 * k, .068 * k
        w = abs(J['upperarm_r'][0]) / (.178 * k)
        lo, hi = J['hand_l'] - .12, J['hand_r'] + .12
        lo = np.minimum(lo, (-.3, self.hem_y - .05, -.24))
        hi = np.maximum(hi, (.3, sk.top[1] + .12, .24))
        v = Vox(lo, hi, h)
        e = ease * k
        bot = (self.hem_y - .03 - dy) / k
        v.add(sweep([(*P(0, y, z), a * k + e, b * k + e) for y, z, a, b in (
            (bot, .012, .158, .108), (.98, .012, .160, .110), (1.08, .008, .158, .108), (1.18, .005, .160 * w, .108), (1.28, .002, .164 * w, .110), (1.36, .006, .158 * w, .104), (1.42, .014, .120 * w, .080), (1.46, .022, .070 * w, .058))], p=2.4, axis=Y))
        v.add(cone(P(.035, 1.475, .026), P(.150 * w, 1.432, .018), .050 * k, .050 * k), .06, True)
        for s, m in SIDES:
            a, b, c = J['upperarm_' + s], J['forearm_' + s], J['hand_' + s]
            u = lambda p, q, t: p + (q - p) * t
            v.add(sweep([(*q, r1 * k + e * .55, r2 * k + e * .55) for q, r1, r2 in (
                (u(a, b, -.05) + np.array([-m * .01, .0, 0]), .068, .072), (u(a, b, .25), .062, .066), (u(a, b, .6), .054, .056), (b, .050, .052), (u(b, c, .35), .048, .048), (u(b, c, .66), .040, .039), (u(b, c, .80), .0365 - e * .55, .0320 - e * .55), (u(b, c, 1.12), .0345 - e * .55, .0275 - e * .55))], side=np.cross(b - a, X * m)), .05)
        # The hood is cut in one with the body, standing up round the head; it falls back when draped.
        v.add(sweep([(*P(0, y, z), a * k, b * k) for y, z, a, b in ((1.44, .020, .088, .078), (1.50, .022, .092, .092), (1.57, .026, .106, .116), (1.66, .030, .116, .134), (1.74, .034, .108, .126), (1.79, .036, .080, .095))], p=2.2, axis=Y), .035)
        self.n0 = P(0, 1.475, .04)
        self.body = body
        v.d = np.minimum(v.d, _lookup(body, v) - .007)                       # never tighter than skin and a shirt
        V, Q, _ = v.mesh(relax=4)
        F = Q
        # Openings: neck, hem, wrists.
        V, F, _ = trim(V, F, lambda p: np.where(p[:, 2] < .03 * k, .084 * k * np.sqrt(np.clip((p[:, 1] - P(0, 1.470, 0)[1]) / (.10 * k), 0, 1) * np.clip((P(0, 1.825, 0)[1] - p[:, 1]) / (.06 * k), 0, 1)) - np.abs(p[:, 0]) - 1e-4, -1))
        V, F, _ = trim(V, F, lambda p: self.hem_y - p[:, 1] - 9 * (np.abs(p[:, 0]) > .26))
        for s, m in SIDES:
            c, d = J['hand_' + s], _n(J['hand_' + s] - J['forearm_' + s])
            V, F, _ = trim(V, F, lambda p, c=c, d=d: np.where(np.linalg.norm(p - c, axis=1) < .2, (p - c - d * .008 * k) @ d, -1))
        V, F = biggest(V, F)
        self.g = Garment('hoodie', V, F)
        self.weights()

    # -- pattern ------------------------------------------------------------------------------------------------
    def lines(self, V):
        """Signed distances to every seam line, distance along it, and where it runs."""
        sk, J, k = self.sk, self.sk.J, self.sk.k
        out = {}
        arm = np.full(len(V), -1.)
        for s, m in SIDES:
            q = arm_side(sk, V, s)
            on = V[:, 0] * m > 0
            arm = np.where(on, q, arm)
        torso = arm < 0
        ang = np.arctan2(V[:, 1] - (J['upperarm_r'][1] - .05 * k), V[:, 2] - .012 * k)
        out['armhole'] = (arm, ang * .085 * k, V[:, 1] > .5)
        d = V - self.n0
        r = np.hypot(V[:, 0], V[:, 2] - .022 * k)
        up = d[:, 1] - .43 * d[:, 2] - .040 * k * (V[:, 0] / (.09 * k)) ** 2
        neck = np.minimum(up, (.150 * k - r) * .6)                           # positive on the hood
        neck = np.where(V[:, 1] > 1.40 * k, neck, -1)
        hood = neck > 0
        out['neck'] = (neck, np.arctan2(V[:, 0], V[:, 2]) * .10, torso & (V[:, 1] > 1.36 * k))
        out['crown'] = (V[:, 0], V[:, 1] + V[:, 2], hood & (V[:, 2] > 0) | hood & (V[:, 1] > 1.70 * k))
        out['side'] = (V[:, 2] - .014 * k, V[:, 1] + np.abs(V[:, 0]), torso & ~(neck > 1e-6))
        out['hem'] = (V[:, 1] - self.hem_y - self.rib_h, np.arctan2(V[:, 0], V[:, 2]) * .17, torso & (V[:, 1] < self.hem_y + .3))
        y0, y1 = self.hem_y + self.rib_h + .004 * k, self.hem_y + self.rib_h + .185 * k
        t = np.clip((V[:, 1] - y0) / (y1 - y0), 0, 1)
        wide = np.interp(t, [0, .28, 1], [.142 * k, .142 * k, .088 * k])       # slanted openings for the hands
        out['pocket'] = (np.maximum(np.abs(V[:, 0]) - wide, V[:, 1] - y1), V[:, 1] + np.abs(V[:, 0]), (V[:, 2] < 0) & torso & (V[:, 1] > y0) & (V[:, 1] < y1 + .06))
        L, U = np.full(len(V), 9.), np.zeros(len(V))
        for s, m in SIDES:
            on = (arm > 0) & (V[:, 0] * m > 0)
            chain = [J['upperarm_' + s], J['forearm_' + s], J['hand_' + s]]
            t, ax = limb(V, chain)
            d = _n(chain[1] - chain[0])
            side = _n(np.cross(d, X * m))                                    # across, as seen from outside the arm
            under = _n(np.cross(d, side))
            under = under if under[1] < 0 else -under
            L[on], U[on] = (ax @ side)[on], (ax @ under)[on]
            total = np.linalg.norm(chain[1] - chain[0]) + np.linalg.norm(chain[2] - chain[1])
            out['cuff_' + s] = (total - self.rib_c + .008 * k - t, np.arctan2(ax @ side, ax @ under) * .05, on)
        out['under'] = (L, sum(np.abs(V[:, i]) for i in (0, 1)), (arm > 0) & (U > 0))
        return out

    def cut(self):
        g = self.g
        g.cut(self.lines, ('hem', 'cuff_r', 'cuff_l', 'armhole', 'neck', 'crown', 'side', 'under', 'pocket'))
        c = g.sewn[g.F].mean(1)
        q = self.lines(c)
        arm = q['armhole'][0] > 0
        front = q['side'][0] < 0
        rib = np.zeros(len(c), bool)
        rib |= ~arm & (q['hem'][0] < 0)
        for s in 'rl':
            rib |= arm & q['cuff_' + s][2] & (q['cuff_' + s][0] < 0)
        # Panels: front, back, right sleeve, left sleeve; the same again in rib.
        hood = ~arm & (q['neck'][0] > 0)
        g.panel = np.where(hood, np.where(c[:, 0] > 0, 8, 9), np.where(arm, np.where(c[:, 0] > 0, 2, 3), np.where(front, 0, 1)) + 4 * rib)
        g.rib = rib
        g.pocket = ~arm & front & ~rib & ~hood & (q['pocket'][0] < 0) & (c[:, 1] > self.hem_y + self.rib_h)

    def weights(self):
        g, sk = self.g, self.sk
        g.W = bind(sk, g.sewn, g.F, blend=.05)
        q = self.lines(g.sewn)
        arm = q['armhole'][0] > 0
        soft = lambda s: np.clip(.5 - s / .008, 0, 1)
        flat_cuffs = .25                                                     # cut to fit, so neither longer nor shorter
        self.ribw = np.maximum(np.where(~arm, soft(q['hem'][0]), 0), flat_cuffs * np.maximum(np.where(q['cuff_r'][2], soft(q['cuff_r'][0]), 0), np.where(q['cuff_l'][2], soft(q['cuff_l'][0]), 0)))
        n = q['neck'][0]
        self.hood = np.clip(n / .02, 0, 1)
        cuffs = np.maximum(np.where(q['cuff_r'][2], np.clip(.5 - q['cuff_r'][0] / .02, 0, 1), 0), np.where(q['cuff_l'][2], np.clip(.5 - q['cuff_l'][0] / .02, 0, 1), 0))
        self.pin = np.maximum(cuffs, .5 * np.clip(1 - np.abs(n + .012) / .014, 0, 1) * (np.hypot(g.sewn[:, 0], g.sewn[:, 2]) < .16))

    def hang(self, BV, BF, BW, what='stand', head=None, frames=26, settle=26, **kw):
        """Drape over the body from the sewn pose. BV, BF, BW: body points, faces, weights."""
        g, sk = self.g, self.sk
        kw = {**dict(slack=.04, tight=.12, stiff=20, bend=6, mass=.55, wind=((0, -.25, 1), 700, 14)), **kw}
        path = {'stand': [({}, STAND, 8)], 'elbows': [({}, STAND, 6), (STAND, ELBOWS, 9)]}[what]
        seq, own = [BV], [g.sewn]
        for a, b, n in path:
            for i in range(n):
                M = pose(sk, between(a, b, (i + 1) / n))
                seq.append(lbs(BW, M, BV))
                own.append(lbs(g.W, M, g.sewn))
        if head is not None:                                                 # out of the way while the hood comes down
            for i in range(len(seq)):
                seq[i] = seq[i] + head[:, None] * np.array([0, .45, 0]) * np.clip((len(seq) - 1 - i) / 3, 0, 1)
        from .cloth import drape
        flat = kw['slack'] / (kw['slack'] + kw['tight'])                      # neither longer nor shorter: the hood
        P = drape(g.sewn, g.F, seq, BF, frames=int(frames * (len(seq) - 1) / 8), settle=settle, pin=self.pin, shrink=np.maximum(self.ribw, self.hood * flat), follow=own, **kw)
        return P, pose(sk, between({}, path[-1][1], 1))


def _lookup(body, v):
    """Body distances on another grid."""
    ax = [v.lo[i] + v.h * np.arange(v.n[i]) for i in range(3)]
    G = np.stack(np.meshgrid(*ax, indexing='ij'), -1).reshape(-1, 3)
    out = np.empty(len(G), np.float32)
    inside = ((G > body.lo) & (G < body.lo + body.h * (body.n - 1))).all(1)
    out[:] = 1
    out[inside] = body.at(G[inside])
    return out.reshape(v.n)


def biggest(V, F):
    """Drop loose scraps."""
    e = neighbours(len(V), F)
    lab = np.arange(len(V))
    while True:
        m = np.minimum(lab[e[:, 0]], lab[e[:, 1]])
        n = lab.copy()
        np.minimum.at(n, e[:, 0], m)
        np.minimum.at(n, e[:, 1], m)
        n = n[n]
        if (n == lab).all():
            break
        lab = n
    top = np.bincount(lab).argmax()
    F = F[lab[F[:, 0]] == top]
    u, f = np.unique(F, return_inverse=True)
    return V[u], f.reshape(F.shape)


class Joggers:
    """Tapered track trousers with ribbed ankle cuffs; the waist stays under the top."""

    def __init__(self, sk, body, h=.0085, ease=.013):
        self.sk, k = sk, sk.k
        J = sk.J
        hip = J['thigh_r'][1]
        dy = hip - .916 * k
        P = lambda x, y, z: np.array([x, y, z]) * k + (0, dy, 0)
        q = abs(J['thigh_r'][0]) / (.092 * k)
        self.waist, self.rib_c = hip + .095 * k, .058 * k
        self.ankle = J['foot_r'][1] + .020 * k
        v = Vox((-.30, .03, -.24), (.30, self.waist + .05, .26), h)
        e = ease * k
        v.add(sweep([(*P(0, y, z), a * k + e * f, b * k + e * f) for y, z, a, b, f in (
            (.845, .012, .150 * q, .100, 1.0), (.90, .012, .168 * q, .110, .9), (.95, .010, .164 * q, .106, .7), (1.00, .008, .150 * q, .098, .5), (1.06, .006, .142 * q, .094, .5))], p=2.3, axis=Y))
        for s, m in SIDES:
            a, b, c = J['thigh_' + s], J['shin_' + s], J['foot_' + s]
            u = lambda p, r, t: p + (r - p) * t
            v.add(sweep([(*(qq + np.array([m * x, 0, z]) * k), r1 * k + e * f, r2 * k + e * f) for qq, x, z, r1, r2, f in (
                (u(a, b, .02), -.004, .006, .084, .096, 1.1), (u(a, b, .25), 0, .002, .083, .089, 1.1), (u(a, b, .55), 0, -.002, .071, .075, 1.1), (u(a, b, .85), 0, 0, .060, .062, 1.0), (b, 0, .001, .056, .060, 1.0),
                (u(b, c, .25), 0, .010, .055, .059, .9), (u(b, c, .55), 0, .008, .047, .051, .8), (u(b, c, .80), 0, .004, .038, .044, .5), (u(b, c, 1.1), 0, .002, .036, .043, .2))]), .05)
        self.body = body
        # Two legs, not one skirt: a gap that opens below the crotch.
        x = np.abs(v.lo[0] + v.h * np.arange(v.n[0]))[:, None, None]
        y = (v.lo[1] + v.h * np.arange(v.n[1]))[None, :, None]
        v.d = np.maximum(v.d, (np.minimum((hip - .088 * k - y) * .5, .0085) - x).astype(np.float32))
        v.d = np.minimum(v.d, _lookup(body, v) - .0055)
        V, Q, _ = v.mesh(relax=4)
        F = Q
        V, F, _ = trim(V, F, lambda p: p[:, 1] - self.waist)
        V, F, _ = trim(V, F, lambda p: self.ankle - p[:, 1])
        V, F = biggest(V, F)
        self.g = Garment('joggers', V, F)
        self.weights()

    def lines(self, V):
        J, k = self.sk.J, self.sk.k
        out = {}
        crotch = J['thigh_r'][1] - .075 * k
        right = V[:, 0] > 0
        zc = np.interp(V[:, 1], [J['foot_r'][1], J['shin_r'][1], J['thigh_r'][1]], [J['foot_r'][2] - .004, J['shin_r'][2] + .002, .010 * k])
        out['leg'] = (V[:, 2] - zc, V[:, 1], np.ones(len(V), bool))
        out['rise'] = (V[:, 0], V[:, 1] * np.where(V[:, 2] > 0, 1, -1), V[:, 1] > crotch - .06 * k)
        a = np.where(right, V[:, 0] - J['foot_r'][0], V[:, 0] - J['foot_l'][0])
        out['cuff'] = (V[:, 1] - self.ankle - self.rib_c, np.arctan2(a, V[:, 2] - zc) * .045, np.ones(len(V), bool))
        return out

    def cut(self):
        g = self.g
        g.cut(self.lines, ('cuff', 'leg', 'rise'))
        c = g.sewn[g.F].mean(1)
        q = self.lines(c)
        g.rib = q['cuff'][0] < 0
        g.panel = (c[:, 0] < 0) * 1 + (q['leg'][0] > 0) * 2 + 4 * g.rib

    def weights(self):
        g, sk = self.g, self.sk
        g.W = bind(sk, g.sewn, g.F, blend=.055)
        self.ribw = np.clip(.5 - self.lines(g.sewn)['cuff'][0] / .008, 0, 1)
        y = g.sewn[:, 1]
        self.pin = np.maximum(np.clip((y - (self.waist - .055)) / .035, 0, 1), np.clip(.5 - self.lines(g.sewn)['cuff'][0] / .02, 0, 1))

    POSES = {
        'stand': {},
        'knees': {'shin_r': (X, -100), 'shin_l': (X, -100), 'thigh_r': (X, 15), 'thigh_l': (X, 15)},
        'hip_r': {'thigh_r': (X, 85), 'shin_r': (X, -85), 'thigh_l': (X, -12), 'shin_l': (X, -20)},
        'hip_l': {'thigh_l': (X, 85), 'shin_l': (X, -85), 'thigh_r': (X, -12), 'shin_r': (X, -20)}}

    def hang(self, BV, BF, BW, what='stand', frames=30, settle=24, **kw):
        g, sk = self.g, self.sk
        arms = np.isin(np.argmax(BW, 1), [i for i, b in enumerate(sk.bones) if b.split('_')[0].rstrip('123') in ('upperarm', 'forearm', 'hand', 'thumb', 'index', 'middle', 'ring', 'little')])
        BF = BF[~arms[BF].any(1)]                                            # hanging hands would push the cloth in
        kw = {**dict(slack=.05, tight=.14, stiff=14, bend=1.4, mass=.4), **kw}
        to = self.POSES[what]
        if what.startswith('hip'):
            frames, kw['quality'] = 48, 8                                    # a quick thigh would slip through
        n = 10
        Ms = [] if what == 'stand' else [pose(sk, between({}, to, (i + 1) / n)) for i in range(n)]
        seq, own = [BV] + [lbs(BW, M, BV) for M in Ms], [g.sewn] + [lbs(g.W, M, g.sewn) for M in Ms]
        from .cloth import drape
        P = drape(g.sewn, g.F, seq, BF, frames=frames, settle=settle if len(seq) > 1 else 40, pin=self.pin, shrink=self.ribw * .32, follow=own, **kw)
        return P, pose(sk, between({}, to, 1))
