"""Buildings. Facade modules face +Z with the wall plane at z=0 and the base at y=0."""
import numpy as np
from kit.mesh import *
from kit.parts import *
from kit.registry import generator

BAY, STOREY = 4.5, 4.2
WALL = dict(ao=.6, refine=.9, stage='wall')
SIZE = dict(width=(3.6, 6.5, 'm, bay'), storey=(3.6, 5.5, 'm, floor to floor'))

def arch_loop(w, y0, spring, rise, k=10):
    """Window outline with a segmental head."""
    R = (w * w / 4 + rise * rise) / (2 * rise)
    a = np.degrees(np.arcsin(w / 2 / R))
    return [(-w / 2, y0), (w / 2, y0)] + arc_pts((0, spring + rise - R), R, 90 - a, 90 + a, k), R, a

def steel_window(m, w, y0, spring, rise, z, r, cols=5, rows=6, lod=0, broken=.06):
    """Industrial glazing: T-bar muntins, putty lines, tilting centre vent, odd replaced panes."""
    lp, R, a = arch_loop(w, y0, spring, rise, 10 if lod == 0 else 5)
    lp = np.array(lp)
    cy = spring + rise - R
    top = lambda x: cy + np.sqrt(np.maximum(R * R - x * x, 0))
    m.plate(lp, .008, (0, 0, z - .02), b=0, mat='millglass', back=False)
    if lod < 2:
        inner = lp + (np.array([0, (y0 + spring) / 2]) - lp) * np.array([.055, .035])
        m.plate(lp, .05, (0, 0, z), [inner], .006, 'windowpaint', back=False)
    xs = np.linspace(-w / 2, w / 2, cols + 1)
    ys = np.linspace(y0, spring + rise * .4, rows + 1)
    for x in xs[1:-1]:
        m.box((.030, top(x) - y0 - .02, .034), (x, (top(x) + y0) / 2, z), .004 if lod == 0 else 0, 'windowpaint', skip='z-')
    for i, y in enumerate(ys[1:-1]):
        hw = w / 2 if y < spring else np.sqrt(max(R * R - (y - cy) ** 2, 0))
        m.box((hw * 2, .055 if i in (1, 3) else .028, .036), (0, y, z + .001), .004 if lod == 0 else 0, 'windowpaint', skip='z-')
    if lod < 2:
        for i in range(cols):
            for j in range(rows):
                if ys[j + 1] > spring:
                    continue
                q = r.random()
                c = ((xs[i] + xs[i + 1]) / 2, (ys[j] + ys[j + 1]) / 2)
                s = (xs[1] - xs[0] - .03, ys[1] - ys[0] - .03)
                if q < broken:
                    m.box((*s, .012), (*c, z - .008), .001 if lod == 0 else 0, ['plywood', 'void', 'paintedpane'][int(q / broken * 3)])

def voussoirs(m, w, spring, rise, z, n=19, h=.225, proud=.018):
    _, R, a = arch_loop(w, 0, spring, rise)
    a += .6
    cy = spring + rise - R
    for i in range(n):
        t0, t1 = (np.radians(90 + a - 2 * a * (i + g) / n) for g in (.045, .955))
        p = [(rr * np.cos(t), cy + rr * np.sin(t)) for rr, t in ((R, t0), (R, t1), (R + h, t1), (R + h, t0))]
        m.prism(p, .10, (0, 0, z + proud - .05), .005, 'brickarch')

