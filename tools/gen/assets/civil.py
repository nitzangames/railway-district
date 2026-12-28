"""Heavy brickwork and pipework along the line. Pieces face +Z and run along X, so they can be lined up end to end."""
import numpy as np
from kit.mesh import *
from kit.parts import *
from kit.registry import generator
from kit.solid import block, drum, extrude
from assets.arch import arch_loop, voussoirs

ALONG = rot('y', 90)        # profile (-z, y) run along X


def _damp(holes, width=.16):
    """Vertex colours for masonry: grime below each hole, fanning out towards the ground."""
    def col(P, N):
        c = np.zeros((len(P), 4), np.float32)
        c[:, 0] = 1
        c[:, 2] = .37
        for x, y in holes:
            w = width * (1 + .8 * (y - P[:, 1]).clip(0))
            c[:, 1] = np.maximum(c[:, 1], np.exp(-((P[:, 0] - x) / w) ** 2) * (P[:, 1] < y + .05) * np.exp(-(y - P[:, 1]).clip(0) * .5))
        return c
    return col


@generator('works', lods=(18, 50), ao=.8, refine=.7, ground=0, width=(3.5, 7, 'm, pier to pier'), height=(3.2, 8, 'm to the coping'), lean=(0, .14, 'set back per metre of height'),
           arch='blind arch, or a plain face', railing='handrail on top')
def retaining_wall(width=4.5, height=5.4, lean=.075, arch=True, railing=True):
    """Bay of a railway cutting wall: battered brickwork with a blind arch, buttress, weep holes and stone coping."""
    m = Mesh(21)
    W, H = width, height
    face = lambda y: -lean * y
    tilt = rot('x', -np.degrees(np.arctan(lean)))
    wall = extrude([(0, 0), (.0 - face(H), H), (1.1, H), (1.1, 0)], W, r=ALONG)
    holes = [(x * W, 1.05) for x in (-.27, 0, .27)]
    if arch:
        aw, spring, rise = W - 1.35, H * .52, min((W - 1.35) / 2 * .82, H * .28)
        lp, *_ = arch_loop(aw, .62, spring, rise, 16)
        wall.cut(extrude(lp, 2.0, (0, 0, .36)))
    back = -.64 if arch else 0
    # Clay drains through the masonry; the wall is cut for them, so they sit in real holes.
    wall.cut(*[drum(.062, .6, (x, y, (back or face(y)) - .2), 'z', 12) for x, y in holes])
    hidden = lambda P, N: (N[:, 2] < -.9) | ((np.abs(N[:, 0]) > .9) & (np.abs(P[:, 0]) > W / 2 - .01)) | (N[:, 1] < -.9) & (P[:, 1] < .01)
    wall.into(m, 'brick', bevel=.010, col=_damp(holes), drop=hidden)
    for x, y in holes:
        m.lathe([(.040, .10), (.058, .10), (.060, .09), (.060, -.10), (.040, -.10), (.040, .10)], 14, (x, y, (back or face(y)) - .04), rot('x', 90), 'castgrey', smooth=40, col=(-1, .9, -1, 0))
    if arch:
        with m.push(r=tilt):
            voussoirs(m, aw, spring, rise, .004, n=33, h=.23, proud=.022)
            voussoirs(m, aw + .48, spring, rise + .235, .0, n=37, h=.23, proud=.010)
        # Sloped stone sill sheds water out of the recess.
        m.prism([(.0, .50), (.0, .60), (.66, .70), (.66, .50)], aw + .10, (0, 0, 0), .010, 'stonetrim', ALONG)
    # Buttress between two bays, stepped back under its cap.
    p = [(-.26, 0), (-.26, H * .70), (-.05 - face(H * .86), H * .86), (.3 - face(H), H * .86), (.3, 0)]
    extrude(p, .74, (-W / 2, 0, 0), ALONG).into(m, 'brick', bevel=.010, drop=lambda P, N: N[:, 2] < -.9)
    a, b = np.array([0, H * .70, .26]), np.array([0, H * .86, .05 + face(H * .86)])
    d = (b - a) / np.linalg.norm(b - a)
    nrm = np.cross([1, 0, 0], d) * -1
    m.box((.84, .09, np.linalg.norm(b - a) + .10), (-W / 2, *((a + b) / 2 + nrm * np.sign(nrm[2]) * .035)[1:]), .012, 'stonetrim', frame(d))
    # Plinth, string course and coping in separate stones.
    m.prism([(-.10, 0), (-.10, .42), (-.02, .50), (.2, .50), (.2, 0)], W, (0, 0, 0), .012, 'stonetrim', ALONG, caps=False)
    n = max(3, int(round(W / 1.15)))
    for i in range(n):
        x, w = -W / 2 + W * (i + .5) / n, W / n - .008
        z = face(H)
        m.box((w, .13, .16), (x, H - .42, z + .03), .012, 'stonetrim')
        m.prism([(-.14 - z, H), (-.14 - z, H + .16), (.30 - z, H + .24), (.74 - z, H + .16), (.74 - z, H)], w, (x, 0, 0), .014, 'stonetrim', ALONG)
    if railing:
        z = face(H) - .30
        for x in np.arange(-W / 2 + W / 6, W / 2, W / 3):
            m.cyl(.055, .02, (x, H + .24, z), None, .004, 14, 'galvold')
            m.rod((x, H + .2, z), (x, H + 1.30, z), .024, 10, 'galvold')
        for y in (.72, 1.30):
            m.rod((-W / 2, H + y, z), (W / 2, H + y, z), .021, 10, 'galvold', caps=False)
    return m


