"""Station and civil engineering works."""
import numpy as np
from kit.mesh import *
from kit.parts import *
from kit.registry import generator

@generator('works', lods=2, ao=.6, refine=.9, stage='open', length=(3.6, 24, 'm'), width=(2.5, 9, 'm'), height=(.4, 1.8, 'm, front wall'))
def platform(lod=0, length=12.0, width=5.0, height=1.55):
    """Length of platform: coping, tactile strip, paving and panelled front wall. Edge at x=0, extends to +x; top surface at y=0."""
    m = Mesh(11)
    L, W, H = length, width, height
    n = int(round(L / 1.2))
    m.surface(lambda u, v: np.stack([.92 + (W - .92) * u, 0 * u + .0, L / 2 - L * v], -1), 20, 24, (W - .92, L), 'paving')
    for i in range(n):
        # Coping slabs with their own small settlements.
        z = -L / 2 + (i + .5) * L / n
        dy = m.rng.normal() * .002
        m.box((.62, .09, L / n - .012), (.31 - .06, -.045 + dy, z), .008, 'coping')
        m.box((.30, .058, L / n - .010), (.73, -.024 + dy, z), .004, 'tactile')
        if lod == 0:
            for a in range(6):
                for b in range(20):
                    m.lathe([(.0125, 0), (.008, .005), (0, .005)], 8, (.73 - .125 + a * .05, .005 + dy, z - .57 + b * .06), mat='tactile')
    m.box((.04, .06, L), (.90, -.028, 0), .004, 'stonetrim', skip='z+ z-')
    m.box((.10, .008, L), (.17, .003, 0), .002, 'linepaint', skip='z+ z- y-')
    # Front wall: precast panels between piers, set back under the nosing.
    m.box((.2, H - .09, L), (.32, -.09 - (H - .09) / 2, 0), 0, 'concrete', skip='z+ z- x+ y+')
    for z in np.arange(-L / 2 + 1, L / 2, 2.0):
        m.box((.16, H - .09, .24), (.20, -.09 - (H - .09) / 2, z), .012, 'concrete')
    m.tube([(.12, -.45, -L / 2), (.12, -.45, L / 2)], .032, 9, 'rubberhose', caps=False)
    m.tube([(.10, -.55, -L / 2), (.10, -.55, L / 2)], .022, 8, 'orangeconduit', caps=False)
    if lod == 0:
        for z in np.arange(-L / 2 + 1, L / 2, 2.0):
            m.box((.03, .24, .05), (.10, -.50, z), .004, 'galvold')
    return m

@generator('works', lods=3, ao=.6, refine=.9, stage='platform', length=(4, 9, 'm, column spacing'), height=(3.2, 5, 'm, eaves'))
def canopy(lod=0, length=6.0, height=3.75):
    """One bay of steel canopy: riveted column, tapered brackets, purlins, profiled sheet, strip lights."""
    m = Mesh(12)
    L, x0, x1, h = length, .75, 5.6, height
    cx = 3.1
    m.box((.46, .04, .46), (cx, .02, 0), .005, 'canopysteel')
    m.prism(I_beam(.24, .26, .018, .012), h, (cx, h / 2, 0), .003, 'canopysteel', rot('x', 90))
    m.box((.5, .9, .5), (cx, .45, 0), .03, 'concrete')
    if lod == 0:
        for sx in (-.17, .17):
            for sz in (-.17, .17):
                m.bolt((cx + sx, .90, sz), (0, 1, 0), .024, 'castrust', stud=.02)
    # Tapered brackets either side.
    for s, xe in ((-1, x0), (1, x1)):
        L_ = abs(xe - cx)
        ye = .22
        o = [(0, 0), (L_, ye), (L_, ye + .12), (0, .62)]
        m.plate([(a * s, b) for a, b in o], .014, (cx, h - .52, 0), [np.array(circle(.075, 14)) + (s * (.45 + k * .5), .31 + .0 * k) for k in range(3)] if lod < 2 else (), .002, 'canopysteel')
        m.bar((cx, h - .52, 0), (cx + s * L_, h - .52 + ye, 0), .14, .014, .002, 'canopysteel')
        m.bar((cx, h + .10, 0), (cx + s * L_, h - .52 + ye + .12, 0), .14, .014, .002, 'canopysteel')
    yat = lambda x: h + .11 - (.28 * abs(x - cx) / (cx - x0))
    for x in np.linspace(x0 + .06, x1 - .06, 7):
        m.prism(channel(.06, .13, .006), L, (x, yat(x) + .06, 0), .002, 'canopysteel')
    for s, xa, xb in ((-1, x0 - .1, cx), (1, cx, x1 + .1)):
        a, b = np.array([xa, yat(xa) + .15]), np.array([xb, yat(xb) + .15])
        ang = np.degrees(np.arctan2(b[1] - a[1], b[0] - a[0]))
        w = np.linalg.norm(b - a)
        c = (a + b) / 2
        R = rot('z', ang) @ rot('x', -90) @ rot('z', 90)
        corrugated(m, L, w, .20, .035, (c[0], c[1] + .035, 0), R, 'canopysheet')
        corrugated(m, L, w, .20, .035, (c[0], c[1] - .004, 0), rot('z', ang) @ rot('x', 90) @ rot('z', 90), 'canopysheet')
    # Valance and gutter, lights and sign.
    for x in (x0 - .12, x1 + .12):
        m.box((.03, .26, L), (x, yat(x) + .10, 0), .004, 'canopytrim', skip='z+ z-')
    if lod < 2:
        for x in (1.9, 4.4):
            m.box((.17, .07, 1.55), (x, h - .55, 1.4), .015, 'windowlight')
            m.box((.13, .012, 1.47), (x, h - .592, 1.4), .002, 'striplight')
            for z in (.8, 2.0):
                m.rod((x, h - .52, z), (x, yat(x) + .0, z), .006, 5, 'galv', caps=False)
        m.tube([(cx + .16, h - .2, -L / 2), (cx + .16, h - .2, L / 2)], .02, 7, 'galv', caps=False)
    return m

