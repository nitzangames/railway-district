"""PBR surface recipes. Each returns dict(albedo HxWx3 sRGB, height metres, rough, ao, size metres)."""
import numpy as np
from kit import noise as N
from kit.noise import mix, mix3, smooth, spectral, worley, F
from emblems import coinface, signface                                      # noqa: F401

N0 = 2048


def finish(albedo, height, rough, size, ao=None, ao_gain=1.0):
    n = height.shape[0]
    cav = N.cavity(height, size / n)
    ao = cav if ao is None else ao * cav
    return dict(albedo=np.clip(albedo, 0, 1), height=height, rough=np.clip(rough, 0.03, 1),
                ao=np.clip(1 - (1 - ao) * ao_gain, 0, 1), size=size)


def concrete(n=N0, seed=11):
    size = 2.0
    big = spectral(n, 2.6, 1, 12, seed)
    mid = spectral(n, 2.0, 6, 90, seed + 1)
    fine = spectral(n, 0.9, 120, 900, seed + 2)
    pit = N.pits(n, 2600, 0.8, 7.5, seed + 3, 5)
    pinh = N.pits(n, 9000, 0.6, 1.6, seed + 4, 2)
    crk = N.cracks(n, 3, seed + 5, 0.012, 26, 0.35)
    _, _, agg = worley(n, 150, seed + 6)
    h = (big - .5) * .0016 + (mid - .5) * .0007 + (fine - .5) * .00022 - pit * .0032 - pinh * .0007 - crk * .0025
    a = mix3((.52, .505, .475), (.63, .615, .585), big)
    a = mix3(a, np.array((.45, .44, .42), F), smooth(.55, .95, mid) * .55)
    a = a * (1 + (fine - .5) * .16 + (agg - .5) * .05)[..., None]
    # Laitance: pale cement-rich blooms; damp-looking darker drifts.
    a = mix3(a, np.array((.70, .69, .665), F), smooth(.72, .95, spectral(n, 2.8, 2, 30, seed + 7)) * .45)
    a = a * (1 - pit * .45 - crk * .55 - pinh * .2)[..., None]
    r = .80 + (mid - .5) * .16 + (fine - .5) * .08 + pit * .1
    return finish(a, h, r, size)


def slab(n=N0, seed=31):
    """Worn walking concrete: exposed fine aggregate, trowel polish, old gum and oil spots."""
    size = 2.0
    f1, f2, cid = worley(n, 170, seed)
    f1b, _, cidb = worley(n, 74, seed + 1)
    big = spectral(n, 2.6, 1, 10, seed + 2)
    mid = spectral(n, 1.8, 8, 120, seed + 3)
    fine = spectral(n, .8, 160, 900, seed + 4)
    wear = smooth(.35, .75, big * .6 + mid * .4)
    stone = smooth(.46, .30, f1) * (cid > .42)
    stoneb = smooth(.40, .28, f1b) * (cidb > .72)
    h = stone * .00012 * wear + stoneb * .0002 * wear + (mid - .5) * .0012 + (fine - .5) * .00025
    crk = N.cracks(n, 2.0, seed + 5, .007, 9, .5)
    h -= crk * .003
    a = mix3((.47, .46, .435), (.56, .55, .525), big)
    tone = np.stack([cid * .22 + .36, cid * .20 + .35, (cid * 1.7 % 1) * .10 + .33 + cid * .06], -1)
    a = mix3(a, tone, stone * wear * .75)
    toneb = np.stack([cidb * .9 - .35, cidb * .85 - .32, cidb * .8 - .30], -1)
    a = mix3(a, np.clip(toneb, .2, .6), stoneb * wear * .8)
    gum = N.stamp(n, [(x, y, 24, r0) for x, y, r0 in zip(N.rng(seed + 6).random(46) * n, N.rng(seed + 7).random(46) * n, 7 + 11 * N.rng(seed + 8).random(46))],
                  lambda dx, dy, r0: smooth(r0 * 1.12, r0 * .8, np.hypot(dx, dy * 1.15)))
    oil = smooth(.66, 1.0, spectral(n, 3.2, 1, 40, seed + 9))
    a = a * (1 - crk * .5 - gum * .34 - oil * .34 + (fine - .5) * .12)[..., None]
    r = mix(.82, .60, wear) + (mid - .5) * .12 + stone * wear * -.08 - gum * .12 - oil * .2
    return finish(a, h + gum * .0006, r, size)


