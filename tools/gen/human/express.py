"""What a face can do: lids that close over the ball, a mouth that opens, lips, cheeks and brows that move.
Every shape is a function of the place on the face (head frame, metres), so skin, lashes, moustache and teeth that belong together ask the same one."""
import numpy as np
from .garment import mesh_cut
from .head import EYE, EYE_R, Lips, _g, _s, across, fold, lid_fold, lids
from .skeleton import X, rot

SHAPES = ('half', 'shut', 'open', 'wide', 'smile', 'round', 'up', 'knit')
HINGE = np.array([0, -.022, -.004])                                          # the jaw turns about a line just in front of the ears
JAW = 15.                                                                    # degrees at `open` = 1
# From the edge of the lips into the mouth: metres up or down, metres in, share of the width, and how much the row goes with the lips.
ROWS = ((.0009, .0019, 1.0, 1.0), (.0027, .0046, 1.01, 1.0), (.0118, .0062, 1.10, .45), (.0165, .0200, 1.26, 0), (.0135, .0520, .95, 0))      # the cheeks lie outside the teeth
RED = 2                                                                      # rows that are still lip


def brow_line(ax):
    """Height of the middle of the brow."""
    return np.interp(ax, [.010, .020, .034, .046, .054], [.0145, .0172, .0200, .0165, .0105])


