"""Reusable assemblies shared by vehicles, buildings and street furniture."""
import numpy as np
from .mesh import *

# Single-stroke lettering on a 4 x 6 grid, drawn from scratch.
_G = {
    'A': ['0,0 1.7,6 2.3,6 4,0', '.75,2 3.25,2'], 'B': ['0,0 0,6 3,6 4,5 4,4 3,3 0,3', '3,3 4,2 4,1 3,0 0,0'], 'C': ['4,5 3,6 1,6 0,5 0,1 1,0 3,0 4,1'],
    'D': ['0,0 0,6 3,6 4,5 4,1 3,0 0,0'], 'E': ['4,0 0,0 0,6 4,6', '0,3 3,3'], 'F': ['0,0 0,6 4,6', '0,3 3,3'], 'G': ['4,5 3,6 1,6 0,5 0,1 1,0 3,0 4,1 4,3 2.4,3'],
    'H': ['0,0 0,6', '4,0 4,6', '0,3 4,3'], 'I': ['2,0 2,6'], 'J': ['0,1 1,0 3,0 4,1 4,6'], 'K': ['0,0 0,6', '4,6 0,2.4', '1.4,3.6 4,0'], 'L': ['0,6 0,0 4,0'],
    'M': ['0,0 0,6 2,3 4,6 4,0'], 'N': ['0,0 0,6 4,0 4,6'], 'O': ['1,0 0,1 0,5 1,6 3,6 4,5 4,1 3,0 1,0'], 'P': ['0,0 0,6 3,6 4,5 4,3.6 3,2.6 0,2.6'],
    'Q': ['1,0 0,1 0,5 1,6 3,6 4,5 4,1 3,0 1,0', '2.6,1.4 4,0'], 'R': ['0,0 0,6 3,6 4,5 4,4 3,3 0,3', '2.2,3 4,0'], 'S': ['4,5 3,6 1,6 0,5 0,4 1,3 3,3 4,2 4,1 3,0 1,0 0,1'],
    'T': ['2,0 2,6', '0,6 4,6'], 'U': ['0,6 0,1 1,0 3,0 4,1 4,6'], 'V': ['0,6 2,0 4,6'], 'W': ['0,6 1,0 2,4 3,0 4,6'], 'X': ['0,0 4,6', '0,6 4,0'], 'Y': ['0,6 2,3 4,6', '2,3 2,0'],
    'Z': ['0,6 4,6 0,0 4,0'], '0': ['1,0 0,1 0,5 1,6 3,6 4,5 4,1 3,0 1,0'], '1': ['1,5 2.2,6 2.2,0'], '2': ['0,5 1,6 3,6 4,5 4,4 0,0 4,0'], '3': ['0,5 1,6 3,6 4,5 4,4 3,3 1.6,3', '3,3 4,2 4,1 3,0 1,0 0,1'],
    '4': ['3,0 3,6 0,2 4,2'], '5': ['4,6 0,6 0,3.4 3,3.4 4,2.6 4,1 3,0 1,0 0,1'], '6': ['4,5 3,6 1,6 0,5 0,1 1,0 3,0 4,1 4,2.4 3,3.4 0,3.4'], '7': ['0,6 4,6 1.4,0'],
    '8': ['1,3 0,4 0,5 1,6 3,6 4,5 4,4 3,3 1,3 0,2 0,1 1,0 3,0 4,1 4,2 3,3'], '9': ['0,1 1,0 3,0 4,1 4,5 3,6 1,6 0,5 0,3.6 1,2.6 4,2.6'], '-': ['.6,3 3.4,3'], '.': ['1.6,0 2.4,0'], '/': ['0,0 4,6'], ' ': [],
    '>': ['.5,5 3.5,3 .5,1'], '+': ['2,1 2,5', '0,3 4,3']}