def brick(n=N0, seed=51):
    """Running bond, 215x65 mm units with 10 mm joints. The tile is 10 x 30 bricks = 2.25 m square."""
    size = 2.25
    x, y = N.grid(n)
    wx = (spectral(n, 2.0, 8, 200, seed) - .5) * 7
    wy = (spectral(n, 2.0, 8, 200, seed + 1) - .5) * 7
    u = (x / n * 10)
    v = (y / n * 30)
    row = np.floor(v).astype(int) % 30
    r = N.rng(seed + 2)
    u = u + (row % 2) * .5 + (r.random(30) * .05 - .025)[row]
    col = np.floor(u).astype(int) % 10
    idv = r.random((30, 10, 6)).astype(F)[row, col]
    mm = lambda t: t
    lx = (u - np.floor(u) - .5) * 225 + wx * .16 + (idv[..., 3] - .5) * 3
    ly = (v - np.floor(v) - .5) * 75 + wy * .16 + (idv[..., 4] - .5) * 2.4 + lx * (idv[..., 5] - .5) * .014
    chip = spectral(n, 1.7, 20, 400, seed + 3)
    # Rounded-rectangle distance in millimetres, eaten into by chip noise at the arrises.
    hw, hh, rad = 106.5, 31.5, 5.0
    qx, qy = np.abs(lx) - hw + rad, np.abs(ly) - hh + rad
    sd = np.hypot(np.maximum(qx, 0), np.maximum(qy, 0)) + np.minimum(np.maximum(qx, qy), 0) - rad
    sd = sd + smooth(.70, .99, chip) * 5.0
    face = smooth(1.2, -2.2, sd)
    fine = spectral(n, .9, 120, 900, seed + 4)
    mid = spectral(n, 1.9, 10, 160, seed + 5)
    drag = spectral(n, 1.4, 20, 700, seed + 6, (7, 1))
    pit = N.pits(n, 5200, .8, 5.5, seed + 7, 4)
    sand = spectral(n, .6, 200, 1000, seed + 8)
    joint = -.0085 + (mid - .5) * .003 + (sand - .5) * .0011
    fh = (idv[..., 0] - .5) * .0032 + (mid - .5) * .0012 + (drag - .5) * .0008 + (fine - .5) * .0004 - pit * .002
    h = mix(joint, fh, face)
    pal = np.array([(.415, .245, .190), (.465, .285, .220), (.365, .210, .170), (.500, .330, .255), (.310, .190, .165), (.430, .275, .220), (.540, .385, .300)], F)
    k = idv[..., 1] * (len(pal) - 1.001)
    ki = k.astype(int)
    a = pal[ki] + (pal[ki + 1] - pal[ki]) * (k - ki)[..., None]
    burnt = (idv[..., 2] > .90) * .55
    a = mix3(a, np.array((.20, .135, .13), F), burnt * smooth(.2, .7, mid))
    a = a * (1 + (mid - .5) * .34 + (drag - .5) * .22 + (fine - .5) * .20 - pit * .4)[..., None]
    a = mix3(a, np.array((.66, .56, .49), F), smooth(.80, .97, chip) * .35)
    m = mix3((.50, .475, .43), (.60, .575, .53), mid) * (1 + (sand - .5) * .3)[..., None]
    a = mix3(m, a, smooth(.25, .75, face))
    lime = smooth(.76, .96, spectral(n, 2.6, 2, 40, seed + 9))
    a = mix3(a, np.array((.70, .67, .63), F), lime * .28)
    soot = smooth(.35, .9, spectral(n, 2.5, 1, 14, seed + 10))
    a = a * (1 - soot * .30)[..., None]
    rr = mix(.93, .80 + (mid - .5) * .2 - burnt * .25, face)
    return finish(a, h, rr, size)


def rust(n=N0, seed=71):
    size = 1.0
    big = spectral(n, 2.6, 2, 20, seed)
    mid = spectral(n, 2.0, 8, 200, seed + 1)
    fine = spectral(n, 1.0, 100, 1000, seed + 2)
    w = ((spectral(n, 2.2, 4, 120, seed + 3) - .5) * 60, (spectral(n, 2.2, 4, 120, seed + 4) - .5) * 60)
    f1, f2, cid = worley(n, 42, seed + 5, 1, w)
    flake = smooth(.02, .16, f2 - f1) * smooth(.45, .7, big)
    gran = N.pits(n, 16000, .8, 4.5, seed + 6, 2.5)
    h = (mid - .5) * .0010 + (fine - .5) * .0004 + flake * (cid * .0007 + .0002) - gran * .0008
    t = np.clip(mid * .55 + big * .45 + (fine - .5) * .35, 0, 1)
    stops = np.array([(.125, .088, .074), (.205, .130, .098), (.300, .180, .122), (.405, .240, .145), (.520, .335, .205)], F)
    k = t * 3.999
    ki = k.astype(int)
    a = stops[ki] + (stops[ki + 1] - stops[ki]) * (k - ki)[..., None]
    a = a * (1 - gran * .35 + (cid - .5) * flake * .25)[..., None]
    return finish(a, h, .80 + (fine - .5) * .2 + mid * .08, size)


