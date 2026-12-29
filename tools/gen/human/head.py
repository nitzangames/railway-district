"""Head and neck. Built in a frame at eye level on the mid line, level with the ear canals: y up, face towards -z, then placed on the skeleton."""
import numpy as np
from kit.implicit import Shape, Vox, ball, box, cone, ell, half, sweep
from .skeleton import X, Y, Z, rot

EYE = np.array([.0315, .0, -.0735])          # centre of the right eyeball
EYE_R = .0121


class Face:
    """Numbers that make a face someone's. All are factors around 1 unless noted; metres where noted."""

    def __init__(self, width=1.0, jaw=1.0, nose=1.0, nose_width=1.0, lips=1.0, brow=1.0, cheek=1.0, chin=1.0, eyes=1.0, gaunt=1.0, lines=.5, k=1.0):
        self.__dict__.update({a: b for a, b in locals().items() if a != 'self'})


def _s(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def _g(x, r):
    return np.exp(-(x / r) ** 2)


def _arch(t):
    return np.maximum(np.sin(np.pi * t), 0)


class Lips:
    """Where the lips are and how full, as functions of the place seen from the front. Everything about the mouth is taken from here: shape, colour, beard."""

    def __init__(self, f):
        self.w, self.full = .0262, f.lips

    def lines(self, x):
        """Heights of the upper border, the line where they meet, and the lower border."""
        t = np.clip(np.abs(x) / self.w, 0, 1)
        mid = -.0722 - .0008 * _g(x, .0052) + .0004 * np.sin(np.pi * t) + .0004 * t ** 3
        up = np.interp(np.abs(x), [0, .0030, .0062, .0110, .0170, .0225, self.w], [.0062, .0067, .0076, .0066, .0043, .0019, 0]) * (.55 + .45 * self.full)
        lo = .0096 * np.maximum(1 - t ** 2.3, 0) ** .85 * (.45 + .55 * self.full)
        return mid + up, mid, mid - lo

    def relief(self, x, y):
        """Metres the face stands out here because of the mouth."""
        ax = np.abs(x)
        top, mid, low = self.lines(x)
        t = np.clip(ax / self.w, 0, 1)
        fade = np.maximum(1 - t ** 2.6, 0) ** .7
        u = np.clip((y - mid) / np.maximum(top - mid, 1e-4), 0, 3)
        v = np.clip((mid - y) / np.maximum(mid - low, 1e-4), 0, 3)
        # Upper lip: rolls out of the line where they meet, flat towards its border, which is a fine ridge; lower lip: rounder and fuller.
        upper = .0027 * _arch(np.clip(u, 0, 1) ** .62) ** .8 * (.8 + .2 * _g(ax, .006)) + .0012 * _s(.0, .75, u) * (1 - _s(1.0, 1.75, u))
        lower = .0043 * _arch(np.clip(v, 0, 1) ** .74) ** .85 * (.88 + .12 * _g(ax - .0075, .005)) + .0004 * _s(.2, .9, v) * (1 - _s(1, 1.5, v))
        d = np.where(y > mid, upper, lower) * fade * (.4 + .6 * self.full)
        d = d - .0019 * _g(y - mid, .00115) * (1 - _s(self.w * .90, self.w * 1.04, ax))                 # the line
        d = d - .0017 * _g(np.hypot(ax - self.w - .0004, (y - mid) * .8), .0034)      # corners lie in a small hollow
        # Groove from the nose to the bow of the upper lip, between two soft ridges.
        phil = _s(-.0660, -.0620, y) * _s(-.0490, -.0530, y)
        d = d + phil * (.0006 * _g(ax - .0060, .0021) - .0010 * _g(ax, .0034))
        # Hollow between the lower lip and the chin.
        return d - .0026 * _g(y + .0885 + .10 * ax, .0050) * (1 - _s(.010, .024, ax))

    def mask(self, x, y, soft=.0007):
        """1 on the red of the lips."""
        top, mid, low = self.lines(x)
        return _s(-soft, soft, np.minimum(top - y, y - low)) * (1 - _s(self.w - .0025, self.w + .0002, np.abs(x)))


def fold(x, y):
    """Metres the skin stands out along the fold from the wing of the nose past the corner of the mouth: a crease and the cheek above it."""
    ax = np.abs(x)
    line = np.interp(y, [-.082, -.074, -.066, -.056, -.047, -.040], [.0375, .0358, .0325, .0272, .0218, .0186])
    on = _s(-.082, -.066, y) * _s(-.0365, -.0440, y)
    return on * (.0011 * _g(ax - line - .0060, .0060) - .0010 * _g(ax - line, .0021))


def lids(f):
    """Outline of the open eye: half its length, height of the upper and of the lower lid's edge over the eye's middle at t = -1 (inner corner) .. 1."""
    op = f.eyes
    return .0143, lambda t: .0050 * op * np.maximum(1 - np.abs(t + .12) ** 2.5 / 1.32, 0) ** .9 + .0004 * t, lambda t: -.0050 * np.maximum(1 - np.abs(t - .10) ** 2.3 / 1.24, 0) ** .85


def across(x, y):
    """A place on the face as metres along the opening of the nearer eye, outwards, and up from its middle."""
    x, L = np.abs(x) - EYE[0], across.lean
    return x * L[0, 0] + (y - EYE[1]) * L[1, 0], x * L[0, 1] + (y - EYE[1]) * L[1, 1]


across.lean = rot(Z, 4)                                                      # the outer corner lies a little higher


def lid_fold(f, x, y, z):
    """Metres the skin stands out round the eye: the fold above the upper lid, the skin that hangs over it, the edge of the lid and the line under the lower one."""
    long, upper, _ = lids(f)
    a, c = across(x, y)
    t = a / .0175
    at = .0092 - .0052 * np.abs(t + .05) ** 2.2
    on = (1 - _s(.72, 1.05, np.abs(t))) * _s(-.060, -.070, z)
    lash = c - upper(np.clip(a / long, -1, 1))
    return on * (.0013 * _g(c - at - .0030, .0030) - .0015 * _g(c - at, .0010) + .0005 * _g(lash - .0010, .0011) * (np.abs(a) < long)) - on * .0006 * _g(c + .0105 - .0030 * t * t, .0013)


def head(f=Face(), h=.0014, neck=1.0):
    """The skin of head and neck as a Vox in the head frame."""
    v = Vox((-.115, -.265, -.150), (.115, .128, .135), h, reach=.040)
    w, j = f.width, f.jaw
    B = lambda s, k: v.add(s, k, True)
    C = lambda s, k: v.cut(s, k, True)
    # Skull.
    v.add(ell((0, .032, .012), (.0745 * w, .0790, .0960), p=2.1))
    v.add(ell((0, .044, -.030), (.063 * w, .056, .0625), p=2.2), .03)
    # Face from brow to chin.
    v.add(sweep([(0, y, z, a * w, b) for y, z, a, b in (
        (.030, -.026, .064, .0660), (-.012, -.030, .0610, .0610), (-.040, -.034, .0555 * f.gaunt, .0590), (-.066, -.040, .0500 * j, .0560), (-.087, -.047, .0385 * j, .0465), (-.099, -.055, .0235 * j, .0335))], p=2.3, axis=-Y), .02)
    B(ell((.0490 * w * j, -.0580, -.0060), (.0085, .0170, .0170), rot(X, -18)), .024)                       # corner of the jaw
    B(cone((.0475 * j * w, -.0690, -.0100), (.0165 * j, -.1015, -.0740), .0105, .0088), .022)               # and its edge
    B(ell((.0505 * w, -.0330, -.0230), (.0130, .0300, .0200), rot(Z, 5)), .024)                             # chewing muscle
    B(ell((.0440 * w * f.cheek, -.0205, -.0635), (.0165, .0095, .0150), rot(Y, -34) @ rot(Z, -16)), .026)   # cheekbone
    B(cone((.0520 * w * f.cheek, -.0150, -.0500), (.0660 * w, -.0080, -.0080), .0060, .0045), .024)         # and its arch back to the ear
    B(ell((.0320 * w, -.0420, -.0740), (.0150, .0190, .0145), rot(Z, 14)), .026)                            # flesh beside the nose
    v.add(ell((0, -.0995, -.0860 - .005 * (f.chin - 1)), (.0135 * f.chin, .0095, .0125)), .014)             # chin
    B(ell((.0088 * f.chin, -.1035, -.0820), (.0080, .0070, .0090)), .010)
    # Brow and sockets.
    b = f.brow
    B(cone((.0085, .0140, -.0880), (.029, .0185, -.0845), .0074 * b, .0078 * b), .014)
    B(cone((.029, .0185, -.0845), (.0480 * w, .0110, -.0665), .0078 * b, .0066 * b), .014)
    C(ell((.0325, .0005, -.1045), (.0195, .0125, .0175), rot(Z, -5)), .012)
    C(ell((.0165, -.0010, -.1000), (.0060, .0110, .0105)), .009)
    # Eyelids: a skin over the eyeball, opened along an almond.
    e = EYE
    B(ball(e, EYE_R + .0017), .0060)
    B(ell(e + (.003, -.0128, .0016), (.0140, .0046, .0100)), .009)                                          # the soft bag below
    long, upper, under = lids(f)
    lean = across.lean

    crease = lambda x, y, z: lid_fold(f, x, y, z)
    v.swell(crease, (-.058, -.022, -.125), (.058, .024, -.055))

    def almond(x, y, z):
        a, c = (x - e[0]) * lean[0, 0] + (y - e[1]) * lean[1, 0], (x - e[0]) * lean[0, 1] + (y - e[1]) * lean[1, 1]
        t = np.clip(a / long, -1, 1)
        d = np.maximum(np.maximum(c - upper(t), under(t) - c), np.abs(a) - long)
        # Only down to just under the front of the eyeball, and beside it no deeper than its edge: no gap opens at the corners.
        ball_ = e[2] + .0008 - np.sqrt(np.maximum(EYE_R ** 2 - (x - e[0]) ** 2 - (y - e[1]) ** 2, .0046 ** 2))
        return np.maximum(d * .85, (z - ball_) * .7)
    C(Shape(almond, e - (.018, .012, .03), e + (.018, .012, .0)), .0010)
    B(ell((.0172, -.0012, -.0808), (.0024, .0017, .0024)), .0020)                                           # tear duct
    # Nose.
    n, nw = f.nose, f.nose_width
    T = lambda z: z - .008 * (n - 1)
    v.add(cone((0, .0070, -.0895), (0, -.0150, T(-.1005)), .0046, .0052), .013)
    v.add(cone((0, -.0150, T(-.1005)), (0, -.0350, T(-.1130)), .0052, .0068), .010)
    B(cone((.0045, -.0060, -.0890), (.0070, -.0300, -.0985), .0040, .0050), .012)                            # its sides
    v.add(ell((0, -.0380, T(-.1140)), (.0080 * nw, .0072, .0082)), .007)
    B(ell((.0046 * nw, -.0390, T(-.1140)), (.0050, .0054, .0068)), .006)
    B(ell((.0122 * nw, -.0425, -.1015), (.0046, .0064, .0092), rot(Y, -18) @ rot(X, 12)), .0055)
    B(ell((.0125 * nw, -.0400, -.0945), (.0066, .0080, .0070)), .010)
    v.add(cone((0, -.0445, T(-.1130)), (0, -.0500, -.1020), .0028, .0036), .005)                             # between the nostrils
    C(ell((.0062 * nw, -.0482, -.1070), (.0030, .0042, .0062), rot(Y, 18) @ rot(X, -14)), .0022)
    crook = lambda x, y, z: -.0011 * _g(np.hypot(np.hypot(np.abs(x) - .0150 * nw, y + .0385), z + .1010), .0032)
    v.swell(crook, (-.03, -.05, -.12), (.03, -.026, -.085))                                                # behind the wings
    # Mouth: over the curve of the teeth.
    v.add(ell((0, -.0720, -.0800), (.0320, .0230, .0205)), .024)
    lips = Lips(f)
    v.swell(lambda x, y, z: (lips.relief(x, y) + f.lines * fold(x, y)) * _s(-.070, -.082, z), (-.050, -.106, -.130), (.050, -.034, -.066))
    # Ears.
    ear = rot(Y, 27) @ rot(Z, -9) @ rot(X, -10)
    c = np.array([.0715 * w, -.007, .010])
    at = lambda x, y, z: c + ear @ np.array([x, y, z])
    B(ell(at(.0025, .003, .0050), (.0040, .0280, .0170), ear), .005)
    B(ell(at(-.0050, -.002, -.002), (.0075, .0180, .0100), ear), .009)
    rim = [at(*p) for p in ((.0020, .001, -.0085), (.0035, .015, -.0112), (.0050, .0255, -.0055), (.0060, .0295, .0050), (.0068, .0220, .0165), (.0064, .0070, .0200), (.0052, -.0085, .0165), (.0036, -.0195, .0090))]
    rad = (.0018, .0022, .0024, .0025, .0025, .0023, .0021, .0021)
    for i in range(len(rim) - 1):
        B(cone(rim[i], rim[i + 1], rad[i], rad[i + 1]), .0028)
    B(ell(at(.0024, -.0250, .0035), (.0032, .0070, .0062), ear), .005)                                      # lobe
    C(ell(at(.0078, -.0035, .0015), (.0062, .0112, .0074), ear), .003)                                      # hollow
    C(cone(at(.0072, .0140, .0120), at(.0066, .0210, .0030), .0027, .0023), .0025)
    B(cone(at(.0046, .0105, .0098), at(.0042, -.0100, .0116), .0022, .0022), .0028)
    B(ell(at(.0036, -.0045, -.0090), (.0026, .0052, .0036), ear), .003)
    # Neck: from the skull down into the collar.
    v.add(sweep([(0, -.040, .022, .050 * neck, .052), (0, -.085, .017, .053 * neck, .055), (0, -.140, .022, .056 * neck, .056), (0, -.200, .030, .064 * neck, .060), (0, -.262, .036, .085 * neck, .066)], axis=-Y), .022)
    B(cone((.054 * w, -.042, .020), (.034, -.130, -.012), .0115, .0115), .014)
    B(cone((.034, -.130, -.012), (.011, -.212, -.030), .0115, .0080), .014)
    v.add(ell((0, -.140, -.0310), (.011, .016, .011)), .014)
    v.add(cone((0, -.150, -.022), (0, -.215, -.020), .0150, .0150), .02)
    v.cut(ell((0, -.222, -.050), (.010, .012, .013)), .014)
    B(cone((.018, -.226, -.030), (.09, -.216, .000), .0085, .009), .012)
    B(cone((.020, -.110, .048), (.082, -.243, .042), .015, .022), .034)
    return v


def eyeball(seg=40):
    """Eye with a bulging cornea, looking along -z: points, quads, and per point the angle off the axis in radians."""
    r = EYE_R
    ang = np.r_[np.linspace(0, .62, 12), np.linspace(.70, 1.75, 9)]
    a = np.arange(seg) * 2 * np.pi / seg
    # The cornea is a smaller sphere set forward; both meet at the limbus.
    P, A = [], []
    rc, off = .0082, None
    lim = .50
    off = r * np.cos(lim) - np.sqrt(rc ** 2 - (r * np.sin(lim)) ** 2)
    for t in ang:
        s, c = np.sin(t), np.cos(t)
        q = off * c + np.sqrt(np.maximum(rc ** 2 - (off * s) ** 2, 0))
        d = r + max(q - r, 0) * np.clip((lim + .06 - t) / .12, 0, 1)
        P.append(np.stack([d * s * np.cos(a), d * s * np.sin(a), np.full(seg, -d * c)], 1))
        A.append(np.full(seg, t))
    n = len(ang)
    i, j = np.meshgrid(np.arange(n - 1), np.arange(seg), indexing='ij')
    Q = np.stack([i * seg + j, i * seg + (j + 1) % seg, (i + 1) * seg + (j + 1) % seg, (i + 1) * seg + j], -1).reshape(-1, 4)
    return np.concatenate(P), Q, np.concatenate(A)
