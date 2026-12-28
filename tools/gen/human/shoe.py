"""Running shoes: sole outline and height curves, an upper over a foot-shaped last, laces that really cross. Built as a right shoe and mirrored.

Frame: x to the outside of the foot, y up from the ground, z forward from the back of the heel, metres, for a foot joint at `ANKLE`.
"""
import numpy as np
from kit.implicit import BIG, Shape, Vox, ball, cone, ell, resample, sweep, vertex_normals

L = .298
ANKLE = np.array([0, .083, .062])
#        z/L   inner   outer    sole underside, top of midsole
PLAN = np.array([
    (0.000, .0000, .0000, .0090, .0410), (.012, .0135, .0140, .0072, .0405), (.040, .0245, .0260, .0040, .0395), (.100, .0325, .0345, .0010, .0375), (.200, .0330, .0365, .0, .0350),
    (.330, .0290, .0375, .0, .0325), (.450, .0280, .0395, .0, .0300), (.560, .0345, .0445, .0, .0280), (.680, .0430, .0480, .0004, .0265), (.780, .0440, .0465, .0026, .0265),
    (.880, .0400, .0375, .0080, .0290), (.945, .0310, .0265, .0135, .0325), (.985, .0170, .0130, .0180, .0360), (1.00, .0000, .0000, .0205, .0375)])


def _curve(col):
    t = np.linspace(0, 1, 200)
    q = resample(np.c_[PLAN[:, 0] * L, PLAN[:, col], 0 * PLAN[:, 0]], 400)
    return lambda z: np.interp(z, q[:, 0], q[:, 1])


INNER, OUTER, LOW, TOP = (_curve(i) for i in (1, 2, 3, 4))


