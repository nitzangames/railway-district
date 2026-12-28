"""Rolling stock. All vehicles are centred on X=0, Z=0 with Y=0 at rail level."""
import numpy as np
from kit.mesh import *
from kit.parts import *
from kit.registry import generator


def underframe(m, L, w=2.5, y=1.02, lod=0, pivots=None):
    """Channel sole bars, headstocks, cross members, buffers and drawgear."""
    g = dict(col=(-1, .35, -1, 0))
    for s in (-1, 1):
        ch = [(a * -s, b) for a, b in channel(.09, .30, .014)]
        m.prism(ch, L - .04, (s * w / 2, y, 0), .004, 'underframe', **g)
    for s in (-1, 1):
        m.box((w + .10, .34, .05), (0, y, s * (L / 2 - .025)), .008, 'underframe', **g)
        m.box((.9, .46, .02), (0, y - .02, s * (L / 2 + .008)), .004, 'underframe', **g)
        for x in (-.875, .875):
            buffer(m, (x, y + .02, s * L / 2), s, lod)
        drawgear(m, (0, y + .02, s * L / 2), s, lod)
    if lod < 2:
        n = int(L / 1.1)
        for i in range(1, n):
            m.box((w - .05, .16, .08), (0, y - .02, -L / 2 + i * L / n), .006, 'underframe', **g)
        for x in (-.32, .32):
            m.prism(I_beam(.16, .30, .014, .010), L - .1, (x, y - .01, 0), .003, 'underframe', **g)


def bogies(m, dz, lod):
    b = Mesh(77)
    freight_bogie(b, lod)
    for s in (-1, 1):
        m.merge(b, (0, 0, s * dz))


VEHICLE = dict(lods=3, stage='rail', ao=.32, ground=0, refine=.7)


@generator('vehicles', length=(9.5, 18, 'm over the headstocks'), diameter=(2.3, 3.0, 'm, barrel'), brand='lettering on the barrel', number='stencil on the ends',
           hazard='number on the orange panel', finish=(('slate', 'cream'), 'paint'), **VEHICLE)