def steel(n=N0, seed=91):
    """Dark mill-scale steel, handled and scratched. Albedo doubles as F0 when metallic."""
    size = 1.0
    big = spectral(n, 2.4, 2, 16, seed)
    mid = spectral(n, 1.9, 8, 200, seed + 1)
    fine = spectral(n, .8, 200, 1000, seed + 2)
    sc = N.scratches(n, 520, 20, 420, .8, seed + 3)
    deep = N.scratches(n, 36, 80, 700, 1.6, seed + 4)
    ding = N.pits(n, 260, 3, 16, seed + 5, 3)
    h = (big - .5) * .0006 + (mid - .5) * .00022 + (fine - .5) * .00006 - sc * .00007 - deep * .00025 - ding * .0004
    a = mix3((.36, .35, .345), (.52, .51, .50), big * .5 + mid * .5)
    a = a * (1 + (fine - .5) * .12)[..., None]
    a = mix3(a, np.array((.66, .65, .64), F), np.clip(sc * .45 + deep * .7, 0, 1))
    r = .46 + (mid - .5) * .24 + (big - .5) * .14 + (fine - .5) * .06 - deep * .12
    return finish(a, h, r, size, ao_gain=.4)


def paint(n=N0, seed=111):
    """Coating relief with neutral albedo for tinting. Height is used at run time to break up chip edges."""
    size = 1.0
    big = spectral(n, 2.6, 1, 10, seed)
    peel = spectral(n, .4, 90, 260, seed + 1)
    mid = spectral(n, 2.0, 6, 160, seed + 2)
    fine = spectral(n, .6, 300, 1000, seed + 3)
    sc = N.scratches(n, 170, 20, 360, .7, seed + 4)
    ding = N.pits(n, 90, 4, 22, seed + 5, 3)
    h = (peel - .5) * .00005 + (big - .5) * .0009 + (mid - .5) * .00014 - ding * .0006 - sc * .00005
    v = .90 + (big - .5) * .10 + (mid - .5) * .10 + (fine - .5) * .03
    a = np.repeat(v[..., None], 3, -1)
    a = a * (1 - ding[..., None] * .12)
    a = mix3(a, np.array((.97, .97, .96), F), sc * .35)
    r = .40 + (mid - .5) * .26 + (big - .5) * .16 + sc * .22 + (fine - .5) * .05
    return finish(a, h, r, size, ao_gain=.3)


def wood(n=N0, seed=131):
    """Weathered softwood boards, grain along U: checks, knots, silvered early wood."""
    size = 1.0
    x, y = N.grid(n)
    r = N.rng(seed)
    wob = (spectral(n, 2.6, 1, 14, seed, (3, 1)) - .5) * 70
    yk = np.zeros((n, n), F)
    knot = np.zeros((n, n), F)
    for _ in range(7):
        kx, ky, kr = r.random() * n, r.random() * n, 14 + 26 * r.random()
        dx = (x - kx + n / 2) % n - n / 2
        dy = (y - ky + n / 2) % n - n / 2
        d = np.sqrt((dx * .42) ** 2 + dy ** 2)
        yk += np.sign(dy) * kr * 1.5 * np.exp(-(d / (kr * 2.6)) ** 2)
        knot = np.maximum(knot, smooth(kr, kr * .6, np.sqrt((dx * .8) ** 2 + dy ** 2)))
    ph = (y + wob - yk) / n * 64
    ring = .5 + .5 * np.sin(2 * np.pi * (ph + (spectral(n, 2.0, 1, 40, seed + 2, (8, 1)) - .5) * 1.4))
    fib = spectral(n, .9, 60, 1000, seed + 3, (34, 1))
    fib2 = spectral(n, 1.2, 14, 400, seed + 4, (20, 1))
    chk = smooth(.90, .985, spectral(n, 1.2, 10, 260, seed + 5, (30, 1))) * smooth(.4, .7, spectral(n, 2.2, 1, 8, seed + 6))
    big = spectral(n, 2.4, 1, 10, seed + 7)
    late = smooth(.55, .95, ring)
    h = late * .0007 + (fib - .5) * .0005 + (fib2 - .5) * .0007 - chk * .0055 + knot * .0006
    a = mix3((.47, .415, .35), (.35, .285, .225), late * .8)
    a = mix3(a, np.array((.52, .50, .47), F), smooth(.35, .8, big) * .6)
    a = a * (1 + (fib - .5) * .30 + (fib2 - .5) * .26)[..., None]
    a = mix3(a, np.array((.16, .10, .07), F), np.clip(knot * .75 + chk * .85, 0, 1))
    return finish(a, h, .84 + (fib - .5) * .14 - knot * .12, size)