def text(m, s, h, pos, r=None, mat='decal_white', weight=.95, spacing=1.5, center=True):
    """Stencil-weight lettering as thin ribbons in the local XY plane, facing +Z."""
    u = h / 6
    wd = (4 + spacing) * u
    x0 = -(len(s) * wd - spacing * u) / 2 if center else 0
    P, T = [], []
    for i, ch in enumerate(s.upper()):
        for st in _G.get(ch, []):
            p = np.array([[float(a) for a in q.split(',')] for q in st.split()]) * u
            p[:, 0] += x0 + i * wd
            d = np.diff(p, axis=0)
            d /= np.linalg.norm(d, axis=1, keepdims=True)
            w = weight * u / 2
            base = len(P)
            n = len(p)
            closed = np.allclose(p[0], p[-1])
            for k in range(n):
                a = d[k - 1] if k else (d[-1] if closed else d[0])
                b = d[k] if k < n - 1 else (d[0] if closed else d[-1])
                nn = np.array([-(a + b)[1], (a + b)[0]])
                nn /= np.linalg.norm(nn)
                sc = w / max(nn @ np.array([-a[1], a[0]]), .5)
                e = np.zeros(2)
                if not closed:
                    e = -a * w * .9 if k == 0 else (b * w * .9 if k == n - 1 else e)
                P += [(*(p[k] + nn * sc + e), 0), (*(p[k] - nn * sc + e), 0)]
            for k in range(n - 1):
                q = base + 2 * k
                T += [(q, q + 1, q + 3), (q, q + 3, q + 2)]
    if not P:
        return
    P = np.array(P)
    m.push(pos, r)
    m.add(P, np.tile([0, 0, 1.0], (len(P), 1)), P[:, :2], T, mat)
    m.pop()


def helix(m, pos, rad, h, turns, wire, mat='greasy', seg=7, per=14):
    t = np.linspace(0, 1, int(turns * per) + 1)
    a = t * turns * 2 * np.pi
    # Ground flat end coils.
    y = np.interp(t, [0, .75 / turns, 1 - .75 / turns, 1], [0, wire * 1.1, h - wire * 1.1, h])
    m.push(pos)
    m.tube(np.stack([rad * np.cos(a), y, rad * np.sin(a)], 1), wire, seg, mat)
    m.pop()


def wheelset(m, lod=0, disc=False):
    """0.92 m wheels on a 1435 mm gauge axle; origin at axle centre, axle along X."""
    seg = 40 if lod == 0 else (20 if lod == 1 else 12)
    R = .46
    # (radius, distance outward from the wheel's inner face)
    prof = [(.085, -.030), (.115, -.028), (.120, .012), (.150, .030), (.250, .052), (.340, .046), (.385, .030), (.392, .004), (.400, 0), (.470, 0), (.4865, .006),
            (.4885, .016), (.483, .026), (.468, .034), (.461, .046), (.4585, .100), (.4545, .128), (.448, .135), (.396, .135), (.386, .126), (.350, .078), (.250, .082), (.150, .066), (.122, .080), (.120, .150), (.085, .154)]
    if lod == 2:
        prof = [(.085, 0), (.400, 0), (.4865, .006), (.461, .046), (.4545, .135), (.386, .126), (.12, .08), (.085, .15)]
    p = [(r, y) for r, y in prof]
    for s in (-1, 1):
        with m.push((s * .680, 0, 0), rot('z', -90) if s > 0 else rot('z', 90)):
            # Tread and flange run bright; web is painted and filthy.
            k = next(i for i, q in enumerate(p) if q[0] >= .468)
            k2 = max(i for i, q in enumerate(p) if q[0] >= .4545)
            m.lathe(p[:k + 1], seg, mat='wheel', smooth=40, col=(-1, .55, -1, 0))
            m.lathe(p[k:k2 + 1], seg, mat='tread', smooth=70, col=(-1, .1, -1, 1))
            m.lathe(p[k2:], seg, mat='wheel', smooth=40, col=(-1, .55, -1, 0))
    m.lathe([(0, -1.09), (.055, -1.09), (.065, -1.08), (.065, -.90), (.088, -.86), (.088, -.52), (.080, -.48), (.080, .48), (.088, .52), (.088, .86), (.065, .90), (.065, 1.08), (.055, 1.09), (0, 1.09)],
            18 if lod < 2 else 8, r=rot('z', 90), mat='wheel', col=(-1, .6, -1, 0))
    if disc:
        for x in (-.28, .28):
            m.lathe([(.10, -.055), (.30, -.055), (.305, -.05), (.305, .05), (.30, .055), (.10, .055)], seg, (x, 0, 0), rot('z', 90), 'tread', col=(-1, .3, -1, .7))


