"""Working clothes of the railway's watchman: high-visibility vest over a pullover, hard hat, laced boots, a torch in the hand and a radio on the chest."""
import numpy as np
from kit.implicit import Shape, Vox, ball, box, cone, ell, half, resample, sweep, vertex_normals
from . import garment as G, shoe as S
from .finish import facing, FAR, Part, hem
from .garment import mesh_cut, rims, tris
from .rig import Neighbours
from .skeleton import SIDES, X, Y, Z, rot

smoothstep = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((np.asarray(x, float) - a) / (b - a), 0, 1))
SHAFT = .188                                                                 # height of the boots, for a person 1.76 m tall


def _n(v):
    return v / np.linalg.norm(v)


def rigid(sk, n, *bones):
    W = np.zeros((n, len(sk.bones)))
    for b, w in bones:
        W[:, sk.bones.index(b)] += w
    return W


def crop(g, side):
    """Cut a garment along side(points) = 0 and drop what is beyond, with every shape and weight it carries."""
    names = list(g.poses)
    P = [g.sewn, g.V] + [g.poses[k] for k in names] + [g.W]
    w = np.cumsum([0] + [p.shape[1] for p in P])
    T, F = np.concatenate(P, 1).astype(float), tris(g.F)
    s = side(T[:, :3])
    T, F = mesh_cut(T, F, s, np.abs(s) < .035)
    F = F[side(T[F, :3].mean(1)) < 0]
    u, f = np.unique(F, return_inverse=True)
    T, F = T[u], f.reshape(F.shape)
    lab = G.biggest(T, F)
    T, F = lab
    q = object.__new__(G.Garment)
    q.name, q.F, q.extra, q.rim = g.name, F, {}, None
    P = [T[:, w[i]:w[i + 1]] for i in range(len(P))]
    q.sewn, q.V, q.W = P[0], P[1], P[-1]
    q.poses = {k: P[2 + i] for i, k in enumerate(names)}
    return q


# -- vest -----------------------------------------------------------------------------------------------------------------
def outline(gm):
    """Signed distance to the edge of the vest on the pattern of the pullover: negative inside."""
    k, dy = gm.sk.k, gm.sk.J['thigh_r'][1] - .916 * gm.sk.k

    def f(P):
        q = gm.lines(P)
        y = (P[:, 1] - dy) / k
        arm = q['armhole'][0] + (.010 + .030 * smoothstep(1.39, 1.28, y)) * k
        neck = q['neck'][0] + .016 * k
        # The front opens in a V down to the breastbone.
        v = np.where(P[:, 2] < .01 * k, (y - 1.315 - np.abs(P[:, 0]) / k * 1.75) * .496 * k, -1)
        return np.maximum.reduce([arm, neck, v, gm.hem_y + .004 * k - P[:, 1]])
    return f