def asphalt(n=N0, seed=151):
    size = 2.0
    f1, f2, cid = worley(n, 210, seed)
    f1b, _, cidb = worley(n, 120, seed + 1)
    big = spectral(n, 2.5, 1, 10, seed + 2)
    mid = spectral(n, 1.9, 8, 160, seed + 3)
    fine = spectral(n, .7, 200, 1000, seed + 4)
    st = smooth(.52, .22, f1)
    stb = smooth(.46, .24, f1b) * (cidb > .55)
    worn = smooth(.3, .8, mid * .5 + big * .5)
    h = st * .0011 + stb * .0016 + (mid - .5) * .0022 + (big - .5) * .004 + (fine - .5) * .0004
    crk = N.cracks(n, 2.6, seed + 5, .016, 34, .5)
    h -= crk * .006
    base = mix3((.115, .115, .118), (.19, .188, .185), big)
    tone = np.stack([.20 + cid * .26, .195 + cid * .25, .185 + cid * .24], -1)
    a = mix3(base, tone, np.clip(st * worn * .85 + stb * worn * .7, 0, 1))
    a = a * (1 + (fine - .5) * .3 - crk * .6)[..., None]
    a = mix3(a, np.array((.36, .33, .28), F), smooth(.55, .95, spectral(n, 2.2, 2, 60, seed + 6)) * (1 - st) * .35)
    return finish(a, h, .86 - worn * st * .14 + (fine - .5) * .1, size)


def stone_tone(cid, fine):
    """Mixed crushed granite: mostly cool greys, some buff, a few dark and a few pale."""
    c = np.clip(cid, 0, 1)
    g = .30 + .24 * (c * 5.1 % 1) + .16 * smooth(.86, .95, c) - .13 * smooth(.12, .04, c)
    w = (c * 11.9 % 1 - .35) * .085
    return np.stack([g + w, g + w * .35, g - w * .7], -1) * (1 + (fine - .5) * .32)[..., None]


def ground(n=N0, seed=171):
    """Cess: trodden grit, fines and small angular stones pressed into dark soil."""
    size = 2.0
    big = spectral(n, 2.6, 1, 10, seed)
    mid = spectral(n, 2.0, 6, 120, seed + 1)
    fine = spectral(n, .8, 160, 1000, seed + 2)
    h = (big - .5) * .020 + (mid - .5) * .007 + (fine - .5) * .0008
    a = mix3((.205, .175, .145), (.335, .295, .245), mid * .6 + big * .4)
    a = a * (1 + (fine - .5) * .45)[..., None]
    r = .93 - smooth(.6, .2, big) * .12
    px = size / n
    H = h / px
    H, i0 = N.stones(n, 9000, 7, 17, seed + 10, H, .55)
    H, i1 = N.stones(n, 1500, 16, 40, seed + 11, H, .60)
    H, i2 = N.stones(n, 170, 36, 66, seed + 12, H, .62)
    H, i3 = N.stones(n, 5000, 5, 13, seed + 13, H, .45)
    cid = np.where(i3 >= 0, i3, np.where(i2 >= 0, i2, np.where(i1 >= 0, i1, i0)))
    on = N.blur((cid >= 0).astype(F), .7)
    # Fines wash over the lowest stones.
    silt = smooth(.45, .75, spectral(n, 2.4, 2, 40, seed + 14))
    on = on * (1 - silt * .75)
    a = mix3(a, stone_tone(cid, fine), on * .92)
    h = mix(h, H * px, .35 + .65 * (1 - silt))
    r = r - on * .06
    return finish(a, h, r, size)