def freight_bogie(m, lod=0):
    """Y25-type three-piece bogie: 1.8 m wheelbase, sprung axleboxes. Origin on rail level at bogie centre."""
    wb = .9
    for z in (-wb, wb):
        with m.push((0, .46, z)):
            wheelset(m, lod)
    if lod == 2:
        for s in (-1, 1):
            m.box((.14, .34, 2.4), (s * 1.0, .60, 0), .02, 'underframe', col=(-1, .5, -1, 0))
        m.box((2.0, .24, .4), (0, .68, 0), .02, 'underframe', col=(-1, .5, -1, 0))
        return
    for s in (-1, 1):
        x = s * 1.0
        with m.push((x, 0, 0), None if s > 0 else np.diag([-1., 1, 1])):
            # Cast side frame: swan-necked outline with lightening holes, flanged top and bottom.
            top = [(1.22, .70), (1.18, .80), (.98, .845), (.62, .82), (.42, .90), (.25, .93), (-.25, .93), (-.42, .90), (-.62, .82), (-.98, .845), (-1.18, .80), (-1.22, .70)]
            bot = [(-1.14, .66), (-.66, .64), (-.52, .46), (-.36, .37), (.36, .37), (.52, .46), (.66, .64), (1.14, .66)]
            out = [(-z, y) for z, y in top + bot]
            holes = [[(-z, y) for z, y in h] for h in (rrect(.20, .22, .06, 3), rrect(.20, .22, .06, 3))]
            holes = [[(zz - .30, yy + .60) for zz, yy in holes[0]], [(zz + .30, yy + .60) for zz, yy in holes[1]]]
            Rz = rot('y', 90)
            m.plate(out, .030, (0, 0, 0), holes, .006, 'underframe', Rz, col=(-1, .4, -1, 0))
            for path in (top, bot):
                q = [(0, y, z) for z, y in path]
                for a, b in zip(q[:-1], q[1:]):
                    m.bar(a, b, .115, .020, .004, 'underframe', up=(1, 0, 0) if abs(b[1] - a[1]) > abs(b[2] - a[2]) else (0, 1, 0), col=(-1, .4, -1, 0))
            for z in (-wb, wb):
                # Axlebox with bearing cover, twin nested springs and wear plates.
                m.box((.20, .235, .235), (.035, .455, z), .022, 'castgrey', col=(-1, .75, -1, 0))
                m.cyl(.095, .055, (.155, .455, z), None, .012, 24, 'castgrey', axis='x', col=(-1, .8, -1, 0))
                m.cyl(.045, .02, (.188, .455, z), None, .006, 16, 'castgrey', axis='x', col=(-1, .6, -1, 0))
                if lod == 0:
                    for k in range(3):
                        a = np.radians(90 + 120 * k)
                        m.bolt((.183, .455 + .07 * np.sin(a), z + .07 * np.cos(a)), (1, 0, 0), .016, 'castgrey', False, col=(-1, .8, -1, 0))
                for dz in (-.205, .205):
                    m.box((.17, .030, .16), (.02, .415, z + dz), .006, 'castgrey', col=(-1, .8, -1, 0))
                    m.box((.17, .022, .16), (.02, .655, z + dz), .005, 'underframe', col=(-1, .6, -1, 0))
                    if lod == 0:
                        helix(m, (.02, .43, z + dz), .058, .215, 4.4, .0125)
                        helix(m, (.02, .43, z + dz), .032, .200, 6.0, .0075, per=10, seg=5)
                    else:
                        m.cyl(.068, .215, (.02, .537, z + dz), None, .01, 12, 'greasy')
                m.box((.05, .20, .025), (.03, .60, z - .118), .004, 'underframe', col=(-1, .6, -1, 0))
                m.box((.05, .20, .025), (.03, .60, z + .118), .004, 'underframe', col=(-1, .6, -1, 0))
            # Side bearer and brake cylinder.
            m.box((.16, .07, .30), (-.13, .965, 0), .010, 'castgrey', col=(-1, .7, -1, 0))
            if lod == 0:
                m.box((.004, .10, .16), (.018, .74, 0), .001, 'plate_steel')
                for z in (-.42, .42, -.15, .15):
                    m.bolt((.016, .80, z), (1, 0, 0), .022, 'underframe', col=(-1, .6, -1, 0))
    # Bolster, headstocks, centre pivot.
    m.prism([(-.24, .56), (.24, .56), (.20, .84), (-.20, .84)], 1.96, (0, 0, 0), .010, 'underframe', rot('y', 90), col=(-1, .5, -1, 0))
    m.cyl(.20, .10, (0, .89, 0), None, .012, 28, 'greasy', col=(-1, .9, -1, 0))
    for z in (-1.16, 1.16):
        m.box((1.95, .13, .09), (0, .72, z), .008, 'underframe', col=(-1, .4, -1, 0))
    # Clasp brakes: blocks, hangers and pull rods.
    for z in (-wb, wb):
        for d in (-1, 1):
            zz = z + d * .525
            m.rod((-.82, .40, zz), (.82, .40, zz), .024, 8, 'underframe', col=(-1, .7, -1, 0))
            for x in (-.745, .745):
                a = arc_pts((0, 0), .468, -16, 16, 6)
                b = arc_pts((0, 0), .525, 15, -15, 5)
                pf = [(d * p[0], p[1]) for p in a + b]
                m.prism(pf, .082, (x, .46, z), .003, 'castrust', rot('y', -90), col=(-1, .8, -1, 0))
                if lod == 0:
                    m.bar((x, .42, zz), (x, .80, zz + d * .02), .022, .05, .003, 'underframe', col=(-1, .7, -1, 0))
    if lod == 0:
        m.rod((.18, .36, -1.4), (.18, .36, 1.4), .016, 8, 'underframe', col=(-1, .7, -1, 0))
        m.tube(spline([(-.35, .70, -1.15), (-.45, .58, -.6), (-.42, .55, 0), (-.45, .60, .6), (-.35, .72, 1.15)], 6), .011, 6, 'rubberhose')


