"""Steel-framed workshop. Its long side faces +Z; length runs along X."""
import numpy as np
from kit.mesh import *
from kit.parts import *
from kit.registry import generator
from kit.solid import block

UPX = np.array([[0, 0, 1.], [1, 0, 0], [0, 1, 0]])


def _lamp(m, x, y):
    """Swan-neck wall lamp."""
    m.cyl(.07, .03, (x, y, .02), None, .004, 16, 'lampiron', axis='z')
    m.tube(spline([(x, y, .02), (x, y + .14, .24), (x, y + .17, .54), (x, y + .07, .74), (x, y - .02, .76)], 6), .018, 8, 'lampiron')
    m.lathe([(.045, .12), (.08, .09), (.25, -.02), (.255, -.035), (.243, -.035), (.075, .07), (0, .08)], 28, (x, y - .13, .76), mat='lampiron', smooth=45)
    m.lathe([(0, -.06), (.035, -.05), (.048, -.012), (.034, .03), (.02, .05)], 14, (x, y - .11, .76), mat='sodium', smooth=80)


@generator('buildings', lods=(20, 55), ao=1.0, refine=.8, ground=0, stage='ground', length=(9, 36, 'm along the line'), depth=(6, 18, 'm'), eaves=(4, 8, 'm'), doors=(1, 3, 'sliding, on the long side'), name='lettering over the doors')
def workshop(seed=23, length=18.0, depth=10.0, eaves=5.4, doors=2, name='CARRIAGE & WAGON'):
    """Maintenance shed: brick dado, corrugated cladding, patent glazing, sliding doors on an overhead rail, ridge ventilator and flue."""
    m = Mesh(seed)
    r = np.random.default_rng(seed)
    L, D, H = length, depth, eaves
    ridge = H + D / 2 * .40
    DADO, DW, DH = 1.15, 3.9, 4.15
    n = int(round(L / 4.5))
    bay = L / n
    xs = -L / 2 + bay * (np.arange(n) + .5)
    door = set(np.linspace(0, n - 1, doors + 2).round().astype(int)[1:-1].tolist()) if doors < n - 1 else set(range(doors))
    # Frame: columns outside the dado line are what you see through the open door.
    for x in -L / 2 + bay * np.arange(n + 1):
        for z in (-.45, -D + .3):
            m.prism(I_beam(.20, .26, .014, .010), H, (np.clip(x, -L / 2 + .2, L / 2 - .2), H / 2, z), .003, 'girderpaint', rot('x', -90))
    m.box((L - .1, .16, D - .1), (0, -.06, -D / 2), .01, 'concrete')
    m.box((L - .3, H, .06), (0, H / 2, -D + .12), 0, 'shedsheet')
    # Travelling crane: a yellow bridge across the shed with its hoist.
    m.prism(I_beam(.22, .42, .02, .012), D - .9, (xs[min(door)] - .7, H - .55, -D / 2), .004, 'yellowpaint')
    m.box((.5, .42, .5), (xs[min(door)] - .7, H - .95, -D * .45), .04, 'yellowpaint')
    m.rod((xs[min(door)] - .7, H - 1.1, -D * .45), (xs[min(door)] - .7, 2.1, -D * .45), .012, 6, 'greasy')
    m.box((.16, .30, .10), (xs[min(door)] - .7, 2.0, -D * .45), .03, 'yellowpaint')
    for x in xs:
        m.box((1.5, .07, .16), (x, H - .35, -D * .35), .01, 'striplight')
    for x in np.arange(-L / 2 + 1.6, L / 2 - 1.5, 2.6):
        m.box((2.0, .06, .7), (x, .92, -D + .55), .008, 'palletwood')
        for s in (-.9, .9):
            m.box((.07, .9, .6), (x + s, .45, -D + .55), .006, 'cabinetgrey')
        m.box((.35 + r.random() * .4, .28, .4), (x + r.random() - .5, 1.09, -D + .5), .02, ('redvalve', 'cabinetgrey', 'drumblue')[r.integers(3)])
    # Long side.
    for i, x in enumerate(xs):
        if i in door:
            half = DW / 2
            for s in (-1, 1):
                w = bay / 2 - half
                m.box((w, DADO, .34), (x + s * (half + w / 2), DADO / 2, -.17), .008, 'brick', skip='z-')
                m.prism(channel(.09, .22, .012), DH, (x + s * half, DH / 2, -.10), .003, 'rustysteel', rot('x', -90) @ (np.eye(3) if s > 0 else rot('z', 180)))
                corrugated(m, w, H - DADO - .1, .20, .035, (x + s * (half + w / 2), (H + DADO) / 2 + .02, 0), None, 'shedsheet')
            corrugated(m, DW, H - DH - .22, .20, .035, (x, (H + DH) / 2 + .10, 0), None, 'shedsheet')
            m.prism(channel(.12, .20, .012), DW + .3, (x, DH + .10, -.02), .003, 'rustysteel', rot('y', -90))
        else:
            m.box((bay, DADO, .34), (x, DADO / 2, -.17), .008, 'brick', skip='z- x- x+')
            m.box((bay, .08, .42), (x, DADO + .04, -.15), .012, 'stonetrim')
            y0, y1 = 2.35, 4.15
            corrugated(m, bay, y0 - DADO - .12, .20, .035, (x, (y0 + DADO) / 2 + .02, 0), None, 'shedsheet')
            corrugated(m, bay, H - y1 - .08, .20, .035, (x, (H + y1) / 2 + .02, 0), None, 'shedsheet')
            # Patent glazing: full-height bars, wired glass, a lead flashing under the sill.
            m.box((bay, y1 - y0, .010), (x, (y0 + y1) / 2, -.05), 0, 'millglass')
            k = int(round(bay / .56))
            for j in range(k + 1):
                m.box((.032, y1 - y0, .05), (x - bay / 2 + bay * j / k, (y0 + y1) / 2, -.025), .005, 'windowpaint')
            for y, h in ((y0, .09), (y1, .07), ((y0 + y1) / 2, .035)):
                m.box((bay, h, .07), (x, y, -.02), .006, 'windowpaint')
            m.prism([(-.02, 0), (.09, -.05), (.09, -.065), (-.02, -.02)], bay, (x, y0 - .04, 0), .002, 'canopysheet', rot('y', 90) @ np.diag([-1., 1, 1]), caps=False)
    # Sliding leaves hang on one rail in front of the wall; one stands partly open, one is shut.
    lo, hi = xs[min(door)] - DW / 2 - 1.7, xs[max(door)] + DW / 2 + 1.7
    m.prism(channel(.09, .12, .010), hi - lo, ((lo + hi) / 2, DH + .30, .10), .003, 'rustysteel', rot('y', 90))
    for x in np.arange(lo + .3, hi, .9):
        m.box((.06, .22, .16), (x, DH + .36, .06), .004, 'rustysteel')
    for j, i in enumerate(sorted(door)):
        for s in (-1, 1):
            w = DW / 2 + .06
            shift = (.95 if s < 0 else .15) if j == 0 else .0
            _door_leaf(m, xs[i] + s * (w / 2 + shift), w, DH, .13 + .004 * s, s, wicket=s > 0, lettered=str(j + 1) if s < 0 else '')
        for s in (-1, 1):
            m.cyl(.10, 1.1, (xs[i] + s * (DW / 2 + .28), .53, .55), None, .03, 18, 'yellowpaint')
            m.cyl(.105, .12, (xs[i] + s * (DW / 2 + .28), .82, .55), None, .003, 18, 'decal_dark')
    # Gable ends: cladding cut to the roof line in strips, dado, louvre.
    for s in (-1, 1):
        R = rot('y', 90 * s)
        m.box((.34, DADO, D), (s * (L / 2 - .17), DADO / 2, -D / 2), .008, 'brick', skip='z- z+')
        k = int(round(D / .4))
        for j in range(k):
            z0, z1 = -D * j / k, -D * (j + 1) / k
            top = min(ridge - abs(z + D / 2) * .40 for z in (z0, z1)) - .02
            corrugated(m, D / k, top - DADO, .20, .035, (s * (L / 2 + .002), (top + DADO) / 2, (z0 + z1) / 2), R, 'shedsheet')
        for q in (-1, 1):
            a, b = np.array([s * (L / 2 + .06), ridge + .03, -D / 2]), np.array([s * (L / 2 + .06), H - .12, -D / 2 + q * (D / 2 + .30)])
            m.bar(a, b, .30, .035, .005, 'windowpaint', up=(s, 0, 0))
        with m.push((s * (L / 2 + .04), H + .55, -D / 2), R):
            m.plate(rrect(1.3, 1.0, .02, 1), .06, (0, 0, 0), [rrect(1.16, .86, .01, 1)], .006, 'windowpaint')
            for y in np.linspace(-.38, .38, 9):
                m.box((1.18, .012, .10), (0, y, -.01), .002, 'canopysheet', rot('x', 35))
            m.box((1.18, .88, .01), (0, 0, -.05), 0, 'void')
    # Inside faces, seen through the open door.
    for s in (-1, 1):
        m.plate([(-D / 2 + .1, 0), (D / 2 - .1, 0), (D / 2 - .1, H - .1), (0, ridge - .14), (-D / 2 + .1, H - .1)], .02, (s * (L / 2 - .40), 0, -D / 2), b=0, mat='shedsheet', r=rot('y', -90 * s), back=False)
    for q in (-1, 1):
        a, b = np.array([0, ridge - .06, -D / 2]), np.array([0, H - .08, -D / 2 + q * D / 2])
        m.box((L - .3, .02, np.linalg.norm(b - a)), (a + b) / 2, 0, 'canopysheet', frame(b - a))
    # Roof: sheets run down the slope, every fourth one translucent; ridge ventilator, gutters, flue.
    slope = np.degrees(np.arctan(.40))
    run = (D / 2 + .34) / np.cos(np.radians(slope))
    for q in (-1, 1):
        Rr = (rot('x', slope) if q > 0 else rot('y', 180) @ rot('x', slope)) @ rot('x', -90)
        c = np.array([0, ridge + .05, -D / 2]) + np.array([0, -np.sin(np.radians(slope)), q * np.cos(np.radians(slope))]) * run / 2
        k = int(round(L / 1.0))
        for j in range(k):
            x = -L / 2 - .15 + (L + .3) * (j + .5) / k
            corrugated(m, (L + .3) / k, run, .167, .030, (x, *c[1:] + (0, .012 * (j % 2)) @ np.array([[0, 0], [1, 0]])), Rr, 'rooflight' if j % 4 == 2 else 'canopysheet')
        for t in (.12, .5, .88):
            p = np.array([ridge + .05, -D / 2]) + np.array([-np.sin(np.radians(slope)), q * np.cos(np.radians(slope))]) * run * t
            for x in np.arange(-L / 2, L / 2 + .01, .5):
                m.cyl(.014, .018, (x, p[0] + .01, p[1]), rot('x', q * slope), .003, 8, 'castrust')
        zg = -D / 2 + q * (D / 2 + .36)
        g = [(.075 * np.cos(a), .075 * np.sin(a)) for a in np.linspace(np.pi, 2 * np.pi, 9)]
        m.prism(g + [(x * .9, y * .9) for x, y in g[::-1]], L + .3, (0, H - .10, zg), .001, 'castgrey', rot('y', 90), smooth=50)
    for x in np.arange(-L / 2, L / 2 + .1, bay):
        m.box((.03, .02, .20), (x, H - .19, .30), .003, 'castgrey')
    for x in (-L / 2 + .25, L / 2 - .25):
        m.tube([(x, H - .16, .36), (x, H - .34, .34), (x, H - .52, .14), (x, H - .72, .08), (x, .28, .08), (x, .16, .12), (x, .10, .20)], .045, 12, 'castgrey')
        for y in (1.4, 3.1):
            m.lathe([(.047, -.03), (.056, -.028), (.056, .028), (.047, .03)], 14, (x, y, .08), mat='castgrey')
    m.box((L + .3, .05, .34), (0, ridge + .10, -D / 2), .02, 'canopysheet')
    vl = L * .55
    for q in (-1, 1):
        for y in np.linspace(.16, .52, 5):
            m.box((vl, .015, .16), (0, ridge + y, -D / 2 + q * .52), .003, 'canopysheet', rot('x', q * 40))
        m.box((vl + .3, .04, .82), (0, ridge + .74, -D / 2 + q * .36), .008, 'canopysheet', rot('x', q * 18))
    for s in (-1, 1):
        m.box((.04, .62, 1.05), (s * vl / 2, ridge + .36, -D / 2), .006, 'windowpaint')
    fx, fz = L * .36, -D * .32
    fy = ridge - abs(fz + D / 2) * .40
    m.lathe([(.17, -.1), (.17, 1.9), (.18, 1.9), (.18, 1.93), (.15, 1.93)], 22, (fx, fy, fz), mat='rustysteel', col=(-1, .5, -1, 0))
    m.lathe([(0, .30), (.30, .02), (.31, 0), (.29, 0), (0, .25)], 22, (fx, fy + 2.05, fz), mat='rustysteel')
    m.lathe([(.36, .0), (.20, .16), (.17, .17)], 22, (fx, fy - .04, fz), mat='canopysheet')
    for a in (30, 150, 270):
        m.rod((fx + .17 * np.cos(np.radians(a)), fy + 1.88, fz + .17 * np.sin(np.radians(a))), (fx + .24 * np.cos(np.radians(a)), fy + 2.09, fz + .24 * np.sin(np.radians(a))), .008, 6, 'rustysteel')
    # Name board, lamps, switch box and conduit.
    cx = (xs[min(door)] + xs[max(door)]) / 2
    w = len(name) * .235 + .5
    with m.push((cx, (H + DH) / 2 + .24, .075)):
        m.box((w, .46, .03), (0, 0, 0), .006, 'signblue')
        text(m, name.replace('&', '+'), .26, (0, -.13, .0165), spacing=1.25)
        for s in (-1, 1):
            m.box((.05, .40, .07), (s * w * .4, 0, -.04), .004, 'rustysteel')
    for x in (xs[min(door)] - DW / 2 - .1, xs[max(door)] + DW / 2 + .1):
        _lamp(m, x, H - .42)
    x = xs[max(door)] + DW / 2 + .62
    m.box((.42, .60, .16), (x, 1.75, .10), .014, 'cabinetgrey')
    m.box((.10, .13, .02), (x + .08, 1.86, .19), .002, 'yellowpaint')
    m.tube([(x - .1, 2.05, .08), (x - .1, H - .3, .08)], .013, 8, 'galvold')
    return m


