"""Hard-surface mesh kit. World convention: metres, +Y up, trains run along Z, -Z is "forward".

Shading strategy: every corner is a real chamfer whose vertices keep the normals of the faces they border, so a
single extra quad per edge shades as a smooth rounded arris (face-weighted normals).

Every vertex also stores its distance to up to four edges of its face, in metres. Those distances interpolate
exactly on flat faces, so shaders can place chips, wear and grime relative to real edges at any resolution.
"""
import numpy as np

FAR = 60.0
F = np.float32


def rot(axis, deg):
    a = np.radians(deg)
    c, s = np.cos(a), np.sin(a)
    return {'x': np.array([[1, 0, 0], [0, c, -s], [0, s, c]]),
            'y': np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]]),
            'z': np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]])}[axis]


def frame(direction, up=(0, 1, 0)):
    """Rotation whose local Z maps to direction and local Y stays close to up."""
    z = np.asarray(direction, float)
    z = z / np.linalg.norm(z)
    u = np.asarray(up, float)
    if abs(z @ u) > .999:
        u = np.array([1.0, 0, 0])
    x = np.cross(u, z)
    x /= np.linalg.norm(x)
    return np.stack([x, np.cross(z, x), z], 1)


class Mesh:
    """Accumulates parts. Each part has one material name and one random id (stored in vertex colour B)."""

    def __init__(self, seed=1):
        self.parts = []
        self.rng = np.random.default_rng(seed)
        self.stack = [(np.eye(3), np.zeros(3))]

    # -- transforms ---------------------------------------------------------------------------------------------
    def push(self, pos=(0, 0, 0), r=None):
        R, t = self.stack[-1]
        r = np.eye(3) if r is None else r
        self.stack.append((R @ r, R @ np.asarray(pos, float) + t))
        return self

    def pop(self):
        self.stack.pop()
        return self

    def __enter__(self):
        return self

    def __exit__(self, *a):
        self.pop()

    # -- raw --------------------------------------------------------------------------------------------------
    def add(self, pos, nrm, uv, tri, mat, edge=None, col=None, rid=None):
        """col = (occlusion, grime, id, extra) 0..1. Grime marks oil/dirt/rust sources known at build time."""
        R, t = self.stack[-1]
        n = len(pos)
        c = np.ones((n, 4), F)
        c[:, 1] = 0
        c[:, 2] = self.rng.random() if rid is None else rid
        c[:, 3] = 0
        if col is not None:
            col = np.asarray(col, F)
            if col.ndim == 1:
                for i, v in enumerate(col):
                    if v >= 0:
                        c[:, i] = v
            else:
                c = col
        tri = np.asarray(tri, np.int64).reshape(-1, 3)
        if np.linalg.det(R) < 0:
            tri = tri[:, ::-1]
        bad = (tri[:, 0] == tri[:, 1]) | (tri[:, 1] == tri[:, 2]) | (tri[:, 0] == tri[:, 2])
        if bad.any() or (len(tri) and tri.max() >= n):
            raise ValueError(f'{mat}: {bad.sum()} degenerate triangles')
        e = np.full((n, 4), FAR, F) if edge is None else np.asarray(edge, F)
        self.parts.append(dict(pos=(np.asarray(pos, float) @ R.T + t).astype(F), nrm=(np.asarray(nrm, float) @ R.T).astype(F),
                               uv=np.asarray(uv, F), tri=tri, mat=mat, edge=e, col=c))
        return self

    def merge(self, other, pos=(0, 0, 0), r=None, mat=None):
        self.push(pos, r)
        R, t = self.stack[-1]
        flip = np.linalg.det(R) < 0
        for p in other.parts:
            q = dict(p)
            q['pos'] = (p['pos'] @ R.T + t).astype(F)
            q['nrm'] = (p['nrm'] @ R.T).astype(F)
            if flip:
                q['tri'] = p['tri'][:, ::-1]
            if mat:
                q['mat'] = mat.get(p['mat'], p['mat'])
            self.parts.append(q)
        return self.pop()

    def grouped(self):
        """Concatenate parts by material."""
        out = {}
        for p in self.parts:
            out.setdefault(p['mat'], []).append(p)
        res = {}
        for m, ps in out.items():
            off = np.cumsum([0] + [len(p['pos']) for p in ps])
            res[m] = {k: np.concatenate([p[k] for p in ps]) for k in ('pos', 'nrm', 'uv', 'edge', 'col')}
            res[m]['tri'] = np.concatenate([p['tri'] + o for p, o in zip(ps, off)])
        return res

    @property
    def tris(self):
        return sum(len(p['tri']) for p in self.parts)

    # -- boxes ------------------------------------------------------------------------------------------------
    def box(self, size, pos=(0, 0, 0), b=.004, mat='steel', r=None, skip='', **kw):
        """Chamfered box. skip: any of 'x-','x+','y-','y+','z-','z+' to drop hidden faces."""
        s = np.asarray(size, float) / 2
        b = min(b, s.min() * .49)
        P, N, U, E, T = [], [], [], [], []
        vid = {}
        for ax in range(3):
            u, v = (ax + 1) % 3, (ax + 2) % 3
            for sg in (-1, 1):
                base = len(P)
                w, h = 2 * (s[u] - b), 2 * (s[v] - b)
                for su, sv in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
                    p = np.zeros(3)
                    p[ax], p[u], p[v] = sg * s[ax], su * (s[u] - b), sv * (s[v] - b)
                    nn = np.zeros(3)
                    nn[ax] = sg
                    vid[(ax, sg, tuple(np.sign(p).astype(int)))] = len(P)
                    P.append(p)
                    N.append(nn)
                    # UVs in metres: V is vertical on side faces.
                    U.append({0: (-sg * p[2], p[1]), 1: (p[0], -sg * p[2]), 2: (sg * p[0], p[1])}[ax])
                    E.append(((su + 1) / 2 * w, (1 - su) / 2 * w, (sv + 1) / 2 * h, (1 - sv) / 2 * h))
                q = [base, base + 1, base + 2, base + 3]
                if 'xyz'[ax] + ('+' if sg > 0 else '-') not in skip.split():
                    T += [(q[0], q[1], q[2]), (q[0], q[2], q[3])] if sg > 0 else [(q[0], q[2], q[1]), (q[0], q[3], q[2])]
        P = np.array(P)
        if b > 0:
            for ax in range(3):
                u, v = (ax + 1) % 3, (ax + 2) % 3
                for su in (-1, 1):
                    for sv in (-1, 1):
                        def k(a, sg, sa):
                            c = [0, 0, 0]
                            c[ax], c[u], c[v] = sa, su, sv
                            return vid[(a, sg, tuple(c))]
                        a0, a1, b0, b1 = k(u, su, -1), k(u, su, 1), k(v, sv, -1), k(v, sv, 1)
                        T += [(a0, a1, b1), (a0, b1, b0)] if su * sv < 0 else [(a0, b1, a1), (a0, b0, b1)]
            for sx in (-1, 1):
                for sy in (-1, 1):
                    for sz in (-1, 1):
                        c = (sx, sy, sz)
                        t = (vid[(0, sx, c)], vid[(1, sy, c)], vid[(2, sz, c)])
                        T.append(t if sx * sy * sz > 0 else t[::-1])
        uvo = self.rng.random(2) * 7
        self.push(pos, r)
        self.add(P, N, np.array(U) + uvo, T, mat, E, **kw)
        return self.pop()

    # -- extrusion --------------------------------------------------------------------------------------------
    def prism(self, prof, length, pos=(0, 0, 0), b=.003, mat='steel', r=None, closed=True, caps=True, smooth=35, **kw):
        """Extrude a 2D profile (XY, counter-clockwise when closed) along Z, centred on Z.

        Corners sharper than `smooth` degrees get a chamfer of width b; softer ones are shaded smooth.
        """
        prof = np.asarray(prof, float)
        n = len(prof)
        if closed and _area(prof) < 0:
            prof = prof[::-1]
        ed = np.roll(prof, -1, 0) - prof
        L = np.linalg.norm(ed, axis=1)
        d = ed / np.maximum(L, 1e-9)[:, None]
        en = np.stack([d[:, 1], -d[:, 0]], 1)
        ring = []  # (point, normal, edge id, dist from edge start, edge len)
        hard = []
        for i in range(n):
            p0 = (i - 1) % n
            end = not closed and i in (0, n - 1)
            turn = np.degrees(np.arccos(np.clip(d[p0] @ d[i], -1, 1)))
            hard.append(end or turn > smooth)
        ne = n if closed else n - 1
        segs = []
        for i in range(ne):
            j = (i + 1) % n
            bi = min(b, L[i] * .3) if hard[i] and not (not closed and i == 0) else 0
            bj = min(b, L[i] * .3) if hard[j] and not (not closed and j == n - 1) else 0
            pa, pb = prof[i] + d[i] * bi, prof[j] - d[i] * bj
            na = en[i] if hard[i] else _nz(en[i - 1] + en[i])
            nb = en[i] if hard[j] else _nz(en[i] + en[(i + 1) % n])
            ln = L[i] - bi - bj
            ea = (0 if hard[i] else FAR, ln if hard[j] else FAR)
            eb = (ln if hard[i] else FAR, 0 if hard[j] else FAR)
            segs.append((pa, pb, na, nb, ea, eb))
        z = length / 2
        zb = min(b, length * .2) if caps else 0
        P, N, U, E, T = [], [], [], [], []
        s = 0.0
        first = []
        for i, (pa, pb, na, nb, ea, eb) in enumerate(segs):
            base = len(P)
            ln = np.linalg.norm(pb - pa)
            for zz in (-z + zb, z - zb):
                for p, nn, e, ss in ((pa, na, ea, s), (pb, nb, eb, s + ln)):
                    P.append((p[0], p[1], zz))
                    N.append((nn[0], nn[1], 0))
                    U.append((zz, ss))
                    dz = (FAR, FAR) if not caps else (zz + z - zb, z - zb - zz)
                    E.append((e[0], e[1], dz[0], dz[1]))
            T += [(base, base + 1, base + 3), (base, base + 3, base + 2)]
            first.append(base)
            s += ln + b
        m = len(segs)
        for i in range(m if closed else m - 1):
            j = (i + 1) % m
            a, c = first[i], first[j]
            if np.linalg.norm(np.subtract(P[a + 1], P[c])) > 1e-7:
                T += [(a + 1, c, c + 2), (a + 1, c + 2, a + 3)]
        if caps and closed:
            for sg in (-1, 1):
                # Cap outline is the profile pulled in by the chamfer.
                pts = []
                src = []
                for i, (pa, pb, *_r) in enumerate(segs):
                    pts += [pa, pb]
                    src += [first[i] + (2 if sg > 0 else 0), first[i] + (3 if sg > 0 else 1)]
                pts = np.array(pts)
                nn = np.repeat(en[:m], 2, 0)
                inner = pts - nn * zb
                for i in range(m):
                    # Smooth, concave and acute corners share one mitred point; separate insets would cross over.
                    q = (i - 1) % m
                    if not hard[i] or d[q][0] * d[i][1] - d[q][1] * d[i][0] < 0 or d[q] @ d[i] < .05:
                        pn = _nz(en[q] + en[i])
                        inner[2 * i] = inner[2 * q + 1] = prof[i] - pn * zb / max(pn @ en[i], .3)
                base = len(P)
                for q in inner:
                    P.append((q[0], q[1], sg * z))
                    N.append((0, 0, sg))
                    U.append((sg * q[0], q[1]))
                    E.append((0.012, FAR, FAR, FAR))
                k = len(pts)
                for i in range(k):
                    j = (i + 1) % k
                    if np.linalg.norm(pts[i] - pts[j]) < 1e-7:
                        continue
                    q = (src[i], src[j], base + j, base + i)
                    T += [(q[0], q[1], q[2]), (q[0], q[2], q[3])] if sg > 0 else [(q[0], q[2], q[1]), (q[0], q[3], q[2])]
                keep, idx = _dedupe(inner)
                for t in _tessellate(inner[keep]):
                    t = [base + keep[v] for v in t]
                    T.append(t if sg > 0 else t[::-1])
        uvo = self.rng.random(2) * 7
        self.push(pos, r)
        self.add(P, N, np.array(U) + uvo, T, mat, E, **kw)
        return self.pop()

    def plate(self, outline, thick, pos=(0, 0, 0), holes=(), b=.003, mat='steel', r=None, back=True, **kw):
        """Flat plate in XY with holes, extruded by thick along Z, chamfered on every rim."""
        loops = [_ccw(np.asarray(outline, float))] + [_ccw(np.asarray(h, float))[::-1] for h in holes]
        z = thick / 2
        P, N, U, E, T = [], [], [], [], []
        insets = []
        for lp in loops:
            n = len(lp)
            d = np.roll(lp, -1, 0) - lp
            L = np.linalg.norm(d, axis=1, keepdims=True)
            d = d / L
            en = np.stack([d[:, 1], -d[:, 0]], 1)
            s = 0
            ins = np.zeros_like(lp)
            for i in range(n):
                pn = _nz(en[i - 1] + en[i])
                ins[i] = lp[i] - pn * b / max(pn @ en[i], .3)
            insets.append(ins)
            for i in range(n):
                j = (i + 1) % n
                turn = lambda a, c: np.degrees(np.arccos(np.clip(a @ c, -1, 1)))
                na = _nz(en[i - 1] + en[i]) if turn(en[i - 1], en[i]) < 40 else en[i]
                nb = _nz(en[i] + en[j]) if turn(en[i], en[j]) < 40 else en[i]
                base = len(P)
                for zz in (-z + b, z - b):
                    for q, nn, ss in ((lp[i], na, s), (lp[j], nb, s + L[i, 0])):
                        P.append((q[0], q[1], zz))
                        N.append((nn[0], nn[1], 0))
                        U.append((ss, zz))
                        E.append((zz + z - b, z - b - zz, FAR, FAR))
                s += L[i, 0]
                T += [(base, base + 1, base + 3), (base, base + 3, base + 2)]
                for sg, (v0, v1) in ((1, (base + 2, base + 3)), (-1, (base, base + 1))):
                    if sg < 0 and not back:
                        continue
                    bb = len(P)
                    for q in (ins[i], ins[j]):
                        P.append((q[0], q[1], sg * z))
                        N.append((0, 0, sg))
                        U.append((sg * q[0], q[1]))
                        E.append((0, FAR, FAR, FAR))
                    T += [(v0, v1, bb + 1), (v0, bb + 1, bb)] if sg > 0 else [(v0, bb + 1, v1), (v0, bb, bb + 1)]
        pts, tris, de = _fill_face(insets)
        for sg in ((1, -1) if back else (1,)):
            base = len(P)
            for q, dd in zip(pts, de):
                P.append((q[0], q[1], sg * z))
                N.append((0, 0, sg))
                U.append((sg * q[0], q[1]))
                E.append((dd, FAR, FAR, FAR))
            for t in tris:
                t = [base + v for v in t]
                T.append(t if sg > 0 else t[::-1])
        uvo = self.rng.random(2) * 7
        self.push(pos, r)
        self.add(P, N, np.array(U) + uvo, T, mat, E, **kw)
        return self.pop()

    # -- round things -----------------------------------------------------------------------------------------
    def lathe(self, prof, seg=24, pos=(0, 0, 0), r=None, mat='steel', smooth=32, arc=(0, 360), **kw):
        """Revolve (radius, y) points around Y. Corners sharper than `smooth` split normals."""
        pr = np.asarray(prof, float)
        d = np.diff(pr, axis=0)
        L = np.linalg.norm(d, axis=1)
        nn = np.stack([d[:, 1], -d[:, 0]], 1) / np.maximum(L, 1e-9)[:, None]
        full = abs(arc[1] - arc[0]) >= 359.9
        a = np.radians(np.linspace(arc[0], arc[1], seg + 1))
        ca, sa = np.cos(a), np.sin(a)
        P, N, U, E, T = [], [], [], [], []
        acc = np.concatenate([[0], np.cumsum(L)])
        rm = max(pr[:, 0].max(), 1e-4)

        def nrm(i, side):
            j = i + side
            if 0 <= j < len(nn) and np.degrees(np.arccos(np.clip(nn[i] @ nn[j], -1, 1))) < smooth:
                return _nz(nn[i] + nn[j]), FAR
            return nn[i], 0.0
        for i in range(len(d)):
            if L[i] < 1e-7:
                continue
            (n0, e0), (n1, e1) = nrm(i, -1), nrm(i, 1)
            base = len(P)
            for (rad, y), q, st, e in ((pr[i], n0, acc[i], (e0, L[i] if e1 == 0 else FAR)), (pr[i + 1], n1, acc[i + 1], (L[i] if e0 == 0 else FAR, e1))):
                for k in range(seg + 1):
                    P.append((rad * ca[k], y, -rad * sa[k]))
                    N.append((q[0] * ca[k], q[1], -q[0] * sa[k]))
                    U.append((a[k] * rm, st))
                    E.append((e[0], e[1], FAR, FAR))
            m = seg + 1
            for k in range(seg):
                A, B, C, D = base + k, base + k + 1, base + m + k + 1, base + m + k
                if pr[i][0] > 1e-7:
                    T.append((A, B, C))
                if pr[i + 1][0] > 1e-7:
                    T.append((A, C, D))
        uvo = self.rng.random(2) * 7
        self.push(pos, r)
        self.add(P, N, np.array(U) + uvo, T, mat, E, **kw)
        return self.pop()

    def cyl(self, rad, h, pos=(0, 0, 0), r=None, b=.003, seg=20, mat='steel', caps=True, axis='y', **kw):
        """Capped, chamfered cylinder centred on pos along axis."""
        b = min(b, rad * .4, h * .3)
        z = h / 2
        pr = [(rad, -z), (rad, z)] if not caps else [(0, -z), (rad - b, -z), (rad, -z + b), (rad, z - b), (rad - b, z), (0, z)]
        ra = {'y': np.eye(3), 'x': rot('z', -90), 'z': rot('x', 90)}[axis]
        return self.lathe(pr, seg, pos, ra if r is None else r @ ra, mat, **kw)

    def rod(self, a, b, rad, seg=8, mat='steel', caps=True, **kw):
        a, b = np.asarray(a, float), np.asarray(b, float)
        R = frame(b - a) @ rot('x', 90)
        return self.cyl(rad, np.linalg.norm(b - a), (a + b) / 2, R, min(.002, rad * .3), seg, mat, caps, **kw)

    def bar(self, a, b, w, h, bev=.002, mat='steel', up=(0, 1, 0), **kw):
        """Rectangular bar from a to b."""
        a, b = np.asarray(a, float), np.asarray(b, float)
        return self.box((w, h, np.linalg.norm(b - a)), (a + b) / 2, bev, mat, frame(b - a, up), **kw)

    def beam(self, a, b, prof, bev=.002, mat='steel', up=(0, 1, 0), **kw):
        """Any profile run from a to b."""
        a, b = np.asarray(a, float), np.asarray(b, float)
        return self.prism(prof, np.linalg.norm(b - a), (a + b) / 2, bev, mat, frame(b - a, up), **kw)

    def tube(self, path, rad, seg=10, mat='steel', caps=True, radii=None, **kw):
        """Round tube along a polyline using parallel transport."""
        p = np.asarray(path, float)
        n = len(p)
        t = np.gradient(p, axis=0)
        t /= np.linalg.norm(t, axis=1, keepdims=True)
        x = frame(t[0])[:, 0]
        a = np.linspace(0, 2 * np.pi, seg + 1)
        acc = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))])
        P, N, U, T = [], [], [], []
        for i in range(n):
            x = x - t[i] * (x @ t[i])
            x /= np.linalg.norm(x)
            y = np.cross(t[i], x)
            q = np.cos(a)[:, None] * x + np.sin(a)[:, None] * y
            rr = rad if radii is None else radii[i]
            P.append(p[i] + q * rr)
            N.append(q)
            U.append(np.stack([np.full(seg + 1, acc[i]), a * rad], 1))
        m = seg + 1
        for i in range(n - 1):
            for k in range(seg):
                A, B, C, D = i * m + k, i * m + k + 1, (i + 1) * m + k + 1, (i + 1) * m + k
                T += [(A, B, C), (A, C, D)]
        P, N, U = np.concatenate(P), np.concatenate(N), np.concatenate(U)
        if caps:
            for i, sg in ((0, -1), (n - 1, 1)):
                b0 = len(P)
                P = np.concatenate([P, P[i * m:i * m + m]])
                N = np.concatenate([N, np.repeat((t[i] * sg)[None], m, 0)])
                U = np.concatenate([U, U[i * m:i * m + m]])
                T += [(b0, b0 + k, b0 + k + 1) if sg > 0 else (b0, b0 + k + 1, b0 + k) for k in range(1, seg - 1)]
        return self.add(P, N, U, T, mat, **kw)

    def surface(self, fn, nu, nv, uvscale=(1, 1), mat='steel', flip=False, pos=(0, 0, 0), r=None, **kw):
        """Parametric surface fn(u, v) -> (..., 3) with u, v in 0..1 and analytic-quality central-difference normals."""
        u, v = np.meshgrid(np.linspace(0, 1, nu + 1), np.linspace(0, 1, nv + 1))
        e = 1e-4
        p = fn(u, v)
        n = np.cross(fn(u + e, v) - fn(u - e, v), fn(u, v + e) - fn(u, v - e))
        n /= np.linalg.norm(n, axis=-1, keepdims=True) + 1e-12
        idx = np.arange((nu + 1) * (nv + 1)).reshape(nv + 1, nu + 1)
        A, B, C, D = idx[:-1, :-1].ravel(), idx[:-1, 1:].ravel(), idx[1:, 1:].ravel(), idx[1:, :-1].ravel()
        T = np.concatenate([np.stack([A, B, C], 1), np.stack([A, C, D], 1)])
        if flip:
            n, T = -n, T[:, ::-1]
        self.push(pos, r)
        self.add(p.reshape(-1, 3), n.reshape(-1, 3), np.stack([u.ravel() * uvscale[0], v.ravel() * uvscale[1]], 1), T, mat, **kw)
        return self.pop()

    # -- hardware ---------------------------------------------------------------------------------------------
    def bolt(self, pos, n=(0, 1, 0), d=.024, mat='steel', washer=True, stud=0.0, lod=0, **kw):
        """Hex head/nut with optional washer and protruding stud; d is the thread diameter."""
        R = frame(n) @ rot('x', 90) @ rot('y', self.rng.random() * 60)
        self.push(pos, R)
        w = d * .85
        if washer:
            self.lathe([(d * 1.05, 0), (d * 1.05, d * .14), (0, d * .14)], 10 if lod else 16, mat=mat, **kw)
        hx = [(w * np.cos(k * np.pi / 3), w * np.sin(k * np.pi / 3)) for k in range(6)]
        self.prism(hx, d * .7, (0, d * .49, 0), d * .06, mat, rot('x', -90), **kw)
        if stud:
            self.cyl(d * .5, stud, (0, d * .84 + stud / 2, 0), None, d * .08, 8, mat, **kw)
        return self.pop()

    def rivets(self, pts, n, rad=.011, mat='steel', **kw):
        """Domed rivet heads sharing one template."""
        a = np.linspace(0, np.pi / 2, 4)
        t = Mesh()
        t.lathe([(rad * np.cos(x), rad * .62 * np.sin(x)) for x in a], 8, mat=mat, smooth=80)
        q = t.parts[0]
        R = frame(n) @ rot('x', 90)
        pts = np.atleast_2d(pts)
        m, k = len(pts), len(q['pos'])
        P = (q['pos'] @ R.T)[None] + pts[:, None]
        N = np.repeat((q['nrm'] @ R.T)[None], m, 0)
        T = (q['tri'][None] + np.arange(m)[:, None, None] * k).reshape(-1, 3)
        return self.add(P.reshape(-1, 3), N.reshape(-1, 3), np.tile(q['uv'], (m, 1)), T, mat, **kw)


