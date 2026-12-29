"""Organic modelling: volumes that melt into each other on a voxel grid, turned into an even, smooth mesh.

    v = Vox((-.3, .8, -.2), (.3, 1.5, .2), .005)
    v.add(cone(hip, knee, .085, .055), .03).add(ball(knee, .056), .02).cut(ell(eye, (.02, .01, .02)), .004)
    V, Q, N = v.mesh()

Shapes are signed distances in metres, negative inside. Every shape carries its bounding box, so a grid only pays for what a shape touches.
Distances are dependable within the grid's `reach` of a surface; a short reach makes fine grids much quicker.
"""
import numpy as np

REACH = _reach = .09
BIG = 1.0


class Shape:
    def __init__(self, fn, lo, hi, at=None):
        self.at = at                                                         # for shapes whose fn only works on grids
        self.fn, self.lo, self.hi = fn, np.asarray(lo, float), np.asarray(hi, float)


def _v(p):
    return np.asarray(p, float)


def ball(c, r):
    c = _v(c)
    return Shape(lambda x, y, z: np.sqrt((x - c[0]) ** 2 + (y - c[1]) ** 2 + (z - c[2]) ** 2) - r, c - r, c + r)


def ell(c, r, R=None, p=2.0):
    """Ellipsoid with half axes r; R turns it (columns are its axes); p above 2 makes it boxier."""
    c, r = _v(c), _v(r)
    R = np.eye(3) if R is None else R
    ext = np.abs(R) @ r

    def fn(x, y, z):
        a, b, d = x - c[0], y - c[1], z - c[2]
        q = [(R[0, i] * a + R[1, i] * b + R[2, i] * d) for i in range(3)]
        if p == 2:
            k0 = np.sqrt(sum((q[i] / r[i]) ** 2 for i in range(3)))
        else:
            k0 = sum(np.abs(q[i] / r[i]) ** p for i in range(3)) ** (1 / p)
        k1 = np.sqrt(sum((q[i] / r[i] ** 2) ** 2 for i in range(3)))
        return k0 * (k0 - 1) / np.maximum(k1, 1e-6)
    return Shape(fn, c - ext, c + ext)


def cone(a, b, ra, rb):
    """Round cone: two balls and the tangent surface between them."""
    a, b = _v(a), _v(b)
    ba = b - a
    l2 = ba @ ba
    rr = ra - rb
    a2 = l2 - rr * rr
    il2 = 1 / l2

    def fn(x, y, z):
        px, py, pz = x - a[0], y - a[1], z - a[2]
        yy = px * ba[0] + py * ba[1] + pz * ba[2]
        zz = yy - l2
        qx, qy, qz = px * l2 - ba[0] * yy, py * l2 - ba[1] * yy, pz * l2 - ba[2] * yy
        x2 = qx * qx + qy * qy + qz * qz
        y2, z2 = yy * yy * l2, zz * zz * l2
        k = np.sign(rr) * rr * rr * x2
        d = (np.sqrt(x2 * a2 * il2) + yy * rr) * il2 - ra
        d = np.where(np.sign(zz) * a2 * z2 > k, np.sqrt(x2 + z2) * il2 - rb, d)
        return np.where((np.sign(yy) * a2 * y2 < k) & ~(np.sign(zz) * a2 * z2 > k), np.sqrt(x2 + y2) * il2 - ra, d)
    r = max(ra, rb)
    return Shape(fn, np.minimum(a, b) - r, np.maximum(a, b) + r)


def box(c, half, rnd=.004, R=None):
    c, half = _v(c), _v(half)
    R = np.eye(3) if R is None else R
    ext = np.abs(R) @ half

    def fn(x, y, z):
        a, b, d = x - c[0], y - c[1], z - c[2]
        q = [np.abs(R[0, i] * a + R[1, i] * b + R[2, i] * d) - half[i] + rnd for i in range(3)]
        return np.sqrt(sum(np.maximum(v, 0) ** 2 for v in q)) + np.minimum(np.maximum(np.maximum(q[0], q[1]), q[2]), 0) - rnd
    return Shape(fn, c - ext, c + ext)