def tank_wagon(lod=0, seed=1, length=13.4, diameter=2.92, brand='KORVAL', number='219-4', hazard='1202', finish='slate'):
    """Bogie tank wagon: welded barrel on saddles, crown walkway, valve gear, ladders, plates."""
    m = Mesh(seed)
    L, R = length, diameter / 2
    yc = 1.26 + R
    dz = L / 2 - 2.15
    underframe(m, L, 2.34, 1.02, lod)
    bogies(m, dz, lod)
    # Barrel: seven welded strakes with slightly proud weld beads, 2:1 dished ends.
    half = L / 2 - .55
    strakes = int(round(half / .88))
    walk = min(2.8, half - .9)
    seg = 56 if lod == 0 else (32 if lod == 1 else 18)
    dish = [(R * np.cos(a), half + .62 * np.sin(a)) for a in np.linspace(0, np.pi / 2, 9 if lod < 2 else 4)]
    prof = [(r, -z) for r, z in dish[::-1]]
    seams = np.linspace(-half, half, strakes + 1)
    for i, z in enumerate(seams):
        if lod < 2:
            prof += [(R, z - .012), (R + .005, z - .004), (R + .005, z + .004), (R, z + .012)]
    prof += dish
    prof = [prof[0]] + [b for a, b in zip(prof[:-1], prof[1:]) if np.hypot(b[0] - a[0], b[1] - a[1]) > 1e-4]
    with m.push((0, yc, 0), rot('x', 90)):
        k = len(dish)
        m.lathe(prof[:k], seg, mat='tankend', smooth=50)
        m.lathe(prof[k - 1:-k + 1], seg, mat='tankpaint', smooth=50)
        m.lathe(prof[-k:], seg, mat='tankend', smooth=50)
    if lod < 2:
        # Dished ends are pressed petals welded round a crown disc; plus the plates and stencils every end carries.
        on = lambda q, a, s, e=.002: (q * R * np.cos(a), yc + q * R * np.sin(a), s * (half + .62 * np.sqrt(max(1 - q * q, 0)) + e))
        for s in (-1, 1):
            ring = [on(.60, a, s) for a in np.linspace(0, 2 * np.pi, 41)]
            m.tube(ring, .007, 6, 'tankend', caps=False)
            for i in range(8):
                a = np.radians(22.5 + 45 * i)
                m.tube([on(q, a, s) for q in np.linspace(.60, .995, 9)], .006, 6, 'tankend', caps=False)
            f = None if s > 0 else rot('y', 180)
            zf = half + .62 * np.sqrt(1 - .42 ** 2)
            with m.push((0, yc, 0), f):
                # Hazard panel in a folded frame on stand-offs, data plate, inspection stencils.
                with m.push((.50, -.32, zf + .055), rot('y', 14)):
                    m.box((.44, .34, .006), (0, 0, 0), .001, 'plate_orange')
                    for y in (-.176, .176):
                        m.box((.47, .014, .022), (0, y, 0), .003, 'galv')
                    for x in (-.228, .228):
                        m.box((.014, .34, .018), (x, 0, 0), .003, 'galv')
                    for x in (-.17, .17):
                        m.rod((x, 0, -.10), (x, 0, 0), .010, 6, 'galv')
                    if lod < 2:
                        m.box((.44, .010, .002), (0, 0, .004), 0, 'decal_dark')
                        text(m, '30', .105, (0, .035, .0045), mat='decal_dark', weight=1.1)
                        text(m, hazard, .105, (0, -.135, .0045), mat='decal_dark', weight=1.1)
                with m.push((-.52, -.36, zf + .03), rot('y', -14)):
                    m.box((.30, .20, .005), (0, 0, 0), .001, 'plate_white')
                    if lod == 0:
                        for j, t in enumerate(('REV 04.19', '6.2 BAR', brand)):
                            text(m, t, .028, (0, .045 - j * .055, .0035), mat='decal_dark')
                if lod < 2:
                    text(m, number, .20, (0, .28, half + .62 + .004), weight=1.05)
                    text(m, 'NO NAKED LIGHTS', .062, (0, .10, half + .62 + .004))
    # Painted hazard band and lettering.
    with m.push((0, yc, 0), rot('x', 90)):
        m.lathe([(R + .0015, -.16), (R + .0015, .16)], seg, mat='tankband')
        for z in (-half + .10, half - .10):
            m.lathe([(R, -.045), (R + .012, -.045), (R + .012, .045), (R, .045)], seg, (0, z, 0), mat='tankpaint')
    if lod < 2:
        # Longitudinal weld seams alternate either side of the crown.
        for i in range(strakes):
            a = np.radians(90 + (14 if i % 2 else -14))
            m.box((.010, .006, seams[1] - seams[0] - .03), (R * np.cos(a), yc + R * np.sin(a), (seams[i] + seams[i + 1]) / 2), .002, 'tankpaint', rot('z', np.degrees(a) - 90))
    # Saddles and straps.
    for z in (-dz, dz):
        a = arc_pts((0, yc), R + .006, 218, 322, 14)
        m.prism(a + [(1.10, 1.17), (-1.10, 1.17)], .34, (0, 0, z), .008, 'underframe', col=(-1, .4, -1, 0))
        for d in (-.10, .10):
            b = arc_pts((0, yc), R + .003, -42, 222, 40 if lod == 0 else 20)
            c = arc_pts((0, yc), R + .016, 222, -42, 40 if lod == 0 else 20)
            if lod < 2:
                m.prism(b + c, .07, (0, 0, z + d), .002, 'tankpaint', caps=False)
    ty = yc + R
    if lod == 2:
        # From afar: what stands out against the sky, and lettering large enough to see. Without it, both would pop up as the wagon comes nearer.
        m.lathe([(.36, -.10), (.36, .20), (.42, .20), (.42, .25), (.20, .33), (0, .34)], 14, (0, ty, 0), mat='tankpaint', smooth=40)
        for x in (-.74, .74):
            m.box((.42, .02, 2 * walk), (x * .70, ty + .02, 0), 0, 'galv')
            for y in (.55, 1.02):
                m.rod((x, ty + y, -walk), (x, ty + y, walk), .017, 4, 'yellowpaint', caps=False)
            for z in np.linspace(-walk, walk, 5):
                m.rod((x, ty, z), (x, ty + 1.02, z), .017, 4, 'yellowpaint', caps=False)
        for s in (-1, 1):
            with m.push((0, yc, 0), None if s > 0 else rot('y', 180)):
                text(m, number, .20, (0, .28, half + .62 + .004), weight=1.05)
                m.box((.44, .34, .006), (.50, -.32, half + .62 * np.sqrt(1 - .42 ** 2) + .055), 0, 'plate_orange', rot('y', 14))
                m.box((.30, .20, .005), (-.52, -.36, half + .62 * np.sqrt(1 - .42 ** 2) + .03), 0, 'plate_white', rot('y', -14))
            q = [(s * (R + .10), 1.25)] + [(s * (R + .12) * np.cos(a), yc + (R + .12) * np.sin(a)) for a in np.radians([0, 20, 40, 58, 70])]
            for z in (-.21, .21):
                m.tube([(a, b, z) for a, b in q], .017, 4, 'yellowpaint')
            with m.push((s * (R + .004), yc + .02, (half - 2.55) * s), rot('y', 90 * s)):
                text(m, brand, .40, (0, .16, .0), weight=1.15)
                text(m, '33 80 7846 ' + number, .11, (0, -.10, 0))
        return _finish(m, finish)
    # Crown walkway with rails, dome and valve gear.
    for x in (-.52, .52):
        grating(m, (.42, 2 * walk), (x, ty + .02, 0), pitch=.06 if lod else .035)
        for z in np.linspace(.2 - walk, walk - .2, 5):
            m.bar((x - np.sign(x) * .1, ty - .16, z), (x + np.sign(x) * .18, ty + .0, z), .05, .008, .002, 'galv')
        xo = x + np.sign(x) * .22
        for y in (.55, 1.02):
            m.rod((xo, ty + y, -walk), (xo, ty + y, walk), .017, 8, 'yellowpaint')
        for z in np.linspace(-walk, walk, 5):
            m.rod((xo, ty, z), (xo, ty + 1.02, z), .017, 8, 'yellowpaint')
    m.lathe([(.36, -.10), (.36, .20), (.42, .20), (.42, .235), (.40, .25), (.40, .275), (.20, .33), (0, .34)], 32, (0, ty, 0), mat='tankpaint', smooth=40)
    for k in range(10 if lod == 0 else 0):
        a = k * np.pi / 5
        m.bolt((.39 * np.cos(a), ty + .262, .39 * np.sin(a)), (0, 1, 0), .022, 'castrust', stud=.02)
    for z in (-1.1, 1.0):
        m.cyl(.09, .24, (0, ty + .08, z), None, .01, 18, 'castgrey')
        m.cyl(.13, .025, (0, ty + .20, z), None, .004, 18, 'castgrey')
        m.lathe([(.075, 0), (.08, .008), (.075, .016)], 18, (0, ty + .30, z), mat='redvalve', smooth=80)
    # End ladders and side ladder.
    ladder(m, (.55, 1.10, L / 2 - .16), (.55, 3.6, L / 2 - .30), .40, .29)
    ladder(m, (-.55, 1.10, -L / 2 + .16), (-.55, 3.6, -L / 2 + .30), .40, .29)
    for s in (-1, 1):
        p = [(s * (R + .10), 1.25, .0), (s * (R + .12), yc, 0)] + [(s * (R + .12) * np.cos(a), yc + (R + .12) * np.sin(a), 0) for a in np.radians([20, 40, 58, 70])]
        for dz_ in (-.21, .21):
            m.tube(spline([(a, b, dz_) for a, b, _ in p], 4), .017, 8, 'yellowpaint')
        for k in range(9):
            y = 1.45 + k * .28
            if y < yc:
                x = s * (R + .115)
            else:
                a = np.arcsin(min((y - yc) / (R + .12), .98))
                x = s * (R + .12) * np.cos(a)
            m.rod((x, y, -.21), (x, y, .21), .013, 6, 'yellowpaint', caps=False)
        # Step boards.
        m.box((.26, .03, .5), (s * 1.22, .62, 0), .004, 'galv')
        for z in (-.2, .2):
            m.bar((s * 1.16, .62, z), (s * 1.16, .90, z), .04, .01, .002, 'underframe', up=(1, 0, 0))
    # Bottom discharge, brake reservoir, handwheel.
    m.cyl(.11, .5, (0, 1.10, 0), None, .01, 18, 'castgrey')
    m.cyl(.075, 2.4, (0, .84, 0), None, .01, 16, 'tankpaint', axis='x')
    for s in (-1, 1):
        m.cyl(.12, .05, (s * 1.20, .84, 0), None, .008, 18, 'castgrey', axis='x')
        m.cyl(.135, .03, (s * 1.24, .84, 0), None, .004, 18, 'redvalve', axis='x')
    m.cyl(.17, 1.0, (.55, .72, 1.9), None, .05, 20, 'underframe', axis='z', col=(-1, .5, -1, 0))
    m.cyl(.14, .5, (-.5, .70, 1.7), None, .03, 20, 'underframe', axis='z', col=(-1, .5, -1, 0))
    for s in (-1, 1):
        x = s * 1.235
        m.lathe([(.19, -.012), (.205, 0), (.19, .012), (.175, 0)], 20, (x, .82, -2.2), rot('z', 90), 'redvalve', smooth=80)
        for k in range(3):
            a = np.radians(k * 120)
            m.rod((x, .82, -2.2), (x, .82 + .185 * np.sin(a), -2.2 + .185 * np.cos(a)), .010, 6, 'redvalve', caps=False)
        # Plates and stencils on the barrel flank.
        Rr = rot('y', 90 * s)
        for z, w, h, mt in ((1.25 - half, .42, .30, 'plate_orange'), (1.8 - half, .30, .30, 'plate_white')):
            m.box((w, h, .006), (s * (R + .012), yc - .08, z * s), .001, mt, Rr)
            for q in (-1, 1):
                m.bar((s * (R - .02), yc - .08 + q * h * .52, z * s - w / 2), (s * (R - .02), yc - .08 + q * h * .52, z * s + w / 2), .05, .012, .002, 'underframe')
        with m.push((s * (R + .004), yc + .02, (half - 2.55) * s), Rr):
            for dx, line, h in ((0, brand, .40),):
                text(m, line, h, (dx, .16, .0), weight=1.15)
            text(m, '33 80 7846 ' + number, .11, (0, -.10, 0))
            text(m, f'MAX {int(3.0 * half * R * R / 1.25)} 000 L' if (length, diameter) != (13.4, 2.92) else 'MAX 63 000 L', .09, (0, -.28, 0))
    return m