def outline(n=160):
    z = L * (1 - np.cos(np.linspace(0, np.pi, n // 2))) / 2
    return np.concatenate([np.c_[OUTER(z), z], np.c_[-INNER(z), z][::-1][1:-1]])


def plan_distance(x, z, poly):
    """Signed distance to a closed outline in the ground plane."""
    P, Q = poly, np.roll(poly, -1, 0)
    best = np.full(np.broadcast_shapes(x.shape, z.shape), 9., np.float32)
    inside = np.zeros(best.shape, bool)
    for (ax, az), (bx, bz) in zip(P, Q):
        ex, ez, wx, wz = bx - ax, bz - az, x - ax, z - az
        t = np.clip((wx * ex + wz * ez) / (ex * ex + ez * ez + 1e-18), 0, 1)
        best = np.minimum(best, np.hypot(wx - ex * t, wz - ez * t))
        c = ((az <= z) & (bz > z)) | ((az > z) & (bz <= z))
        with np.errstate(divide='ignore', invalid='ignore'):
            inside ^= c & (wx < ex * wz / (ez if ez else 1e-18))
    return np.where(inside, -best, best)


def _smax(a, b, k):
    h = np.maximum(k - np.abs(a - b), 0) / k
    return np.maximum(a, b) + h * h * k * .25


def lug(x, z):
    """Tread: 1 on a rubber block, 0 in the grooves between."""
    v = z / .0165 + np.abs(x) * 26
    row = np.abs((v % 1) - .5) * 2
    col = np.abs(((x / .019 + np.floor(v) * .5) % 1) - .5) * 2
    s = np.clip((.80 - row) / .16, 0, 1) * np.clip((.86 - col) / .14, 0, 1)
    return s * s * (3 - 2 * s)


def sole(h=.0024):
    v = Vox((-.060, -.006, -.012), (.064, .056, L + .012), h, reach=.03)
    poly = outline()

    def fn(x, y, z):
        d = plan_distance(x, z, poly)
        lo, hi = LOW(z), TOP(z)
        t = np.clip((y - lo) / (hi - lo), 0, 1)
        # The foam bulges out low down, is drawn in half way up, and carries two sculpted grooves at the heel and one forward.
        side = d - .0042 * np.exp(-((t - .22) / .26) ** 2) - .0012 + .0022 * np.exp(-((t - .62) / .13) ** 2)
        heel = np.clip((.40 - z / L) / .1, 0, 1)
        side += .0016 * heel * np.exp(-((t - .40) / .05) ** 2) + .0011 * np.exp(-((((z / .021 + t * .8) % 1) - .5) / .13) ** 2) * np.clip((t - .30) / .1, 0, 1) * np.clip((.60 - t) / .1, 0, 1) * np.clip((z / L - .45) / .1, 0, 1)
        core = _smax(side, y - hi, .006)
        tread = lo + .0032 * (1 - lug(x, z)) * np.clip((-d - .002) / .004, 0, 1)
        return _smax(core, tread - y, .0035)
    v.add(Shape(fn, (-.052, 0, 0), (.056, .046, L)))
    return v


def _last(v, grow=0.0):
    g = grow
    S = lambda z, x, y, w, t: (x, y, z * L, w + g, t + g)
    v.add(sweep([S(.030, .0005, .0585, .0165, .0290), S(.065, .0005, .061, .0255, .0350), S(.13, .001, .064, .0310, .0400), (.0015, .066, .25 * L, .0335 + g, .0440 + g), S(.38, .003, .062, .0350, .0430), S(.52, .005, .053, .0385, .0350), S(.66, .004, .0455, .0430, .0275),
                 S(.79, .001, .0425, .0435, .0230), S(.88, -.001, .0420, .0420, .0200), S(.94, -.0025, .0415, .0400, .0165), S(.985, -.0035, .0405, .0360, .0125)], p=2.35, axis=(0, 0, 1)))
    v.add(sweep([(.001, .055, .052, .0320 + g, .0400 + g), (.001, .085, .054, .0305 + g, .0370 + g), (.001, .125, .058, .0325 + g, .0385 + g)], side=(1, 0, 0), axis=(0, 1, 0)), .020)
    return v


def collar(z):
    """Height of the rim of the upper above the ground, along the shoe."""
    return np.interp(z, np.array((.0, .02, .05, .085, .110, .125, .150)), np.array((.1080, .1065, .0890, .0830, .0930, .1000, .1010)))


THROAT = (.365 * L, .640 * L)            # where the laces cross


def upper(h=.0022):
    v = Vox((-.056, .010, -.010), (.060, .125, L + .006), h, reach=.03)
    _last(v)
    # The toe follows the sole's outline.
    poly = outline()
    v.cut(Shape(lambda x, y, z: np.broadcast_to(-plan_distance(x, z, poly) - .0030 + .03 * np.clip((.62 - z / L) / .10, 0, 1), np.broadcast_shapes(x.shape, y.shape, z.shape)), (-.07, 0, .6 * L), (.07, .14, L + .02)), .010)

    def rim(x, y, z):                                                        # everything above the collar goes
        return np.broadcast_to(y - collar(z), np.broadcast_shapes(x.shape, y.shape, z.shape))
    v.cut(Shape(lambda x, y, z: -rim(x, y, z), (-.06, .07, -.02), (.06, .13, L)), .004)
    a = np.linspace(0, 2 * np.pi, 41)[:-1]
    P = np.array([(.001 + .0310 * np.sin(t), 0, .054 + .0395 * np.cos(t)) for t in a])
    P[:, 1] = collar(P[:, 2]) - .0035
    for i in range(40):                                                      # padded roll round the opening
        v.add(cone(P[i], P[(i + 1) % 40], .0062, .0062), .006)
    v.cut(ell((.001, .118, .056), (.0245, .038, .0330)), .003)
    z0, z1 = THROAT
    for m in (-1, 1):                                                        # eyestays, and the dip between them
        v.add(sweep([(.004 + m * .0165, .1010, z0 - .004, .0055, .0030), (.0045 + m * .0170, .0895, z0 + .020, .0058, .0030), (.0048 + m * .0175, .0800, (z0 + z1) / 2, .0060, .0030), (.0045 + m * .0165, .0715, z1 - .006, .0060, .0028)], side=(1, .45 * -m, 0)), .004)
    v.cut(sweep([(.004, .1130, z0 - .012, .0095, .0040), (.0045, .0985, z0 + .018, .0100, .0040), (.0045, .0865, (z0 + z1) / 2, .0100, .0040), (.0045, .0755, z1 - .012, .0085, .0034)], side=(1, 0, 0)), .004)
    v.add(sweep([(.0, .080, .0010, .0085, .0032), (.0, .100, -.0010, .0085, .0034), (.0, .1130, -.0030, .0075, .0028)], side=(1, 0, 0)), .004)         # pull tab at the heel
    return v


def tongue(h=.0022):
    v = Vox((-.034, .060, .070), (.040, .140, .200), h, reach=.02)
    z0, z1 = THROAT
    v.add(sweep([(.004, .1265, z0 - .030, .0205, .0040), (.004, .1160, z0 - .016, .0215, .0046), (.0045, .1010, z0 + .008, .0200, .0040), (.0045, .0880, z0 + .034, .0180, .0036), (.0045, .0760, z1 - .012, .0140, .0030)], side=(1, 0, 0), p=2.6))
    return v


def surface_height(v, x, z):
    """Top of a volume at x, z."""
    y = v.lo[1] + v.h * np.arange(v.n[1])
    d = v.at(np.c_[np.full(len(y), x), y, np.full(len(y), z)])
    i = np.nonzero(d < 0)[0]
    return y[i[-1]] if len(i) else .05


def tube(P, w, t, up, seg=8, close=True, p=2.0):
    """Flat cord through P: points, quads, uv in metres. up: directions of its thin side, one or one per point."""
    P = np.asarray(P, float)
    T = np.gradient(P, axis=0)
    T /= np.linalg.norm(T, axis=1, keepdims=True)
    up = np.broadcast_to(np.asarray(up, float), P.shape)
    S = np.cross(T, up)
    S /= np.maximum(np.linalg.norm(S, axis=1, keepdims=True), 1e-9)
    U = np.cross(S, T)
    a = np.arange(seg + 1) * 2 * np.pi / seg
    c, s = np.sign(np.cos(a)) * np.abs(np.cos(a)) ** (2 / p), np.sign(np.sin(a)) * np.abs(np.sin(a)) ** (2 / p)
    k = np.ones(len(P))
    if close:
        k[[0, -1]] = .02
    V = P[:, None] + (S[:, None] * (c * w)[None, :, None] + U[:, None] * (s * t)[None, :, None]) * k[:, None, None]
    n, m = V.shape[:2]
    run = np.r_[0, np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))]
    UV = np.stack(np.broadcast_arrays(a[None] / (2 * np.pi) * 2 * (w + t) * 1.6, run[:, None]), -1)
    i, j = np.meshgrid(np.arange(n - 1), np.arange(m - 1), indexing='ij')
    Q = np.stack([i * m + j, i * m + j + 1, (i + 1) * m + j + 1, (i + 1) * m + j], -1).reshape(-1, 4)
    return V.reshape(-1, 3), Q[:, ::-1], UV.reshape(-1, 2)


def laces(up_v, tg_v, rows=6):
    """Criss-cross lacing over the tongue, a bow and its ends. Returns a list of tubes."""
    z0, z1 = THROAT
    zs = np.linspace(z1 - .010, z0 + .001, rows)
    top = lambda x, z, lift: np.array([x, max(surface_height(up_v, x, z), surface_height(tg_v, x, z)) + lift, z])
    eye = lambda m, z: top(.0045 + m * .0170, z, -.0006)
    out, eyes = [], []
    for i, z in enumerate(zs):
        eyes += [eye(-1, z), eye(1, z)]
        if i + 1 < rows:
            for m, lift in ((-1, .0016), (1, .0034)):                        # one lace passes over the other
                a, b = eye(m, z), eye(-m, zs[i + 1])
                mid = top(.0045, (z + zs[i + 1]) / 2, lift)
                q = resample(np.array([a, a + (mid - a) * .22 + (0, .0022, 0), mid, b + (mid - b) * .22 + (0, .0022, 0), b]), 13)
                out.append(tube(q, .0030, .0012, (0, .8, .6)))
    a, b = eye(-1, zs[0]), eye(1, zs[0])
    out.append(tube(resample(np.array([a, top(.0045, zs[0], .0016), b]), 9), .0030, .0012, (0, .8, .6)))
    k = top(.0045, zs[-1] + .001, .0052)
    for m in (-1, 1):
        a = eye(m, zs[-1])
        out.append(tube(resample(np.array([a, (a + k) / 2 + (0, .0020, 0), k]), 7), .0030, .0012, (0, .8, .6)))
        s = np.array([m, 1, 1])
        loop = np.array([(0, 0, 0), (.010, .0050, .006), (.022, .0030, .013), (.0290, -.0070, .017), (.0270, -.0120, .0135), (.018, -.0060, .008), (.0080, .0000, .0030), (0, .0005, -.001)])
        out.append(tube(resample(k + loop * s, 26), .0030, .0011, (.1, 1, .3)))
        end = np.array([(0, .001, 0), (.0085, .0035, .010), (.0160, -.0030, .020), (.0190, -.0120, .0265), (.0200, -.0180, .0310)])
        out.append(tube(resample(k + end * s, 15), .0030, .0011, (.1, 1, .3)))
    out.append(tube(resample(k + np.array([(-.0048, -.0014, .001), (-.0022, .0022, .0), (.0022, .0022, .0), (.0048, -.0014, .001)]), 9), .0042, .0024, (0, 1, .3)))
    return out, np.array(eyes)
