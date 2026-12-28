"""What the running line needs beyond the railway scene: tunnel lengths, platform ramps, and things to dodge."""
import numpy as np
from kit.mesh import *
from kit.parts import *
from kit.registry import generator

T_HALF, T_RISE, T_SPRING = 8.6, 5.6, 2.6          # the wide tunnel; its mouth uses the same numbers in catalog.py


@generator('works', lods=2, ao=1.2, refine=1.2, stage='open', length=(6, 24, 'm along the line'), half=(2.6, 9, 'm, half the opening'), rise=(2.4, 6, 'm, crown above the springing'),
           niche='refuge in the side walls')
def tunnel_bore(lod=0, length=12.0, half=T_HALF, rise=T_RISE, niche=True):
    """Length of brick-lined tunnel: ribbed lining, refuges, lamps, cables on brackets. Centred, open at both ends."""
    m = Mesh(41)
    a, b, y0, L = half, rise, T_SPRING, length
    t = np.radians(np.linspace(0, 180, 41 if lod == 0 else 17))
    arc = np.stack([a * np.cos(t), y0 + b * np.sin(t)], 1)
    q = np.concatenate([[(a, -.7), (a, .6)], arc, [(-a, .6), (-a, -.7)]])
    s = np.append(0, np.cumsum(np.hypot(*np.diff(q, axis=0).T)))
    P = lambda u, k=0.: (np.interp(u * s[-1], s, q[:, 0]), np.interp(u * s[-1], s, q[:, 1]))
    m.surface(lambda u, v: np.stack([*P(u), L / 2 - L * v], -1), 64 if lod == 0 else 24, 12 if lod == 0 else 3, (s[-1], L), 'brick')
    # Strengthening ribs in stone, one every six metres, and a string course at the springing.
    for z in np.arange(-L / 2 + 3, L / 2, 6.0):
        for i in range(len(arc) - 1):
            p0, p1 = arc[i], arc[i + 1]
            in0, in1 = np.array([p0[0] * (1 - .20 / a), y0 + (p0[1] - y0) * (1 - .20 / b)]), np.array([p1[0] * (1 - .20 / a), y0 + (p1[1] - y0) * (1 - .20 / b)])
            m.prism([tuple(p0), tuple(p1), tuple(in1), tuple(in0)], .62, (0, 0, z), .012 if lod == 0 else 0, 'brickarch')
        for k in (-1, 1):
            m.box((.22, y0 + .7, .66), (k * (a - .10), (y0 - .7) / 2, z), .015, 'brickarch')
            m.box((.34, .16, .80), (k * (a - .12), y0, z), .02, 'stonetrim')
    for k in (-1, 1):
        m.box((.12, .14, L), (k * (a - .05), y0, 0), .012, 'stonetrim', skip='z+ z-')
        m.box((.5, .30, L), (k * (a - .24), -.42, 0), .02, 'concrete', skip='z+ z-')
        # Cables on hooks, and a string of bulkhead lamps.
        for j, (y, r, mat) in enumerate(((2.05, .034, 'rubberhose'), (1.93, .026, 'rubberhose'), (1.80, .040, 'rubberhose'), (1.66, .018, 'orangeconduit'))):
            sag = [(k * (a - .13), y - .035 * np.sin(np.pi * ((z + L / 2) % 1.5) / 1.5), z) for z in np.linspace(-L / 2, L / 2, int(L / .25) + 1 if lod == 0 else 3)]
            m.tube(sag, r, 7, mat, caps=False)
        if lod == 0:
            for z in np.arange(-L / 2, L / 2 - .01, 1.5):
                m.box((.05, .56, .05), (k * (a - .045), 1.86, z), .004, 'galvold')
                for y in (2.01, 1.89, 1.75, 1.63):
                    m.box((.15, .012, .04), (k * (a - .10), y, z), .002, 'galvold')
        for z in np.arange(-L / 2 + 3 - 1.5, L / 2, 6.0):
            m.box((.12, .20, .78), (k * (a - .10), 3.05, z), .02, 'cabinetgrey')
            m.box((.09, .13, .66), (k * (a - .18), 3.03, z), .03, 'striplight')
            if lod == 0:
                for d in np.linspace(-.30, .30, 7):
                    m.rod((k * (a - .235), 2.94, z + d), (k * (a - .235), 3.12, z + d), .005, 5, 'galvold')
                m.tube([(k * (a - .06), 3.05, z + .4), (k * (a - .06), 3.0, z + .55), (k * (a - .06), 2.1, z + .55)], .012, 6, 'galvold')
        if niche:
            for z in np.arange(-L / 2 + 6, L / 2, 12.0):
                w, h = .9, 2.0
                m.box((.03, h, w), (k * (a - .012), h / 2 - .25, z), 0, 'void')
                m.box((.16, .16, w + .5), (k * (a - .06), h - .17, z), .015, 'stonetrim')
                for d in (-1, 1):
                    m.box((.14, h, .22), (k * (a - .05), h / 2 - .25, z + d * (w / 2 + .11)), .015, 'stonetrim')
                m.box((.012, .30, .30), (k * (a - .14), h + .12, z), .003, 'plate_white')
    return m


