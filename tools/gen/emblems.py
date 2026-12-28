"""Faces made for one object: a struck coin and a fired enamel sign. Drawn as distances to strokes, so relief, wear and patina can follow the drawing.

Unlike the surfaces in recipes.py they do not tile: the object lies in the middle of the square, `HALF` radii to each side, first row at the bottom.
"""
import numpy as np
from kit import noise as N
from kit.noise import F, mix, mix3, smooth, spectral
from kit.parts import _G

HALF = 1.05
COIN, SIGN = .27, .33           # radii in metres, as in assets/pickups.py
SIZE = 1024


class Sheet:
    """Distance fields on the square; one unit is the radius of the object."""

    def __init__(self, n=SIZE):
        self.n = n
        c = ((np.arange(n) + .5) / n * 2 * HALF - HALF).astype(F)
        self.x, self.y = np.meshgrid(c, c)
        self.r = np.hypot(self.x, self.y)

    def field(self):
        return np.full((self.n, self.n), 9, F)

    def stroke(self, d, pts, reach=.14, taper=None):
        """Lower d to the distance from a polyline. taper: subtracted from the distance, along the line from its first to its last value."""
        pts = np.asarray(pts, float)
        k = lambda v: int(np.clip((v + HALF) / (2 * HALF) * self.n, 0, self.n))
        L = np.r_[0, np.cumsum(np.hypot(*np.diff(pts, axis=0).T))]
        for i, (a, b) in enumerate(zip(pts[:-1], pts[1:])):
            lo, hi = np.minimum(a, b) - reach, np.maximum(a, b) + reach
            w = np.s_[k(lo[1]):k(hi[1]) + 1, k(lo[0]):k(hi[0]) + 1]
            e = b - a
            px, py = self.x[w] - a[0], self.y[w] - a[1]
            t = np.clip((px * e[0] + py * e[1]) / max(e @ e, 1e-12), 0, 1)
            q = np.hypot(px - e[0] * t, py - e[1] * t)
            if taper:
                q = q - np.interp((L[i] + t * (L[i + 1] - L[i])) / L[-1], np.linspace(0, 1, len(taper)), taper)
            d[w] = np.minimum(d[w], q)
        return d

    def ring_text(self, d, s, radius, h, middle, inward=False, spacing=1.35):
        """Letters of height h standing on a circle, their middle at that angle (degrees). inward: tops towards the centre, for the lower half."""
        u, step = h / 6, h / 6 * (4 + spacing) / radius
        for i, ch in enumerate(s):
            a = np.radians(middle) + (i - (len(s) - 1) / 2) * step * (1 if inward else -1)
            o = np.array([np.cos(a), np.sin(a)])
            up = -o if inward else o
            right = np.array([up[1], -up[0]])
            for st in _G.get(ch, []):
                q = np.array([[float(v) for v in p.split(',')] for p in st.split()])
                self.stroke(d, o * radius + ((q[:, :1] - 2) * right + (q[:, 1:] - 3) * up) * u, .05)
        return d

    def scratches(self, count, seed, longest=.7, width=.0016):
        r, d = N.rng(seed), self.field()
        for _ in range(count):
            a, b = r.random(2) * 2 * np.pi, r.random() ** 2 * longest + .04
            p = np.array([np.cos(a[0]), np.sin(a[0])]) * r.random() ** .5
            q = p + np.array([np.cos(a[1]), np.sin(a[1])]) * b
            self.stroke(d, [p, (p + q) / 2 + r.normal(size=2) * .01, q], .012)
        return smooth(width * 1.8, width * .3, d)


def _wing(s, d, h, flip):
    """Three layers of feathers spread from the hub; each lies on the one before and has a quill down its middle."""
    rows = [(7, .23, .66, .115, -.030, .070, .33, -.088, .036), (6, .21, .50, .085, -.024, .050, .235, -.070, .032), (4, .19, .36, .060, -.022, .030, .140, -.058, .028)]
    for row, (n, x0, x1, y0, dy, bow, y1, dy1, w) in enumerate(rows):
        for k in range(n):
            root, tip = np.array([x0, y0 + dy * k]), np.array([x1 - .040 * k - .012 * (k > 3), y1 + dy1 * k])
            mid = (root + tip) / 2 + np.array([0, bow * (1 - k / n)])
            t = np.linspace(0, 1, 9)[:, None]
            line = (1 - t) ** 2 * root + 2 * t * (1 - t) * mid + t * t * tip
            line[:, 0] *= flip
            f = s.stroke(s.field(), line, .08, (w * .6, w * .95, w, w * .8, w * .25))
            q = s.stroke(s.field(), line, .02)
            on = smooth(.004, -.004, f)
            level = .34 + .16 * row + .025 * k + .16 * smooth(.0, -w * .8, f) + .10 * smooth(.006, .001, q)
            h[:] = mix(h, level, on)
            d[:] = np.minimum(d, f)