@generator('buildings', lods=3, kind=(('window', 'ac', 'bricked'), 'what became of the opening'), **SIZE, **{**WALL, 'stage': 'open'})
def bay_upper(lod=0, seed=0, kind='window', width=BAY, storey=STOREY):
    """One bay of an upper mill storey: segmental-headed window with voussoirs, or one of the things done to it since."""
    m = Mesh(seed)
    r = np.random.default_rng(seed)
    w, y0, sp, rise = width - 1.95, .95, storey - 1.25, .42
    lp, *_ = arch_loop(w, y0, sp, rise, 12 if lod == 0 else 6)
    m.plate([(-width / 2, 0), (width / 2, 0), (width / 2, storey), (-width / 2, storey)], .30, (0, 0, -.15), [lp], .004, 'brick', back=False)
    m.box((w + .30, .13, .40), (0, y0 - .055, -.12), .012, 'stonetrim')
    if lod < 2:
        voussoirs(m, w, sp, rise, 0)
    if kind == 'bricked':
        m.plate(lp, .08, (0, 0, -.13), b=0, mat='brickinfill', back=False)
        m.box((.42, .42, .05), (.5, 1.9, -.08), .01, 'galvold')
        for k in range(6):
            m.box((.38, .012, .03), (.5, 1.74 + k * .062, -.05), .002, 'galvold', rot('x', 35))
    else:
        steel_window(m, w - .02, y0 + .01, sp, rise, -.20, r, lod=lod)
        if kind == 'ac' and lod < 2:
            m.box((.95, .66, .42), (-.55, .95 + .36, .08), .02, 'acbox')
            m.lathe([(.25, 0), (.27, .012), (.25, .02)], 24, (-.70, 1.31, .29), rot('x', 90), 'acbox', smooth=80)
            m.cyl(.24, .008, (-.70, 1.31, .293), None, .002, 24, 'void', axis='z')
            for k in range(5):
                q = .23 * np.sqrt(1 - ((k - 2) / 2.6) ** 2)
                m.box((q * 2, .006, .008), (-.70, 1.31 + (k - 2) * .088, .302), 0, 'galv')
            for x in (-.9, -.2):
                m.bar((x, .93, -.05), (x, .93, .30), .03, .03, .003, 'galvold')
                m.bar((x, .62, .0), (x, .92, .28), .025, .025, .003, 'galvold')
            m.tube(spline([(-.08, 1.2, .1), (.02, 1.1, .06), (.03, .5, .03), (.03, 0, .03)], 5), .018, 7, 'rubberhose')
    return m

@generator('buildings', ao=.6, refine=.9, stage='wall', storey=SIZE['storey'])
def pilaster(storey=STOREY):
    """Shared between bays: brick pier with offsets, one storey high."""
    m = Mesh(4)
    m.box((.68, storey, .20), (0, storey / 2, .08), .006, 'brick', skip='y+ y- z-')
    return m

@generator('buildings', ao=.6, refine=.9, stage='wall', width=SIZE['width'])
def band(width=BAY):
    """Stone string course between storeys, with a block over the pilaster."""
    m = Mesh(5)
    m.box((width, .20, .30), (0, -.02, .02), .012, 'stonetrim', skip='x+ x-')
    m.box((width, .07, .36), (0, .115, .02), .012, 'stonetrim', skip='x+ x-')
    m.box((.76, .33, .34), (-width / 2, .0, .08), .012, 'stonetrim')
    return m

@generator('buildings', lods=3, ao=.6, refine=.9, stage='open', width=SIZE['width'])
def cornice(lod=0, width=BAY):
    """Corbelled brick head, stone coping and parapet over one bay."""
    m = Mesh(6)
    for i, (h, d) in enumerate(((.15, .05), (.15, .10), (.075, .16))):
        m.box((width, h, d + .1), (0, sum((.15, .15, .075)[:i]) + h / 2, d / 2 - .05), .004, 'brick', skip='x+ x-')
    if lod < 2:
        for x in np.arange(-width / 2 + .1125, width / 2, .225):
            m.box((.1025, .15, .20), (x, .46, .09), .005, 'brick')
    m.box((width, .15, .24), (0, .46, 0), .004, 'brick', skip='x+ x-')
    m.box((width, .16, .50), (0, .615, .08), .016, 'stonetrim', skip='x+ x-')
    m.box((width, .72, .32), (0, 1.05, -.08), .004, 'brick', skip='x+ x-')
    m.box((width, .10, .46), (0, 1.46, -.08), .014, 'stonetrim', skip='x+ x-')
    m.box((width, .20, 12.0), (0, .55, -6.2), 0, 'roofing', skip='x+ x-')
    return m