@generator('works', lods=2, ao=.6, refine=.9, stage='open', length=(8, 20, 'm'), width=(2.5, 9, 'm'), drop=(.6, 1.8, 'm from top to bottom'), rise='climbs in the direction of travel, or descends')
def platform_ramp(lod=0, length=12.0, width=5.0, drop=1.46, rise=True):
    """Sloping end of a platform. Same origin as `platform`: edge at x=0, top of the platform at y=0; travel is towards -z."""
    m = Mesh(43)
    L, W, k = length, width, -1 if rise else 1
    top = lambda z: -drop * np.clip(.5 + np.asarray(z) * (1 if rise else -1) / L, 0, 1)
    a = np.degrees(np.arctan2(drop, L)) * (1 if rise else -1)
    m.surface(lambda u, v: np.stack([.60 + (W - .60) * u, top(L / 2 - L * v), L / 2 - L * v], -1), 14, 24, (W - .60, L), 'paving')
    n = int(round(L / 1.2))
    for i in range(n):
        z = -L / 2 + (i + .5) * L / n
        m.box((.62, .10, L / n - .012), (.31, float(top(z)) - .045 + m.rng.normal() * .002, z), .008, 'coping', rot('x', a))
        if lod == 0 and i % 2:
            # Cleats across the slope for wet days.
            m.box((W - 1.2, .014, .05), (.6 + (W - .8) / 2, float(top(z)) + .004, z), .004, 'coping', rot('x', a))
    m.box((.10, .008, L / np.cos(np.radians(a))), (.17, float(top(0)) + .008, 0), .002, 'linepaint', rot('x', a), skip='z+ z- y-')
    # Side wall: brick under the slope, down past the ground.
    lo = -drop - .5
    zs = np.linspace(-L / 2, L / 2, 9)
    prof = [(-z, float(top(z)) - .09) for z in zs[::-1]]
    m.prism([(-L / 2, lo)] + [(L / 2, lo)] + prof[::-1], .24, (.18, 0, 0), .006, 'brick', rot('y', 90))
    if lod == 0:
        for z in np.arange(-L / 2 + 1.5, L / 2, 3.0):
            h = float(top(z)) - lo
            if h > .75:
                m.box((.10, h - .10, .34), (.06, lo + (h - .10) / 2, z), .012, 'brick')
    # Handrail on the far side.
    p = [(W - .55, float(top(z)), z) for z in np.linspace(-L / 2 + .4, L / 2 - .4, 6)]
    for x, y, z in p:
        m.rod((x, y - .05, z), (x, y + 1.02, z), .024, 10 if lod == 0 else 6, 'yellowpaint')
        m.cyl(.055, .016, (x, y + .008, z), None, .004, 12, 'galvold')
    for h in (.55, 1.02):
        m.tube([(x, y + h, z) for x, y, z in p], .022, 10 if lod == 0 else 6, 'yellowpaint')
    return m