def buffer(m, pos, s=1, lod=0):
    """Side buffer facing +Z * s."""
    with m.push(pos, None if s > 0 else rot('y', 180)):
        m.box((.34, .34, .03), (0, 0, .015), .005, 'underframe')
        if lod == 0:
            for x in (-.13, .13):
                for y in (-.13, .13):
                    m.bolt((x, y, .03), (0, 0, 1), .024, 'underframe')
        R = rot('x', 90)
        m.lathe([(.125, 0), (.118, .03), (.105, .06), (.100, .28), (.108, .285), (.108, .305), (.09, .31)], 24 if lod == 0 else 12, (0, 0, .03), R, 'underframe')
        m.lathe([(.080, .28), (.080, .47), (.10, .485)], 20 if lod == 0 else 10, (0, 0, .03), R, 'greasy')
        # Slightly domed head, 450 x 340.
        o = np.array(rrect(.45, .34, .13, 5 if lod == 0 else 2))
        m.plate(o, .035, (0, 0, .535), b=.008, mat='bufferface', col=(-1, .8, -1, .6))


def drawgear(m, pos, s=1, lod=0):
    """Hook and screw coupling, with brake hoses."""
    with m.push(pos, None if s > 0 else rot('y', 180)):
        m.box((.26, .22, .03), (0, 0, .015), .005, 'underframe')
        hook = spline([(0, .02, .03), (0, .02, .16), (0, .01, .24), (0, -.045, .285), (0, -.045, .33), (0, .02, .355), (0, .065, .345)], 5)
        m.tube(hook, .030, 8, 'greasy')
        if lod == 0:
            for x in (-.055, .055):
                m.tube(spline([(x, -.02, .27), (x * 1.1, -.14, .30), (x * .9, -.30, .275), (x * .8, -.40, .25)], 5), .014, 6, 'greasy')
            m.cyl(.022, .19, (0, -.19, .29), None, .004, 10, 'greasy', axis='x')
            m.tube(spline([(-.05, -.38, .25), (-.06, -.52, .24), (0, -.60, .235), (.06, -.52, .24), (.05, -.38, .25)], 6), .015, 6, 'greasy')
            for x in (-.33, .33):
                m.cyl(.028, .10, (x, .02, .05), None, .004, 12, 'castgrey', axis='z')
                m.box((.05, .07, .05), (x, .02, .11), .008, 'redvalve')
                m.tube(spline([(x, .0, .13), (x, -.08, .24), (x * .96, -.28, .25), (x * .85, -.38, .16), (x * .75, -.36, .08)], 6), .022, 9, 'rubberhose')
                m.box((.05, .09, .06), (x * .74, -.35, .06), .010, 'castgrey')