class Express:
    def __init__(self, f):
        self.f, self.lips = f, Lips(f)
        self.corner = self.lips.w                                            # where the opening ends; slit() finds out

    # -- lids -------------------------------------------------------------------------------------------------------------
    def _lid(self, a, c, share):
        """Where a height c over the middle of the eye goes when the lids close by a share: the edge slides to the line where they meet, skin above it stretches."""
        long, upper, under = lids(self.f)
        t = np.clip(a / long, -1, 1)
        up, lo = upper(t), under(t)
        meet = lo + .20 * (up - lo)
        side = 1 - _s(long, long + .0065, np.abs(a))
        top = c > (up + lo) / 2
        down = (up - meet + .0003) * share * (1 - _s(0, .0098, c - up)) * side
        rise = (meet - lo) * share * (1 - _s(0, .0080, lo - c)) * side
        return np.where(top, c - down, c + rise)

    @staticmethod
    def _ball(a, c):
        """How far the front of a lid lies before the middle of the eye."""
        r = EYE_R + .0017
        return np.sqrt(np.maximum(r * r - a * a - c * c, .0050 ** 2))

    def blink(self, P, share):
        m = np.where(P[:, 0] < 0, -1, 1)
        a, c = across(P[:, 0], P[:, 1])
        c2 = self._lid(a, c, share)
        near = (1 - _s(-.062, -.052, P[:, 2])) * (np.abs(c) < .03)
        up = across.lean[:, 1]
        d = (c2 - c) * near
        return np.stack([m * d * up[0], d * up[1], -(self._ball(a, c2) - self._ball(a, c)) * near], 1)

    def lashes(self, P, root, share):
        """Hairs on the edge of the upper lid turn about the middle of the eye as far as it does."""
        m = np.where(root[:, 0] < 0, -1, 1)
        a, c = across(root[:, 0], root[:, 1])
        long, upper, _ = lids(self.f)
        at = upper(np.clip(a / long, -1, 1)) + 1e-5                          # they grow from the edge itself
        r = np.sqrt(np.maximum((EYE_R + .0017) ** 2 - a * a, .0068 ** 2))
        turn = np.arcsin(np.clip(self._lid(a, at, share) / r, -1, 1)) - np.arcsin(np.clip(at / r, -1, 1))
        q = (P - EYE * np.stack([m, np.ones(len(P)), np.ones(len(P))], 1)) * np.stack([m, np.ones(len(P)), np.ones(len(P))], 1)
        L = across.lean
        u, v, w = q @ L[:, 0], q @ L[:, 1], -q[:, 2]
        s, k = np.sin(turn), np.cos(turn)
        v2, w2 = v * k + w * s, w * k - v * s
        d = (v2 - v)[:, None] * L[:, 1]
        return np.stack([m * d[:, 0], d[:, 1], -(w2 - w)], 1)

    # -- jaw --------------------------------------------------------------------------------------------------------------
    def jaw_share(self, P, side):
        """How far a point goes with the jaw. side: 1 on the upper lip, -1 on the lower one; matters where they touch."""
        ax, y, z = np.abs(P[:, 0]), P[:, 1], P[:, 2]
        w = self.corner
        beside = _s(w * .9, w * 1.25, ax)
        d = y - self.lips.lines(P[:, 0])[1] - beside * np.interp(z, [-.082, -.058, -.012], [0, .012, .046])
        B = .0115 + .45 * np.maximum(ax - w, 0)
        soft = _s(B, -B, d)
        open_ = np.maximum(1 - np.clip(ax / w, 0, 1) ** 2, 0) ** .42
        W = soft + ((side < 0) - soft) * open_
        neck = np.interp(z, [-.090, -.060, -.030, 0, .060], [-.145, -.130, -.108, -.085, -.050])
        return W * _s(-.012, .022, y - neck) * (1 - _s(-.012, .014, z))

    def jaw(self, P, W, turn=JAW):
        q = (P - HINGE) @ rot(X, -turn).T + HINGE + (0, 0, -.0015 * turn / JAW) - P
        return q * W[:, None]

    # -- lips, cheeks, brows ----------------------------------------------------------------------------------------------
    def pull(self, P, N, side):
        """The rest of each shape: what muscles do to the skin, without the jaw."""
        x, y, z = P.T
        m, ax, w = np.where(x < 0, -1, 1), np.abs(x), self.lips.w
        d = y - self.lips.lines(x)[1]
        front = 1 - _s(-.066, -.048, z)
        t = np.clip(ax / w, 0, 1)
        out = np.where(ax > w, _g(ax - w, .0150), 1.)
        ring = _g(d, .0165) * out * front                                    # skin that goes with the lips
        mid = np.maximum(1 - t ** 2.4, 0) ** .75
        # Lips part from their line: most at the red, nothing at the nose and the chin.
        part = lambda up, lo: np.where(side > 0, up * (1 - _s(.004, .021, d)), -lo * (1 - _s(.006, .024, -d))) * mid * front
        cheek = np.exp(-((ax - .041) / .015) ** 2 - ((y + .030) / .014) ** 2) * front
        crease = np.minimum(fold(x, y), 0) * front
        flat = N * (1, .4, 1)
        S = {}

        def put(k, dx, dy, dz, along=0.):
            S[k] = np.stack([m * dx, dy, dz], 1) + flat * np.reshape(along, (-1, 1))
        zero = np.zeros(len(P))
        put('open', -.0026 * t * ring, part(.0016, .0010), .0006 * ring, -.0016 * np.exp(-((ax - .040) / .012) ** 2 - ((y + .062) / .016) ** 2) * front)
        put('wide', .0070 * t * ring, part(.0038, .0046) - .0014 * t ** 2 * ring + .0018 * cheek, (.0034 * t ** 2 + .0006) * ring, .0016 * cheek + .9 * crease)
        put('smile', .0068 * t * ring, part(.0044, .0002) + (.0066 * t ** 2 - .0010 * (1 - t ** 2)) * ring + .0042 * cheek, .0036 * t ** 2 * ring, .0032 * cheek + .7 * crease)
        put('round', -.0092 * t * ring, part(.0022, .0022), -(.0052 - .0022 * t ** 2) * ring, zero)
        # Brows: a band of skin between the fold of the lid and the edge of the hat.
        over = y - brow_line(ax)
        brow = _s(-.0115, -.0040, over) * (1 - _s(.0040, .0340, over)) * (1 - _s(-.066, -.046, z))
        put('up', zero, .0062 * brow * (.80 + .20 * _s(.010, .032, ax)) * (1 - _s(.050, .062, ax)), zero, zero)
        inner = _g(ax - .0150, .0135)
        between = _g(y - .0135, .0085)
        put('knit', -.0034 * inner * brow * _s(0, .006, ax), (-.0052 * inner + .0014 * _g(ax - .046, .010)) * brow, zero,
            (.0013 * _g(ax, .0065) - .0014 * _g(ax - .0056, .0019)) * between * (1 - _s(-.080, -.066, z)))
        # Smiling and gritting push the lower lid up a little.
        a, c = across(x, y)
        bag = _g(a, .0115) * _s(-.0165, -.0070, c) * (1 - _s(-.0030, -.0005, c)) * front
        S['smile'][:, 1] += .0022 * bag
        S['wide'][:, 1] += .0008 * bag
        return S

    def skin(self, P, N, side):
        """All shapes of the outer skin: name -> how far each point goes."""
        S = self.pull(P, N, side)
        S['open'] = S['open'] + self.jaw(P, self.jaw_share(P, side))
        # Drawn over the ball, the lid is smooth: its fold goes.
        flat = -N * (lid_fold(self.f, *P.T) * _s(-.001, .004, across(P[:, 0], P[:, 1])[1]))[:, None]
        S['half'], S['shut'] = self.blink(P, .5) + .55 * flat, self.blink(P, 1.) + .92 * flat
        return {k: S[k] for k in SHAPES}