def ballast(n=N0, seed=251):
    """Fresh-tipped 30-65 mm track ballast, used where individual stones are no longer modelled."""
    size = 2.0
    px = size / n
    fine = spectral(n, .8, 160, 1000, seed)
    mid = spectral(n, 1.8, 10, 200, seed + 1)
    H = np.zeros((n, n), F)
    H, a0 = N.stones(n, 5200, 30, 62, seed + 2, H, .30, 6)
    H, a1 = N.stones(n, 4200, 30, 68, seed + 3, H, .42, 5)
    cid = np.where(a1 >= 0, a1, a0)
    H = H - N.blur(H, 90)
    h = H * px + (mid - .5) * .0014 + (fine - .5) * .0004
    a = stone_tone(cid, fine) * (1 + (mid - .5) * .25)[..., None]
    deep = smooth(-4, -26, H)
    a = mix3(a, np.array((.16, .135, .11), F), deep * .75)
    return finish(a, h, .84 + (mid - .5) * .14, size, ao=1 - deep * .6)


def stone(n=N0, seed=191):
    """Sawn limestone ashlar skin: fossil flecks, soft pitting, vertical rain staining."""
    size = 2.0
    big = spectral(n, 2.5, 1, 14, seed)
    mid = spectral(n, 1.8, 8, 200, seed + 1)
    fine = spectral(n, .8, 160, 1000, seed + 2)
    fleck = N.pits(n, 5000, .8, 6, seed + 3, 4)
    vein = smooth(.7, .95, spectral(n, 2.0, 4, 120, seed + 4, (.5, 1.6)))
    streak = spectral(n, 1.8, 3, 220, seed + 5, (1, 16))
    h = (big - .5) * .0010 + (mid - .5) * .0006 + (fine - .5) * .00022 - fleck * .0014
    a = mix3((.565, .53, .465), (.685, .655, .59), big * .5 + mid * .5)
    a = a * (1 + (fine - .5) * .10 - fleck * .25 - vein * .08)[..., None]
    a = a * (1 - smooth(.5, .95, streak) * .22)[..., None]
    return finish(a, h, .80 + (mid - .5) * .14, size)


def felt(n=N0, seed=211):
    """Mineral roofing felt / tar, also used for dark rubberised coatings."""
    size = 2.0
    f1, _, cid = worley(n, 320, seed)
    big = spectral(n, 2.5, 1, 12, seed + 1)
    mid = spectral(n, 2.0, 8, 160, seed + 2)
    h = smooth(.5, .2, f1) * .0006 + (big - .5) * .006 + (mid - .5) * .0014
    g = .15 + cid * .13 + (big - .5) * .06
    a = np.stack([g, g * .99, g * .97], -1)
    a = mix3(a, np.array((.40, .385, .35), F), smooth(.6, .95, mid * .5 + big * .5) * .35)
    return finish(a, h, .90 + (mid - .5) * .1, size)


ALL = [concrete, slab, brick, rust, steel, paint, wood, asphalt, ground, ballast, stone, felt]


# -- cloth and skin: small tiles, close to white where a shader tints them ------------------------------------------------
def _loops(n, wales, courses, seed, wobble=.10, yarn=.23):
    """Face of a plain knit: stacked V stitches. Returns yarn height 0..1 and a random tone per stitch."""
    x, y = N.grid(n)
    wx = (spectral(n, 1.6, 3, 60, seed) - .5) * wobble * 2
    wy = (spectral(n, 1.6, 3, 60, seed + 1) - .5) * wobble * 2
    u, v = x / n * wales + wx, y / n * courses + wy
    iu = np.floor(u).astype(int) % wales
    fu, h = u - np.floor(u), np.zeros((n, n), F)
    tone = np.zeros((n, n), F)
    r = N.rng(seed + 2).random((courses, wales)).astype(F)
    for up in (0, 1):                                                       # a loop reaches behind the one above it
        fv = v - np.floor(v) + up
        row = (np.floor(v).astype(int) - up) % courses
        for s in (-1, 1):
            c = .5 + s * (.06 + .30 * np.clip(fv, 0, 1.3) ** .8)
            d = np.abs(fu - c) / yarn
            q = np.sqrt(np.clip(1 - d * d, 0, 1)) * (.55 + .45 * np.sin(np.pi * np.clip(fv / 1.35, 0, 1))) * (fv < 1.35)
            m = q > h
            h, tone = np.where(m, q, h), np.where(m, r[row, iu], tone)
    return h.astype(F), tone