# -- profiles -----------------------------------------------------------------------------------------------------
def I_beam(w, h, tf, tw):
    a, b, c = w / 2, h / 2, tw / 2
    return [(-a, -b), (a, -b), (a, -b + tf), (c, -b + tf), (c, b - tf), (a, b - tf), (a, b), (-a, b), (-a, b - tf), (-c, b - tf), (-c, -b + tf), (-a, -b + tf)]


def channel(w, h, t):
    return [(0, -h / 2), (w, -h / 2), (w, -h / 2 + t), (t, -h / 2 + t), (t, h / 2 - t), (w, h / 2 - t), (w, h / 2), (0, h / 2)]


def angle(w, h, t):
    return [(0, 0), (w, 0), (w, t), (t, t), (t, h), (0, h)]


def rrect(w, h, r, k=4):
    out = []
    for cx, cy, a0 in ((w / 2 - r, -h / 2 + r, -90), (w / 2 - r, h / 2 - r, 0), (-w / 2 + r, h / 2 - r, 90), (-w / 2 + r, -h / 2 + r, 180)):
        for i in range(k + 1):
            a = np.radians(a0 + 90 * i / k)
            out.append((cx + r * np.cos(a), cy + r * np.sin(a)))
    return out


def circle(r, k=16, c=(0, 0)):
    a = np.arange(k) * 2 * np.pi / k
    return [(c[0] + r * np.cos(x), c[1] + r * np.sin(x)) for x in a]