def vest_parts(gm, noise):
    """Two layers of polyester mesh hung over the pullover: it bridges its folds and stands off a little at the bottom."""
    sk, k, edge = gm.sk, gm.sk.k, outline(gm)
    g = crop(gm.g, edge)
    nb = Neighbours(len(g.V), g.edges()).rims(g.F)
    s = g.sewn
    y = s[:, 1] - gm.hem_y
    low = smoothstep(.20, .0, y)
    a = np.arctan2(s[:, 0], s[:, 2])
    # Soft hanging folds, deeper towards the hem.
    fold = noise(np.stack([a * 2.6, y * 2.2, 0 * y + 3], 1)) * (.0015 + .0060 * low) + noise(np.stack([a * 6, y * 5, 0 * y + 9], 1)) * .0016
    shapes = {}
    for n, V in {'': g.V, **g.poses}.items():
        N = vertex_normals(V, g.F)
        N = nb.smooth(N, 12, .7)
        N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9)
        Q = V + N * (.0085 + .0110 * low + fold)[:, None]
        for _ in range(30):
            Q = nb.smooth(nb.smooth(Q, 1, .62), 1, -.60)
        for _ in range(4):
            d = ((Q - V) * N).sum(1)
            Q = nb.smooth(Q + N * np.maximum(.0062 - d, 0)[:, None], 1, .35)
        d = ((Q - V) * N).sum(1)
        shapes[n] = Q + N * np.maximum(.0050 - d, 0)[:, None]
    X_, F, src = hem(shapes, g.F, rims(g.F), .0026, .014)
    own = np.r_[np.arange(len(s)), src]
    c = s[own][F].mean(1)
    back = c[:, 2] > .014 * k
    key, f = np.unique(np.stack([F.ravel(), np.repeat(back, 3)], 1), axis=0, return_inverse=True)
    f, i, b = f.reshape(-1, 3), key[:, 0], key[:, 1].astype(bool)
    p = s[own][i]
    along = np.arctan2(p[:, 0], (p[:, 2] - .014 * k) * np.where(b, 1.5, -1.5) + .012) * .132
    uv = np.stack([along + np.where(b, 3, 0), p[:, 1] - gm.hem_y], 1)
    seam = np.stack([np.maximum(-edge(p), 0), p[:, 0] / k], 1)
    seam[i >= len(s), 0] = .0
    h = (p[:, 1] - gm.hem_y)
    grime = np.clip(.50 * smoothstep(.10, 0, h) + .35 * smoothstep(.05, 0, seam[:, 0]) + .22 * smoothstep(.0, .12, np.abs(p[:, 0]) - .10 * k), 0, 1)
    col = np.stack([np.ones(len(p)), grime, np.where(b, .75, .25), np.zeros(len(p))], 1)
    from .assemble import bends
    B = bends(sk, g.poses)
    N = {n: (facing(g.W[own], B[n], v, F) if n else vertex_normals(v, F))[i] for n, v in X_.items()}
    V = {n: v[i] for n, v in X_.items()}
    vest = Part('vest', V[''], f, g.W[own][i], uv, {n: v for n, v in V.items() if n}, seam, col, N[''], {n: v for n, v in N.items() if n})
    return [vest, zip_(gm, g, shapes)] + radio(sk, g, shapes[''])


def collar(gm, repeat):
    """Ribbed collar standing on the neckline, which is where the pullover was cut. repeat: tiles of the rib pattern per metre."""
    g, n = gm.g, 192
    lp = max(rims(tris(g.F)), key=lambda q: g.sewn[q, 1].mean())
    a = np.arange(n) / n * 2 * np.pi
    prof = np.array([(-.007, .0030), (-.001, .0044), (.007, .0046), (.015, .0045), (.022, .0042), (.0265, .0032), (.0288, .0012), (.0288, -.0008), (.0268, -.0024), (.020, -.0030), (.010, -.0030), (-.004, -.0028)])
    out, W, arc = {}, None, None
    for name, V in {'': g.V, **g.poses}.items():
        P = V[lp]
        c = P.mean(0)
        b = np.arctan2(P[:, 0] - c[0], c[2] - P[:, 2])
        # An even loop: every column is a weighted mean of the neckline points near its angle.
        d = (b[None] - a[:, None] + np.pi) % (2 * np.pi) - np.pi
        w = np.exp(-(d / .075) ** 2) + 1e-12
        w /= w.sum(1, keepdims=True)
        R = w @ P
        for _ in range(6):
            R = (np.roll(R, 1, 0) + 2 * R + np.roll(R, -1, 0)) / 4
        if W is None:
            W = w @ g.W[lp]
            arc = np.r_[0, np.cumsum(np.linalg.norm(np.roll(R, -1, 0) - R, axis=1))]
        up = _n(np.array([0, 1, -.30]))
        e = R - R.mean(0)
        e -= (e @ up)[:, None] * up
        e /= np.linalg.norm(e, axis=1, keepdims=True)
        wave = .0010 * np.sin(3 * a + .6) + .0007 * np.sin(5 * a + 2)
        out[name] = np.stack([R + up * (h * 1.2 * gm.sk.k + wave[:, None] * (h > .012)) + e * (o - .85 * max(h, 0)) for h, o in prof], 1)
    m = len(prof)
    i, j = np.meshgrid(np.arange(n), np.arange(m - 1), indexing='ij')
    q = lambda i, j: i * m + j
    ring = np.stack([q(i, j), q((i + 1) % n, j), q((i + 1) % n, j + 1), q(i, j + 1)], -1).reshape(-1, 4)
    flat = np.stack([q(i, j), q(i + 1, j), q(i + 1, j + 1), q(i, j + 1)], -1).reshape(-1, 4)
    if (np.einsum('ij,ij->i', np.cross(out[''].reshape(-1, 3)[ring[:, 1]] - out[''].reshape(-1, 3)[ring[:, 0]], out[''].reshape(-1, 3)[ring[:, 2]] - out[''].reshape(-1, 3)[ring[:, 0]]), out[''].reshape(-1, 3)[ring].mean(1) - out[''].mean((0, 1))) * np.where(j.ravel() < 5, 1, 0)).sum() < 0:
        ring, flat = ring[:, ::-1], flat[:, ::-1]
    close = lambda A: np.concatenate([A, A[:1]]).reshape(-1, A.shape[-1])
    N = {s: close(vertex_normals(P.reshape(-1, 3), tris(ring)).reshape(n, m, 3)) for s, P in out.items()}
    P = {s: close(p) for s, p in out.items()}
    v = np.r_[0, np.cumsum(np.hypot(*np.diff(prof, axis=0).T))]
    uv = np.stack([np.repeat(arc / arc[-1] * round(arc[-1] * repeat) / repeat, m), np.tile(v, n + 1)], 1)
    seam = np.stack([np.tile(np.abs(prof[:, 0] + .001), n + 1), np.repeat(arc, m)], 1)
    dark = np.interp(np.arange(m), [0, 2, 6, 8, m - 1], [.75, 1, 1, .7, .35])
    col = np.stack([np.tile(dark, n + 1), np.full((n + 1) * m, .06), np.full((n + 1) * m, .5), np.zeros((n + 1) * m)], 1)
    return Part('rib', P[''], flat, close(np.repeat(W[:, None], m, 1)), uv, {s: p for s, p in P.items() if s}, seam, col, N[''], {s: p for s, p in N.items() if s})