def _finish(m, finish):
    """Repaint: the barrel has its own materials per colour, since dark and pale paint do not weather alike."""
    if finish != 'slate':
        for p in m.parts:
            p['mat'] = {'tankpaint': 'tank' + finish, 'tankend': 'tankend' + finish}.get(p['mat'], p['mat'])
    return m


def container(m, z0, lod=0, L=12.19):
    """ISO container: corrugated panels, corner posts and castings, full door gear on the -Z end."""
    W, H = 2.438, 2.591
    y0 = 0
    p = 'container'
    post = .16
    for sx in (-1, 1):
        for sz in (-1, 1):
            m.box((post * .6, H - .24, post), (sx * (W / 2 - post * .3), H / 2, z0 + sz * (L / 2 - post / 2)), .012, p)
            for y in (.059, H - .059):
                m.box((.162, .118, .178), (sx * (W / 2 - .078), y, z0 + sz * (L / 2 - .086)), .014, p, col=(-1, .5, -1, 0))
                if lod == 0:
                    # Twist-lock apertures read as dark slots.
                    m.box((.004, .062, .095), (sx * (W / 2 + .002), y, z0 + sz * (L / 2 - .086)), .001, 'void')
                    m.box((.075, .062, .004), (sx * (W / 2 - .078), y, z0 + sz * (L / 2 + .002)), .001, 'void')
        m.box((.06, .07, L - .34), (sx * (W / 2 - .03), H - .035, z0), .008, p)
        m.box((.05, .16, L - .34), (sx * (W / 2 - .025), .10, z0), .008, p)
        corrugated(m, L - .32, H - .25, .278, .036, (sx * (W / 2 - .012), H / 2 + .055, z0), rot('y', 90 * sx), p)
    # Roof with shallow transverse corrugation, and front wall.
    if lod < 2:
        corrugated(m, L - .32, W - .10, .209, .020, (0, H - .012, z0), rot('y', 90) @ rot('x', -90), p, flats=.3)
    else:
        m.box((W - .1, .02, L - .3), (0, H - .02, z0), 0, p)
    corrugated(m, W - .2, H - .25, .25, .045, (0, H / 2, z0 + L / 2 - .02), None, p)
    m.box((W - .2, .12, .10), (0, H - .06, z0 + L / 2 - .05), .008, p)
    m.box((W - .2, .16, .10), (0, .08, z0 + L / 2 - .05), .008, p)
    # Doors.
    zd = z0 - L / 2
    m.box((W - .2, .11, .10), (0, H - .055, zd + .05), .008, p)
    m.box((W - .2, .13, .10), (0, .065, zd + .05), .008, p)
    for s in (-1, 1):
        cx = s * (W / 4 - .035)
        w = W / 2 - .115
        m.box((w, H - .27, .045), (cx, H / 2, zd + .055), .010, p)
        for y in (-.76, 0, .76):
            m.box((w - .16, .56, .020), (cx, H / 2 + y, zd + .030), .014 if lod < 2 else 0, p)
        if lod < 2:
            m.box((.012, H - .27, .014), (s * .012, H / 2, zd + .030), .003, 'rubber')
        for x in (cx - .21, cx + .21) if lod == 2 else ():
            m.rod((x, .06, zd - .020), (x, H - .05, zd - .020), .017, 4, 'galvold', caps=False)
        if lod < 2:
            for dx in (-.21, .21):
                x = cx + dx
                m.rod((x, .06, zd - .020), (x, H - .05, zd - .020), .017, 10 if lod == 0 else 6, 'galvold')
                for y in (.10, H - .09):
                    m.box((.085, .07, .035), (x, y, zd - .012), .006, 'galvold')
                for y in (.55, 1.15, 1.95):
                    m.box((.07, .05, .045), (x, y, zd - .010), .006, 'galvold')
                m.bar((x, 1.02, zd - .045), (x - s * .34, .98, zd - .050), .012, .038, .003, 'galvold', up=(0, 1, 0))
                m.box((.07, .11, .03), (x - s * .30, .99, zd - .022), .005, 'galvold')
            for y in (.35, .95, 1.6, 2.2):
                m.box((.12, .075, .022), (s * (W / 2 - .13), y, zd + .012), .005, p)
                m.cyl(.015, .10, (s * (W / 2 - .085), y, zd + .008), None, .002, 8, 'galvold')
    with m.push((.56, 2.18, zd + .018), rot('y', 180)):
        text(m, 'TRNU 418207 6', .085, (0, 0, 0), spacing=1.2)
        text(m, 'L5G1' if L > 13 else '45G1', .085, (.15, -.14, 0), spacing=1.2)
    for s in (-1, 1):
        with m.push((s * (W / 2 - .008), H - .62, z0 + s * (-L / 2 + 1.95)), rot('y', 90 * s)):
            ribbed_text(m, 'TRANSNOR', .34, (.35, 0, 0), (L / 2 - 1.95, L - .32, .278, .036), weight=1.1)


@generator('vehicles', load=(('45', '40', '20+20', '20', 'empty'), 'containers on board, feet'), **VEHICLE)
def container_wagon(lod=0, seed=5, load='40'):
    """Bogie container flat with fish-belly sole bars and ISO boxes."""
    m = Mesh(seed)
    L = 13.6
    y = 1.02
    g = dict(col=(-1, .35, -1, 0))
    underframe(m, L, 2.46, y, lod)
    bogies(m, 4.7, lod)
    for z in np.linspace(-6.0, 6.0, 5 if lod == 2 else 9):
        m.box((2.5, .06, .16), (0, y + .17, z), .006, 'underframe', **g)
    for s in (-1, 1):
        # Fish-belly web below the sole bar.
        m.plate([(-3.2, 0), (-2.4, -.30), (2.4, -.30), (3.2, 0)], .012, (s * 1.20, y - .14, 0), b=.002, mat='underframe', r=rot('y', 90), **g)
    if lod < 2:
        for s in (-1, 1):
            m.box((.12, .016, 4.8), (s * 1.18, y - .44, 0), .003, 'underframe', **g)
            for z in (-2, -1, 0, 1, 2):
                m.box((.05, .28, .012), (s * 1.17, y - .29, z), .002, 'underframe', **g)
            with m.push((s * 1.242, y + .02, 4.2 * s), rot('y', 90 * s)):
                text(m, '31 80 4557 083-2', .12, (0, 0, 0))
        m.cyl(.18, 1.1, (.5, .72, .6), None, .05, 20, 'underframe', axis='z', **g)
        m.box((.5, .3, .4), (-.6, .72, .4), .02, 'underframe', **g)
    with m.push((0, y + .21, 0)):
        for z0, ft in {'45': [(0, 13.716)], '40': [(0, 12.19)], '20+20': [(-3.07, 6.058), (3.07, 6.058)], '20': [(3.07, 6.058)], 'empty': []}[load]:
            container(m, z0, lod, ft)
    return m