# -- the opening ----------------------------------------------------------------------------------------------------------
def slit(V, F, lips):
    """Cut the skin open along the line where the lips meet. Returns points, faces, side of each point, and the points along the upper and the lower edge from right to left;
    both edges share the corners of the mouth."""
    s = V[:, 1] - lips.lines(V[:, 0])[1]
    T, F = mesh_cut(np.c_[V, s], F, s, (np.abs(V[:, 0]) < lips.w * .985) & (V[:, 2] < -.076) & (np.abs(s) < .012), near=.35)
    V, s = T[:, :3], T[:, 3]
    on = np.abs(s) < 1e-12
    s[on] = 0                                                                # on the line is on neither side, whatever rounding says
    low = s[F].sum(1) < 0
    E = np.concatenate([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 0]]])
    lo = np.tile(low, 3)
    keep = on[E].all(1)
    up_ = {tuple(sorted(e)) for e in E[keep & ~lo].tolist()} & {tuple(sorted(e)) for e in E[keep & lo].tolist()}
    nb = {}
    for a, b in up_:
        nb.setdefault(a, []).append(b)
        nb.setdefault(b, []).append(a)
    ends = [a for a, q in nb.items() if len(q) == 1]
    assert len(ends) == 2 and max(map(len, nb.values())) == 2, f'the line between the lips is not one line: {len(ends)} ends'
    path = [max(ends, key=lambda i: V[i, 0])]
    while len(path) < len(nb):
        path.append(next(b for b in nb[path[-1]] if len(path) < 2 or b != path[-2]))
    path = np.array(path)
    assert np.abs(V[path[[0, -1]], 0]).min() > lips.w * .80, 'the mouth is cut open too short'
    twin = np.arange(len(V))
    twin[path[1:-1]] = len(V) + np.arange(len(path) - 2)
    side = np.where(s < 0, -1, 1)
    stray, above = on.copy(), np.zeros(len(V), bool)                         # touches the line without being part of the opening: goes with the skin around it
    stray[path], above[F[~low]] = False, True
    side[stray & ~above] = -1
    F = F.copy()
    F[low] = twin[F[low]]
    return np.concatenate([V, V[path[1:-1]]]), F, np.r_[side, -np.ones(len(path) - 2, int)], path, twin[path]


def lining(V, F, upper, lower, ex):
    """Rows of points from the edge of the lips to the back of the mouth. Returns rows (first the edge itself), the share of the jaw and the pull of the lips for each of its points,
    and the order of the points: along the upper edge from right to left and back along the lower one."""
    ring = np.r_[upper, lower[-2:0:-1]]
    side = np.r_[np.ones(len(upper)), -np.ones(len(lower) - 2)]
    side[[0, len(upper) - 1]] = 0                                            # the corners
    E = V[ring]
    t = np.clip(E[:, 0] / np.abs(E[:, 0]).max(), -1, 1)
    height = np.maximum(1 - t ** 2, 0) ** .5
    rows = [E]
    for up, into, wide, _ in ROWS:
        q = E * (wide, 1, 1) + (0, 0, into)
        q[:, 1] += side * height * up
        rows.append(q)
    return ring, side, rows


def strip(n, a, b):
    """Faces between two closed rows of n points that start at a and b."""
    i, j = np.arange(n), (np.arange(n) + 1) % n
    return np.concatenate([np.stack([a + i, a + j, b + j], 1), np.stack([a + i, b + j, b + i], 1)])