@generator('works', ao=.6, refine=.9, stage='open', name='lettering')
def station_sign(name='KESTREL YARD'):
    """Double-sided running-in board on hangers."""
    m = Mesh(13)
    m.box((max(1.2, len(name) * .1833 + .40), .52, .07), (0, 0, 0), .012, 'signblue')
    for s in (1, -1):
        with m.push((0, -.10, s * .037), None if s > 0 else rot('y', 180)):
            text(m, name, .20, (0, 0, 0), weight=1.0, mat='decal_white')
    for x in (-len(name) * .0917, len(name) * .0917):
        m.rod((x, .26, 0), (x, 1.0, 0), .012, 7, 'galv', caps=False)
    return m

@generator('works', lods=2, ao=.6, refine=.9, width=(2.5, 7, 'm, pier spacing'), height=(1.2, 4, 'm, brickwork'))
def boundary_wall(lod=0, width=4.5, height=2.25):
    """One bay of brick boundary wall with pier, coping and railings."""
    m = Mesh(14)
    W, H = width, height
    m.box((W, H, .34), (0, H / 2, -.17), .005, 'brick', skip='x+ x-')
    m.box((W, .12, .46), (0, H + .06, -.17), .014, 'stonetrim', skip='x+ x-')
    m.box((.56, H + .30, .50), (-W / 2, (H + .30) / 2, -.17), .008, 'brick')
    m.box((.68, .14, .62), (-W / 2, H + .37, -.17), .016, 'stonetrim')
    for y in (.22, .98):
        m.box((W, .035, .012), (0, H + .12 + y, -.17), .002, 'escapeiron')
    for x in np.arange(-W / 2 + .3, W / 2 - .25, .125 if lod == 0 else .25):
        m.box((.018, 1.12, .018), (x, H + .68, -.17), .002 if lod == 0 else 0, 'escapeiron')
        if lod == 0:
            m.lathe([(.016, 0), (.020, .02), (0, .075)], 6, (x, H + 1.24, -.17), mat='escapeiron')
    return m

@generator('works', lods=2, ao=.6, refine=.9, stage='track', west=(4, 30, 'm, abutment left of the centre track'), east=(4, 30, 'm, abutment right of it'),
           soffit=(5.2, 9, 'm above the sleepers'), width=(5, 20, 'm, along the track'), headroom='clearance board')