def fillet(pts, r, k=7):
    """Polyline with every corner replaced by an arc of radius r."""
    p = [np.asarray(q, float) for q in pts]
    out = [p[0]]
    for a, b, c in zip(p[:-2], p[1:-1], p[2:]):
        u, v = _unit(a - b), _unit(c - b)
        half = np.arccos(np.clip(u @ v, -1, 1)) / 2
        t = r / np.tan(half)
        o = b + _unit(u + v) * r / np.sin(half)
        s, e = b + u * t - o, b + v * t - o
        w = np.arccos(np.clip(_unit(s) @ _unit(e), -1, 1))
        out += [o + (s * np.sin((1 - q) * w) + e * np.sin(q * w)) / np.sin(w) for q in np.linspace(0, 1, k)]
    return np.array(out + [p[-1]])


def _unit(v):
    return v / np.linalg.norm(v)


def flange(m, pos, n, r, mat, bolts=6):
    """Pair of bolted flanges on a pipe of radius r running along n."""
    with m.push(pos, frame(n)):
        for s in (-1, 1):
            m.cyl(r * 1.85, r * .32, (0, 0, s * r * .19), None, .003, 24, mat, axis='z', col=(-1, .5, -1, 0))
        for i in range(bolts):
            a = 2 * np.pi * (i + .5) / bolts
            for s in (-1, 1):
                m.bolt((r * 1.45 * np.cos(a), r * 1.45 * np.sin(a), s * r * .35), (0, 0, s), max(r * .22, .010), 'castrust', False, stud=.006, col=(-1, .8, -1, 0))


def handwheel(m, pos, n, r, mat='redvalve'):
    with m.push(pos, frame(n) @ rot('x', 90)):
        a = np.linspace(0, 2 * np.pi, 25)
        m.tube(np.stack([r * np.cos(a), 0 * a, r * np.sin(a)], 1), r * .11, 8, mat, caps=False)
        for i in range(4):
            q = np.pi * i / 2 + .4
            m.rod((0, 0, 0), (r * np.cos(q), 0, r * np.sin(q)), r * .07, 6, mat, caps=False)
        m.cyl(r * .22, r * .25, (0, 0, 0), None, .003, 12, mat)
        m.cyl(r * .08, r * .9, (0, -r * .5, 0), None, .001, 8, 'greasy')