@generator('vehicles', load=(('ballast', 'empty'), 'on board'), number='stencil on the sides', owner='lettering', **VEHICLE)
def hopper_wagon(lod=0, seed=7, load='ballast', number='70 9 317-5', owner='KESTREL STONE'):
    """Bogie ballast hopper: ribbed side sheets, sloped ends, side discharge chutes with handwheels, end platforms."""
    m = Mesh(seed)
    r = np.random.default_rng(seed)
    L, y = 12.6, 1.02
    dz = L / 2 - 2.05
    g = dict(col=(-1, .35, -1, 0))
    p = 'hopperpaint'
    underframe(m, L, 2.46, y, lod)
    bogies(m, dz, lod)
    X, T, ZT, ZB, YB, YK = 1.40, 3.30, 4.85, 2.45, 1.28, 2.55                # half width, top, half length at top and bottom, bottom, knee
    ends = lambda q: ZB + (ZT - ZB) * np.clip((q - YB) / (YK - YB), 0, 1)
    bottom = lambda z: YB + (YK - YB) * np.clip((abs(z) - ZB) / (ZT - ZB), 0, 1)
    side = [(-ZB, YB), (ZB, YB), (ZT, YK), (ZT, T), (-ZT, T), (-ZT, YK)]
    for s in (-1, 1):
        R = rot('y', 90 * s)
        m.plate(side, .012, (s * X, 0, 0), b=.002, mat=p, r=R)
        # Top rail, knee and bottom angles, pressed ribs.
        m.box((.13, .11, 2 * ZT + .14), (s * (X + .02), T, 0), .014, p)
        m.box((.09, .09, 2 * ZB + .3), (s * (X + .02), YB + .02, 0), .008, p)
        for e in (-1, 1):
            m.bar((s * (X + .025), YB + .02, e * ZB), (s * (X + .025), YK, e * ZT), .07, .09, .006, p, up=(s, 0, 0))
        for z in np.linspace(-ZT + .06, ZT - .06, 12):
            b = bottom(z) + .05
            if lod < 2:
                m.prism([(-.075, 0), (.075, 0), (.045, .075), (-.045, .075)], T - b - .05, (s * (X + .004), (T + b) / 2 - .02, z), .006, p, rot('y', 90 * s) @ rot('x', -90) @ np.diag([1., -1, 1]))
            else:
                m.box((.07, T - b - .05, .11), (s * (X + .03), (T + b) / 2 - .02, z), 0, p)
        # The name rides on a board across the ribs; stencils sit inside one panel each.
        w = len(owner) * .262 + .35
        with m.push((s * (X + .088), 2.66, 0), R):
            m.box((w, .46, .012), (0, 0, 0), .003 if lod < 2 else 0, p)
            text(m, owner, .27, (0, -.135, .0075), weight=1.1, spacing=1.8)
        if lod == 2:
            with m.push((s * (X + .0085), 2.12, 0), R):
                text(m, 'KSG', .15, (-3 * (2 * ZT - .12) / 11, -.18, 0))
        if lod < 2:
            with m.push((s * (X + .088), 2.66, 0), R):
                for q in (-1, 1):
                    for v in (-.19, .19):
                        m.bolt((q * (w / 2 - .06), v, .006), (0, 0, 1), .016, 'castrust', False)
            gap = (2 * ZT - .12) / 11
            with m.push((s * (X + .0085), 2.12, 0), R):
                text(m, number, .070, (-3 * gap, .08, 0))
                text(m, 'KSG', .15, (-3 * gap, -.18, 0))
                text(m, 'LOAD 41 T', .070, (3 * gap, .08, 0))
                text(m, 'TARE 23 T', .070, (3 * gap, -.04, 0))
    for e in (-1, 1):
        m.box((2 * X, T - YK, .012), (0, (T + YK) / 2, e * ZT), .002, p)
        a, b = np.array([0, YK, e * ZT]), np.array([0, YB, e * ZB])
        m.box((2 * X, .014, np.linalg.norm(b - a)), (a + b) / 2, .002, p, frame(b - a))
        m.box((2 * X - .085, .11, .13), (0, T - .002, e * (ZT + .02)), .010, p)
        # End struts carry the overhang down to the headstock.
        for x in (-1.05, -.35, .35, 1.05):
            m.box((.09, T - y - .2, .07), (x, (T + y + .16) / 2, e * (ZT + .044)), .008, p)
        if lod < 2:
            m.box((2 * X, .10, .06), (0, YK - .55, e * (ZT + .05)), .008, p)
            grating(m, (2.3, .62), (0, y + .20, e * (ZT + .48)), pitch=.06 if lod else .04)
            ladder(m, (.72, y + .24, e * (ZT + .14)), (.72, T + .04, e * (ZT + .14)), .38, .30)
            for x in (-1.12, 1.12):
                handrail(m, [(x, y + .2, e * (ZT + .74)), (x, y + 1.15, e * (ZT + .74)), (x, y + 1.25, e * (ZT + .64)), (x, y + 1.25, e * (ZT + .12))], k=4)
            with m.push((-.55, 2.1, e * (ZT + .30)), None if e > 0 else rot('y', 180)):
                m.lathe([(.20, -.012), (.215, 0), (.20, .012), (.185, 0)], 24, r=rot('x', 90), mat='redvalve', smooth=80)
                for k in range(4):
                    q = np.radians(45 + 90 * k)
                    m.rod((0, 0, 0), (.195 * np.cos(q), .195 * np.sin(q), 0), .011, 6, 'redvalve', caps=False)
                m.rod((0, 0, 0), (0, 0, -.24), .016, 8, 'greasy')
    # Chutes between the bogies: two a side, throwing clear of the rail, each with a radial door and its lever gear.
    for s in (-1, 1):
        for z in (-1.22, 1.22):
            with m.push((0, 0, z)):
                a, b = np.array([s * .50, YB + .04, 0]), np.array([s * 1.36, .46, 0])
                m.box((.012, np.linalg.norm(b - a), 2.05), (a + b) / 2, .002, p, frame([0, 0, 1], b - a), **g)
                a2, b2 = np.array([s * 1.16, y - .16, 0]), np.array([s * 1.50, .66, 0])
                m.box((.012, np.linalg.norm(b2 - a2), 2.05), (a2 + b2) / 2, .002, p, frame([0, 0, 1], b2 - a2), **g)
                for q in (-1, 1):
                    m.plate([(s * .50, YB), (s * 1.16, YB), (s * 1.16, y - .16), (s * 1.50, .66), (s * 1.36, .46)], .012, (0, 0, q * 1.02), b=.002, mat=p, **g)
                d = arc_pts((s * 1.18, .80), .37, *((-62, -8) if s > 0 else (188, 242)), 7)
                m.prism(d + [(s * 1.18 + (x - s * 1.18) * .955, .80 + (w - .80) * .955) for x, w in d[::-1]], 2.0, (0, 0, 0), .002, 'rustysteel', smooth=50, **g)
                if lod < 2:
                    for q in (-.8, .8):
                        m.bar((s * 1.18, .80, q), (s * 1.53, .68, q), .012, .06, .002, 'rustysteel', up=(0, 0, 1), **g)
                    m.rod((s * 1.18, .80, -1.08), (s * 1.18, .80, 1.08), .022, 10, 'greasy')
        if lod < 2:
            m.lathe([(.24, -.012), (.255, 0), (.24, .012), (.225, 0)], 26, (s * 1.44, .98, 0), rot('z', 90), 'redvalve', smooth=80)
            for k in range(4):
                q = np.radians(20 + 90 * k)
                m.rod((s * 1.44, .98, 0), (s * 1.44, .98 + .235 * np.sin(q), .235 * np.cos(q)), .012, 6, 'redvalve', caps=False)
            m.rod((s * 1.18, .98, 0), (s * 1.44, .98, 0), .018, 8, 'greasy')
            m.box((.10, .20, .16), (s * 1.24, .96, 0), .015, 'castgrey', col=(-1, .8, -1, 0))
    m.cyl(.17, 1.1, (0, .66, 0), None, .05, 20, 'underframe', axis='z', **g)
    # Inside: slopes, and the load heaped from three passes of the loader.
    for s in (-1, 1):
        m.box((.012, T - YB, 2 * ZT), (s * (X - .02), (T + YB) / 2, 0), 0, 'rustysteel')
    if load == 'empty':
        for e in (-1, 1):
            a, b = np.array([0, YK, e * (ZT - .02)]), np.array([0, YB, e * ZB])
            m.box((2 * X, .012, np.linalg.norm(b - a)), (a + b) / 2 + (0, .02, 0), 0, 'rustysteel', frame(b - a))
        m.box((2 * X, .02, 2 * ZB), (0, YB + .02, 0), 0, 'rustysteel')
        return m
    top = lambda x, z: T - .30 + .52 * np.exp(-(x / .95) ** 2) * (.62 + .38 * np.cos(z * 2 * np.pi / 3.1)) * np.clip((ZT - np.abs(z)) / .8, .1, 1)
    nx, nz = (18, 60) if lod == 0 else ((10, 32) if lod == 1 else (5, 14))
    m.surface(lambda u, v: np.stack([(u - .5) * 2 * (X - .03), top((u - .5) * 2 * (X - .03), (.5 - v) * 2 * (ZT - .02)), (.5 - v) * 2 * (ZT - .02)], -1), nx, nz, (2 * X, 2 * ZT), 'stoneload')
    if lod < 2:
        from assets.track import rock_library, scatter_rocks
        sp = (.062, .10)[lod]
        gx, gz = np.meshgrid(np.arange(-X + .05, X - .04, sp), np.arange(-ZT + .05, ZT - .04, sp))
        gx, gz = (q.ravel() + (r.random(q.size) - .5) * sp for q in (gx, gz))
        gx = np.clip(gx, -X + .05, X - .05)
        scatter_rocks(m, rock_library(12 if lod == 0 else 6, 77), np.stack([gx, top(gx, gz) - .006, gz], 1), (.040 + .036 * r.random(gx.size) ** 1.5) * (1 if lod == 0 else 1.6), r)
    return m