def half(p, n):
    """Everything on the side of the plane that n points away from."""
    p, n = _v(p), _v(n) / np.linalg.norm(n)
    return Shape(lambda x, y, z: (x - p[0]) * n[0] + (y - p[1]) * n[1] + (z - p[2]) * n[2], [-9] * 3, [9] * 3)


def resample(P, n):
    """n points evenly spread in parameter over a centripetal spline through the rows of P (any number of columns)."""
    P = np.atleast_2d(_v(P))
    if len(P) == 2:
        t = np.linspace(0, 1, n)[:, None]
        return P[0] * (1 - t) + P[1] * t
    d = np.maximum(np.linalg.norm(np.diff(P[:, :3], axis=0), axis=1), 1e-9) ** .5
    k = np.r_[0, np.cumsum(d)]
    # Tangents from the parabola through each point and its neighbours.
    s = np.diff(P, axis=0) / d[:, None]
    m = np.empty_like(P)
    m[1:-1] = (s[:-1] * d[1:, None] + s[1:] * d[:-1, None]) / (d[1:] + d[:-1])[:, None]
    m[0], m[-1] = 2 * s[0] - m[1], 2 * s[-1] - m[-2]
    x = np.linspace(0, k[-1], n)
    i = np.clip(np.searchsorted(k, x, 'right') - 1, 0, len(d) - 1)
    h = d[i][:, None]
    t = ((x - k[i]) / d[i])[:, None]
    return (2 * t ** 3 - 3 * t ** 2 + 1) * P[i] + (t ** 3 - 2 * t ** 2 + t) * h * m[i] + (3 * t ** 2 - 2 * t ** 3) * P[i + 1] + (t ** 3 - t ** 2) * h * m[i + 1]