def arc_pts(c, r, a0, a1, k):
    return [(c[0] + r * np.cos(np.radians(a)), c[1] + r * np.sin(np.radians(a))) for a in np.linspace(a0, a1, k)]


def spline(ctrl, k=8):
    """Catmull-Rom through the control points."""
    c = np.asarray(ctrl, float)
    c = np.concatenate([[2 * c[0] - c[1]], c, [2 * c[-1] - c[-2]]])
    out = []
    for i in range(1, len(c) - 2):
        for t in np.linspace(0, 1, k, endpoint=False):
            a, b, d, e = c[i - 1:i + 3]
            out.append(.5 * (2 * b + (d - a) * t + (2 * a - 5 * b + 4 * d - e) * t * t + (3 * b - a - 3 * d + e) * t ** 3))
    out.append(c[-2])
    return np.array(out)


# -- helpers ------------------------------------------------------------------------------------------------------
def _nz(v):
    l = np.linalg.norm(v)
    return v / l if l > 1e-9 else v


def _area(p):
    x, y = p[:, 0], p[:, 1]
    return .5 * np.sum(x * np.roll(y, -1) - np.roll(x, -1) * y)


def _ccw(p):
    return p if _area(p) > 0 else p[::-1]


def _dedupe(p):
    keep = [0]
    for i in range(1, len(p)):
        if np.linalg.norm(p[i] - p[keep[-1]]) > 1e-6:
            keep.append(i)
    if len(keep) > 1 and np.linalg.norm(p[keep[-1]] - p[keep[0]]) <= 1e-6:
        keep.pop()
    return keep, None