# -- commuter train ------------------------------------------------------------------------------------------------
CAR_W = 2.86
FLOOR, SILL, EAVE, CROWN = 1.02, .72, 3.12, 3.78


def emu_bogie(m, lod):
    for z in (-1.15, 1.15):
        with m.push((0, .43, z), np.eye(3) * .935):
            wheelset(m, lod, True)
    for s in (-1, 1):
        x = s * 1.03
        g = dict(col=(-1, .5, -1, 0))
        if lod == 2:
            m.box((.16, .22, 2.9), (x, .60, 0), .02, 'underframe', **g)
            continue
        side = [(-1.55, .52), (-1.45, .44), (-.95, .44), (-.55, .34), (.55, .34), (.95, .44), (1.45, .44), (1.55, .52), (1.55, .64), (1.0, .68), (.6, .60), (-.6, .60), (-1.0, .68), (-1.55, .64)]
        m.plate(side, .15, (x, 0, 0), b=.020, mat='underframe', r=rot('y', 90), **g)
        for z in (-1.15, 1.15):
            m.box((.20, .22, .26), (x, .43, z), .03, 'castgrey', **g)
            m.cyl(.09, .05, (x + s * .115, .43, z), None, .012, 20, 'castgrey', axis='x', **g)
            for d in (-.24, .24):
                m.lathe([(.085, 0), (.10, .03), (.085, .06), (.10, .09), (.085, .12), (.085, .15)], 14, (x, .50, z + d), mat='rubber', smooth=60)
        m.lathe([(.23, 0), (.27, .05), (.28, .11), (.27, .17), (.23, .22)], 22, (x, .62, 0), mat='rubber', smooth=70)
        if lod == 0:
            m.rod((x + s * .10, .74, -.7), (x + s * .10, .40, -.25), .025, 10, 'castgrey')
            m.cyl(.045, .30, (x + s * .10, .60, -.52), rot('x', -52), .01, 14, 'castgrey')
    m.box((1.9, .20, .46), (0, .54, 0), .02, 'underframe', col=(-1, .5, -1, 0))
    for z in (-.62, .62):
        m.cyl(.24, .55, (0, .45, z), None, .04, 18, 'underframe', axis='x', col=(-1, .6, -1, 0))