def sweep(stations, side=(1, 0, 0), n=None, p=2.0, axis=None):
    """Body of elliptical sections along a curve. stations: rows of (x, y, z, half width, half depth); width runs along `side`.

    axis: keep all sections square to this direction, for stout shapes that would fold over themselves in a bend.
    """
    S = _v(stations)
    S = resample(S, n or max(2, (len(S) - 1) * 4 + 1))
    c, a, b = S[:, :3], S[:, 3], S[:, 4]
    seg = np.diff(c, axis=0)
    ln = np.linalg.norm(seg, axis=1)
    T = seg / ln[:, None] if axis is None else np.tile(_v(axis) / np.linalg.norm(axis), (len(seg), 1))
    side = _v(side)
    U = side - (T @ side)[:, None] * T
    U /= np.linalg.norm(U, axis=1, keepdims=True)
    W = np.cross(T, U)
    r = np.maximum(a, b)
    # Neighbouring segments meet in the plane halfway between their directions, so the surface runs on without steps.
    M = np.concatenate([T[:1], T[:-1] + T[1:], T[-1:]])
    M /= np.linalg.norm(M, axis=1, keepdims=True)
    M0, M1, last = (M[:-1] * c[:-1]).sum(1), (M[1:] * c[1:]).sum(1), len(seg) - 1
    pw = float(p)

    def piece(i, x, y, z):
        f0 = x * M[i, 0] + y * M[i, 1] + z * M[i, 2] - M0[i]
        f1 = x * M[i + 1, 0] + y * M[i + 1, 1] + z * M[i + 1, 2] - M1[i]
        t = np.clip(f0 / np.maximum(f0 - f1, 1e-9), 0, 1)
        px, py, pz = x - c[i, 0] - seg[i, 0] * t, y - c[i, 1] - seg[i, 1] * t, z - c[i, 2] - seg[i, 2] * t
        u = px * U[i, 0] + py * U[i, 1] + pz * U[i, 2]
        w = px * W[i, 0] + py * W[i, 1] + pz * W[i, 2]
        e = px * T[i, 0] + py * T[i, 1] + pz * T[i, 2]
        A, B = a[i] + (a[i + 1] - a[i]) * t, b[i] + (b[i + 1] - b[i]) * t
        C = np.minimum(A, B)
        k0 = np.sqrt((u / A) ** 2 + (w / B) ** 2 + (e / C) ** 2) if pw == 2 else (np.abs(u / A) ** pw + np.abs(w / B) ** pw + np.abs(e / C) ** pw) ** (1 / pw)
        k1 = np.sqrt((u / A ** 2) ** 2 + (w / B ** 2) ** 2 + (e / C ** 2) ** 2)
        d = k0 * (k0 - 1) / np.maximum(k1, 1e-6)
        out = np.zeros(d.shape, bool)
        if i > 0:
            out |= f0 < -1e-9
        if i < last:
            out |= f1 > 1e-9
        d[out] = BIG
        return d

    def fn(x, y, z):
        best = np.full(np.broadcast_shapes(x.shape, y.shape, z.shape), BIG, np.float32)
        for i in range(len(seg)):
            # Each segment only over its own neighbourhood.
            m = max(r[i], r[i + 1]) + _reach
            win = []
            for q, j in ((x, 0), (y, 1), (z, 2)):
                k = np.nonzero((q.ravel() > min(c[i, j], c[i + 1, j]) - m) & (q.ravel() < max(c[i, j], c[i + 1, j]) + m))[0]
                win.append(slice(k[0], k[-1] + 1) if len(k) else slice(0, 0))
            if min(q.stop - q.start for q in win) == 0:
                continue
            win = tuple(win)
            best[win] = np.minimum(best[win], piece(i, x[win[0]], y[:, win[1]], z[:, :, win[2]]))
        return best

    def at(q):
        best = np.full(len(q), BIG)
        for i in range(len(seg)):
            best = np.minimum(best, piece(i, q[:, 0], q[:, 1], q[:, 2]))
        return best
    return Shape(fn, (c - r[:, None]).min(0), (c + r[:, None]).max(0), at)


def mirror(s):
    """The same shape on the other side of x = 0."""
    return Shape(lambda x, y, z: s.fn(-x, y, z), [-s.hi[0], s.lo[1], s.lo[2]], [-s.lo[0], s.hi[1], s.hi[2]], (lambda p: s.at(p * (-1, 1, 1))) if s.at else None)


def smin(a, b, k):
    if k <= 0:
        return np.minimum(a, b)
    h = np.maximum(k - np.abs(a - b), 0) / k
    return np.minimum(a, b) - h * h * k * .25