def ladder(m, a, b, w, rung=.28, side=(1, 0, 0), rad=.014, mat='yellowpaint', flat=False, seg=8):
    a, b, side = (np.asarray(q, float) for q in (a, b, side))
    L = np.linalg.norm(b - a)
    for s in (-.5, .5):
        if flat:
            m.bar(a + side * w * s, b + side * w * s, .010, .05, .002, mat, up=side)
        else:
            m.rod(a + side * w * s, b + side * w * s, rad, seg, mat)
    n = int(L / rung)
    for i in range(1, n + 1):
        p = a + (b - a) * ((i - .5) / n)
        m.rod(p - side * w / 2, p + side * w / 2, rad * .8, 6, mat, caps=False)


def handrail(m, pts, rad=.017, mat='yellowpaint', seg=8, k=5):
    m.tube(spline(pts, k) if k else pts, rad, seg, mat)


def grating(m, size, pos, r=None, pitch=.035, depth=.03, mat='galv'):
    """Open steel floor grating: bearing bars plus twisted cross rods, with a frame."""
    w, l = size
    with m.push(pos, r):
        n = int(w / pitch)
        for i in range(n + 1):
            m.box((.004, depth, l), (-w / 2 + i * w / n, 0, 0), 0, mat)
        for i in range(int(l / .1) + 1):
            m.box((w, .006, .006), (0, depth / 2 - .0045, -l / 2 + min(i * .1, l)), 0, mat)
        for s in (-1, 1):
            m.box((w + .01, depth + .006, .005), (0, 0, s * l / 2), 0, mat)


def rib_profile(w, pitch, flats=.27, slope=.18):
    """Corners of the sheet `corrugated` makes, across its width: x from -w/2, and 0 on the crowns to -1 in the valleys."""
    n = max(int(round(w / pitch)), 1)
    pitch = w / n
    f, s = flats * pitch, slope * pitch
    g = pitch - f - 2 * s
    x = -w / 2 + np.arange(n)[:, None] * pitch + np.array([g / 2, g / 2 + s, g / 2 + s + f, g / 2 + 2 * s + f])
    return np.concatenate([[-w / 2], x.ravel(), [w / 2]]), np.concatenate([[0], np.tile([0, -1.0, -1.0, 0], n), [0]])