def _boards(m, w, h, y, z, n, face=1):
    """Row of red and white boards across the line."""
    for i in range(n):
        x = -w / 2 + (i + .5) * w / n
        m.box((w / n - .003, h, .026), (x, y + m.rng.normal() * .0015, z), .004, 'conered' if i % 2 else 'conewhite')


@generator('course', lods=(18, 50), ground=0, stage='track', width=(1.6, 3.2, 'm between the posts'), clear=(.8, 1.4, 'm under the lowest board'), sign='wording on the board')
def low_bar(width=1.86, clear=.98, sign='LOW WORKS'):
    """Height barrier for works over one track: scaffold posts, two rows of striped boards, a sign, lamps, sandbag feet. Made to be slid under."""
    m = Mesh(44)
    X, H = width / 2, 2.34
    for s in (-1, 1):
        x = s * X
        m.rod((x, .02, 0), (x, H, 0), .0242, 14, 'galv')
        m.cyl(.0242, .004, (x, H, 0), None, .001, 14, 'galv')
        m.box((.15, .008, .15), (x, .02, 0), .001, 'galv')
        # Raking struts fore and aft.
        for d in (-1, 1):
            m.rod((x, 1.15, d * .02), (x, .04, d * .68), .0242, 12, 'galv')
            m.box((.12, .008, .12), (x, .022, d * .69), .001, 'galv')
            # Couplers.
            m.cyl(.040, .06, (x, 1.15, d * .035), None, .006, 14, 'galvold')
            m.bolt((x + s * .035, 1.15, d * .035), (s, 0, 0), .02, 'galvold')
        m.rod((x, .16, -.66), (x, .16, .66), .0242, 12, 'galv')
        # Sandbags over the bottom tube.
        for i, (z, r) in enumerate(((.30, 8), (-.26, -14))):
            u = np.linspace(0, 1, 13)
            m.lathe([(.001, -.24)] + [(.12 * np.sin(np.pi * np.clip(v, .06, .94)) ** .45, -.24 + .48 * v) for v in u[1:-1]] + [(.001, .24)], 18, (x + s * .02, .235 + i * .01, z), rot('y', r) @ rot('x', 90) @ np.diag([1., 1., .62]), 'bulkbag', smooth=70)
    for y in (clear + .17, clear + .80, H - .06):
        m.rod((-X - .16, y, .045), (X + .16, y, .045), .0242, 12, 'galv')
        for s in (-1, 1):
            m.cyl(.040, .07, (s * X, y, .022), rot('x', 90), .006, 14, 'galvold')
    _boards(m, width + .22, .30, clear + .15, .086, 7)
    _boards(m, width + .22, .30, clear + .78, .086, 7)
    for s in (-.9, -.3, .3, .9):
        for y in (clear + .15, clear + .78):
            m.bolt((s * X, y, .10), (0, 0, 1), .018, 'galvold')
    # Sign between the rows.
    m.box((1.16, .26, .006), (0, clear + .465, .082), .001, 'yellowpaint')
    for s in (-1, 1):
        m.box((.03, .66, .008), (s * .50, clear + .47, .072), .001, 'galv')
    with m.push((0, clear + .415, .0865)):
        text(m, sign, .10, (0, 0, 0), mat='decal_dark', weight=1.2)
    # Amber lamps on top.
    for s in (-1, 1):
        with m.push((s * X * .72, H - .03, .045)):
            m.box((.10, .11, .07), (0, .06, 0), .012, 'yellowpaint')
            m.lathe([(.0, -.022), (.078, -.020), (.088, 0), (.078, .020), (.0, .022)], 24, (0, .20, 0), rot('x', 90), 'lens_amber', smooth=60)
            m.lathe([(.088, -.018), (.096, -.018), (.096, .018), (.088, .018)], 24, (0, .20, 0), rot('x', 90), 'yellowpaint')
    return m