def zip_(gm, g, shapes):
    """The zip down the front, bending with the cloth."""
    s, k = g.sewn, gm.sk.k
    mid = np.nonzero((np.abs(s[:, 0]) < .010) & (s[:, 2] < 0))[0]
    ys = np.linspace(s[mid, 1].max() - .004, s[mid, 1].min() + .003, 44)
    # Each point of the line lies on the vest points at its height.
    w = np.exp(-((s[mid, 1][None] - ys[:, None]) / .007) ** 2 - (s[mid, 0][None] / .006) ** 2)
    w /= w.sum(1, keepdims=True)
    out = {}
    for n, V in shapes.items():
        P = w @ V[mid]
        P[:, 0] *= .3
        for _ in range(3):
            P[1:-1] = (P[:-2] + 2 * P[1:-1] + P[2:]) / 4
        P[:, 2] -= .0016
        out[n], Q, uv = S.tube(P, .0062, .0019, (0, 0, -1), 8, p=2.6)
    W = (w @ g.W[mid]).repeat(9, 0)
    return Part('plastic', out[''], Q, W, uv, {n: v for n, v in out.items() if n})


def radio(sk, g, V):
    """Hand radio clipped to the left of the chest, with a stub aerial and two knobs."""
    k, dy = sk.k, sk.J['thigh_r'][1] - .916 * sk.k
    at = np.array([-.088, 1.345]) * k + (0, dy)
    near = (np.hypot(g.sewn[:, 0] - at[0], g.sewn[:, 1] - at[1]) < .030) & (g.sewn[:, 2] < 0)
    c, n = V[near].mean(0), _n(vertex_normals(V, g.F)[near].mean(0))
    up = _n(Y - (Y @ n) * n)
    R = np.stack([np.cross(up, n), up, n], 1)
    v = Vox((-.045, -.075, -.020), (.045, .150, .050), .0017, reach=.02)
    v.add(box((0, 0, .019), (.0275, .052, .0145), .006))
    v.add(box((0, -.020, .0325), (.0215, .024, .0020), .0015), .001)
    for i in range(5):                                                       # slots over the loudspeaker
        v.cut(box((0, .012 + i * .0062, .0355), (.017, .0013, .0030), .0008), .0006)
    v.add(cone((-.017, .050, .019), (-.017, .066, .019), .0062, .0054), .002).add(cone((-.017, .066, .019), (-.017, .128, .019), .0050, .0038), .003)
    v.add(cone((.004, .050, .019), (.004, .061, .019), .0056, .0052), .0006).add(cone((.019, .050, .019), (.019, .058, .019), .0050, .0046), .0006)
    v.add(box((0, .020, .0025), (.012, .034, .0030), .0015), .001)
    P, Q, _ = v.mesh(relax=2)
    from .assemble import decimate
    P, F = decimate(P, tris(Q), .22)
    N = vertex_normals(P, F)
    return [Part('plastic', c + P @ R.T, F, rigid(sk, len(P), ('chest', 1)), np.stack([P[:, 0], P[:, 1]], 1), N=N @ R.T)]


