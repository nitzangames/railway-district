"""What the game adds to the line: the ramp up to the wagon roofs, coins, and things that help for a while."""
import numpy as np
from kit.mesh import *
from kit.parts import *
from kit.registry import generator
from assets.track import rock_library, scatter_rocks
from emblems import COIN, HALF, SIGN


@generator('course', lods=(30, 75), ground=0, stage='rail', refine=.6, length=(7, 14, 'm along the track'), height=(2, 4.2, 'm above the rail, to match what it leads up to'), width=(1.8, 2.8, 'm'))
def loading_ramp(length=9.6, height=3.82, width=2.44):
    """Loading ramp on rail wheels: checker-plate deck with treads, braced frame, striped kerbs. Climbs towards -z. Origin on rail level, half way along."""
    m = Mesh(51)
    L, H, W = length, height, width
    top = lambda z: H * np.clip(.5 - z / L, 0, 1)
    a = np.degrees(np.arctan2(H, L))
    R, run = rot('x', a), L / np.cos(np.radians(a))
    # Deck in plates, each a hair out of line with the next.
    n = 8
    for i in range(n):
        z = L / 2 - (i + .5) * L / n
        m.box((W - .16, .024, run / n - .008), (0, float(top(z)) - .012 + m.rng.normal() * .0008, z), .003, 'rampdeck', R)
    for i in range(int(run / .30)):
        z = L / 2 - (i + .7) * .30 * np.cos(np.radians(a))
        if z > -L / 2 + .1:
            m.box((W - .34, .016, .030), (0, float(top(z)) + .006, z), .004, 'rampdeck', R)
    # Chevrons that say which way is up.
    for i in range(4):
        z = L / 2 - (i + .85) * L / 4.6
        for s in (-1, 1):
            m.box((.72, .003, .17), (s * .27, float(top(z)) + .0165, z), 0, 'linepaint', R @ rot('y', s * -34))
    for s in (-1, 1):
        x = s * (W / 2 - .04)
        # Kerb in alternating colours.
        k = 16
        for i in range(k):
            z = L / 2 - (i + .5) * L / k
            m.box((.09, .15, run / k - .002), (x, float(top(z)) + .035, z), .010, 'yellowpaint' if i % 2 else 'signalblack', R)
        m.beam((s * (W / 2 - .12), -.02, L / 2 - .35), (s * (W / 2 - .12), H - .17, -L / 2 + .02), I_beam(.10, .22, .010, .008), .002, 'girderpaint')
        m.beam((s * (W / 2 - .12), .42, L / 2 - 1.6), (s * (W / 2 - .12), .42, -L / 2 + .02), I_beam(.10, .18, .010, .008), .002, 'girderpaint')
        # Posts and braces.
        zs = np.linspace(L / 2 - 2.6, -L / 2 + .10, 5)
        for i, z in enumerate(zs):
            h = float(top(z)) - .22
            if h > .60:
                m.box((.10, h - .50, .10), (s * (W / 2 - .12), (h + .50) / 2, z), .006, 'girderpaint')
                m.box((.16, .16, .012), (s * (W / 2 - .06), h - .04, z), .003, 'girderpaint')
            if i:
                m.bar((s * (W / 2 - .10), .50, zs[i - 1]), (s * (W / 2 - .10), h, z), .012, .07, .002, 'girderpaint', up=(s, 0, 0))
        # Number on the side.
        with m.push((s * (W / 2 + .012), H * .56, -L * .27), rot('y', 90 * s)):
            m.box((1.1, .42, .012), (0, 0, 0), .004, 'yellowpaint')
            text(m, 'RAMP 12', .20, (0, -.10, .008), mat='decal_dark', weight=1.2)
    for z in np.linspace(L / 2 - 2.0, -L / 2 + .15, 6):
        m.box((W - .30, .09, .07), (0, float(top(z)) - .075, z), .004, 'girderpaint', R)
    # Two axles, chocked.
    for z in (-L * .10, -L * .38):
        with m.push((0, .4585, z)):
            wheelset(m, 1)
        for s in (-1, 1):
            m.box((.16, .30, .34), (s * .98, .46, z), .02, 'castgrey')
            m.box((.12, .16, .22), (s * .7175, .08, z + .52), .02, 'yellowpaint')
    # Lip that lies on the ground at the bottom, hooks at the top.
    m.box((W - .10, .016, .55), (0, -.02, L / 2 + .16), .004, 'rampdeck', rot('x', 14))
    for s in (-1, 1):
        m.box((.12, .20, .14), (s * .7, H - .14, -L / 2 - .05), .012, 'castgrey')
    m.box((W - .1, .06, .06), (0, H - .02, -L / 2 + .01), .006, 'yellowpaint')
    return m