@generator('course', lods=(16, 45), ground=0, stage='rail', load='tool chest and cable, or a bare deck')
def trolley(load=True):
    """Permanent-way trolley: timber deck on a welded frame, four small flanged wheels, striped ends, lamp. Origin on rail level."""
    m = Mesh(45)
    wb, W, L = .62, 1.74, 2.3
    for z in (-wb, wb):
        m.rod((-.80, .155, z), (.80, .155, z), .022, 12, 'greasy')
        for s in (-1, 1):
            with m.push((s * .7175, .155, z), rot('z', -90 * s)):
                m.lathe([(.022, -.05), (.05, -.05), (.05, -.022), (.115, -.018), (.140, -.034), (.180, -.034), (.180, -.018), (.158, -.012), (.152, .045), (.138, .045), (.118, .010), (.05, .014), (.05, .05), (.022, .05)], 30, mat='wheel', smooth=40)
            m.box((.07, .11, .13), (s * .60, .19, z), .008, 'castgrey')
            m.box((.05, .06, .30), (s * .60, .255, z), .006, 'yellowpaint')
    for s in (-1, 1):
        m.beam((s * .60, .325, -L / 2), (s * .60, .325, L / 2), I_beam(.10, .05, .006, .008), .002, 'yellowpaint')
        m.beam((-W / 2, .325, s * (L / 2 - .03)), (W / 2, .325, s * (L / 2 - .03)), I_beam(.10, .05, .006, .008), .002, 'yellowpaint')
    n = 11
    for i in range(n):
        x = -W / 2 + (i + .5) * W / n
        m.box((W / n - .008, .038, L - .02 + m.rng.normal() * .01), (x, .397 + m.rng.normal() * .0015, m.rng.normal() * .006), .004, 'palletwood')
        for z in (-L / 2 + .05, L / 2 - .05):
            m.bolt((x, .416, z), (0, 1, 0), .012, 'castrust', False)
    # Striped buffer boards front and back.
    for s in (-1, 1):
        for i in range(8):
            x = -W / 2 + (i + .5) * W / 8
            m.box((W / 8 - .003, .17, .022), (x, .30, s * (L / 2 + .014)), .004, 'conered' if i % 2 else 'conewhite')
        # Stop lamp facing out.
        with m.push((.62 * s, .50, s * (L / 2 - .10))):
            m.box((.12, .16, .12), (0, 0, 0), .014, 'signalblack')
            m.cyl(.046, .018, (0, .01, s * .064), None, .004, 20, 'lens_amber', axis='z')
            m.lathe([(.050, .0), (.056, .05), (.051, .05), (.046, .0)], 20, (0, .01, s * .060), rot('x', 90 * s), 'signalblack', smooth=40)
            m.tube([(-.03, .08, 0), (-.03, .14, 0), (.03, .14, 0), (.03, .08, 0)], .006, 6, 'galv')
    if load:
        with m.push((-.28, .418, .22), rot('y', 3)):
            m.box((.80, .30, .46), (0, .16, 0), .010, 'redvalve')
            m.box((.83, .05, .49), (0, .325, 0), .012, 'redvalve')
            for s in (-1, 1):
                m.box((.05, .07, .012), (s * .24, .285, .236), .003, 'galv')
                m.tube([(s * .41, .20, -.08), (s * .45, .20, -.06), (s * .45, .20, .06), (s * .41, .20, .08)], .009, 6, 'galv')
        with m.push((.45, .418, -.35)):
            for i in range(5):
                a = np.linspace(0, 2 * np.pi, 33)
                r = .235 - .012 * (i % 2)
                m.tube([(r * np.cos(v), .024 + i * .042 + .006 * np.sin(3 * v + i), r * np.sin(v)) for v in a], .022, 8, 'rubberhose', caps=False)
        m.box((.10, .10, 1.7), (.05, .47, -.05), .006, 'sleeperwood', rot('y', 24))
        m.rod((-.62, .455, -.95), (.20, .455, -.62), .017, 8, 'benchwood')
        m.box((.05, .035, .30), (.24, .455, -.60), .006, 'rustysteel', rot('y', 22))
    return m