# -- hard hat -------------------------------------------------------------------------------------------------------------
def rim_line(z):
    """Height of the helmet's edge in the head frame."""
    return .0405 - .105 * np.asarray(z)


def hoop(c, a, b, height, r):
    """A round bar bent to an ellipse, half axes a (x) and b (z); height: function of z."""
    def fn(x, y, z):
        u, w = x - c[0], z - c[2]
        rho = np.sqrt((u / a) ** 2 + (w / b) ** 2)
        R = np.sqrt(u * u + w * w) / np.maximum(rho, 1e-6)
        return np.hypot((rho - 1) * R, y - height(z)) - r
    hs = [float(height(c[2] - b)), float(height(c[2] + b))]
    return Shape(fn, (c[0] - a - r, min(hs) - r, c[2] - b - r), (c[0] + a + r, max(hs) + r, c[2] + b + r))


def helmet_parts(sk, p):
    from .assemble import decimate
    k, w = sk.k, p['face_width']
    c, r = np.array([0, .034, .010]), np.array([.1070 * w, .1120, .1310])
    v = Vox((-.135, .005, -.200), (.135, .165, .165), .0021, reach=.03)
    big = lambda fn: Shape(fn, [-.3] * 3, [.3] * 3)
    v.add(ell(c, r, p=2.12))
    # Three ribs over the crown.
    for x, h in ((0, .0052), (.034, .0036), (-.034, .0036)):
        t = np.radians(np.linspace(-52, 58, 15))
        s = np.sqrt(1 - (x / r[0]) ** 2)
        v.add(sweep([(x, c[1] + (r[1] * s + h - .006) * np.cos(a), c[2] + (r[2] * s + h - .006) * np.sin(a), .0078, .0062) for a in t], p=2.6), .006)
    for m in (-1, 1):                                                        # sockets for ear defenders
        v.add(box((m * r[0] * .965, .064, .012), (.0042, .0075, .0150), .002), .002)
    v.keep(big(lambda x, y, z: np.broadcast_to(rim_line(z) - .0010 - y, np.broadcast_shapes(x.shape, y.shape, z.shape))), .001)
    v.add(hoop(c, r[0] + .0015, r[2] + .0015, lambda z: rim_line(z) + .0028, .0042), .004)          # rolled edge
    v.add(ell((0, .0530, -.1330), (.0740, .0044, .0480), rot(X, -9), p=2.3), .007)
    v.cut(ell(c, r - .0056, p=2.12), .001)
    V, Q, _ = v.mesh(relax=3)
    V, F = G.biggest(V, tris(Q))
    V, F = decimate(V, F, .20)
    N = vertex_normals(V, F)
    up = V[:, 1] - rim_line(V[:, 2])
    eye = np.array([0, sk.top[1] - .111 * k, 0])
    from .assemble import around
    s, F2, uv = around(V, F, (0, 0, c[2]), .118)
    uv[:, 1] = up[s]
    inside = ((V[s] - c) * N[s]).sum(1) < 0
    grime = np.clip(.45 * smoothstep(.012, 0, up[s]) + .35 * smoothstep(.75, 1, N[s][:, 1]), 0, 1)
    out = [Part('helmet', V[s] * k + eye, F2, rigid(sk, len(s), ('head', 1)), uv, col=np.stack([np.ones(len(s)), grime, np.where(inside, .1, .8), np.zeros(len(s))], 1), N=N[s])]
    # Headband and the ratchet at the nape, a finger's breadth inside the shell.
    b = Vox((-.105, -.030, -.120), (.105, .080, .130), .0022, reach=.02)
    b.add(ell((0, .034, .0115), (.0815 * w, .20, .1025), p=2.2)).cut(ell((0, .034, .0115), (.0790 * w, .30, .1000), p=2.2))
    b.keep(big(lambda x, y, z: np.broadcast_to(np.maximum(y - rim_line(z) - .024, rim_line(z) - .008 - .026 * np.clip((z - .02) / .07, 0, 1) - y), np.broadcast_shapes(x.shape, y.shape, z.shape))), .002)
    b.add(ball((0, .010, .1135), .0095), .003)
    V, Q, _ = b.mesh(relax=2)
    V, F = decimate(V, tris(Q), .18)
    out.append(Part('plastic', V * k + eye, F, rigid(sk, len(V), ('head', 1)), V[:, :2]))
    return out