def _door_leaf(m, x, w, h, z, s, wicket, lettered):
    """Ledged steel leaf: frame, ribbed sheet, diagonal brace, rollers, kick plate; one carries a wicket door."""
    p = 'sheddoor'
    y0 = .06
    with m.push((x, 0, z)):
        corrugated(m, w - .10, h - y0 - .1, .14, .018, (0, (h + y0) / 2, .004), None, p)
        for q in (-1, 1):
            m.box((.09, h - y0, .055), (q * (w / 2 - .045), (h + y0) / 2, .01), .006, p)
        for y in (y0 + .055, 1.45, h - .055):
            m.box((w - .18, .11, .05), (0, y, .011), .006, p)
        m.box((w - .02, .42, .006), (0, y0 + .24, .040), .002, 'rustysteel', col=(-1, .6, -1, 0))
        m.bar((-w / 2 + .09, 1.52, .016), (w / 2 - .09, h - .13, .016), .07, .035, .004, p, up=(0, 0, 1))
        for q in (-.32, .32):
            m.box((.10, .26, .012), (q * w, h + .10, -.012), .003, 'rustysteel')
            m.cyl(.055, .03, (q * w, h + .20, -.02), None, .004, 18, 'greasy', axis='z')
        m.tube(fillet_handle(-s * (w / 2 - .17), 1.15), .013, 8, 'galvold')
        text(m, lettered, .72, (0, 2.45, .034), weight=1.15)
        if wicket:
            m.plate(rrect(.84, 1.98, .03, 2), .012, (0, y0 + 1.08, .036), [rrect(.78, 1.92, .02, 2)], .003, 'rustysteel')
            m.box((.77, 1.90, .02), (0, y0 + 1.08, .030), .004, p)
            m.box((.05, .16, .03), (.31 * s, 1.08, .052), .006, 'galvold')
            m.box((.44, .30, .006), (0, 1.62, .043), .002, 'plate_white')
            text(m, 'NO ENTRY', .055, (0, 1.65, .047), mat='decal_dark')
            text(m, 'STAFF ONLY', .040, (0, 1.55, .047), mat='decal_dark')


def fillet_handle(x, y):
    return spline([(x, y - .16, .03), (x, y - .15, .09), (x, y, .10), (x, y + .15, .09), (x, y + .16, .03)], 5)