def _face(m, size, half, r, z, seg, mat, dome=0.0, rings=1):
    """Both flat or slightly domed faces of something round, wearing a drawing from emblems.py: `size` metres of texture lie across 2 * half of the radius."""
    a = np.linspace(0, 2 * np.pi, seg + 1)[:-1]
    q = np.linspace(0, 1, rings + 1)[1:]
    P = np.concatenate([[(0, 0)]] + [np.stack([np.cos(a), np.sin(a)], 1) * r * k for k in q])
    R2 = (P ** 2).sum(1) / r ** 2
    T = [(0, 1 + i, 1 + (i + 1) % seg) for i in range(seg)]
    for k in range(rings - 1):
        o = 1 + k * seg
        for i in range(seg):
            j = (i + 1) % seg
            T += [(o + i, o + seg + i, o + seg + j), (o + i, o + seg + j, o + j)]
    for s in (1, -1):
        V = np.c_[P[:, 0] * s, P[:, 1], s * (z + dome * (1 - R2))]
        N = np.c_[P[:, 0] * s * 2 * dome / r ** 2, P[:, 1] * 2 * dome / r ** 2, np.full(len(P), float(s))]
        N /= np.linalg.norm(N, axis=1, keepdims=True)
        m.add(V, N, (P / half + 1) / 2 * size, T, mat, rid=.5)


@generator('course', lods=3, ao=.05, stage='open')
def coin(lod=0):
    """Struck fare token: winged wheel in relief, ring of beads, milled edge. Faces along z, origin in the middle."""
    m = Mesh(52)
    r, t = COIN, .034
    seg = (120, 48, 20)[lod]
    size = 2 * HALF * COIN
    _face(m, size, HALF * r, r * .975, t / 2, seg, 'coinface')
    # The edge wears the smooth metal of the rim; close up it is milled.
    rim = lambda a: np.stack([(np.cos(a) * .945 / HALF + 1) / 2, (np.sin(a) * .945 / HALF + 1) / 2], -1) * size
    n = 150 if lod == 0 else seg
    for i, (r0, z0, r1, z1, n0, n1) in enumerate(((.975, .5, 1.0, .36, (.25, 1), (1, .3)), (1.0, .36, 1.0, -.36, (1, .3), (1, -.3)), (1.0, -.36, .975, -.5, (1, -.3), (.25, -1)))):
        if lod == 0 and i == 1:
            # One V-shaped groove per tooth: two flat facets.
            b = np.arange(2 * n + 1) * np.pi / n
            q = r * np.where(np.arange(2 * n + 1) % 2, .982, 1.0)
            P, N, T = [], [], []
            for k in range(2 * n):
                p0, p1 = np.array([np.cos(b[k]), np.sin(b[k])]) * q[k], np.array([np.cos(b[k + 1]), np.sin(b[k + 1])]) * q[k + 1]
                e = np.array([(p1 - p0)[1], -(p1 - p0)[0]])
                e /= np.linalg.norm(e)
                o = len(P)
                P += [(*p0, -.36 * t), (*p1, -.36 * t), (*p1, .36 * t), (*p0, .36 * t)]
                N += [(*e, 0)] * 4
                T += [(o, o + 1, o + 2), (o, o + 2, o + 3)]
            P = np.array(P)
            m.add(P, N, rim(np.arctan2(P[:, 1], P[:, 0])), T, 'coinface', rid=.5)
            continue
        a = np.linspace(0, 2 * np.pi, n + 1)
        c, s = np.cos(a), np.sin(a)
        P = np.concatenate([np.stack([c * r * r1, s * r * r1, np.full(n + 1, z1 * t)], 1), np.stack([c * r * r0, s * r * r0, np.full(n + 1, z0 * t)], 1)])
        N = np.concatenate([np.stack([c * n1[0], s * n1[0], np.full(n + 1, float(n1[1]))], 1), np.stack([c * n0[0], s * n0[0], np.full(n + 1, float(n0[1]))], 1)])
        N /= np.linalg.norm(N, axis=1, keepdims=True)
        k = np.arange(n)
        m.add(P, N, np.concatenate([rim(a), rim(a)]), np.concatenate([np.stack([k, k + 1, k + n + 2], 1), np.stack([k, k + n + 2, k + n + 1], 1)]), 'coinface', rid=.5)
    return m