# -- boots ----------------------------------------------------------------------------------------------------------------
def _welt(h=.0024):
    """Rubber sole with a heel block and deep cleats."""
    v = Vox((-.064, -.006, -.016), (.068, .056, S.L + .016), h, reach=.03)
    poly = S.outline()

    def fn(x, y, z):
        d = S.plan_distance(x, z, poly) - .0036
        q = z / S.L
        lo = S.LOW(z) * .75 + .0085 * smoothstep(.27, .30, q) * smoothstep(.47, .38, q)
        cleat = .0050 * smoothstep(.25, .85, np.cos(2 * np.pi * z / .0310))
        return np.maximum(S._smax(d + .0018 * np.exp(-((y - .018) / .004) ** 2), y - S.TOP(z) - .0035, .003), lo + cleat - y)
    v.add(Shape(fn, (-.058, 0, -.006), (.062, .048, S.L + .006)))
    return v


def boot_parts(sk):
    from .assemble import decimate
    v = Vox((-.064, .010, -.014), (.068, SHAFT + .012, S.L + .012), .0023, reach=.03)
    S._last(v, .0035)
    v.add(ell((-.002, .0400, .252), (.0440, .0290, .0430)), .012)            # the steel toecap
    poly = S.outline()
    v.cut(Shape(lambda x, y, z: np.broadcast_to(-S.plan_distance(x, z, poly) - .0006 + .03 * np.clip((.62 - z / S.L) / .10, 0, 1), np.broadcast_shapes(x.shape, y.shape, z.shape)), (-.07, 0, .6 * S.L), (.07, .14, S.L + .02)), .010)
    z0, z1 = S.THROAT
    for m in (-1, 1):
        v.add(sweep([(.004 + m * .0165, .1040, z0 - .004, .0060, .0034), (.0045 + m * .0170, .0925, z0 + .020, .0062, .0034), (.0048 + m * .0175, .0830, (z0 + z1) / 2, .0064, .0034), (.0045 + m * .0165, .0745, z1 - .006, .0062, .0030)], side=(1, .45 * -m, 0)), .004)
    v.cut(sweep([(.004, .1160, z0 - .012, .0095, .0040), (.0045, .1015, z0 + .018, .0100, .0040), (.0045, .0895, (z0 + z1) / 2, .0100, .0040), (.0045, .0785, z1 - .012, .0085, .0034)], side=(1, 0, 0)), .004)
    tv = S.tongue()
    ls, eyes = S.laces(v, tv)
    v.add(sweep([(.001, .095, .054, .0345, .0425), (.001, .125, .054, .0365, .0440), (.001, .155, .056, .0405, .0480), (.001, SHAFT - .006, .058, .0435, .0510)], side=(1, 0, 0), axis=(0, 1, 0)), .024)
    v.add(hoop((.001, 0, .058), .0405, .0480, lambda z: 0 * z + SHAFT - .007, .0062), .006)           # padded top edge
    made = []
    V, Q, _ = v.mesh(relax=3)
    V, F = decimate(V, tris(Q), .36)
    N = vertex_normals(V, F)
    # Worn in: the leather has creased where ankle and toes bend.
    front = smoothstep(.050, .090, V[:, 2])
    crease = sum(np.exp(-((V[:, 1] - h - .006 * np.sin(V[:, 0] * 60 + h * 90)) / .0026) ** 2) for h in (.112, .123, .137)) * front * (V[:, 1] > .100) + .8 * sum(np.exp(-((V[:, 2] - h - .004 * np.sin(V[:, 0] * 70 + h * 50)) / .0028) ** 2) for h in (.196, .207)) * smoothstep(.040, .052, V[:, 1])
    bulge = np.exp(-((V[:, 1] - .118) / .016) ** 2) * front * .0022
    V = V + N * (bulge - .0021 * crease)[:, None]
    y, z, x = V[:, 1], V[:, 2] / S.L, V[:, 0]
    top = S.TOP(V[:, 2])
    toe = (z - .790 + .16 * np.clip((y - top) / .05, 0, 1) ** 2) * S.L
    heel = np.minimum((.215 - z - .5 * np.maximum(y - .080, 0)) * S.L, .098 - y)
    stay = np.where((y > .064) & (y < .125), np.minimum(np.minimum(.0125 - np.abs(np.abs(x - .0045) - .0185), V[:, 2] - z0 + .004), z1 + .010 - V[:, 2]), -.05)
    cuff = y - (SHAFT - .022)
    over = np.maximum.reduce([toe, heel, stay, cuff])
    # Scuffed toes and dusty lower parts.
    grime = np.clip(smoothstep(.040, .0, y - top) * .85 + .25 * smoothstep(.75, .95, z), 0, 1)
    made.append(('leather', V, F, np.stack([V[:, 2], y + np.abs(x) * .6], 1), np.stack([over, V[:, 2] + y], 1), np.stack([np.ones(len(V)), grime, np.full(len(V), .5), smoothstep(.70, .92, z) * smoothstep(.0, .02, y - top)], 1), vertex_normals(V, F)))
    V, Q, _ = _welt().mesh(relax=2)
    V, F = decimate(V, tris(Q), .42)
    made.append(('outsole', V, F, np.stack([V[:, 2], V[:, 1] + V[:, 0]], 1), None, np.stack([np.ones(len(V)), smoothstep(.030, .0, V[:, 1]), np.full(len(V), .5), np.zeros(len(V))], 1), vertex_normals(V, F)))
    V, Q, _ = tv.mesh(relax=3)
    V, F = decimate(V, tris(Q), .4)
    made.append(('leather', V, F, np.stack([V[:, 0], V[:, 2]], 1), None, None, vertex_normals(V, F)))
    for V, Q, u in ls:
        made.append(('lace', V, tris(Q), u, None, None, None))
    for c in eyes:
        a = np.linspace(0, 2 * np.pi, 13)
        V, Q, u = S.tube(c + (0, -.0012, 0) + np.stack([.0033 * np.cos(a), 0 * a, .0033 * np.sin(a)], 1), .0013, .0010, (0, 1, 0), 6, close=False)
        made.append(('eyelet', V, tris(Q), u, None, None, None))
    out, k = [], sk.k
    for s, m in SIDES:
        a = sk.J['foot_' + s]
        yaw = np.arctan2(.010, .146)
        c, sn = np.cos(yaw), np.sin(yaw)
        for mat, V, F, u, seam, col, N in made:
            q = V - S.ANKLE * (1, 0, 1)
            P = np.stack([m * (q[:, 0] * c + q[:, 2] * sn), q[:, 1], -(q[:, 2] * c - q[:, 0] * sn)], 1) * k + (a[0], 0, a[2])
            shin = smoothstep(.088, .150, V[:, 1]) * smoothstep(.135, .105, V[:, 2])
            toes = smoothstep(.188, .232, V[:, 2])
            W = rigid(sk, len(V))
            W[:, sk.bones.index('shin_' + s)], W[:, sk.bones.index('toe_' + s)] = shin, toes
            W[:, sk.bones.index('foot_' + s)] = 1 - shin - toes
            out.append(Part(mat, P, F[:, ::-1] if m > 0 else F, W, u, seam=seam, col=col))
    return out