def _tessellate(p):
    """Triangles (CCW) of a simple polygon."""
    pts, tris = _cdt([np.asarray(p, float)])
    if len(pts) == len(p):
        return tris
    d = np.linalg.norm(pts[:, None] - np.asarray(p)[None], axis=2).argmin(1)
    return [[d[i] for i in t] for t in tris]


def _cdt(loops, extra=None):
    from mathutils.geometry import delaunay_2d_cdt
    from mathutils import Vector
    v, e = [], []
    for lp in loops:
        b = len(v)
        v += [Vector((float(a), float(c))) for a, c in lp]
        e += [(b + i, b + (i + 1) % len(lp)) for i in range(len(lp))]
    if extra is not None:
        v += [Vector((float(a), float(c))) for a, c in extra]
    pts, _, faces, *_ = delaunay_2d_cdt(v, e, [], 0, 1e-7)
    pts = np.array([(p.x, p.y) for p in pts])
    t = np.array([f[:3] for f in faces], int).reshape(-1, 3)
    a, b, c = pts[t[:, 0]], pts[t[:, 1]], pts[t[:, 2]]
    ar = (b[:, 0] - a[:, 0]) * (c[:, 1] - a[:, 1]) - (b[:, 1] - a[:, 1]) * (c[:, 0] - a[:, 0])
    t[ar < 0] = t[ar < 0][:, ::-1]
    return pts, t[(np.abs(ar) > 1e-12) & _inside((a + b + c) / 3, loops)].tolist()