@generator('course', lods=2, ao=.12, stage='open')
def magnet(seed=1, lod=0):
    """Workshop horseshoe magnet: forged bar in chipped red paint, ground poles stamped N and S, with filings and small ironware clinging to them. Origin in the middle."""
    m = Mesh(530 + seed)
    r = m.rng
    A, B, D = .285, .125, .130                                               # outer and inner radius, depth of the bar
    y0, top = -.10, .055                                                     # where the paint ends, where the bend begins
    a = np.linspace(0, np.pi, 33 if lod == 0 else 17)
    bend = lambda q: np.stack([q * np.cos(a), top + q * np.sin(a)], 1)
    m.plate(np.concatenate([[(A, y0)], bend(A), [(-A, y0)], [(-B, y0)], bend(B)[::-1], [(B, y0)]]), D, (0, 0, 0), (), .011, 'magnetred')
    # A thin raised band where it was cast, and the lettering on both sides.
    for s in (1, -1):
        with m.push((0, 0, 0), rot('y', 0 if s > 0 else 180)):
            q = (A + B) / 2
            for i, ch in enumerate('40 KG'):
                v = np.radians(90 + 33 - i * 16.5)
                text(m, ch, .058, (q * np.cos(v) - .0, top + q * np.sin(v) - .0, D / 2 + .0012), rot('z', np.degrees(v) - 90) @ np.eye(3), 'magnetwhite', 1.25)
            for side, ch in ((-1, 'N'), (1, 'S')):
                text(m, ch, .070, (side * s * q, -.215, D / 2 + .0008), None, 'decal_dark', 1.35)
    for s in (-1, 1):
        x = s * (A + B) / 2
        w = A - B
        m.box((w - .004, .180, D - .004), (x, y0 - .088, 0), .005, 'polesteel')
        # Filings stand on end along the field: straight down in the middle, leaning out and across at the edges.
        for i in range(210 if lod == 0 else 0):
            u, v = r.random(2) * 2 - 1
            if r.random() < .55:
                (u, v) = (np.sign(u), v) if r.random() < .5 else (u, np.sign(v))
            p = np.array([x + u * w * .47, y0 - .178, v * D * .46])
            lean = np.array([u * .55 - s * .35, -1, v * .60]) + r.normal(size=3) * .16
            L = (.012 + .030 * r.random() ** 1.5) * (1.25 if abs(u) == 1 or abs(v) == 1 else .8)
            m.rod(p, p + lean / np.linalg.norm(lean) * L, .0011 + .0008 * r.random(), 3, 'filings', caps=False)
    if lod:                                                                  # its small ironware and the filings are below a pixel from here on
        return m
    # What it has picked up on the way.
    def nut(p, n, d):
        with m.push(p, frame(n) @ rot('x', 90)):
            h = [(d * np.cos(k * np.pi / 3), d * np.sin(k * np.pi / 3)) for k in range(6)]
            m.plate(h, d * .85, (0, d * .42, 0), [circle(d * .52, 14)], d * .08, 'zinc', rot('x', 90))
    nut((.205, -.300, .012), (0, -1, 0), .026)
    nut((-.290, -.215, .020), (-1, 0, 0), .021)
    nut((-.185, -.300, -.030), (.2, -1, -.1), .019)
    for p, q, d in (((-.215, -.286, .040), (.18, -1, .25), .013), ((.255, -.288, -.035), (-.55, -1, -.20), .011)):
        q = np.array(q) / np.linalg.norm(q)
        p = np.array(p)
        m.rod(p, p + q * .085, d * .62, 12, 'zinc')
        m.bolt(p + q * .010, -q, d * 1.25, 'zinc', washer=False)
    for x, z, y in ((.150, .030, -.284), (.232, .052, -.283)):
        m.plate(circle(.024, 22), .004, (x, y, z), [circle(.011, 14)], .001, 'zinc', rot('x', 84) @ rot('y', 9))
    return m