def jersey(n=N0, seed=311):
    """Fine plain knit, slightly brushed. 160 mm tile, 0.95 mm wales."""
    size = .16
    h, tone = _loops(n, 168, 224, seed)
    fibre = spectral(n, .7, 200, 1000, seed + 5, (1, .35))
    fuzz = spectral(n, 1.5, 20, 400, seed + 6)
    soft = smooth(.35, .8, spectral(n, 2.2, 2, 24, seed + 7))                # brushed where it has been worn
    H = h * (.00020 - .00007 * soft) + (fibre - .5) * .00006 + (fuzz - .5) * .00010
    a = .80 + .12 * h + (tone - .5) * .07 + (fibre - .5) * .10 + (fuzz - .5) * .06
    a = np.repeat(np.clip(a, 0, 1)[..., None], 3, 2)
    return finish(a, H, .88 + (fuzz - .5) * .08, size, ao_gain=1.2)


def ribknit(n=N0, seed=331):
    """Two-by-two rib. 160 mm tile, 48 ribs."""
    size = .16
    h, tone = _loops(n, 192, 208, seed, wobble=.06)
    x, _ = N.grid(n)
    w = (spectral(n, 1.8, 2, 40, seed + 4) - .5) * .10
    p = (x / n * 48 + w) % 1
    ridge = np.sqrt(np.clip(1 - ((p - .5) / .42) ** 2, 0, 1))
    fibre = spectral(n, .7, 200, 1000, seed + 5, (1, .35))
    H = ridge * .00085 + h * .00016 * (.4 + .6 * ridge) + (fibre - .5) * .00005
    a = (.62 + .24 * ridge + .10 * h + (tone - .5) * .06 + (fibre - .5) * .10)
    a = np.repeat(np.clip(a, 0, 1)[..., None], 3, 2)
    return finish(a, H, .90 + (fibre - .5) * .06, size, ao=.55 + .45 * ridge)


def meshknit(n=N0, seed=351):
    """Engineered mesh of a running shoe: rows of oval eyelets between raised yarns. 96 mm tile."""
    size = .096
    x, y = N.grid(n)
    w = (spectral(n, 1.8, 3, 50, seed) - .5) * .12
    u, v = x / n * 40 + w, y / n * 28
    row = np.floor(v)
    u = u + (row % 2) * .5
    fu, fv = u - np.floor(u) - .5, v - row - .5
    d = np.sqrt((fu / .30) ** 2 + (fv / .36) ** 2)
    hole = smooth(1.08, .78, d)
    rim = np.exp(-((d - 1.22) / .22) ** 2)
    h, tone = _loops(n, 160, 196, seed + 3, wobble=.05)
    fibre = spectral(n, .7, 200, 1000, seed + 5)
    H = rim * .00022 + h * .00010 * (1 - hole) - hole * .00055 + (fibre - .5) * .00003
    a = (.80 + .10 * h + (tone - .5) * .06 + (fibre - .5) * .08) * (1 - .78 * hole) + rim * .05
    a = np.repeat(np.clip(a, 0, 1)[..., None], 3, 2)
    return finish(a, H, .78 + hole * .15, size, ao=1 - .6 * hole)


def skin(n=N0, seed=371):
    """Skin relief: a net of fine creases between small plateaus, pores, and uneven blood and pigment. 60 mm tile."""
    size = .06
    f1, f2, cid = worley(n, 84, seed, warp_px=None, aspect=(1, .8))
    g1, g2, _ = worley(n, 38, seed + 1)
    net = smooth(.16, .0, f2 - f1) * .6 + smooth(.12, .0, g2 - g1) * .55
    pore = N.pits(n, 1500, 1.6, 4.6, seed + 2, 2.0)
    mid = spectral(n, 2.0, 5, 90, seed + 3)
    big = spectral(n, 2.4, 1, 9, seed + 4)
    fine = spectral(n, .9, 150, 900, seed + 5)
    H = -net * .000034 - pore * .000055 + (mid - .5) * .00005 + (fine - .5) * .000010 + (cid - .5) * .000008
    red = (mid - .5) * .10 + (big - .5) * .10
    v = .90 + (fine - .5) * .04 - net * .035 - pore * .10
    a = np.stack([v * (1 + red * .25), v * (1 - red * .55), v * (1 - red * .60)], -1)
    freckle = N.pits(n, 260, 1.5, 6.5, seed + 6, 4.0)
    a = a * (1 - freckle[..., None] * np.array((.14, .22, .28), F))
    return finish(a, H, .50 + (mid - .5) * .14 + net * .06 - pore * .05, size, ao=1 - pore * .25)


ALL += [jersey, ribknit, meshknit, skin]