# -- torch ----------------------------------------------------------------------------------------------------------------
def turned(profile, seg=28):
    """Something from a lathe, along y: points, triangles, uv in metres. profile: rows of (radius, height); equal rows in a row make a sharp edge."""
    P = np.asarray(profile, float)
    a = np.arange(seg + 1) * 2 * np.pi / seg
    V = np.stack([P[:, :1] * np.cos(a), np.repeat(P[:, 1:], seg + 1, 1), P[:, :1] * np.sin(a)], -1).reshape(-1, 3)
    run = np.r_[0, np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))]
    uv = np.stack(np.broadcast_arrays(a[None] * .017, run[:, None]), -1).reshape(-1, 2)
    i, j = np.meshgrid(np.arange(len(P) - 1), np.arange(seg), indexing='ij')
    b = (i * (seg + 1) + j).ravel()
    F = np.concatenate([np.stack([b, b + seg + 1, b + seg + 2], 1), np.stack([b, b + seg + 2, b + 1], 1)])
    q = V[F]
    area = np.linalg.norm(np.cross(q[:, 1] - q[:, 0], q[:, 2] - q[:, 0]), axis=1)
    return V, F[area > 1e-10], uv


def torch_parts(sk, s='r'):
    """A long aluminium torch, switched on, held in the fist with its head in front of the thumb."""
    m = dict(SIDES)[s]
    k, w = sk.k, sk.J['hand_' + s]
    D, T_, Np = sk.hand[s]
    c = w + D * .086 * k + Np * .031 * k
    ax = _n(T_ - (T_ @ D) * D * .4)
    u = _n(np.cross(ax, D))
    R = np.stack([u, ax, np.cross(u, ax)], 1)
    R[:, 2] *= np.sign(np.linalg.det(R))
    r, out = .0158, []
    body = [(0, -.128), (.012, -.128), (.0148, -.1262), (r, -.124), (r, -.108), (r, -.108), (.0146, -.1068), (.0146, -.1040), (r, -.1028), (r, -.1028), (r, .064), (.0168, .066), (.0168, .074), (.0186, .080), (.0235, .098), (.0262, .108), (.0272, .114), (.0272, .114), (.0272, .134), (.0262, .1365), (.0246, .1370), (.0240, .1340), (.0225, .1300)]
    V, F, uv = turned(body)
    knurl = ((V[:, 1] > -.10) & (V[:, 1] < .06)).astype(float)
    out.append(Part('metal', c + V @ R.T * k, F, rigid(sk, len(V), ('hand_' + s, 1)), uv, col=np.stack([np.ones(len(V)), .2 + 0 * knurl, np.full(len(V), .5), knurl], 1)))
    V, F, uv = turned([(0, .1308), (.012, .1306), (.0236, .1300)], 28)
    out.append(Part('lens', c + V @ R.T * k, F, rigid(sk, len(V), ('hand_' + s, 1)), V[:, [0, 2]] / .0236))
    q = Vox((-.012, -.012, -.018), (.012, .012, .010), .0010, reach=.01)     # rubber button
    q.add(ell((0, 0, 0), (.0062, .0078, .0034)))
    V, Q, _ = q.mesh(relax=1)
    out.append(Part('plastic', c + (V + (0, .045, r + .0006)) @ R.T * k, tris(Q), rigid(sk, len(V), ('hand_' + s, 1)), V[:, :2]))
    del m
    fixed = []
    for q in out:                                                            # outside out
        cen = q.P[q.F].mean(1)
        n = np.cross(q.P[q.F[:, 1]] - q.P[q.F[:, 0]], q.P[q.F[:, 2]] - q.P[q.F[:, 0]])
        axis = cen - c - ((cen - c) @ ax)[:, None] * ax
        if q.mat == 'metal' and (n * axis).sum() < 0 or q.mat == 'lens' and (n @ ax).sum() < 0:
            q = Part(q.mat, q.P, q.F[:, ::-1], q.W, q.uv, col=q.col)
        fixed.append(q)
    return fixed