class Vox:
    def __init__(self, lo, hi, h, reach=REACH):
        self.h, self.reach = float(h), reach
        self.lo = np.floor(_v(lo) / h) * h
        self.n = np.ceil((_v(hi) - self.lo) / h).astype(int) + 1
        self.d = np.full(self.n, BIG, np.float32)
        self.ops = []

    def like(self, d=None):
        o = object.__new__(Vox)
        o.reach, o.ops = self.reach, None
        o.h, o.lo, o.n, o.d = self.h, self.lo, self.n, (self.d if d is None else d).copy()
        return o

    def _win(self, s, more=0.0):
        global _reach
        _reach = self.reach + more
        a = np.clip(np.floor((s.lo - self.reach - more - self.lo) / self.h).astype(int), 0, self.n)
        b = np.clip(np.ceil((s.hi + self.reach + more - self.lo) / self.h).astype(int) + 1, 0, self.n)
        ax = [(self.lo[i] + self.h * np.arange(a[i], b[i])).astype(np.float32) for i in range(3)]
        return tuple(slice(a[i], b[i]) for i in range(3)), (ax[0][:, None, None], ax[1][None, :, None], ax[2][None, None, :])

    def add(self, s, k=0.0, both=False):
        """Smooth union; k is the width over which the shapes melt together. both: also its mirror image."""
        w, q = self._win(s)
        if self.ops is not None:
            self.ops.append((1, s, k))
        if min(x.stop - x.start for x in w) > 0:
            self.d[w] = smin(self.d[w], np.broadcast_to(s.fn(*q), self.d[w].shape).astype(np.float32), k)
        return self.add(mirror(s), k) if both else self

    def cut(self, s, k=0.0, both=False):
        w, q = self._win(s)
        if self.ops is not None:
            self.ops.append((-1, s, k))
        if min(x.stop - x.start for x in w) > 0:
            self.d[w] = -smin(-self.d[w], np.broadcast_to(s.fn(*q), self.d[w].shape).astype(np.float32), k)
        return self.cut(mirror(s), k) if both else self

    def swell(self, fn, lo, hi):
        """Raise the surface by fn(x, y, z) metres (lower it where that is negative) within a box, at whose sides fn has faded to nothing."""
        s = Shape(fn, lo, hi)
        w, q = self._win(s)
        if self.ops is not None:
            self.ops.append((0, s, 0))
        if min(x.stop - x.start for x in w) > 0:
            self.d[w] -= np.broadcast_to(fn(*q), self.d[w].shape).astype(np.float32)
        return self

    def keep(self, s, k=0.0):
        """Intersection."""
        self.ops = None
        w, q = self._win(s, 9)
        self.d = -smin(-self.d, -np.broadcast_to(s.fn(*q), self.d.shape).astype(np.float32), k)
        return self

    def warp(self, fn):
        """fn(x, y, z) -> metres to add to the distance everywhere (positive thins, negative swells)."""
        self.ops = None
        w, q = self._win(Shape(None, [-9] * 3, [9] * 3))
        self.d = self.d + np.broadcast_to(fn(*q), self.d.shape).astype(np.float32)
        return self

    def blur(self, r):
        """Average over about r metres: fills creases, as cloth spanning them would."""
        self.ops = None
        m = max(int(round(r / self.h)), 1)
        for _ in range(2):
            for ax in range(3):
                c = np.cumsum(np.concatenate([np.repeat(self.d.take([0], ax), m + 1, ax), self.d, np.repeat(self.d.take([-1], ax), m, ax)], ax), ax, dtype=np.float64)
                k = self.d.shape[ax]
                self.d = ((c.take(range(2 * m + 1, 2 * m + 1 + k), ax) - c.take(range(0, k), ax)) / (2 * m + 1)).astype(np.float32)
        return self

    # -- reading ------------------------------------------------------------------------------------------------
    def at(self, P):
        """Distance at points, trilinear."""
        q = np.clip((P - self.lo) / self.h, 0, self.n - 1.001)
        i = q.astype(int)
        f = q - i
        d, (x, y, z), (a, b, c) = self.d, i.T, f.T
        g = lambda u, v, w: d[x + u, y + v, z + w]
        return ((g(0, 0, 0) * (1 - a) + g(1, 0, 0) * a) * (1 - b) + (g(0, 1, 0) * (1 - a) + g(1, 1, 0) * a) * b) * (1 - c) + \
               ((g(0, 0, 1) * (1 - a) + g(1, 0, 1) * a) * (1 - b) + (g(0, 1, 1) * (1 - a) + g(1, 1, 1) * a) * b) * c

    def exact(self, P):
        """Distance at points from the shapes themselves instead of the grid."""
        global _reach
        d = np.full(len(P), BIG)
        m = 2.6 * max(k for _, _, k in self.ops) + 4 * self.h               # a shape also matters to those that melt into it later
        for sign, s, k in self.ops:
            i = np.nonzero(((P > s.lo - m) & (P < s.hi + m)).all(1))[0]
            if len(i):
                p = P[i]
                e = s.at(p) if s.at else s.fn(p[:, 0], p[:, 1], p[:, 2])
                d[i] = d[i] - e if not sign else smin(d[i], e, k) if sign > 0 else -smin(-d[i], e, k)
        return d

    def settle(self, P, n=2, e=2e-4):
        """Move points from the grid's surface onto the exact one."""
        g = np.stack([self.exact(P + v) - self.exact(P - v) for v in np.eye(3) * e], 1) / (2 * e)
        for _ in range(n):
            s = self.exact(P) / np.maximum((g * g).sum(1), .1)
            P = P - g * np.clip(s, -self.h * .5, self.h * .5)[:, None]
        return P

    def front(self, x, y):
        """Depth (z) of the first surface met at x, y when looking along +z."""
        z = self.lo[2] + self.h * np.arange(self.n[2])
        d = self.at(np.c_[np.full(len(z), x), np.full(len(z), y), z])
        i = int(np.nonzero(d < 0)[0][0])
        return z[i - 1] + self.h * d[i - 1] / (d[i - 1] - d[i])

    def grad(self, P, e=None):
        e = e or self.h
        return np.stack([self.at(P + v) - self.at(P - v) for v in np.eye(3) * e], 1) / (2 * e)

    def normal(self, P, e=None):
        g = self.grad(P, e)
        return g / np.maximum(np.linalg.norm(g, axis=1, keepdims=True), 1e-9)

    def snap(self, P, iso=0.0, n=3):
        """Move points onto the surface."""
        for _ in range(n):
            g = self.grad(P)
            P = P - g * ((self.at(P) - iso) / np.maximum((g * g).sum(1), .05))[:, None]
        return P

    def mesh(self, iso=0.0, relax=6):
        """Even quads on the surface: (points, quads, normals)."""
        d = self.d - iso
        s = d < 0
        nx, ny, nz = self.n
        cell = np.zeros((nx - 1, ny - 1, nz - 1), np.uint8)
        for a in (0, 1):
            for b in (0, 1):
                for c in (0, 1):
                    cell += s[a:nx - 1 + a, b:ny - 1 + b, c:nz - 1 + c]
        I = np.argwhere((cell > 0) & (cell < 8))
        num = np.full(cell.shape, -1, np.int64)
        num[tuple(I.T)] = np.arange(len(I))
        acc, cnt = np.zeros((len(I), 3)), np.zeros(len(I))
        C = np.array([(a, b, c) for a in (0, 1) for b in (0, 1) for c in (0, 1)])
        val = [d[tuple((I + o).T)] for o in C]
        for i in range(8):
            for j in range(i + 1, 8):
                if np.abs(C[i] - C[j]).sum() != 1:
                    continue
                m = (val[i] < 0) != (val[j] < 0)
                t = val[i][m] / (val[i][m] - val[j][m])
                acc[m] += C[i] + (C[j] - C[i]) * t[:, None]
                cnt[m] += 1
        V = self.lo + (I + acc / cnt[:, None]) * self.h
        Q = []
        for ax in range(3):
            u, v = (ax + 1) % 3, (ax + 2) % 3
            a = s.take(range(self.n[ax] - 1), ax)
            b = s.take(range(1, self.n[ax]), ax)
            E = np.argwhere(a != b)
            E = E[(E[:, u] > 0) & (E[:, v] > 0) & (E[:, u] < self.n[u] - 1) & (E[:, v] < self.n[v] - 1)]
            du, dv = np.eye(3, dtype=int)[u], np.eye(3, dtype=int)[v]
            q = np.stack([num[tuple((E - o).T)] for o in (du + dv, dv, 0 * du, du)], 1)
            f = ~a[tuple(E.T)]
            q[f] = q[f][:, ::-1]
            Q.append(q)
        Q = np.concatenate(Q)
        V = self.snap(V, iso, 2)
        for _ in range(relax):
            V = self.snap(smooth(V, Q, .5), iso, 1)
        V = self.snap(V, iso, 2)
        if self.ops and iso == 0:                                            # a straight grid leaves faint ribs on slanted shapes
            V = self.settle(V)
        else:
            for a in (.5, -.53, .5, -.53):
                V = smooth(V, Q, a)
        return V, Q, vertex_normals(V, Q)