def overbridge(lod=0, west=10.4, east=13.2, soffit=7.3, width=11.0, headroom='HEADROOM 7.1 M'):
    """Plate-girder road bridge spanning the formation along X, centred on z=0."""
    m = Mesh(15)
    X0, X1, y, Dp, Wz = -west, east, soffit, 1.75, width
    Lx = X1 - X0
    cx = (X0 + X1) / 2
    for s in (-1, 1):
        z = s * Wz / 2
        m.box((Lx, Dp, .02), (cx, y + Dp / 2, z), .002, 'girderpaint')
        for yy, w in ((y, .52), (y + Dp, .52)):
            m.box((Lx, .04, w), (cx, yy, z), .005, 'girderpaint')
        for yy in (y + .08, y + Dp - .08):
            for q in (-1, 1):
                m.prism(angle(.12, .12, .014), Lx, (cx, yy, z + q * .010), .002, 'girderpaint', rot('y', 90) @ (np.eye(3) if q < 0 else np.diag([-1., 1, 1])) @ (np.eye(3) if yy < y + 1 else np.diag([1., -1, 1])))
        n = int(Lx / 1.2)
        for i in range(n + 1):
            x = X0 + .1 + (Lx - .2) * i / n
            for q in (-1, 1):
                m.box((.014, Dp - .06, .20), (x, y + Dp / 2, z + q * .11), .002, 'girderpaint')
                m.box((.10, Dp - .06, .012), (x + .05, y + Dp / 2, z + q * .016), .002, 'girderpaint')
        if lod == 0:
            xs = np.arange(X0 + .1, X1, .10)
            for q in (-1, 1):
                for yy in (y + .075, y + Dp - .075):
                    m.rivets(np.stack([xs, np.full(len(xs), yy), np.full(len(xs), z + q * .024)], 1), (0, 0, q), .013, 'girderpaint')
            for i in range(n + 1):
                x = X0 + .15 + (Lx - .2) * i / n
                ys = np.arange(y + .22, y + Dp - .2, .12)
                m.rivets(np.stack([np.full(len(ys), x), ys, np.full(len(ys), z + s * .022)], 1), (0, 0, s), .012, 'girderpaint')
        # Parapet with railings above the girder.
        m.box((Lx + 3, .30, .42), (cx, y + Dp + .17, z), .015, 'concrete')
        for x in np.arange(X0 - 1.2, X1 + 1.3, .16 if lod == 0 else .32):
            m.box((.022, .95, .022), (x, y + Dp + .78, z), 0, 'escapeiron')
        for yy in (.40, 1.24):
            m.box((Lx + 3, .05, .06), (cx, y + Dp + yy, z), .004, 'escapeiron')
        for x in np.arange(X0 - 1.4, X1 + 1.6, 3.7):
            m.box((.38, 1.35, .46), (x, y + Dp + .68, z), .02, 'concrete')
            m.box((.46, .10, .54), (x, y + Dp + 1.39, z), .02, 'concrete')
    # Cross girders, jack arches, deck.
    for x in np.arange(X0 + .7, X1, 1.55):
        m.prism(I_beam(.22, .62, .025, .014), Wz - .1, (x, y + .36, 0), .003, 'girderpaint')
    m.box((Lx, .25, Wz), (cx, y + .82, 0), 0, 'concrete', skip='x+ x-')
    m.box((Lx + 40, .20, Wz - .4), (cx, y + Dp - .10, 0), 0, 'yard', skip='x+ x-')
    # Abutments and pier.
    for x, w in ((X0 - .9, 2.2), (X1 + .9, 2.2)):
        m.box((w, y + 1.4, Wz + .8), (x, (y + .4) / 2 - .35, 0), .02, 'brick')
        m.box((w + .2, .32, Wz + 1.0), (x, y - .15, 0), .03, 'stonetrim')
        m.box((w + .16, .9, Wz + .96), (x, .05, 0), .03, 'stonetrim')
    # Clearance board.
    with m.push((2.1, y + .62, Wz / 2 + .24)):
        m.box((1.9, .34, .02), (0, 0, 0), .003, 'yellowpaint')
        text(m, headroom, .15, (0, -.075, .0115), mat='decal_dark')
    for x in (-6.3, 6.3):
        m.box((.5, .16, .22), (x, y - .10, Wz / 2 - .9), .03, 'galvold')
        m.box((.42, .02, .16), (x, y - .185, Wz / 2 - .9), .004, 'sodium')
    return m

@generator('works', lods=2, ao=.8, refine=.8, stage='track', width=(1, 6, 'm, away from the track'), depth=(.6, 3, 'm, along the track'), height=(3, 12, 'm above the ground'))
def abutment_pier(lod=0, width=3.7, depth=1.0, height=7.9):
    """Brick pier that closes the end of an abutment where a retaining wall meets it. Its face to the track is the middle of -X."""
    m = Mesh(41)
    y0 = -.55
    m.box((width, height - y0, depth), (width / 2, (height + y0) / 2, 0), .02, 'brick')
    # Stone plinth, a string course where the walls beside it end, and a weathered cap.
    m.box((width + .14, .95, depth + .14), (width / 2, .02, 0), .03, 'stonetrim')
    m.box((width + .12, .24, depth + .12), (width / 2, height * .68, 0), .025, 'stonetrim')
    m.box((width + .26, .22, depth + .26), (width / 2, height + .10, 0), .03, 'stonetrim')
    m.box((width + .08, .20, depth + .08), (width / 2, height + .29, 0), .06, 'stonetrim')
    if lod == 0:
        # Pattress plate of a tie rod, and a weep hole.
        with m.push((-.012, height * .5, 0), rot('z', 90)):
            m.lathe([(.21, 0), (.21, .02), (.06, .05), (.045, .10), (0, .11)], 28, mat='castgrey')
        m.box((.02, .11, .07), (-.001, .72, .18), .004, 'void')
    return m