def corrugated(m, w, h, pitch, depth, pos, r=None, mat='paint', flats=.27, slope=.18, edge=True, **kw):
    """Trapezoidal corrugation running vertically: width along X, height along Y, facing +Z (outer face at z=0)."""
    x, z = rib_profile(w, pitch, flats, slope)
    pts = np.stack([x, z * depth], 1)[::-1]   # right-to-left, so the open profile faces +Z
    m.push(pos, r)
    m.prism(pts, h, (0, 0, 0), .010, mat, _UP, closed=False, caps=False, smooth=12, **kw)
    # Keep V vertical so that rain runs follow the sheet downwards.
    m.parts[-1]['uv'] = m.parts[-1]['uv'][:, ::-1].copy()
    m.pop()


def _slice(P, T, x):
    """Cut flat triangles along the vertical line at x, so that they can be folded there."""
    s = P[:, 0] - x
    s[np.abs(s) < 1e-5] = 0
    q = np.sign(s)[T]
    cut = (q.min(1) < 0) & (q.max(1) > 0)
    keep, out = T[~cut], []
    P = list(P)
    for t in T[cut]:
        poly = []
        for i in range(3):
            a, b = t[i], t[(i + 1) % 3]
            poly.append((a, np.sign(s[a])))
            if s[a] * s[b] < 0:
                P.append(P[a] + (P[b] - P[a]) * s[a] / (s[a] - s[b]))
                poly.append((len(P) - 1, 0))
        for side in (-1, 1):
            f = [i for i, k in poly if k in (0, side)]
            out += [(f[0], f[k], f[k + 1]) for k in range(1, len(f) - 1)]
    return np.array(P), np.concatenate([keep, np.array(out, int).reshape(-1, 3)])


def fold(m, x0, w, pitch, depth):
    """Lay flat paint over the ribs of a corrugated sheet w wide, with the paint's middle at x0 on the sheet."""
    xs, zs = rib_profile(w, pitch)
    for q in m.parts:
        P, T = q['pos'].astype(float), q['tri']
        for x in xs - x0:
            if P[:, 0].min() < x < P[:, 0].max():
                P, T = _slice(P, T, x)
        # Every facet gets its own corners: the folds of pressed sheet are crisp.
        V = P[T].reshape(-1, 3)
        T = np.arange(len(V)).reshape(-1, 3)
        area = np.abs(np.cross(V[1::3, :2] - V[::3, :2], V[2::3, :2] - V[::3, :2]))
        V, T = V[np.repeat(area > 1e-9, 3)], T[:int((area > 1e-9).sum())]
        uv = V[:, :2].copy()
        mid = np.repeat(V[:, 0].reshape(-1, 3).mean(1), 3) + x0
        k = np.clip(np.searchsorted(xs, mid) - 1, 0, len(xs) - 2)
        g = (zs[k + 1] - zs[k]) * depth / (xs[k + 1] - xs[k])
        V[:, 2] += zs[k] * depth + g * (V[:, 0] + x0 - xs[k])
        N = np.stack([-g, 0 * g, 1 + 0 * g], 1)
        n = len(V)
        q.update(pos=V.astype(F), nrm=(N / np.linalg.norm(N, axis=1, keepdims=True)).astype(F), uv=uv.astype(F), tri=T,
                 edge=np.repeat(q['edge'][:1], n, 0), col=np.repeat(q['col'][:1], n, 0))


def ribbed_text(m, s, size, pos, sheet, **kw):
    """Lettering painted straight onto a corrugated sheet; sheet = (place of x = 0 on it, width, pitch, depth)."""
    q = Mesh(1)
    text(q, s, size, pos, **kw)
    fold(q, *sheet)
    for a in q.parts:
        m.add(a['pos'], a['nrm'], a['uv'], a['tri'], a['mat'], a['edge'], a['col'])


# Maps prism space (profile XY, length Z) to a vertical sheet: profile x -> X, profile y -> Z, length -> Y.
_UP = np.array([[1., 0, 0], [0, 0, 1], [0, 1, 0]])