def vertex_normals(V, F):
    F = np.asarray(F)
    n = np.cross(V[F[:, 2]] - V[F[:, 0]], V[F[:, -1]] - V[F[:, 1]] if F.shape[1] == 4 else V[F[:, 2]] - V[F[:, 1]])
    if F.shape[1] == 3:
        n = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]])
    N = np.zeros_like(V)
    for i in range(F.shape[1]):
        np.add.at(N, F[:, i], n)
    return N / np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-12)


def neighbours(n, F):
    """Undirected edges of polygons as one (m, 2) array, each once."""
    F = np.asarray(F)
    e = np.concatenate([F[:, [i, (i + 1) % F.shape[1]]] for i in range(F.shape[1])])
    e = e[e[:, 0] != e[:, 1]]
    return np.unique(np.sort(e, 1), axis=0)


def smooth(X, F, amount=.5, hold=None):
    """Move every row of X towards the mean of its neighbours."""
    e = neighbours(len(X), F)
    s, c = np.zeros_like(X), np.zeros(len(X))
    for a, b in ((0, 1), (1, 0)):
        np.add.at(s, e[:, a], X[e[:, b]])
        np.add.at(c, e[:, a], 1)
    out = X + (s / np.maximum(c, 1).reshape(-1, *[1] * (X.ndim - 1)) - X) * amount
    if hold is not None:
        out[hold] = X[hold]
    return out