@generator('works', lods=2, ao=1.2, refine=1.2, stage='track', half=(2.6, 9, 'm, half the opening'), rise=(2.4, 6, 'm, crown above the springing'), wall=(16, 80, 'm, retaining wall'), name='datestone', bore=(4, 40, 'm of lining behind the mouth'), through='open at the far end')
def tunnel_portal(lod=0, half=7.1, rise=4.6, wall=46.0, name='EAST TUNNEL 1911', bore=34.0, through=False):
    """Tunnel mouth in a brick retaining wall. Wall face at z=0, bore running to -z."""
    m = Mesh(17)
    W, H, a, b, y0 = wall, 5.9 + rise, half, rise, 2.6
    t = np.radians(np.linspace(0, 180, 33 if lod == 0 else 17))
    arc = np.stack([a * np.cos(t), y0 + b * np.sin(t)], 1)
    hole = np.concatenate([[(-a, -.7), (a, -.7)], arc])
    m.plate([(-W / 2, -.8), (W / 2, -.8), (W / 2, H), (-W / 2, H)], .8, (0, 0, -.4), [hole], .01, 'brick', back=False)
    n = 31
    for i in range(n):
        # Rusticated ring; every other stone is longer and the keystone stands proud.
        t0, t1 = np.radians(180 * (i + .04) / n), np.radians(180 * (i + .96) / n)
        d = 1.15 if i == n // 2 else (.95 if i % 2 == 0 else .72)
        f = lambda q, e: ((a + e) * np.cos(q), y0 + (b + e) * np.sin(q))
        m.prism([f(t0, -.012), f(t0, d), f(t1, d), f(t1, -.012)], .5, (0, 0, -.12 + (.10 if i == n // 2 else 0)), .025, 'stonetrim')
    for s in (-1, 1):
        for k in range(6):
            w = .95 if k % 2 else .72
            m.box((w, .54, .5), (s * (a + w / 2 - .012), -.5 + k * .55 + .1, -.12), .025, 'stonetrim')
        for x in (a + 3.5, a + 10.4):
            m.box((1.5, H + .9, .7), (s * x, H / 2 - .3, .12), .02, 'brick')
            m.box((1.8, .4, 1.0), (s * x, H + .3, .12), .03, 'stonetrim')
            m.box((1.8, 1.0, 1.0), (s * x, 0, .12), .03, 'stonetrim')
    m.box((W, .55, .9), (0, H - 1.0, .0), .03, 'stonetrim', skip='x+ x-')
    m.box((W, .35, 1.1), (0, H + .1, -.2), .03, 'stonetrim', skip='x+ x-')
    # Bore: lining, a dim lamp string, cable runs.
    q = np.concatenate([[(a, -.7)], arc, [(-a, -.7)]])
    L = bore
    m.surface(lambda u, v: np.stack([np.interp(u, np.linspace(0, 1, len(q)), q[:, 0]), np.interp(u, np.linspace(0, 1, len(q)), q[:, 1]), -.785 - L * v], -1), 48, 12, (24, L), 'brick')
    if not through:
        m.box((a * 2.2, 12, .2), (0, 4, -L - .3), 0, 'void')
    # Sooty floor: the open ground outside must not show through the mouth.
    if not through:
        m.box((a * 2, .3, L), (0, -.66, -.4 - L / 2), 0, 'void')
    for k in range(5 if not through else int(L // 6)):
        for s in (-1, 1):
            m.box((.10, .16, .55), (s * (a - .32), 3.6, -4 - k * 6), .02, 'striplight')
    for s in (-1, 1):
        for k in range(3):
            m.tube([(s * (a - .12), 2.0 + k * .12, -.4), (s * (a - .12), 2.0 + k * .12, -L)], .03, 6, 'rubberhose', caps=False)
    with m.push((0, H - .84 - .1, .46)):
        text(m, name, .32, (0, -.22, 0), mat='decal_dark', weight=1.1, spacing=2)
    return m

@generator('works', ao=0, stage='open')
def apron():
    """Flat land under everything, so the horizon is city ground and not sky."""
    m = Mesh(16)
    n = 20
    m.surface(lambda u, v: np.stack([(u - .5) * 900, 0 * u, (.5 - v) * 900], -1), n, n, (900, 900), 'roofing')
    return m
