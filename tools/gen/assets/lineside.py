"""Lineside equipment: overhead line, signals, cable routes, fencing."""
import numpy as np
from kit.mesh import *
from kit.parts import *
from kit.registry import generator

WIRE_Y, MESS_Y = 5.62, 6.95

def insulator(m, a, b, n=5, rad=.055):
    a, b = np.asarray(a, float), np.asarray(b, float)
    L = np.linalg.norm(b - a)
    p = [(.018, 0)]
    for i in range(n):
        y = L * (i + .5) / n
        p += [(.020, y - .014), (rad, y - .006), (rad * .96, y + .002), (.024, y + .012)]
    p.append((.018, L))
    m.lathe(p, 14, a, frame(b - a) @ rot('x', 90), 'porcelain', smooth=50)

@generator('lineside', lods=2, ao=.3, refine=1.2, stage='track', west=(3, 14, 'm, left mast'), east=(3, 14, 'm, right mast'), height=(7.6, 10, 'm'), tracks=(0, 4, 'cantilever sets'))
def portal(lod=0, west=8.1, east=11.35, height=8.1, tracks=3):
    """Lattice portal carrying the overhead line, with one cantilever set per track."""
    m = Mesh(41)
    xa, xb, h = -west, east, height
    for x in (xa, xb):
        y0 = -.5 if x < 0 else .6
        m.box((.9, .5, .9), (x, y0 + .1, 0), .03, 'concrete')
        m.box((.52, .03, .52), (x, y0 + .365, 0), .004, 'maststeel')
        for sx in (-.2, .2):
            for sz in (-.2, .2):
                m.bolt((x + sx, y0 + .38, sz), (0, 1, 0), .030, 'castrust', stud=.05, lod=lod)
        m.prism(I_beam(.26, .26, .016, .011), h - y0 - .3, (x, (h + y0 + .3) / 2, 0), .003, 'maststeel', rot('x', 90))
        m.box((.22, .30, .004), (x, 2.2, .135), .001, 'yellowpaint')
    # Box truss: four chords, zig-zag lacing on all faces.
    D, B = .62, .46
    ch = angle(.07, .07, .007)
    n = int((xb - xa) / .68)
    xs = np.linspace(xa, xb, n + 1)
    for sy in (0, 1):
        for sz in (-1, 1):
            R = rot('y', 90) @ np.diag([1. if sz > 0 else -1., -1. if sy else 1., 1.])
            m.prism(ch, xb - xa + .3, ((xa + xb) / 2, h - D + sy * D, sz * B / 2), .002, 'maststeel', R)
    for i in range(n):
        a, b = xs[i], xs[i + 1]
        u, d = (h, h - D) if i % 2 else (h - D, h)
        for sz in (-1, 1):
            # Neighbouring laces lap over each other at the nodes.
            zl = sz * (B / 2 + (.0035 if i % 2 else -.0035))
            m.bar((a, u, zl), (b, d, zl), .040, .006, .001 if lod == 0 else 0, 'maststeel', up=(0, 0, 1))
        for yy in (h - D, h):
            s = 1 if i % 2 else -1
            yl = yy + (.0035 if i % 2 else -.0035)
            m.bar((a, yl, -s * B / 2), (b, yl, s * B / 2), .040, .006, .001 if lod == 0 else 0, 'maststeel')
    # Drop tubes and cantilevers with steady arms.
    for t in range(-(tracks // 2), tracks - tracks // 2):
        x = t * 4.2
        xd = x + 1.55
        m.prism(I_beam(.12, .12, .008, .006), 2.9, (xd, h - D - 1.2, 0), .002, 'maststeel', rot('x', 90))
        p0, p1 = (xd - .07, MESS_Y + .25, 0), (xd - .07, WIRE_Y + .35, 0)
        insulator(m, (xd - .07, p0[1], 0), (xd - .42, p0[1] + .02, 0))
        insulator(m, (xd - .07, p1[1], 0), (xd - .40, p1[1] + .16, 0))
        m.rod((xd - .42, p0[1] + .02, 0), (x - .10, MESS_Y + .10, 0), .021, 9, 'galv')
        m.rod((xd - .40, p1[1] + .16, 0), (x + .02, MESS_Y + .06, 0), .024, 9, 'galv')
        q = (x + .62, WIRE_Y + .42, 0)
        m.rod((xd - .62, p1[1] + .34, 0), (x - .85, WIRE_Y + .40, 0), .017, 8, 'galv')
        m.tube(spline([(x - .80, WIRE_Y + .40, 0), (x - .78, WIRE_Y + .22, 0), (x - .5, WIRE_Y + .10, 0), (x, WIRE_Y + .02, 0)], 5), .012, 7, 'galv')
        m.box((.05, .10, .05), (x - .04, MESS_Y + .05, 0), .008, 'castgrey')
        m.box((.035, .05, .06), (x, WIRE_Y + .01, 0), .005, 'copperold')
    return m

@generator('lineside', lods=2, ao=0, stage='track', span=(12, 60, 'm, mast to mast'))
def catenary(lod=0, span=36.0):
    """Contact and messenger wire for one span, with droppers. Centred on z=0."""
    m = Mesh(42)
    n = 28 if lod == 0 else 12
    z = np.linspace(-span / 2, span / 2, n + 1)
    u = z / (span / 2)
    my = MESS_Y - .62 * (1 - u * u)
    st = .18 * np.cos(np.pi * (z + span / 2) / span)
    seg = 5 if lod == 0 else 4
    m.tube(np.stack([st * .3, my, z], 1), .0095, seg, 'copperold', caps=False)
    m.tube(np.stack([st, np.full(n + 1, WIRE_Y), z], 1), .0085, seg, 'copperold', caps=False)
    for t in np.linspace(-.86, .86, 7):
        a = MESS_Y - .62 * (1 - t * t)
        x = .18 * np.cos(np.pi * (t + 1) / 2)
        m.rod((x * .3, a, t * span / 2), (x, WIRE_Y, t * span / 2), .0038, 4, 'copperold', caps=False)
    return m

@generator('lineside', ao=0, stage='open', span=(12, 60, 'm, mast to mast'))
def feeder(span=36.0):
    """Slack auxiliary cables strung mast to mast on the building side."""
    m = Mesh(43)
    z = np.linspace(-span / 2, span / 2, 19)
    u = z / (span / 2)
    for x, y, s, r in ((-8.35, 7.7, .85, .013), (-8.0, 7.3, .70, .010), (11.6, 7.6, .9, .013), (-8.42, 5.4, .55, .018)):
        m.tube(np.stack([np.full(19, x), y - s * (1 - u * u), z], 1), r, 5, 'rubberhose', caps=False)
    return m

@generator('lineside', lods=2, ao=.3, refine=.8, height=(3.6, 7, 'm'))
def lamp_post(lod=0, height=5.0):
    """Fluted cast-iron column with a swan-neck enamel lantern overhanging +x."""
    m = Mesh(44)
    e = height - 5.0
    pr = [(.17, 0), (.17, .10), (.145, .13), (.140, .62), (.155, .65), (.155, .70), (.105, .78), (.085, .90), (.078, 1.0), (.055, 3.9 + e), (.068, 3.93 + e), (.068, 3.98 + e), (.045, 4.02 + e), (.038, 4.7 + e)]
    m.lathe(pr, 20 if lod == 0 else 10, mat='lampiron', smooth=30)
    if lod == 0:
        for k in range(10):
            a = k * np.pi / 5
            m.rod((.083 * np.cos(a), 1.0, .083 * np.sin(a)), (.061 * np.cos(a), 3.88 + e, .061 * np.sin(a)), .009, 5, 'lampiron', caps=False)
    m.tube(spline([(0, 4.62 + e, 0), (.03, 4.95 + e, 0), (.28, 5.18 + e, 0), (.62, 5.12 + e, 0), (.78, 4.90 + e, 0)], 7), .024, 9, 'lampiron')
    m.lathe([(.03, .16), (.05, .14), (.09, .10), (.26, .0), (.275, -.02), (.262, -.02), (.08, .08), (0, .09)], 28 if lod == 0 else 14, (.78, 4.76 + e, 0), mat='lampiron', smooth=42)
    m.lathe([(0, -.115), (.05, -.10), (.088, -.05), (.092, 0), (.07, .05), (.03, .07)], 20 if lod == 0 else 10, (.78, 4.78 + e, 0), mat='lampglobe', smooth=85)
    m.box((.16, .30, .012), (0, .36, .142), .003, 'lampiron')
    return m

@generator('lineside', lods=(24, 60), ground=0, aspect=(('red', 'amber', 'green'), 'lamp that is lit'), plate='number plate')
def signal(aspect='red', plate='K 27'):
    """Three-aspect colour light on a tubular post with ladder and hoods. Faces +Z (towards the oncoming player)."""
    m = Mesh(45)
    m.box((.6, .35, .6), (0, -.12, 0), .03, 'concrete')
    m.cyl(.07, 3.9, (0, 2.0, 0), None, .005, 18, 'galv')
    ladder(m, (0, .3, -.34), (0, 3.5, -.30), .34, .30, mat='galv')
    m.plate(rrect(.52, 1.30, .16, 4), .03, (0, 4.25, .10), b=.004, mat='signalblack')
    m.box((.34, 1.10, .20), (0, 4.25, .0), .03, 'signalblack')
    for i, (y, mt) in enumerate(((4.62, 'lens_go' if aspect == 'green' else 'lens_green'), (4.25, 'lens_amber' if aspect == 'amber' else 'lens_off'), (3.88, 'lens_red' if aspect == 'red' else 'lens_dark'))):
        m.cyl(.098, .02, (0, y, .12), None, .004, 22, mt, axis='z')
        a = np.radians(np.linspace(-15, 195, 15))
        for k in range(14):
            p0, p1 = a[k], a[k + 1]
            r = .125
            m.box((2 * r * np.sin((p1 - p0) / 2) * 1.05, .004, .24 - .08 * abs(np.cos((p0 + p1) / 2))), (r * np.cos((p0 + p1) / 2), y + r * np.sin((p0 + p1) / 2), .23), 0, 'signalblack', rot('z', np.degrees((p0 + p1) / 2) + 90))
    m.box((.30, .20, .02), (0, 3.38, .08), .003, 'plate_white')
    with m.push((0, 3.33, .092)):
        text(m, plate, .10, (0, 0, 0), mat='decal_dark')
    m.box((.36, .5, .26), (.0, 1.25, .16), .012, 'cabinetgrey')
    m.tube(spline([(.1, 1.5, .1), (.12, 2.4, .08), (.08, 3.5, .06)], 5), .016, 7, 'rubberhose')
    return m

@generator('lineside', lods=(18, 50), ground=0, label='stencil on the door')
def cabinet(label='RC 14'):
    """Relay case: double doors, louvres, plinth, drip roof."""
    m = Mesh(46)
    m.box((1.36, .22, .62), (0, .0, 0), .02, 'concrete')
    m.box((1.25, 1.55, .52), (0, .88, 0), .012, 'cabinetgrey')
    m.box((1.35, .05, .64), (0, 1.68, .01), .010, 'cabinetgrey')
    for s in (-1, 1):
        m.box((.575, 1.42, .022), (s * .298, .88, .268), .008, 'cabinetgrey')
        for k in range(6):
            m.box((.34, .014, .018), (s * .298, .36 + k * .045, .284), .003, 'cabinetgrey', rot('x', 40))
            m.box((.34, .014, .018), (s * .298, 1.26 + k * .045, .284), .003, 'cabinetgrey', rot('x', 40))
        for y in (.35, .88, 1.4):
            m.cyl(.012, .10, (s * .60, y, .275), None, .002, 8, 'galv')
    m.box((.028, .16, .03), (.045, .92, .29), .006, 'galv')
    m.box((.16, .16, .003), (-.30, .86, .281), .001, 'yellowpaint')
    with m.push((.30, .80, .2805)):
        text(m, label, .085, (0, 0, 0))
    return m

@generator('lineside', lods=(16, 45), ao=.25)
def trough():
    """3 m of concrete cable troughing with loose lids along Z; one lid sits askew."""
    m = Mesh(47)
    m.prism([(-.19, -.16), (.19, -.16), (.19, .06), (.15, .06), (.15, -.10), (-.15, -.10), (-.15, .06), (-.19, .06)], 3.0, b=.006, mat='concrete')
    for i in range(6):
        z = -1.5 + (i + .5) * .5
        odd = i == 3
        m.box((.40, .045, .488), (m.rng.normal() * .006 + (.06 if odd else 0), .084 + (.018 if odd else 0), z), .008, 'concrete', rot('y', 7 if odd else m.rng.normal() * .5) @ rot('z', 5 if odd else 0))
        m.box((.10, .004, .03), (0, .107, z), .001, 'void')
    for k in range(3):
        m.tube(spline([(-.08 + k * .07, -.06, -1.5), (-.05 + k * .06, -.055, 0), (-.08 + k * .08, -.06, 1.5)], 4), .022, 6, 'rubberhose', caps=False)
    return m

@generator('lineside', lods=2, ao=.2, width=(1.5, 3.5, 'm, post spacing'), height=(1.6, 3.2, 'm'))
def fence(lod=0, width=2.75, height=2.4):
    """Palisade panel: W-section pales with triple points, rails, H-post at the left end."""
    m = Mesh(48)
    W, H = width, height
    m.prism(I_beam(.10, .06, .006, .006), H + .1, (-W / 2, H / 2, 0), .001, 'galv', rot('x', 90))
    for y in (.35, H - .45):
        m.prism(angle(.045, .045, .005), W, (0, y, -.03), .001, 'galv', rot('y', 90))
    n = int(round((W - .1) / .1559))
    for i in range(n):
        x = -W / 2 + .09 + i * (W - .1) / n
        dy, tw = m.rng.normal() * .006, m.rng.normal() * .6
        if lod == 0:
            o = [(-.034, 0), (.034, 0), (.034, H - .10), (.048, H + .02), (.018, H - .05), (0, H + .05), (-.018, H - .05), (-.048, H + .02), (-.034, H - .10)]
            m.plate(o, .003, (x, .05 + dy, .012), b=.0006, mat='galv', r=rot('z', tw))
            m.box((.012, H - .12, .012), (x, H / 2, .016), 0, 'galv')
            for y in (.35, H - .45):
                m.cyl(.008, .008, (x, y, .022), None, .001, 6, 'castrust', axis='z')
        else:
            m.box((.068, H, .006), (x, H / 2 + .05, .012), 0, 'galv')
    return m

@generator('lineside', lods=(22, 60), ground=0, stage='track')
def buffer_stop():
    """Buffer stop bent up from old rail: raking struts, cross beam with rubber-faced heads, chain, red lamp."""
    m = Mesh(58)
    r = m.rng
    for s in (-1, 1):
        x = s * .753
        m.beam((x, .2, -1.7), (x, 1.12, .0), I_beam(.12, .14, .012, .008), .003, 'bufferpaint')
        m.beam((x, .2, .55), (x, 1.12, .05), I_beam(.12, .14, .012, .008), .003, 'bufferpaint')
        m.beam((x, .18, -1.8), (x, .18, .7), I_beam(.14, .12, .012, .008), .003, 'bufferpaint')
        # Gussets at the foot of each strut and under the beam, all bolted through.
        for d in (-1, 1):
            for z, w in ((-1.46, .46), (.42, .34)):
                m.plate([(-w / 2, .0), (w / 2, .0), (w / 2, .10), (.05, .24), (-w / 2, .20)], .010, (x + d * .012, .13, z), b=.002, mat='bufferpaint', r=rot('y', 90))
                for q, v in ((-.13, .05), (-.02, .05), (.11, .05), (-.08, .14)):
                    m.bolt((x + d * .018, .13 + v, z - q * w / .46), (d, 0, 0), .026, 'castrust')
            m.plate([(-.20, -.24), (.14, -.24), (.12, .14), (-.10, .14)], .010, (x + d * .012, 1.08, .0), b=.002, mat='bufferpaint', r=rot('y', 90))
            for q, v in ((-.10, -.16), (.06, -.16), (-.02, -.02), (.02, .08)):
                m.bolt((x + d * .018, 1.08 + v, -q), (d, 0, 0), .026, 'castrust')
        # Heads: stool, dished steel plate and a worn rubber pad.
        X = s * .875
        m.lathe([(.12, 0), (.105, .02), (.095, .12), (.13, .15)], 24, (X, 1.12, .16), rot('x', 90), 'bufferpaint', smooth=40)
        m.lathe([(0, .175), (.19, .175), (.20, .168), (.20, .150), (.0, .146)], 32, (X, 1.12, .16), rot('x', 90), 'castrust', smooth=40)
        m.lathe([(0, .222), (.10, .220), (.155, .210), (.17, .192), (.17, .172)], 32, (X, 1.12, .16), rot('x', 90), 'rubber', smooth=50)
        for k in range(6):
            a = np.radians(60 * k + 30)
            m.bolt((X + .183 * np.cos(a), 1.12 + .183 * np.sin(a), .335), (0, 0, 1), .018, 'castrust', False)
        # Rail clamps.
        for z in (-1.55, -.55, .35):
            m.box((.20, .035, .11), (x, .105, z), .006, 'castrust')
            for d in (-1, 1):
                m.bolt((x + d * .075, .124, z), (0, 1, 0), .026, 'castrust')
    # Beam: old sleeper timber behind painted boards.
    m.box((2.58, .30, .13), (0, 1.12, .035), .012, 'sleeperwood')
    for i in range(10):
        m.box((.258, .36, .030), (-1.17 + i * .26, 1.12 + r.normal() * .002, .117 + r.normal() * .001), .004, 'conered' if i % 2 else 'conewhite')
        for v in (-.12, .12):
            m.bolt((-1.17 + i * .26 + r.normal() * .01, 1.12 + v, .132), (0, 0, 1), .016, 'castrust', False)
    # Tie bars between the frames.
    for y, z in ((.62, -.92), (.24, .30), (.24, -1.30)):
        m.beam((-.76, y, z), (.76, y, z), angle(.07, .07, .008), .002, 'bufferpaint')
    # Stop lamp on a bracket, with its cable clipped down the strut.
    m.box((.05, .30, .010), (0, 1.40, .06), .002, 'galv')
    m.box((.20, .20, .13), (0, 1.60, .06), .014, 'signalblack')
    m.lathe([(.072, .0), (.080, .10), (.074, .10), (.066, .0)], 24, (0, 1.60, .125), rot('x', 90), 'signalblack', smooth=40)
    m.cyl(.064, .02, (0, 1.60, .128), None, .004, 24, 'lens_red', axis='z')
    m.tube(spline([(.0, 1.50, .02), (.10, 1.33, -.02), (.40, 1.30, -.04), (.70, 1.20, -.08), (.74, .70, -.72), (.74, .30, -1.40)], 5), .010, 7, 'rubberhose')
    # Coupling chain between the struts.
    c = [(-.70 + 1.4 * t, .98 - .24 * (1 - (2 * t - 1) ** 2), .16) for t in np.linspace(0, 1, 25)]
    for k in range(24):
        p, q = np.array(c[k]), np.array(c[k + 1])
        a = np.linspace(0, 2 * np.pi, 11)[:-1]
        d = (q - p) / np.linalg.norm(q - p)
        w = np.array([0, 0, 1.0]) if k % 2 else np.cross(d, [0, 0, 1.0])
        m.tube([(p + q) / 2 + d * .046 * np.cos(t) + w * .024 * np.sin(t) for t in np.append(a, a[0])], .0075, 6, 'castrust', caps=False)
    return m