def trim(V, F, g, near=.55):
    """Cut an open edge along g = 0 and keep the side where g is negative. Points close to the line slide onto it, so the rim is clean.

    g(points) -> signed metres. Returns points, faces, and which points lie on the new rim.
    """
    V = V.copy()
    rim = np.zeros(len(V), bool)
    e = neighbours(len(V), F)
    for _ in range(3):
        d = g(V)
        m = ((d[e[:, 0]] < -1e-6) & (d[e[:, 1]] > 1e-6)) | ((d[e[:, 0]] > 1e-6) & (d[e[:, 1]] < -1e-6))
        c = e[m]
        if not len(c):
            break
        t = d[c[:, 0]] / (d[c[:, 0]] - d[c[:, 1]])
        X = V[c[:, 0]] + (V[c[:, 1]] - V[c[:, 0]]) * t[:, None]
        w = np.where(t < .5, c[:, 0], c[:, 1])
        s, k = np.zeros_like(V), np.zeros(len(V))
        np.add.at(s, w, X)
        np.add.at(k, w, 1)
        V[k > 0] = s[k > 0] / k[k > 0][:, None]
        rim |= k > 0
    d = g(V)
    c = d[F] < 2e-4
    ok = c.all(1)
    if F.shape[1] == 4:                                                      # a quad with one corner beyond the line leaves a triangle, written with its last point twice
        i = np.nonzero(c.sum(1) == 3)[0]
        k = np.argmin(c[i], 1)
        t = np.stack([F[i, (k + j) % 4] for j in (1, 2, 3, 3)], 1)
        F = np.concatenate([F[ok], t])
    else:
        F = F[ok]
    used, F2 = np.unique(F, return_inverse=True)
    F2 = F2.reshape(F.shape)
    # Rim: ends of edges that belong to one face only.
    ee = np.sort(np.concatenate([F2[:, [i, (i + 1) % F2.shape[1]]] for i in range(F2.shape[1])]), 1)
    u, cnt = np.unique(ee, axis=0, return_counts=True)
    rim = np.zeros(len(used), bool)
    rim[u[cnt == 1].ravel()] = True
    return V[used], F2, rim