@generator('buildings', lods=2, ao=.6, refine=1.0, stage='open', depth=(6, 20, 'm'))
def gable_end(lod=0, depth=12.4, storey=STOREY):
    """Blind end wall of the mill: piers, bricked-up arches, stone courses, parapet. Faces +z, centred, from the ground to the roof edge."""
    m = Mesh(7)
    W, H = depth, 3 * storey + 1.64
    n = max(2, int(round(W / 4.1)))
    b = W / n
    holes = []
    for f in range(3):
        for i in range(n):
            x, y0 = -W / 2 + (i + .5) * b, f * storey + (1.2 if f else .9)
            lp, *_ = arch_loop(b - 1.5, y0, y0 + 1.55, .42, 9 if lod == 0 else 4)
            holes.append([(x + p, q) for p, q in lp])
    m.plate([(-W / 2, 0), (W / 2, 0), (W / 2, H), (-W / 2, H)], .30, (0, 0, -.15), holes, .004, 'brick', back=False)
    for f in range(3):
        for i in range(n):
            x, y0 = -W / 2 + (i + .5) * b, f * storey + (1.2 if f else .9)
            m.box((b - 1.4, 2.2, .04), (x, y0 + 1.0, -.17), 0, 'brickinfill')
            m.box((b - 1.3, .12, .22), (x, y0 - .05, .02), .012, 'stonetrim')
    for i in range(n + 1):
        x = np.clip(-W / 2 + i * b, -W / 2 + .30, W / 2 - .30)
        m.box((.60, H - 1.4, .18), (x, (H - 1.4) / 2, .07), .006, 'brick')
    for f in (1, 2, 3):
        m.box((W, .20, .30), (0, f * storey - .02, .02), .012, 'stonetrim')
        m.box((W, .07, .36), (0, f * storey + .115, .02), .012, 'stonetrim')
    m.box((W + .1, .10, .46), (0, H - .02, -.08), .014, 'stonetrim')
    m.cyl(.055, H - 1.0, (W / 2 - .85, (H - 1.0) / 2, .22), None, .003, 12, 'escapeiron')
    return m

@generator('buildings', lods=3, kind=(('dock', 'window'), 'opening'), **SIZE, **{**WALL, 'stage': 'open'})
def bay_ground(lod=0, seed=0, kind='dock', width=BAY, storey=STOREY):
    """Ground storey of the same mill: loading dock with roller shutter, or a barred window."""
    m = Mesh(seed)
    r = np.random.default_rng(seed)
    out = [(-width / 2, 0), (width / 2, 0), (width / 2, storey), (-width / 2, storey)]
    if kind == 'dock':
        w, y0, y1 = width - 1.5, .02, storey - 1.05
        hole = [(-w / 2, y0), (w / 2, y0), (w / 2, y1), (-w / 2, y1)]
        m.plate(out, .30, (0, 0, -.15), [hole], .004, 'brick', back=False)
        # Rolled lintel with bolts, steel jamb guards, shutter with curtain and bottom rail.
        m.prism(channel(.10, .30, .014), w + .7, (0, y1 + .13, -.06), .004, 'rustysteel', rot('y', -90))
        if lod == 0:
            for x in np.linspace(-w / 2 - .1, w / 2 + .1, 9):
                m.bolt((x, y1 + .13, -.045), (0, 0, 1), .022, 'castrust', False)
        for s in (-1, 1):
            m.prism(angle(.10, .10, .010), 1.5, (s * (w / 2 + .012), .76, .012), .002, 'yellowpaint', rot('x', -90) @ (np.eye(3) if s < 0 else rot('z', 90)))
            m.box((.08, y1 - y0, .10), (s * (w / 2 - .04), (y0 + y1) / 2, -.16), .005, 'galvold')
        n = 34
        pr = []
        for i in range(n):
            y = y0 + .10 + (y1 - y0 - .1) * i / n
            q = (y1 - y0 - .1) / n
            pr += [(y, -.012), (y + q * .25, 0), (y + q * .75, 0), (y + q * .95, -.012)]
        m.push((0, 0, -.19))
        m.prism([(a, b) for a, b in pr][::-1], w - .1, (0, 0, 0), .001, 'shutter', np.array([[0, 0, 1.], [1, 0, 0], [0, 1, 0]]), closed=False, caps=False, smooth=20)
        m.pop()
        m.box((w - .1, .10, .05), (0, y0 + .05, -.185), .008, 'galvold')
        if lod < 2:
            with m.push((-.05, 1.75, -.1835)):
                text(m, 'BAY ' + str(3 + seed % 6), .34, (0, 0, 0))
            # Gooseneck lamp.
            m.cyl(.06, .03, (0, y1 + .65, .015), None, .004, 16, 'windowpaint', axis='z')
            m.tube(spline([(0, y1 + .65, .02), (0, y1 + .77, .20), (0, y1 + .80, .45), (0, y1 + .71, .62), (0, y1 + .63, .64)], 6), .016, 8, 'windowpaint')
            m.lathe([(.04, .10), (.07, .08), (.21, -.02), (.215, -.03), (.205, -.03), (.065, .065), (0, .07)], 26, (0, y1 + .53, .64), mat='windowpaint', smooth=45)
            m.lathe([(0, -.055), (.03, -.045), (.042, -.012), (.03, .03), (.02, .05)], 14, (0, y1 + .55, .64), mat='sodium', smooth=80)
    else:
        w, sp, rise = width - 1.95, storey - 1.25, .42
        lp, *_ = arch_loop(w, 1.05, sp, rise, 12 if lod == 0 else 6)
        m.plate(out, .30, (0, 0, -.15), [lp], .004, 'brick', back=False)
        m.box((w + .30, .13, .40), (0, .995, -.12), .012, 'stonetrim')
        if lod < 2:
            voussoirs(m, w, sp, rise, 0)
        steel_window(m, w - .02, 1.06, sp, rise, -.20, r, lod=lod, broken=.16)
        if lod < 2:
            # Welded security mesh frame.
            for x in np.linspace(-w / 2 + .075, w / 2 - .075, 13):
                m.box((.010, 1.95, .010), (x, 2.05, -.03), 0, 'galvold')
            for y in np.linspace(1.12, 2.98, 6):
                m.box((w - .05, .012, .012), (0, y, -.022), 0, 'galvold')
    # Plinth.
    for x0, x1 in (((-width / 2, .75 - width / 2), (width / 2 - .75, width / 2)) if kind == 'dock' else ((-width / 2, width / 2),)):
        m.box((x1 - x0, .62, .12), ((x0 + x1) / 2, .31, .05), .012, 'concrete')
        m.box((x1 - x0, .05, .15), ((x0 + x1) / 2, .645, .045), .010, 'stonetrim')
    return m