def _fill_face(insets):
    """Triangulate a flat face with holes and give every point its distance to the nearest edge.

    Interior points carry the edge distance; rim-only faces would interpolate to zero everywhere.
    """
    ext = np.ptp(insets[0], axis=0)
    g = np.clip(ext.max() / 14, .03, .16)
    fill = None
    if ext.max() > .22:
        gx, gy = np.meshgrid(np.arange(insets[0][:, 0].min() + g / 2, insets[0][:, 0].max(), g), np.arange(insets[0][:, 1].min() + g / 2, insets[0][:, 1].max(), g))
        fill = np.stack([gx.ravel(), gy.ravel()], 1)
        fill = fill[_edge_dist(fill, insets) > g * .4]
    pts, tris = _cdt(insets, fill)
    de = _edge_dist(pts, insets) if fill is not None and len(fill) else np.full(len(pts), .012)
    for _ in range(3 if fill is not None else 0):
        # Narrow strips between openings triangulate rim to rim. Seed them until interpolation tells the truth.
        t = np.asarray(tris)
        p = np.asarray(pts)
        c = np.concatenate([p[t].mean(1)] + [(p[t[:, i]] + p[t[:, (i + 1) % 3]]) / 2 for i in range(3)])
        guess = np.concatenate([de[t].mean(1)] + [(de[t[:, i]] + de[t[:, (i + 1) % 3]]) / 2 for i in range(3)])
        true = _edge_dist(c, insets)
        c = c[np.argsort(guess - true)][:int(((true - guess) > np.maximum(.010, guess)).sum())]
        if not len(c):
            break
        keep = c[np.unique(np.round(c / .04), axis=0, return_index=True)[1]]
        fill = np.concatenate([fill, keep])
        pts, tris = _cdt(insets, fill)
        de = _edge_dist(pts, insets)
    return pts, tris, de


def _inside(p, loops):
    """Even-odd test of many points against all loops at once."""
    a = np.concatenate(loops)
    b = np.concatenate([np.roll(lp, -1, 0) for lp in loops])
    n = np.zeros(len(p), int)
    for (x, y), (x2, y2) in zip(a, b):
        if y == y2:
            continue
        n += ((y > p[:, 1]) != (y2 > p[:, 1])) & (p[:, 0] < x + (p[:, 1] - y) / (y2 - y) * (x2 - x))
    return n % 2 == 1


def _edge_dist(pts, loops):
    out = np.full(len(pts), FAR)
    for lp in loops:
        a, b = lp, np.roll(lp, -1, 0)
        ab = b - a
        t = np.clip(((pts[:, None] - a) * ab).sum(2) / ((ab * ab).sum(1) + 1e-12), 0, 1)
        out = np.minimum(out, np.linalg.norm(pts[:, None] - (a + ab * t[..., None]), axis=2).min(1))
    return out