def coinface():
    """A fare token of the railway: winged wheel, lettering, ring of beads, raised rim. High parts rubbed bright, brown patina in the recesses."""
    s = Sheet()
    n, r = s.n, s.r
    rub, tone, fine = spectral(n, 2.2, 2, 60, 501), spectral(n, 2.8, 1, 10, 502), spectral(n, 1.0, 60, 500, 503)
    h = np.zeros((n, n), F) + .05 * smooth(.62, .0, r)                       # the field is a little hollow
    # Emblem.
    d = s.field()
    for flip in (1, -1):
        _wing(s, d, h, flip)
    wheel = np.zeros((n, n), F)
    spokes = s.field()
    for i in range(8):
        a = i * np.pi / 4 + np.pi / 8
        s.stroke(spokes, np.array([[np.cos(a), np.sin(a)]]) * np.array([[.05], [.215]]), .05, (.022, .015, .019))
    inside = smooth(.272, .264, r)
    wheel = np.maximum(wheel, .62 * smooth(.004, -.010, spokes))
    wheel = np.maximum(wheel, .80 * smooth(.196, .206, r) * smooth(.246, .236, r))
    wheel = np.maximum(wheel, .50 * smooth(.236, .240, r) * smooth(.272, .262, r))
    wheel = np.maximum(wheel, .92 * smooth(.074, .060, r) * smooth(.020, .028, r))
    h = mix(h, wheel, inside)
    # Lettering, beads, rim.
    t = s.field()
    s.ring_text(t, 'RAILWAY DISTRICT', .765, .118, 90)
    s.ring_text(t, 'ONE FARE', .765, .118, -90, inward=True)
    for a in (0, np.pi):                                                     # a diamond on either side
        s.stroke(t, np.array([[np.cos(a) * .765 - .012, 0], [np.cos(a) * .765 + .012, 0]]), .06, (.012, .012))
    h = np.maximum(h, .74 * smooth(.0215, .0085, t))
    ang = np.arctan2(s.y, s.x)
    m = 88
    da = (ang / (2 * np.pi) * m) % 1 - .5
    bead = np.hypot(da * 2 * np.pi / m * .875, r - .875)
    h = np.maximum(h, .72 * np.sqrt(np.clip(1 - (bead / .0225) ** 2, 0, 1)))
    rim = smooth(.905, .925, r)
    h = np.maximum(h, rim * (1 - .25 * smooth(.965, 1.0, r)))
    # Years of pockets: high places flattened, dents in the rim, hairlines everywhere.
    h = np.minimum(h, .93 + .05 * rub)
    q = N.rng(504)
    for _ in range(26):
        a, rr, w = q.random() * 2 * np.pi, .90 + .09 * q.random(), .008 + .020 * q.random() ** 2
        h = h - .16 * np.exp(-(((s.x - np.cos(a) * rr) ** 2 + (s.y - np.sin(a) * rr) ** 2) / w ** 2))
    hair = s.scratches(420, 505)
    deep = s.scratches(26, 506, .5, .0030)
    height = (h * .0040 + (fine - .5) * .00005 - hair * .00005 - deep * .00022).astype(F)
    low = N.blur(h.astype(F), 9) - h                                          # how much deeper than what is around it
    patina = np.clip(smooth(.02, .22, low) * .9 + smooth(.52, .15, h) * (.34 + .50 * tone) - deep * .3, 0, 1)
    shine = smooth(.45, .85, h)
    a = mix3((.90, .690, .285), (1.0, .835, .435), shine)
    a = mix3(a, (.78, .555, .205), smooth(.45, .95, tone) * .60 * (1 - shine))
    a = mix3(a, (.27, .185, .075), patina * .90)
    a = a * (1 - (fine - .5) * .06)[..., None]
    rough = .30 - .13 * shine + .30 * patina + (rub - .5) * .10 + hair * .05 + deep * .10
    ao = np.clip(1 - np.clip(low, 0, 1) * .8, .3, 1)
    return dict(albedo=np.clip(a, 0, 1), height=height, rough=np.clip(rough, .10, 1).astype(F), ao=ao.astype(F), size=2 * HALF * COIN)


