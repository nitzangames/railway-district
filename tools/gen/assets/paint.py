"""Paint and print: graffiti, hand-painted signs, posters. All of it is geometry, so it stays sharp up close."""
import numpy as np
from kit.mesh import *
from kit.parts import *
from kit.registry import generator
from kit.parts import _G

def _wobble(p, r, u, amt):
    """Hand-drawn version of a glyph stroke: jittered control points, corner-cut twice."""
    p = p + r.normal(size=p.shape) * amt * u
    for _ in range(3):
        q = np.empty((2 * len(p) - 2, 2))
        q[0::2], q[1::2] = p[:-1] * .75 + p[1:] * .25, p[:-1] * .25 + p[1:] * .75
        p = np.vstack([p[:1], q, p[-1:]])
    return p

def _brush(m, p, w, z, mat, cap=7):
    """Round-ended stroke of constant width as a flat strip."""
    d = np.gradient(p, axis=0)
    d /= np.maximum(np.linalg.norm(d, axis=1, keepdims=True), 1e-9)
    n = np.stack([-d[:, 1], d[:, 0]], 1) * w / 2
    P = np.empty((2 * len(p), 2))
    P[0::2], P[1::2] = p + n, p - n
    T = []
    for k in range(len(p) - 1):
        T += [(2 * k, 2 * k + 1, 2 * k + 3), (2 * k, 2 * k + 3, 2 * k + 2)]
    for c, s in ((p[0], -1), (p[-1], 1)):
        a = np.linspace(0, 2 * np.pi, 2 * cap, endpoint=False)
        b = len(P)
        P = np.vstack([P, c, c + np.stack([np.cos(a), np.sin(a)], 1) * w / 2])
        T += [(b, b + 1 + i, b + 1 + (i + 1) % (2 * cap)) for i in range(2 * cap)]
    V = np.column_stack([P, np.full(len(P), z)])
    # In tight bends the inner rim folds over; turn those triangles back to face the viewer.
    T = np.array(T)
    a, b = P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]]
    k = a[:, 0] * b[:, 1] - a[:, 1] * b[:, 0]
    T[k < 0] = T[k < 0][:, ::-1]
    m.add(V, np.tile([0, 0, 1.0], (len(V), 1)), P, T, mat, rid=.5)

@generator('paint', ao=0, stage='wall', word='letters, A to Z and 0 to 9', height=(.15, 3, 'm'), outline=(('spraydark', 'sprayblue', 'spraysilver', 'sprayred', 'spraywhite'), ''), fill=(('spraydark', 'sprayblue', 'spraysilver', 'sprayred', 'spraywhite'), ''), shine=(('spraydark', 'sprayblue', 'spraysilver', 'sprayred', 'spraywhite'), ''), piece='layered piece, or a one-line tag', ribs='(place, sheet width, pitch, depth) to follow a corrugated sheet')
def graffiti(seed=60, word='KRAVE', height=.8, outline='spraydark', fill='spraysilver', shine='spraywhite', piece=True, ribs=None):
    """Spray lettering. Pieces are layered (glow, outline, fill, highlight, drips); tags are a single marker line."""
    m = Mesh(seed)
    r = np.random.default_rng(seed)
    h = height
    u = h / 6
    adv = (4.9 if piece else 4.4) * u
    lines = []
    for i, ch in enumerate(word):
        k, sk, dy = 1 + r.normal() * .10, .16 + r.normal() * .10, r.normal() * .5 * u
        for st in _G[ch]:
            p = np.array([[float(a) for a in q.split(',')] for q in st.split()]) * u * k
            p[:, 0] += p[:, 1] * sk
            p += ((i - len(word) / 2) * adv, dy - h / 2)
            lines.append(_wobble(p, r, u, .22 if piece else .34))
    if not piece:
        for p in lines:
            _brush(m, p, .42 * u, 0, fill, 5)
        # Underline flourish.
        x = np.linspace(-.5, .55, 5)[:, None] * len(word) * adv
        _brush(m, _wobble(np.hstack([x, -h * .72 + r.normal(size=(5, 1)) * u * .7]), r, u, .3), .36 * u, 0, fill, 5)
        return m
    for w, z, mat in ((2.95, 0, 'sprayglow'), (2.55, .0015, outline), (1.65, .003, fill)):
        for p in lines:
            _brush(m, p, w * u, z, mat)
    for p in lines:
        n = len(p)
        a, b = sorted((r.random(2) * n * .9).astype(int))
        if b - a > 3:
            _brush(m, p[a:b] + (-.38 * u, .42 * u), .20 * u, .0045, shine, 4)
    for p in lines:
        if r.random() < .55:
            q = p[np.argmin(p[:, 1])] + (r.normal() * u * .3, -1.1 * u)
            _brush(m, np.array([q, q - (0, h * (.10 + .30 * r.random()))]), .012 + .006 * r.random(), .0015, outline, 4)
    if ribs:
        fold(m, *ribs)
    return m

@generator('paint', ao=0, stage='wall', text_='lettering', height=(.2, 1.5, 'm'))
def ghost_sign(text_='HOLLIS IRONWORKS', height=.44):
    """Hand-painted lettering directly on brick."""
    m = Mesh(9)
    s, h = text_, height
    m.box((len(s) * h * 1.5 + .5, h * 1.38, .004), (0, h / 2, .001), 0, 'signband', skip='z-')
    text(m, s, h, (0, 0, .006), mat='ghostsign', weight=1.25, spacing=5)
    return m

@generator('paint', ao=0, stage='wall', design=(0, 2, 'print'), title='headline', line='small print')
def poster(design=0, title='HARBOUR', line='NIGHT MARKET'):
    """Framed notice with a flat constructivist print."""
    m = Mesh(61 + design)
    r = np.random.default_rng(61 + design)
    m.box((1.02, 1.52, .035), (0, 0, .0), .006, 'lampiron')
    m.box((.94, 1.44, .006), (0, 0, .019), 0, ('posterA', 'posterB', 'posterC')[design])
    inks = [('conewhite', 'conered', 'drumblue'), ('signblue', 'yellowpaint', 'conewhite'), ('signalblack', 'conewhite', 'conered')][design]
    z = .0232
    for i in range(9):
        # Flat constructivist prints: discs, bars and wedges.
        q, c, s = r.random(), ((r.random() - .5) * .5, .15 + (r.random() - .5) * .6), .08 + .16 * r.random()
        z += .0006
        if q < .45:
            m.lathe([(s, 0), (0, 0)], 40, (c[0], c[1], z), rot('x', 90), inks[i % 3])
        else:
            m.box((s * 2.2, s * .28, .0004), (c[0], c[1], z - .0002), 0, inks[i % 3], rot('z', (r.integers(0, 4)) * 30))
    with m.push((0, -.50, z + .0012)):
        text(m, title, .15, (0, 0, 0), mat=inks[0], weight=1.5)
        text(m, line, .048, (0, -.12, 0), mat=inks[0], weight=1.1)
    return m