@generator('works', lods=(12, 34), ao=.3, refine=.8, length=(2, 12, 'm'), fitting=(('plain', 'valve', 'drop', 'loop', 'wall'), 'what happens along the way'), drop=(1, 9, 'm down to the ground'), stage='open')
def pipe_run(seed=22, length=4.5, fitting='plain', drop=4.7):
    """Service pipes on wall brackets: a lagged steam main, a painted air line and a conduit, with flanges, valves, drops or an expansion loop."""
    m = Mesh(seed)
    L = length / 2
    # name: height, distance from the wall, radius, material, bend radius
    main, air, wire = (.17, .37, .105, 'lagging', .26), (.41, .35, .042, 'pipegreen', .14), (.52, .31, .017, 'galvold', .10)

    def run(spec, pts, seg):
        y, z, r, mat, bend = spec
        m.tube(fillet([(x, y + dy, z + dz) for x, dy, dz in pts], bend) if len(pts) > 2 else [(x, y + dy, z + dz) for x, dy, dz in pts], r, seg, mat, caps=fitting == 'drop')
    if fitting == 'wall':
        # Out of the building through a sleeve and round an elbow.
        for s, x in ((main, .30 - L), (air, .62 - L)):
            y, z, r, mat, bend = s
            m.tube(fillet([(x, y, -.05), (x, y, z), (L, y, z)], min(bend, z - .06)), r, 20, mat, caps=False)
            m.lathe([(r + .001, .0), (r + .05, .0), (r + .05, .012), (r + .015, .03), (r + .001, .03)], 22, (x, y, 0), rot('x', 90), 'castgrey')
    elif fitting == 'loop':
        for s, h, x in ((main, .62, .62), (air, .56, .92)):
            run(s, [(-L, 0, 0), (-x, 0, 0), (-x, 0, h), (x, 0, h), (x, 0, 0), (L, 0, 0)], 20)
    elif fitting == 'drop':
        for s, x in ((main, .30), (air, .62)):
            run(s, [(-L, 0, 0), (x, 0, 0), (x, -s[0] - drop, 0)], 20)
    else:
        run(main, [(-L, 0, 0), (L, 0, 0)], 24)
        run(air, [(-L, 0, 0), (L, 0, 0)], 16)
    run(wire, [(-L + (.9 if fitting == 'wall' else 0), 0, 0), (.9 if fitting == 'drop' else L, 0, 0)] + ([(.9, -drop * .55, 0)] if fitting == 'drop' else []), 10)
    # Cladding sheets overlap: a raised band at each joint, with its clip.
    y, z, r, *_ = main
    joints = [(x, y, z, (1, 0, 0)) for x in np.arange(-L + (1.35 if fitting == 'wall' else .45), L, .9) if fitting in ('plain', 'valve', 'wall') or x < -.7 or (fitting == 'loop' and x > .9)]
    if fitting == 'drop':
        joints += [(.30, q, z, (0, 1, 0)) for q in np.arange(-drop + .3, -.2, .9)]
    for px, py, pz, n in joints:
        with m.push((px, py, pz), frame(n)):
            m.lathe([(r + .001, -.024), (r + .005, -.022), (r + .005, .022), (r + .001, .024)], 24, r=rot('x', 90), mat='lagging', smooth=20)
            m.box((.03, .014, .05), (0, r + .010, 0), .003, 'castrust')
    # Brackets with U-bolts.
    for x in np.arange(-L + 1.125, L, 2.25):
        if fitting == 'loop' and abs(x) < .9 or fitting == 'drop' and x > .2:
            continue
        m.prism(channel(.05, .10, .008), .66, (x, .27, .02), .002, 'rustysteel', rot('x', 90) @ rot('z', 90))
        for by, pipes in ((main[0] - main[2] - .020, (main,)), (air[0] - air[2] - .020, (air, wire))):
            m.box((.05, .040, .46), (x, by, .27), .003, 'rustysteel')
            for q in pipes:
                rr = q[2] + .008
                a = np.linspace(np.pi, 0, 11)
                u = [(x, q[0] - q[2] - .05, q[1] - rr)] + [(x, q[0] + rr * np.sin(t), q[1] + rr * np.cos(t)) for t in a] + [(x, q[0] - q[2] - .05, q[1] + rr)]
                m.tube(u, .005, 6, 'galvold')
        m.bar((x, .03, .03), (x, main[0] - main[2] - .03, .44), .035, .008, .002, 'rustysteel')
        for by in (.02, .52):
            m.bolt((x, by, .045), (0, 0, 1), .016, 'castrust', stud=.014, col=(-1, .9, -1, 0))
    if fitting not in ('drop', 'wall'):
        flange(m, (-L + .30, air[0], air[1]), (1, 0, 0), air[2], 'pipegreen')
    if fitting == 'valve':
        # Gate valve on each line, bonnet up, and a condensate leg below the main.
        for q, k in ((main, 1.0), (air, .8)):
            py, pz, pr = q[0], q[1], q[2] * (.62 if q is main else 1)
            x = .15 if q is main else -.45
            up = (0, 0, 1)
            for s in (-1, 1):
                flange(m, (x + s * pr * 2.5, py, pz), (1, 0, 0), pr, 'castgrey', 8 if q is main else 4)
            m.lathe([(0, -pr * 1.9), (pr * 1.25, -pr * 1.9), (pr * 1.5, -pr * .9), (pr * 1.5, pr * .9), (pr * 1.25, pr * 1.9), (0, pr * 1.9)], 20, (x, py, pz), rot('z', 90), 'castgrey', smooth=50, col=(-1, .7, -1, 0))
            m.lathe([(pr * .95, 0), (pr * .8, pr * 1.6), (pr * 1.25, pr * 1.65), (pr * 1.25, pr * 2.0), (pr * .5, pr * 2.1), (pr * .35, pr * 3.2), (0, pr * 3.2)], 16, (x, py, pz + pr * .6), rot('x', 90), 'castgrey', smooth=40, col=(-1, .6, -1, 0))
            handwheel(m, (x, py, pz + pr * 4.4), up, .13 * k)
        m.tube(fillet([(.75, main[0] - .08, main[1]), (.75, -.34, main[1]), (1.02, -.34, main[1]), (1.02, -.62, main[1])], .05), .017, 10, 'castrust')
        m.box((.13, .10, .09), (.88, -.34, main[1]), .015, 'castgrey', col=(-1, .9, -1, 0))
    if fitting == 'drop':
        for q, x in ((main, .30), (air, .62)):
            flange(m, (x, -drop + .28, q[1]), (0, 1, 0), q[2] * (.62 if q is main else 1), 'castgrey', 6)
            m.lathe([(q[2] + .10, 0), (q[2] + .10, .05), (q[2] + .01, .09)], 20, (x, -drop - .02, q[1]), mat='concrete')
            for y in np.arange(-drop + 1.0, -.6, 1.5):
                m.box((q[2] * 2 + .06, .04, .012), (x, y, q[1] + q[2] + .004), .002, 'rustysteel')
                for s in (-1, 1):
                    m.box((.012, .04, q[1] + q[2]), (x + s * (q[2] + .03), y, (q[1] + q[2]) / 2), .002, 'rustysteel')
        with m.push((air[0] + .21, -drop + 1.25, air[1])):
            m.cyl(.055, .11, (0, 0, 0), None, .010, 16, 'castgrey', col=(-1, .7, -1, 0))
            m.rod((0, 0, 0), (0, 0, .13), .010, 8, 'greasy')
            m.box((.17, .022, .010), (.05, 0, .13), .004, 'redvalve')
    return m


@generator('works', ao=.5, refine=2.0, length=(6, 60, 'm along the line'), width=(3, 20, 'm'), stage='open')
def terrace(length=50.0, width=9.0):
    """Street on top of a cutting: kerb, pavement and roadway, running along X behind the wall's coping."""
    m = Mesh(29)
    m.box((length, .16, 2.4), (0, -.08, -1.2), .01, 'paving', skip='y- x- x+')
    for x in np.arange(-length / 2 + .45, length / 2, .915):
        m.box((.905, .20, .15), (x, -.10, -2.47), .012, 'granite', skip='y-')
    m.box((length, .10, width - 2.5), (0, -.17, -2.5 - (width - 2.5) / 2), 0, 'yard', skip='y- x- x+ z+')
    return m