# -- moustache ------------------------------------------------------------------------------------------------------------
def moustache(sk, V, N, e, k, seed, moves):
    from .assemble import carried, strands
    r = np.random.default_rng(seed + 90)
    out = []
    for m in (-1, 1):
        n = 900
        x = .0015 + .0300 * r.random(n) ** .8
        y = np.interp(x, [0, .012, .024, .032], [-.0565, -.0580, -.0630, -.0690]) + r.normal(0, 1, n) * np.interp(x, [0, .02, .032], [.0032, .0030, .0016])
        q = np.stack([x * m, y, np.interp(x, [0, .032], [-.108, -.094])], 1)
        i = np.concatenate([np.argmin(((V[None] - a[:, None]) ** 2).sum(2), 1) for a in np.array_split(q, 9)])
        nn = N[i]
        d = np.stack([m * np.interp(x, [0, .010, .032], [.35, .75, .55]), np.interp(x, [0, .012, .032], [-1, -.75, -1.0]) + r.normal(0, .16, n), np.interp(x, [0, .032], [0, .45])], 1)
        d -= nn * (d * nn).sum(1, keepdims=True)
        d /= np.linalg.norm(d, axis=1, keepdims=True)
        A = strands(V[i] - nn * .0005, d, nn, .0105 + .0055 * r.random(n), np.full(n, .00022), .34 + .22 * r.random(n))
        c = np.stack([np.ones(len(A[0])), np.zeros(len(A[0])), np.full(len(A[0]), .5), A[3]], 1)
        to = carried(A[0], i, moves)
        out.append(Part('hair', A[0] * k + e, A[1], rigid(sk, len(A[0]), ('head', 1)), A[0][:, :2], {q: v * k + e for q, v in to.items()}, col=c, N=A[2], morphN={q: A[2] for q in to}))
    return out