@generator('buildings', lods=2, ao=.6, refine=.9, stage='wall', storey=SIZE['storey'])
def downpipe(lod=0, storey=STOREY):
    """One storey of cast-iron rainwater pipe with sockets and holderbats."""
    m = Mesh(7)
    H = storey
    m.cyl(.055, H, (0, H / 2, .12), None, 0, 14, 'windowpaint', caps=False)
    for y in (.05, H / 2 - .25, H - .55):
        m.lathe([(.055, 0), (.072, .005), (.072, .08), (.055, .085)], 14, (0, y, .12), mat='windowpaint')
        m.box((.20, .035, .02), (0, y + .04, .035), .004, 'windowpaint')
        if lod == 0:
            for x in (-.08, .08):
                m.bolt((x, y + .04, .045), (0, 0, 1), .012, 'castrust', False)
    return m

@generator('buildings', lods=2, ao=.6, refine=.9, stage='wall', storey=SIZE['storey'], width=(3.2, 6, 'm, landing'))
def fire_escape(lod=0, storey=STOREY, width=3.6):
    """Landing and one flight, repeating per storey."""
    m = Mesh(8)
    W, D = width, 1.05
    grating(m, (W, D), (0, .72, D / 2 + .06), pitch=.08 if lod else .04, mat='escapeiron')
    for z in (.08, D + .04):
        m.prism(channel(.05, .12, .008), W, (0, .67, z), .002, 'escapeiron', rot('y', 90))
    for x in (-W / 2 + .1, 0, W / 2 - .1):
        m.bar((x, .02, .03), (x, .62, D), .035, .035, .003, 'escapeiron')
        m.bar((x, .64, .02), (x, .64, D + .05), .04, .05, .003, 'escapeiron')
    zr = D + .07
    for y in (1.25, 1.75):
        m.tube([(-W / 2, .72 + y - .72, .06), (-W / 2, y, zr), (W / 2, y, zr), (W / 2, y, .06)], .018, 7, 'escapeiron')
    for x in np.linspace(-W / 2, W / 2, 25 if lod == 0 else 9):
        m.box((.012, 1.05, .012), (x, 1.24, zr), 0, 'escapeiron')
    for z in np.linspace(.1, zr, 7)[:-1]:
        for x in (-W / 2, W / 2):
            m.box((.012, 1.05, .012), (x, 1.24, z), 0, 'escapeiron')
    a, b = np.array([-1.35, .74, .78]), np.array([1.15, storey + .70, .78])
    for z in (-.30, .30):
        m.bar(a + (0, 0, z), b + (0, 0, z), .010, .16, .002, 'escapeiron')
        m.rod(a + (0, .9, z), b + (0, .9, z), .017, 7, 'escapeiron')
        for t in np.linspace(.05, .95, 5):
            q = a + (b - a) * t + (0, 0, z)
            m.rod(q, q + (0, .9, 0), .012, 6, 'escapeiron', caps=False)
    for i in range(17):
        q = a + (b - a) * ((i + .5) / 17)
        m.box((.20, .018, .58), q, .002, 'escapeiron')
    return m