def signface():
    """Vitreous enamel on steel: white 2x and border fired into cobalt blue. Glossy, a little wavy, chipped to the steel at screws and rim."""
    s = Sheet()
    n, r = s.n, s.r
    wave, fine, soot = spectral(n, 3.0, 3, 26, 521), spectral(n, 1.2, 40, 400, 522), spectral(n, 2.6, 2, 24, 523)
    d = s.field()
    a = np.radians(np.linspace(168, -38, 30))
    two = np.concatenate([np.stack([-.265 + .205 * np.cos(a), .165 + .205 * np.sin(a)], 1), [[-.468, -.345], [-.035, -.345]]])
    s.stroke(d, two, .2)
    for m in (-1, 1):
        s.stroke(d, [[.335 - .165, -.135 - .165 * m], [.335 + .165, -.135 + .165 * m]], .2)
    white = smooth(.074, .069, d)
    white = np.maximum(white, smooth(.826, .831, r) * smooth(.872, .867, r))
    small = s.ring_text(s.field(), 'DISTRICT ENAMEL WORKS', .775, .040, -90, inward=True)
    white = np.maximum(white, smooth(.0052, .0028, small))
    # Chips: shells broken out round the screws, along the rim and where stones have hit.
    q = N.rng(524)
    c = np.full((n, n), 9, F)
    spots = [(np.radians(45 + 90 * i), .935, .050 + .02 * q.random()) for i in range(4)] + [(q.random() * 2 * np.pi, .955 + .05 * q.random(), .02 + .05 * q.random() ** 2) for _ in range(22)] + [(q.random() * 2 * np.pi, q.random() ** .5 * .8, .010 + .022 * q.random() ** 2) for _ in range(9)]
    edge = (spectral(n, 1.8, 10, 160, 525) - .5) * .9
    for b, rr, w in spots:
        c = np.minimum(c, np.hypot(s.x - np.cos(b) * rr, s.y - np.sin(b) * rr) / w + edge * .55)
    shell, bare = smooth(1.02, .97, c), smooth(.70, .60, c)
    halo = smooth(1.9, 1.0, c)
    drip = N.blur((bare * 1.0).astype(F), 3)
    for i in range(1, 46):                                                    # rust runs down from the chips
        drip = np.maximum(drip, np.roll(bare, -i * 2, 0) * (1 - i / 46) * .55 * smooth(.35, .75, spectral(n, 1.6, 6, 60, 526, (1, .12))) if i % 3 == 0 else drip)
    rr = spectral(n, 1.6, 12, 300, 527)
    height = ((wave - .5) * .00055 + white * .00022 + (fine - .5) * .000012 - shell * .00070 - bare * (.00030 + .0005 * rr)).astype(F)
    a = mix3((.030, .115, .400), (.040, .150, .470), wave)
    a = mix3(a, mix3((.905, .895, .855), (.865, .850, .800), soot), white)
    a = mix3(a, (.42, .27, .16), np.clip(drip, 0, 1) * .55 * (1 - shell))
    a = a * (1 - .30 * smooth(.88, .99, r) * soot - .10 * halo)[..., None]
    a = mix3(a, (.055, .055, .065), shell)
    a = mix3(a, mix3((.215, .120, .075), (.430, .235, .130), rr), bare)
    hair = s.scratches(120, 528, .4, .0013)
    a = a * (1 - hair * .12)[..., None]
    rough = .085 + .06 * soot + hair * .12 + .10 * smooth(.88, 1.0, r) * soot
    rough = mix(mix(rough, .45, shell), .86, bare)
    return dict(albedo=np.clip(a, 0, 1), height=height, rough=np.clip(rough, .05, 1).astype(F), ao=(1 - .35 * shell * (1 - bare) - .2 * bare).astype(F), size=2 * HALF * SIGN)