def body_side(m, s, lod, cab, L, DOORS, fleet):
    """One car side: flat structural panel with window and door openings, fluted lower skirt, gaskets and glazing."""
    x = s * CAR_W / 2
    R = rot('y', 90 * s)
    # Local X runs along the car as seen from outside.
    door_w, door_h = 1.34, 1.98
    wins = []
    edges = [-L / 2 + (1.9 if cab and s > 0 else .55)] + [v for d in DOORS for v in (d - door_w / 2, d + door_w / 2)] + [L / 2 - (1.9 if cab and s < 0 else .55)]
    for a, b in zip(edges[::2], edges[1::2]):
        span = b - a - .5
        n = max(1, int(round(span / 1.65)))
        w = span / n - .16
        for i in range(n):
            wins.append((a + .25 + (i + .5) * span / n, w))
    wy, wh = 2.06, .92
    holes = [np.array(rrect(w, wh, .09, 4 if lod == 0 else 2)) + (cx, wy) for cx, w in wins]
    holes += [np.array(rrect(door_w, door_h, .07, 3)) + (d, FLOOR + door_h / 2) for d in DOORS]
    out = [(-L / 2, SILL + .46), (L / 2, SILL + .46), (L / 2, EAVE), (-L / 2, EAVE)]
    # Openings that cut the sill line are drawn as notches, not holes.
    y0 = SILL + .46
    out = [(-L / 2, y0)]
    for d in DOORS:
        out += [(d - door_w / 2, y0), (d - door_w / 2, FLOOR + door_h), (d + door_w / 2, FLOOR + door_h), (d + door_w / 2, y0)]
    out += [(L / 2, y0), (L / 2, EAVE), (-L / 2, EAVE)]
    m.plate(out, .05, (x - s * .025, 0, 0), holes[:len(wins)], .005, 'trainbody', R, back=False)
    # Fluted stainless skirt between doors.
    segs = [-L / 2] + [v for d in DOORS for v in (d - door_w / 2, d + door_w / 2)] + [L / 2]
    for a, b in zip(segs[::2], segs[1::2]):
        w = b - a
        if lod < 2:
            h = .46
            n = 9
            prof = []
            for i in range(n):
                y = -h / 2 + i * h / n
                prof += [(y, 0), (y + h / n * .30, 0), (y + h / n * .42, .010), (y + h / n * .88, .010)]
            prof.append((h / 2, 0))
            m.push((x - s * .002, SILL + h / 2, -s * (a + b) / 2), R)
            m.prism(prof[::-1], w - .01, (0, 0, 0), .002, 'stainless', np.array([[0, 0, 1.], [1, 0, 0], [0, 1, 0]]), closed=False, caps=False, smooth=25)
            m.pop()
        else:
            m.box((.03, .46, w), (x - s * .015, SILL + .23, -s * (a + b) / 2), 0, 'stainless')
        m.box((.05, .035, w - .012), (x - s * .012, SILL + .475, -s * (a + b) / 2), .006, 'trainstripe')
    # Window units: gasket, glass, opening vent rail.
    for cx, w in wins:
        z = -s * cx
        if lod < 2:
            o, i = np.array(rrect(w + .03, wh + .03, .10, 4)), np.array(rrect(w - .045, wh - .045, .07, 4))
            m.plate(o, .022, (x + s * .002, wy, z), [i], .005, 'rubber', R, back=False)
        m.box((w, wh, .008), (x - s * .022, wy, z), 0, 'trainglass', R)
        if lod == 0:
            m.box((w - .05, .022, .016), (x - s * .012, wy + .20, z), .003, 'alu', R)
    # Doors: two leaves each, recessed, with their own glass, seals, thresholds and guide.
    for d in DOORS:
        z = -s * d
        for q in (-1, 1):
            lw = door_w / 2 - .006
            c = q * door_w / 4
            g = rrect(.40, .92, .07, 4 if lod == 0 else 2)
            hole = [(a, b + .30) for a, b in g]
            m.plate([(-lw / 2, -door_h / 2), (lw / 2, -door_h / 2), (lw / 2, door_h / 2), (-lw / 2, door_h / 2)], .035, (x - s * .055, FLOOR + door_h / 2, z - s * c), [hole], .006, 'traindoor', R, back=False)
            m.box((.40, .92, .006), (x - s * .062, FLOOR + door_h / 2 + .30, z - s * c), 0, 'trainglass', R)
            if lod < 2:
                gi = [(a * .93, b * .97 + .30) for a, b in g]
                go = [(a * 1.06, b * 1.03 + .30) for a, b in g]
                m.plate(go, .012, (x - s * .036, FLOOR + door_h / 2, z - s * c), [gi], .003, 'rubber', R, back=False)
                m.box((.10, .03, .012), (x - s * .034, FLOOR + .92, z - s * (c - q * .20)), .004, 'alu', R)
        m.box((.02, door_h, .014), (x - s * .036, FLOOR + door_h / 2, z), .003, 'rubber', R)
        m.box((.07, .025, door_w), (x - s * .005, FLOOR - .013, z), .004, 'alu')
        m.box((.05, SILL + .30 - .72 + .02, door_w), (x - s * .03, (SILL + FLOOR) / 2 - .02, z), .004, 'underframe')
        m.box((.035, .045, door_w + .24), (x + s * .012, FLOOR + door_h + .055, z), .010, 'trainbody')
        m.box((.02, .045, .10), (x + s * .008, FLOOR + door_h + .16, z), .006, 'amberlamp')
    for d in (1.4 - L / 2, 3.1):
        with m.push((x + s * .0012, SILL + .62, -s * d), R):
            text(m, fleet, .13, (0, 0, 0), mat='decal_dark')
    if lod == 0:
        for cx in np.linspace(-L / 2 + .3, L / 2 - .3, 14):
            m.box((.004, EAVE - 2.62, .004), (x + s * .001, 2.86, -s * cx), 0, 'trainstripe')


def roof_section():
    """Roof arc from eave to eave (x, y)."""
    a = np.linspace(0, 1, 15)
    w = CAR_W / 2
    pts = []
    for t in np.linspace(0, np.pi, 17):
        c, sn = np.cos(t), np.sin(t)
        pts.append((w * np.sign(c) * abs(c) ** .62, EAVE + (CROWN - EAVE) * sn ** .80))
    return pts