# -- city fabric ---------------------------------------------------------------------------------------------------
def room_grid(m, x0, pitch, storey):
    """Vertex data for city glazing: where the window grid starts and how big a cell is, for the interior shader."""
    R, t = m.stack[-1]
    n = R @ np.array([0, 0, 1.0])
    s = np.array([n[2], 0, -n[0]]) @ (R @ np.array([x0, 0, 0.0]) + t)
    return (-1, (s / pitch) % 1, pitch / 8, storey / 8)

@generator('buildings', lods=2, ao=.8, width=(10, 40, 'm'), depth=(8, 40, 'm'), floors=(1, 40, 'above the ground floor'),
           style=(('stone', 'office', 'brick', 'slab'), 'construction and period'))
def city_building(lod=0, seed=60, width=21, depth=15, floors=6, style='stone'):
    """Free-standing block with all four elevations. Front faces +Z, footprint centred on x, front at z=0."""
    m = Mesh(seed)
    W, D = width, depth
    r = np.random.default_rng(seed)
    fh = {'stone': 3.7, 'office': 3.6, 'brick': 3.2, 'slab': 3.1}[style]
    base = 5.0
    H = base + floors * fh
    wall = {'stone': 'ashlar', 'office': 'curtainpanel', 'brick': 'citybrick', 'slab': 'renderwall'}[style]
    b = .010 if lod == 0 else 0
    pitch = {'stone': 2.6, 'office': 1.8, 'brick': 2.4, 'slab': 2.9}[style]

    def elevation(L, R, off, front, main):
        """main: front and back run through to the corners, the two sides butt against them."""
        m.push(off, R)

        def course(y, h, z0, z1, bev, mat, skip=''):
            """Horizontal course from depth z0 to z1, returned round the corner without sharing a plane with its neighbour."""
            m.box((L + 2 * (z1 if main else z0), h, z1 - z0), (0, y, (z0 + z1) / 2), bev, mat, skip=skip + ('' if main else ' x- x+'))
        n = max(2, int(round((L - 1.2) / pitch)))
        p = (L - 1.2) / n
        xs = -L / 2 + .6 + p * (np.arange(n) + .5)
        # Ground floor: shopfronts or rusticated base.
        m.box((L, base, .30), (0, base / 2, -.35), 0, 'groundglass' if front else wall, skip='z- x- x+ y- y+')
        for x in np.concatenate([[-L / 2 + .3], xs[:-1:2] + p / 2 if front else [], [L / 2 - .3]]):
            m.box((.62, base, .5), (x, base / 2, -.05), b * 2, wall, skip='y- y+ z-')
            if front and lod == 0:
                m.box((.72, .5, .56), (x, .25, -.03), .02, 'granite')
        course(base - .1, .55, -.30, .30, .03 if lod == 0 else 0, 'stonetrim' if style != 'office' else wall)
        if front and lod == 0:
            for i, x in enumerate(xs[::2]):
                if r.random() < .55:
                    # Canvas awning.
                    q = p * 1.5
                    m.prism([(0, 0), (1.15, -.62), (1.15, -.80), (1.13, -.80), (1.13, -.63), (0, -.03)], q, (x + p / 2, base - 1.24, .12), .004, 'awning', rot('y', -90))
        if front:
            # Shopfronts between the base piers: fascia board, transom light, mullions, stall riser, recessed door.
            names = ['TOOLS', 'CAFE', 'RADIO', 'PRINT', 'NOODLES', 'KEYS', 'TAILOR', 'HARDWARE', 'BOOKS', 'BAKERY']
            c = np.concatenate([[-L / 2 + .3], xs[:-1:2] + p / 2, [L / 2 - .3]])
            for i, (xa, xb) in enumerate(zip(c[:-1], c[1:])):
                w, x = xb - xa - .62, (xa + xb) / 2
                if w < .6:
                    continue
                m.box((w, .86, .10), (x, base - .80, -.02), .012 if lod == 0 else 0, ['signblue', 'girderpaint', 'canopysteel', 'windowpaint'][int(r.integers(4))], skip='z- x- x+')
                m.box((w, .10, .16), (x, 2.72, -.14), 0, 'windowpaint', skip='z- x- x+')
                m.box((w, .52, .15), (x, .26, -.14), 0, 'windowpaint', skip='z- x- x+ y-')
                if lod == 0:
                    if w > 2 and r.random() < .8:
                        s = names[(i * 3 + seed) % len(names)]
                        text(m, s, min(.42, (w - .5) / (len(s) * .92)), (x, base - 1.0, .034), weight=1.2)
                    k = max(2, int(round(w / 1.15)))
                    for q in range(k + 1):
                        m.box((.07, base - 1.2, .12), (xa + .31 + .035 + (w - .07) * q / k, (base - 1.2) / 2, -.13), .006, 'windowpaint', skip='z- y- y+')
        if style in ('stone', 'brick', 'slab'):
            ww = p * {'stone': .50, 'brick': .46, 'slab': .60}[style]
            wh = fh * {'stone': .62, 'brick': .56, 'slab': .50}[style]
            rec = {'stone': .34, 'brick': .20, 'slab': .16}[style]
            for f in range(floors):
                y = base + f * fh
                yc = y + fh * .52
                # Wall as horizontal bands and piers around the openings; gives true recess depth.
                m.box((L, (yc - wh / 2) - y, .4), (0, (y + yc - wh / 2) / 2, -.20), 0, wall, skip='z- x- x+ y-')
                m.box((L, y + fh - (yc + wh / 2), .4), (0, (y + fh + yc + wh / 2) / 2, -.20), 0, wall, skip='z- x- x+ y+')
                for i in range(n + 1):
                    xa = -L / 2 if i == 0 else xs[i - 1] + ww / 2
                    xb = L / 2 if i == n else xs[i] - ww / 2
                    m.box((xb - xa, wh, .4), ((xa + xb) / 2, yc, -.20), 0, wall, skip='z- y+ y-' + (' x-' if i == 0 else ' x+' if i == n else ''))
                m.box((L - .8, wh, .02), (0, yc, -rec), 0, 'cityglass', skip='z- x- x+ y- y+', col=room_grid(m, -L / 2 + .6, p, fh))
                if lod < 2:
                    for x in xs:
                        fr = 'windowpaint' if style == 'brick' else 'windowlight'
                        m.box((.05, wh, .05), (x, yc, -rec + .03), 0, fr, skip='z- y- y+')
                        m.box((ww, .06, .06), (x, yc + (.08 if style != 'slab' else .2), -rec + .03), 0, fr, skip='z- x- x+')
                        if lod == 0:
                            for s in (-1, 1):
                                m.box((.05, wh, .05), (x + s * (ww / 2 - .025), yc, -rec + .03), 0, fr, skip='z- y- y+')
                                m.box((ww, .05, .042), (x, yc + s * (wh / 2 - .025), -rec + .03), 0, fr, skip='z- x- x+')
                        m.box((ww + .22, .11, .30), (x, yc - wh / 2 - .05, -.02), b, 'stonetrim')
                        if style == 'stone' and lod == 0:
                            for s in (-1, 1):
                                m.box((.17, wh + .1, .12), (x + s * (ww / 2 + .077), yc + .03, .02), .012, 'stonetrim')
                            m.box((ww + .56, .22, .22), (x, yc + wh / 2 + .15, .05), .02, 'stonetrim')
                            if f % 3 == 1:
                                m.box((ww + .70, .08, .30), (x, yc + wh / 2 + .30, .09), .015, 'stonetrim')
                        if style == 'brick' and lod == 0:
                            m.box((ww + .24, .24, .05), (x, yc + wh / 2 + .11, .01), .008, 'stonetrim')
                        if style == 'slab' and front and (int(x * 3) + f) % 3 == 0:
                            m.box((p * .92, .12, 1.15), (x, y + .06, .55), .01, 'renderwall')
                            m.box((p * .92, .95, .05), (x, y + .62, 1.10), .01, 'balcony')
                            for s in (-1, 1):
                                m.box((.05, .95, 1.1), (x + s * p * .45, y + .62, .55), .01, 'balcony')
                if style == 'stone' and f in (0, floors - 2):
                    course(y + fh - .1, .26, -.13, .23, .02 if lod == 0 else 0, 'stonetrim')
        else:
            for f in range(floors):
                y = base + f * fh
                # The glass tucks in behind the panels above and below; a gap here is a slit right through the building.
                m.box((L - .3, fh * .655, .02), (0, y + fh * .6625, -.10), 0, 'cityglass', skip='z- x- x+ y- y+', col=room_grid(m, -L / 2 + .15, (L - .3) / n, fh))
                m.box((L, fh * .38, .22), (0, y + fh * .16, 0), b, wall, skip='z- x- x+')
                m.box((L, .06, .32), (0, y + fh * .36, .02), 0, 'alu', skip='z- x- x+')
            for x in -L / 2 + .15 + (L - .3) * np.arange(n + 1) / n:
                m.box((.09, floors * fh, .26), (x, base + floors * fh / 2, .04), 0, 'alu', skip='z- y- y+')
            for x in (-L / 2 + .3, L / 2 - .3):
                m.box((.62, floors * fh, .34), (x, base + floors * fh / 2, .02), 0, wall, skip='z- y- y+')
        # Head of the building.
        cd = {'stone': .75, 'brick': .40, 'office': .12, 'slab': .15}[style]
        course(H + .05, .30, -.5, cd, .03 if lod == 0 else 0, 'stonetrim' if style in ('stone', 'brick') else wall)
        if style in ('stone', 'brick') and lod == 0:
            for x in np.arange(-L / 2 + .2, L / 2, .62):
                m.box((.22, .30, cd * .7), (x, H - .22, cd * .35), .02, 'stonetrim')
        course(H + .6, 1.0, -.33, -.03, 0, wall, 'y-')
        course(H + 1.12, .10, -.40, .04, .01 if lod == 0 else 0, 'stonetrim' if style != 'office' else 'alu')
        m.pop()
    elevation(W, None, (0, 0, 0), True, True)
    elevation(W, rot('y', 180), (0, 0, -D), False, True)
    elevation(D, rot('y', 90), (W / 2, 0, -D / 2), False, False)
    elevation(D, rot('y', -90), (-W / 2, 0, -D / 2), False, False)
    m.box((W - .3, .2, D - .3), (0, H + .1, -D / 2), 0, 'roofing', skip='y-')
    if lod < 2:
        m.box((3.2, 2.8, 4.0), (W * .15, H + 1.5, -D * .55), .02, wall)
        for i in range(5):
            x, z = (r.random() - .5) * W * .75, -D * (.2 + .6 * r.random())
            s = .7 + r.random()
            m.box((1.4 * s, 1.0 * s, 1.1 * s), (x, H + .2 + .5 * s, z), .02, 'acbox')
        m.cyl(.05, 5, (-W * .2, H + 2.7, -D * .3), None, .01, 8, 'galvold')
        # Timber water tank on a steel frame.
        if style in ('brick', 'stone'):
            x, z = -W * .22, -D * .62
            for sx in (-1, 1):
                for sz in (-1, 1):
                    m.box((.16, 2.6, .16), (x + sx * 1.0, H + 1.4, z + sz * 1.0), .01, 'escapeiron')
            m.box((2.6, .18, 2.6), (x, H + 2.75, z), .01, 'escapeiron')
            m.cyl(1.35, 2.7, (x, H + 4.2, z), None, .02, 28, 'tankwood')
            for y in (3.1, 3.7, 4.3, 4.9, 5.4):
                m.lathe([(1.35, 0), (1.375, .01), (1.375, .04), (1.35, .05)], 28, (x, H + y, z), mat='escapeiron')
            m.lathe([(1.50, 0), (0, .85)], 28, (x, H + 5.55, z), mat='roofing')
    return m