def _shoe():
    """The runner's own shoe (human/shoe.py), thinned out, in the materials of the world: (material, points, triangles, uv, grime), z forward from the heel."""
    from human import shoe as S
    from human.garment import tris
    from human.assemble import decimate
    from kit.implicit import vertex_normals
    sv, uv_, tv = S.sole(.0030), S.upper(.0028), S.tongue(.0028)
    ls, _ = S.laces(uv_, tv)
    out = []
    V, Q, _ = sv.mesh(relax=3)
    f = tris(Q)
    under = V[:, 1] < S.LOW(V[:, 2]) + .0062
    for mat, on in (('bootfoam', ~under[f].all(1)), ('rubber', under[f].all(1))):
        u, i = np.unique(f[on], return_inverse=True)
        v, g = decimate(V[u], i.reshape(-1, 3), .16)
        out.append((mat, v, g, np.stack([v[:, 2], v[:, 1]], 1), vertex_normals(v, g)))
    for vol, mat, k in ((uv_, 'bootknit', .20), (tv, 'bootknit', .20)):
        # Cut into panels first and thinned out after, so that their borders stay as crisp as the fine mesh has them.
        v, Q, _ = vol.mesh(relax=3)
        g = tris(Q)
        n = vertex_normals(v, g)
        z, x, y = v[:, 2] / S.L, v[:, 0], v[:, 1]
        panel = np.zeros(len(v), bool)
        if vol is uv_:                                                       # smooth panels over toe, heel and lacing
            lift = y - S.TOP(v[:, 2])
            panel = (z > .88 - .10 * np.clip(lift / .04, 0, 1) ** 2) | (z + .9 / S.L * np.maximum(y - .062, 0) < .19) | ((np.abs(np.abs(x - .0045) - .0185) < .0118) & (y > .060) & (z > .35) & (z < .67))
        on = panel[g].sum(1) >= 2
        for sel, name in ((~on, mat), (on, 'bootpanel')):
            if sel.any():
                u, i = np.unique(g[sel], return_inverse=True)
                w, h = decimate(v[u], i.reshape(-1, 3), k)
                # Normals of the whole, so that no seam shows between the panels.
                near = np.concatenate([np.argmin(((q[:, None] - v[None]) ** 2).sum(2), 1) for q in np.array_split(w, max(1, len(w) // 256))])
                out.append((name, w, h, np.stack([w[:, 2], w[:, 1] + np.abs(w[:, 0]) * .6], 1), n[near]))
    for V, Q, u in ls:
        g = tris(Q)
        out.append(('bootlace', V, g, u, vertex_normals(V, g)))
    return out


COIL = (.044, .235)                                                          # where the spring starts above the ground, and its length


def _pad(m):
    """What stands on the ground: a turned steel pad with a rubber tread."""
    m.cyl(.078, .020, (0, .010, 0), None, .004, 36, 'rubber')
    m.lathe([(0, .020), (.080, .020), (.084, .024), (.084, .034), (.080, .038), (.050, .038), (.046, .046), (0, .046)][::-1], 40, mat='polesteel')


def _plate(m):
    """What the shoe stands on, and the straps that hold it: over instep and toes, each with a buckle."""
    m.lathe([(0, .278), (.046, .278), (.050, .286), (.084, .286), (.086, .290), (.086, .298), (0, .298)][::-1], 40, mat='polesteel')
    sole = [(-.046, -.168), (-.052, -.10), (-.045, .0), (-.055, .09), (-.050, .15), (-.022, .192), (.022, .192), (.052, .15), (.058, .09), (.050, .0), (.050, -.10), (.044, -.168)]
    m.plate([(x * 1.12, -z) for x, z in spline(sole + sole[:1], 5)[:-1]][::-1], .007, (0, .302, 0), (), .002, 'polesteel', rot('x', 90))
    for x, z in ((-.035, -.12), (.035, -.12), (-.040, .11), (.040, .11)):
        m.bolt((x, .298, z), (0, -1, 0), .009, 'zinc')
    for z, h, w in ((.018, .128, .060), (-.090, .082, .062)):
        pts = spline([(-w, .000, z), (-w - .004, h * .45, z), (-w * .62, h * .92, z), (0, h * 1.04, z), (w * .62, h * .92, z), (w + .004, h * .45, z), (w, .000, z)], 7)
        for i in range(len(pts) - 1):
            p, q = np.array(pts[i]) + (0, .304, 0), np.array(pts[i + 1]) + (0, .304, 0)
            m.bar(p, q + (q - p) * .06, .026, .0042, .0010, 'strap', up=np.cross(q - p, (0, 0, 1)) if abs(q[0] - p[0]) + abs(q[1] - p[1]) > 1e-6 else (1, 0, 0))
        bx = np.array([w * .80, h * .74 + .304, z])
        n = np.array([.75, .62, 0])
        m.plate([(-.012, -.018), (.012, -.018), (.012, .018), (-.012, .018)], .004, bx + n * .005, [[(-.007, -.013), (.007, -.013), (.007, .013), (-.007, .013)]], .001, 'chrome', rot('z', 38) @ rot('y', 90))


@generator('course', lods=(12, 34), ao=.12, stage='open')
def spring_boots():
    """Running shoes strapped onto steel coil springs: jumps go much higher for a while. Origin in the middle."""
    m = Mesh(54)
    parts, k = _shoe(), 1.28
    for s in (-1, 1):
        with m.push((s * .115, -.34, s * .035), rot('y', -s * 7)):
            _pad(m)
            helix(m, (0, COIL[0], 0), .063, COIL[1], 4.6, .0105, 'chrome', 12, 30)
            m.cyl(.010, .20, (0, .140, 0), None, .002, 14, 'polesteel')      # guide rod in the middle
            m.cyl(.0155, .11, (0, .220, 0), None, .002, 16, 'zinc')
            _plate(m)
            for mat, V, T, U, N in parts:
                # The shoe points its toes to -z, away from the runner; mirrored for the left foot.
                P = np.stack([V[:, 0] * s, V[:, 1], -(V[:, 2] - .149)], 1) * k + (0, .306, 0)
                Q = np.stack([N[:, 0] * s, N[:, 1], -N[:, 2]], 1)
                m.add(P, Q, U, T[:, ::-1] if s > 0 else T, mat, rid=.5)
    return m


@generator('course', ao=.12, stage='open')
def boot_gear(part='plate'):
    """The spring boots as they are worn, in the size of `spring_boots`: `plate` with its straps, the `coil` standing on the origin, or the `pad` on the ground. src/game/gear.js puts them under the runner's shoes."""
    m = Mesh(54)
    if part == 'coil':
        helix(m, (0, 0, 0), .063, COIL[1], 4.6, .0105, 'chrome', 12, 30)
    else:
        (_pad if part == 'pad' else _plate)(m)
    return m


@generator('course', lods=(12, 34), ao=.06, stage='open')
def double_badge():
    """Double-sided enamel sign from the railway, white 2x on blue, in a steel band with its hanger: points count twice for a while. Faces along z, origin in the middle."""
    m = Mesh(55)
    r, t = SIGN, .030
    _face(m, 2 * HALF * SIGN, HALF * r, r * .985, t * .36, 72, 'signface', dome=.012, rings=3)
    # Rolled steel band holding the two plates, with a screw through each lug.
    m.lathe([(r * .965, -t * .46), (r * .975, -t * .58), (r * 1.02, -t * .58), (r * 1.032, -t * .44), (r * 1.032, t * .44), (r * 1.02, t * .58), (r * .975, t * .58), (r * .965, t * .46), (r * .965, -t * .46)], 84, (0, 0, 0), rot('x', 90), 'polesteel', smooth=50)
    for i in range(4):
        v = np.radians(45 + 90 * i)
        for s in (1, -1):
            p = np.array([np.cos(v) * r * .925, np.sin(v) * r * .925, s * t * .40])
            m.lathe([(.0135, 0), (.0135, .002), (.0105, .0050), (0, .0062)], 18, p, frame((0, 0, s)) @ rot('x', 90), 'zinc')
            m.box((.018, .0022, .0014), p + (0, 0, s * .0062), .0003, 'signalblack', rot('z', 20 + 47 * i))
    # Hanger on top: two lugs, a pin and half a ring.
    for x in (-.030, .030):
        m.box((.010, .050, .034), (x, r * 1.03 + .018, 0), .003, 'polesteel')
    m.cyl(.007, .092, (0, r * 1.03 + .028, 0), None, .001, 14, 'zinc', axis='x')
    a = np.linspace(0, 2 * np.pi, 33)
    m.tube(np.stack([0 * a, r * 1.03 + .066 + .032 * np.sin(a), .032 * np.cos(a)], 1), .0058, 10, 'zinc', caps=False)
    return m


@generator('course', lods=1, ao=None, stage='open', kind=(('stone', 'flake'), 'broken ballast, or a scab of rust and paint'))
def chip(seed=1, kind='stone'):
    """What feet knock loose: a piece of broken ballast, or a curled scab of rust off a wagon roof. About 3 cm across, origin in the middle."""
    m = Mesh(640 + seed)
    r = np.random.default_rng(640 + seed)
    if kind == 'stone':
        scatter_rocks(m, rock_library(1, 640 + seed, (7, 11)), np.zeros((1, 3)), np.array([.030]), r, cull=-2)
        return m
    # A ragged plate, curled up at the rim where the rust has lifted it.
    n = 9
    a = np.sort((np.arange(n) + .7 * r.random(n)) / n * 2 * np.pi)
    d = .015 * (.62 + .55 * r.random(n))
    rim = np.stack([np.cos(a) * d, .0035 + .004 * r.random(n), np.sin(a) * d * .72], 1)
    P, N, T = [], [], []
    for s in (1, -1):
        for i in range(n):
            q = np.array([(0, 0, 0), rim[(i + 1) % n], rim[i]]) + (0, s * .0006, 0)
            q = q if s > 0 else q[::-1]
            f = np.cross(q[1] - q[0], q[2] - q[0])
            N += [f / np.linalg.norm(f)] * 3
            T.append(np.arange(3) + len(P))
            P += list(q)
    P = np.array(P)
    m.add(P, np.array(N), P[:, [0, 2]], np.array(T), 'castrust')
    return m