# -- teeth and tongue -----------------------------------------------------------------------------------------------------
def lump(c, r, R=np.eye(3), p=2., seg=12, rings=8, taper=0.):
    """A rounded block: points, faces turned outwards. p: 2 is an ellipsoid, higher is squarer. taper: narrower towards its own top."""
    u, v = np.arange(seg) * 2 * np.pi / seg, np.linspace(-np.pi / 2, np.pi / 2, rings)
    f = lambda q: np.sign(q) * np.abs(q) ** (2 / p)
    P = np.array([[f(np.cos(b)) * f(np.cos(a)), f(np.sin(b)), f(np.cos(b)) * f(np.sin(a))] for b in v for a in u])
    P[:, [0, 2]] *= 1 - taper * P[:, 1:2]
    F = np.concatenate([strip(seg, k * seg, (k + 1) * seg) for k in range(rings - 1)])
    return (P * r) @ R.T + c, F


# Half a row of teeth from the middle outwards: width, height, thickness.
UPPER = ((8.6, 10.6, 7.0), (6.7, 9.2, 6.2), (7.7, 10.2, 7.6), (7.0, 8.4, 9.0), (6.8, 7.8, 9.2), (10.0, 7.4, 10.6))
LOWER = ((5.4, 8.8, 5.9), (5.9, 9.2, 6.2), (6.8, 10.4, 7.4), (7.0, 8.6, 7.6), (7.1, 8.0, 8.2), (10.8, 7.4, 10.2))


def bite(lips, front):
    """Two rows of teeth in their gums, and a tongue. front: z of the skin where the lips meet. Returns [(points, faces, kind, with the jaw)]; kind 1 teeth, 0 flesh."""
    out = []
    line = lips.lines(np.zeros(1))[1][0]
    for row, edge, back, half, jaw in ((UPPER, line - .0021, .0054, .0275, 0.), (LOWER, line - .0014, .0080, .0250, 1.)):
        s = np.linspace(0, np.pi / 2, 200)
        bow = lambda q: (np.sign(q) * np.abs(np.sin(q)) ** .77, 1 - np.abs(np.cos(q)) ** .77)   # the arch, seen from above: flatter in front than an ellipse, as the lips are
        A = np.stack([half * bow(s)[0], front + back + .044 * bow(s)[1]], 1)
        run = np.r_[0, np.cumsum(np.linalg.norm(np.diff(A, axis=0), axis=1))]
        at, up = 0., -1. if jaw else 1.
        for w, h, d in np.array(row) * 1e-3:
            c = at + w / 2
            at += w * .985
            px, pz = np.interp(c, run, A[:, 0]), np.interp(c, run, A[:, 1])
            tx, tz = np.interp(c + .001, run, A[:, 0]) - px, np.interp(c + .001, run, A[:, 1]) - pz
            yaw = -np.degrees(np.arctan2(tz, tx))
            for m in (-1, 1):
                P, F = lump((0, 0, 0), (w * .505, h / 2, d / 2), p=3.4, taper=.10 * up)
                P = P @ rot(np.array([0, 1., 0]), yaw).T * (m, 1, 1) + (m * px, edge + up * h / 2, pz + d / 2)
                out.append((P, F[:, ::-1] if m < 0 else F, 1., jaw))
        # Gum: a rounded band over the roots.
        n, seg = 24, 8
        k = np.linspace(-1.25, 1.25, n)
        a = np.arange(seg) * 2 * np.pi / seg
        G = np.stack([np.stack([half * bow(q)[0] * (1 + .10 * np.sin(a)) * .97, edge + up * (.0125 + .0050 * np.cos(a)), front + back + .0040 + .044 * bow(q)[1] - .0046 * np.sin(a)], 1) for q in k]).reshape(-1, 3)
        out.append((G, np.concatenate([strip(seg, i * seg, (i + 1) * seg) for i in range(n - 1)]), 0., jaw))
    P, F = lump((0, line - .0125, front + .0390), (.0190, .0072, .0270), rot(X, 6), 2.3, 18, 11)
    P[:, 1] -= .0016 * np.exp(-(P[:, 0] / .0035) ** 2) * (P[:, 1] > line - .0125)            # the furrow along the middle
    out.append((P, F, .25, 1.))
    # Every surface faces outwards, whichever way it was wound.
    done = []
    for P, F, kind, jaw in out:
        n = np.cross(P[F[:, 1]] - P[F[:, 0]], P[F[:, 2]] - P[F[:, 0]])
        axis = P.mean(0) if kind else None
        o = P[F].mean(1) - (axis if axis is not None else np.stack([P[F].mean(1)[:, 0], np.full(len(F), P[:, 1].mean()), P[F].mean(1)[:, 2]], 1))
        done.append((P, F if (n * o).sum() > 0 else F[:, ::-1], kind, jaw))
    return done