@generator('vehicles', cab='driving car or middle car', length=(14, 24, 'm over the ends'), doors=(2, 4, 'per side'), destination='display over the cab door', fleet='car number', **VEHICLE)
def emu_car(lod=0, seed=9, cab=True, length=19.6, doors=3, destination='HARBOUR 7', fleet='4127'):
    """Commuter electric multiple unit car, driving or middle."""
    m = Mesh(seed)
    L = length
    DOORS = np.linspace(3.7 - L / 2, L / 2 - 3.7, doors).round(6)
    for s in (-1, 1):
        body_side(m, s, lod, cab, L, DOORS, fleet)
    arc = roof_section()
    if lod == 2:
        arc = arc[::4]
    # Ribbed roof.
    m.prism(arc, L - .02, (0, 0, 0), 0, 'trainroof', closed=False, caps=False, smooth=60)
    if lod < 2:
        for x in np.linspace(-.95, .95, 9 if lod == 0 else 5):
            y = np.interp(abs(x), [q[0] for q in arc[:len(arc) // 2 + 1]][::-1], [q[1] for q in arc[:len(arc) // 2 + 1]][::-1])
            m.box((.035, .022, L - .3), (x, y + .006, 0), .008, 'trainroof')
        for s in (-1, 1):
            m.prism([(0, 0), (.05, .0), (.055, .035), (.045, .035), (.04, .012), (0, .012)] if s > 0 else [(0, 0), (0, .012), (-.04, .012), (-.045, .035), (-.055, .035), (-.05, 0)], L - .1, (s * (CAR_W / 2 - .01), EAVE - .01, 0), .002, 'trainbody')
    # A walkway along the middle, with flat equipment cases on either side that stay below it.
    n = int((L - .5) / 1.25)
    for i in range(n):
        z = -L / 2 + .25 + (i + .5) * (L - .5) / n
        m.box((1.10, .030, (L - .5) / n - .012), (0, CROWN + .030, z), .004, 'galv')
        if lod == 0:
            for k in range(4):
                m.box((1.0, .010, .022), (0, CROWN + .048, z + (k - 1.5) * .30), .002, 'galv')
            for s in (-1, 1):
                m.box((.05, .05, .10), (s * .46, CROWN - .005, z), .004, 'galvold')
    for z in (3.6 - L / 2, L / 2 - 3.6):
        for s in (-1, 1):
            m.box((.40, .24, 3.0), (s * .84, CROWN - .075, z), .03, 'trainroofbox')
            if lod < 2:
                for zz in np.linspace(-1.2, 1.2, 5 if lod == 0 else 3):
                    m.box((.26, .008, .40), (s * .84, CROWN + .047, z + zz), .002, 'signalblack')
                    for k in range(6 if lod == 0 else 0):
                        m.box((.26, .010, .018), (s * .84, CROWN + .052, z + zz + (k - 2.5) * .062), .002, 'alu')
    # Ends.
    for e in (-1, 1):
        z = e * L / 2
        is_cab = cab and e < 0
        # Bulkheads sit a few millimetres inside the skin and proud of its ends, so no two faces share a plane.
        sec = [(CAR_W / 2, SILL)] + [q for q in arc] + [(-CAR_W / 2, SILL)]
        sec = [(x * (1 - .016 / CAR_W), y - .008 * (y - SILL) / (CROWN - SILL)) for x, y in sec]
        if not is_cab:
            hole = np.array(rrect(.80, 1.92, .06, 3)) + (0, FLOOR + .98)
            m.plate(sec, .06, (0, 0, z - e * .026), [hole], .012, 'trainbody', back=True)
            m.box((.80, 1.92, .02), (0, FLOOR + .98, z - e * .06), 0, 'void')
            if lod < 2:
                # Gangway bellows.
                for k in range(5):
                    o = np.array(rrect(1.10 + (k % 2) * .06, 2.16 + (k % 2) * .06, .12, 3))
                    m.plate(o, .035, (0, FLOOR + 1.0, z + e * (.02 + k * .04)), [np.array(rrect(.92, 1.98, .08, 3))], .008, 'rubber')
        else:
            cab_front(m, z, sec, lod, destination, fleet)
        # Coupler.
        with m.push((0, .92, z + e * (.02 if not is_cab else .12)), None if e > 0 else rot('y', 180)):
            m.cyl(.075, .5, (0, 0, .2), None, .01, 14, 'castgrey', axis='z', col=(-1, .6, -1, 0))
            m.box((.34, .30, .20), (0, 0, .46), .03, 'castgrey', col=(-1, .6, -1, 0))
            if lod == 0:
                m.lathe([(.10, 0), (.07, .10), (.02, .13), (0, .13)], 16, (.08, 0, .56), rot('x', 90), 'castgrey')
                m.box((.24, .12, .14), (0, -.23, .44), .02, 'castgrey')
    # Solebar, floor pan, underfloor equipment.
    m.box((CAR_W - .16, .08, L - .1), (0, SILL + .06, 0), .01, 'underframe', col=(-1, .5, -1, 0))
    r = np.random.default_rng(seed)
    z = 5.4 - L / 2
    while z < L / 2 - 5.5:
        w = .7 + r.random() * 1.2
        if z + w > L / 2 - 5.3:
            break
        for s in (-1, 1):
            h = .34 + r.random() * .20
            m.box((.95, h, w - .1), (s * .82, SILL - h / 2 + .02, z + w / 2), .015, 'equipbox', col=(-1, .4, -1, 0))
            if lod == 0:
                xo = s * (.82 + .478)
                if r.random() < .5:
                    for k in range(6):
                        m.box((.012, .012, w - .24), (xo, SILL - .08 - k * .045, z + w / 2), .002, 'equipbox', rot('z', s * 35))
                else:
                    for dz in (-.3, .3):
                        m.box((.02, .05, .035), (xo, SILL - .06, z + w / 2 + dz * (w - .2)), .004, 'castgrey')
        z += w
    if lod == 0:
        for s in (-1, 1):
            m.tube([(s * .30, SILL - .06, -L / 2 + .4), (s * .30, SILL - .06, L / 2 - .4)], .026, 8, 'underframe', col=(-1, .6, -1, 0))
    b = Mesh(3)
    emu_bogie(b, lod)
    for s in (-1, 1):
        m.merge(b, (0, 0, s * (L / 2 - 2.9)))
    return m


def cab_front(m, z, sec, lod, destination, fleet):
    """Raked GRP mask with windscreen, door, lamp clusters and destination display. Faces -Z."""
    R = rot('y', 180)
    # Mask is the car section pushed out in the middle; holes for the screens.
    ws = [np.array([(-1.18, 1.98), (-.44, 1.98), (-.44, 3.02), (-.98, 2.98), (-1.18, 2.80)]), np.array([(.44, 1.98), (1.18, 1.98), (1.18, 2.80), (.98, 2.98), (.44, 3.02)])]
    door = np.array(rrect(.72, 2.02, .06, 3)) + (0, FLOOR + 1.03)
    m.plate([(-a, b) for a, b in sec], .10, (0, 0, z - .02), ws + [door], .022, 'trainmask', R, back=False)
    for w in ws:
        m.plate(w, .012, (0, 0, z + .000), b=.002, mat='trainglass', r=R, back=False)
        c = w.mean(0)
        o = c + (w - c) * 1.045
        i = c + (w - c) * .955
        m.plate(o, .03, (0, 0, z - .062), [i], .006, 'rubber', R, back=False)
    # Emergency door with window.
    g = np.array(rrect(.44, .86, .08, 4)) + (0, .42)
    m.plate(rrect(.70, 2.0, .05, 3), .04, (0, FLOOR + 1.03, z - .02), [g], .008, 'traindoor', R, back=False)
    m.box((.44, .86, .008), (0, FLOOR + 1.45, z - .014), 0, 'trainglass')
    m.plate(np.array(rrect(.50, .92, .10, 4)) + (0, .42), .02, (0, FLOOR + 1.03, z - .045), [np.array(rrect(.41, .83, .07, 4)) + (0, .42)], .004, 'rubber', R, back=False)
    # Destination display over the door.
    m.box((1.28, .24, .03), (0, 3.30, z - .062), .012, 'void')
    with m.push((0, 3.24, z - .079), R):
        text(m, destination, .13, (0, 0, 0), mat='ledamber', weight=.8)
    # Lamp clusters.
    for s in (-1, 1):
        m.plate(np.array(rrect(.40, .20, .06, 4)), .03, (s * .98, 1.52, z - .078), b=.008, mat='void', r=R)
        m.lathe([(.078, 0), (.078, .03), (.068, .034), (.066, .010), (0, .004)], 20, (s * 1.07, 1.52, z - .09), rot('x', -90), 'alu')
        m.cyl(.064, .006, (s * 1.07, 1.52, z - .112), None, .001, 20, 'headlamp', axis='z')
        m.cyl(.045, .010, (s * .91, 1.52, z - .098), None, .003, 16, 'taillamp', axis='z')
        if lod < 2:
            m.tube(spline([(s * .50, 1.35, z - .07), (s * .50, 1.38, z - .13), (s * .50, 2.0, z - .13), (s * .50, 2.6, z - .13), (s * .50, 2.63, z - .07)], 4), .014, 8, 'alu')
            m.bar((s * .75, 1.93, z - .085), (s * .90, 2.62, z - .080), .012, .016, .002, 'rubber')
        # Moulded surround, reflector ribs' cover glass, bezel screws.
        m.plate(np.array(rrect(.50, .30, .09, 5)), .035, (s * .98, 1.52, z - .080), [np.array(rrect(.40, .20, .06, 5))], .012, 'trainmask', R, back=False)
        if lod < 2:
            for dx in (-.21, .21):
                for dy in (-.11, .11) if lod == 0 else ():
                    m.cyl(.008, .006, (s * .98 + dx, 1.52 + dy, z - .099), None, .002, 8, 'castgrey', axis='z')
            # Jumper socket with its cable looped to the coupler, hoses with red cocks.
            m.box((.17, .20, .10), (s * .72, 1.18, z - .10), .018, 'castgrey', col=(-1, .5, -1, 0))
            m.cyl(.055, .05, (s * .72, 1.17, z - .165), None, .006, 16, 'castgrey', axis='z')
            m.tube(spline([(s * .72, 1.17, z - .18), (s * .72, 1.10, z - .30), (s * .66, .78, z - .36), (s * .48, .62, z - .34), (s * .30, .74, z - .30), (s * .20, .86, z - .30)], 6), .021, 9, 'rubberhose')
            for i, q in enumerate((.46, .58)):
                m.cyl(.022, .10, (s * q, .92, z - .14), None, .003, 10, 'castgrey', axis='z')
                m.box((.035, .055, .035), (s * q, .92, z - .20), .006, 'redvalve')
                m.tube(spline([(s * q, .92, z - .22), (s * q, .84, z - .30), (s * (q - .03), .56, z - .30), (s * (q - .10), .44, z - .22), (s * (q - .13), .50, z - .14)], 6), .017, 8, 'rubberhose')
            # Lifeguard irons in front of the wheels, step and handrail at the corner.
            m.bar((s * .76, .52, z + .02), (s * .76, .12, z - .10), .09, .018, .004, 'underframe', up=(1, 0, 0), col=(-1, .5, -1, 0))
            m.box((.26, .022, .13), (s * 1.10, .72, z - .13), .005, 'galv')
            m.tube(spline([(s * 1.27, 1.12, z - .06), (s * 1.27, 1.15, z - .12), (s * 1.27, 1.42, z - .12), (s * 1.27, 1.80, z - .12), (s * 1.27, 1.83, z - .06)], 4), .013, 8, 'alu')
            # Horn trumpets under the solebar.
            m.lathe([(.018, 0), (.020, .16), (.034, .24), (.062, .28), (.058, .28), (.030, .235), (.014, .16)], 16, (s * .28, .60, z - .02), rot('x', -90), 'castgrey', smooth=60)
        if lod < 2:
            # Wiper: pivot, arm, spring bow and blade.
            m.cyl(.028, .05, (s * .72, 1.92, z - .085), None, .006, 14, 'castgrey', axis='z')
            m.rod((s * .72, 1.92, z - .105), (s * .83, 2.28, z - .095), .008, 6, 'castgrey')
    # Livery stripe carried round from the sides, broken by the door; warning panel below the screens; ventilation grille; roof marker lamp.
    if lod == 2:
        for s in (-1, 1):
            m.box((.90, .055, .004), (s * .87, 1.735, z - .0715), 0, 'trainstripe')
            m.bar((s * 1.285, .90, z - .072), (s * 1.035, .33, z - .072), .045, .006, 0, 'yellowpaint', up=(0, 0, 1))
            m.box((.33, .23, .012), (s * .60, 1.39, z - .074), 0, 'castgrey')
        m.box((2.02, .040, .006), (0, .335, z - .072), 0, 'yellowpaint')
        m.lathe([(.055, 0), (.055, .03), (0, .05)], 10, (0, 3.52, z - .06), rot('x', -90), 'headlamp', smooth=60)
    if lod < 2:
        for s in (-1, 1):
            m.box((.90, .055, .004), (s * .87, 1.735, z - .0715), .001, 'trainstripe')
            m.box((.012, .42, .005), (s * .40, 1.40, z - .0705), .001, 'rubber')
        for s in (-1, 1):
            for k in range(7):
                m.box((.30, .008, .030), (s * .60, 1.30 + k * .030, z - .078), .002, 'castgrey', rot('x', 35))
            m.plate(rrect(.35, .25, .02, 2), .012, (s * .60, 1.39, z - .078), [rrect(.31, .21, .01, 1)], .003, 'trainmask', R, back=False)
        m.lathe([(.055, 0), (.055, .03), (.04, .045), (0, .05)], 18, (0, 3.52, z - .06), rot('x', -90), 'headlamp', smooth=60)
        m.lathe([(.070, 0), (.070, .02), (.056, .025)], 18, (0, 3.52, z - .06), rot('x', -90), 'alu')
        # Yellow edge boards on the plough, for anyone working on the track.
        for s in (-1, 1):
            m.bar((s * 1.285, .90, z - .072), (s * 1.035, .33, z - .072), .045, .006, .001, 'yellowpaint', up=(0, 0, 1))
        m.box((2.02, .040, .006), (0, .335, z - .072), .001, 'yellowpaint')
    # Skirt, steps, anticlimber.
    m.box((2.60, .16, .16), (0, 1.02, z - .06), .02, 'trainmask')
    for k in range(3):
        m.box((2.3, .022, .05), (0, .985 + k * .045, z - .155), .005, 'castgrey')
    m.plate([(-1.32, .92), (-1.05, .30), (1.05, .30), (1.32, .92)], .03, (0, 0, z - .05), [np.array(rrect(.6, .34, .05, 2)) + (0, .76)], .008, 'trainmask', R)
    if lod < 2:
        with m.push((.95, 1.80, z - .0725), R):
            text(m, fleet, .11, (0, 0, 0))
