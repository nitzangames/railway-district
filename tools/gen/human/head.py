"""Head and neck. Built in a frame at eye level on the mid line, level with the ear canals: y up, face towards -z, then placed on the skeleton."""
import numpy as np
from kit.implicit import Shape, Vox, ball, box, cone, ell, half, sweep
from .skeleton import X, Y, Z, rot

EYE = np.array([.0315, .0, -.0735])          # centre of the right eyeball
EYE_R = .0121


class Face:
    """Numbers that make a face someone's. All are factors around 1 unless noted; metres where noted."""

    def __init__(self, width=1.0, jaw=1.0, nose=1.0, nose_width=1.0, lips=1.0, brow=1.0, cheek=1.0, chin=1.0, eyes=1.0, gaunt=1.0, k=1.0):
        self.__dict__.update({a: b for a, b in locals().items() if a != 'self'})


def head(f=Face(), h=.0018, neck=1.0):
    """The skin of head and neck as a Vox in the head frame."""
    v = Vox((-.115, -.265, -.150), (.115, .128, .135), h, reach=.045)
    w = f.width
    B = lambda s, k: v.add(s, k, True)
    C = lambda s, k: v.cut(s, k, True)
    # Skull.
    v.add(ell((0, .032, .012), (.0745 * w, .0790, .0960), p=2.1))
    v.add(ell((0, .044, -.030), (.063 * w, .056, .0625), p=2.2), .03)
    # Face from brow to chin.
    v.add(sweep([(0, y, z, a * w, b) for y, z, a, b in (
        (.030, -.026, .064, .0660), (-.012, -.030, .0620, .0620), (-.040, -.034, .0575 * f.gaunt, .0610), (-.066, -.040, .0490 * f.jaw, .0565), (-.088, -.049, .0375 * f.jaw, .0465), (-.104, -.060, .025 * f.jaw, .0320))], p=2.25, axis=-Y), .02)
    B(cone((.0455 * f.jaw * w, -.064, -.008), (.013 * f.jaw, -.1055, -.076), .0130, .0120), .030)          # jaw line
    B(ell((.050 * w, -.030, -.026), (.0155, .034, .024), rot(Z, 6)), .025)                                 # chewing muscle
    B(ell((.0425 * w * f.cheek, -.0225, -.0640), (.0175, .0110, .0165), rot(Y, -32) @ rot(Z, -14)), .030)     # cheekbone
    B(cone((.0500 * w * f.cheek, -.017, -.050), (.0650 * w, -.009, -.008), .0070, .005), .028)
    B(ell((.0330 * w, -.0480, -.0680), (.0165, .0220, .0180)), .030)                # and its arch back to the ear
    v.add(ell((0, -.1015, -.0835 - .004 * (f.chin - 1)), (.0175 * f.chin, .0135, .0135)), .018)            # chin
    # Brow and sockets.
    b = f.brow
    B(cone((.010, .0145, -.0885), (.030, .0195, -.0840), .0078 * b, .0078 * b), .016)
    B(cone((.030, .0195, -.0840), (.0475 * w, .0120, -.0665), .0078 * b, .0070 * b), .016)
    C(ell((.0325, .0000, -.1035), (.0180, .0118, .0170), rot(Z, -4)), .012)
    C(ell((.0175, -.002, -.0995), (.0065, .011, .0100)), .010)
    # Eyelids: a skin over the eyeball, opened along an almond.
    e = EYE
    B(ball(e, EYE_R + .0019), .0060)
    B(ell(e + (.002, -.0125, .0012), (.0135, .0050, .0105)), .008)                                          # the soft bag below
    lidm = rot(Z, 5)
    B(cone(e + (-.0125, .0058, -.0060), e + (.0010, .0094, -.0092), .0022, .0026), .005)                    # fold above the upper lid
    B(cone(e + (.0010, .0094, -.0092), e + (.0150, .0050, -.0040), .0026, .0022), .005)
    op = f.eyes

    def almond(x, y, z):
        a, c = (x - e[0]) * lidm[0, 0] + (y - e[1]) * lidm[1, 0], (x - e[0]) * lidm[0, 1] + (y - e[1]) * lidm[1, 1]
        t = np.clip(np.abs(a + .0006) / .0142, 0, 1)
        up, dn = .0043 * op * (1 - t ** 2.4), .0050 * (1 - t ** 2.0)
        d = np.maximum(c - up + .0004, -c - dn)
        d = np.maximum(d, np.abs(a + .0006) - .0142)
        return np.maximum(d * .85, z - (e[2] - .0010))
    C(Shape(almond, e - (.017, .012, .03), e + (.017, .012, .0)), .0012)
    B(ell((.0166, -.0018, -.0815), (.0028, .0022, .0030)), .003)                                            # tear duct
    # Nose.
    n, nw = f.nose, f.nose_width
    v.add(cone((0, .007, -.0880), (0, -.016, -.0985 - .004 * (n - 1)), .0062, .0068), .013)
    v.add(cone((0, -.016, -.0985 - .004 * (n - 1)), (0, -.0365, -.1115 - .009 * (n - 1)), .0066, .0074), .010)
    v.add(ell((0, -.0383, -.1130 - .010 * (n - 1)), (.0088 * nw, .0074, .0080)), .008)
    B(ell((.0056 * nw, -.0400, -.1120 - .009 * (n - 1)), (.0054, .0056, .0066)), .006)
    B(ell((.0125 * nw, -.0425, -.1010), (.0050, .0064, .0095), rot(Y, -16)), .0065)
    B(ell((.0135 * nw, -.0410, -.0950), (.0065, .0085, .0070)), .012)
    v.add(cone((0, -.0448, -.1130), (0, -.0510, -.1010), .0030, .0036), .005)                                # between the nostrils
    C(ell((.0064 * nw, -.0486, -.1060), (.0032, .0046, .0060), rot(Y, 18) @ rot(X, -14)), .0026)
    C(cone((.0190 * nw, -.041, -.1015), (.0300, -.0660, -.0985), .0028, .0022), .012)                        # fold from nose to mouth
    # Mouth.
    v.add(ell((0, -.0705, -.0836), (.0285, .0205, .0160)), .019)
    v.cut(cone((0, -.0545, -.1055), (0, -.0610, -.1065), .0020, .0024), .005)                                # groove above the lip
    l = f.lips
    skin = v.like()
    xs = np.array([0, .0066, .0142, .0214, .0272])

    def along(ys, rs, sink, k, op, field):
        q = [(x, y, field.front(x, y) + s) for x, y, s in zip(xs, ys, sink)]
        for i in range(len(xs) - 1):
            op(cone(q[i], q[i + 1], rs[i], rs[i + 1]), k)
    along((-.0683, -.0676, -.0686, -.0704, -.0719), np.array((.0030, .0033, .0031, .0023, .0012)) * l, (.0025, .0024, .0025, .0025, .0019), .0046, B, skin)
    along((-.0774, -.0772, -.0762, -.0744, -.0725), np.array((.0043, .0042, .0036, .0025, .0012)) * l, (.0036, .0036, .0034, .0028, .0019), .0046, B, skin)
    lips = v.like()
    along((-.0727, -.0724, -.0726, -.0726, -.0721), (.0008, .0008, .0008, .0007, .0006), (.0002, .0002, .0002, .0002, .0002), .0022, C, lips)
    y = -.0878
    v.cut(cone((-.012, y, skin.front(0, y) - .0022), (.012, y, skin.front(0, y) - .0022), .0034, .0034), .012)     # and below the lower one
    # Ears.
    ear = rot(Y, 24) @ rot(X, -10)
    c = np.array([.0745 * w, -.006, .012])
    at = lambda x, y, z: c + ear @ np.array([x, y, z])
    B(ell(at(.0045, .002, .0055), (.0050, .0305, .0185), ear), .007)
    B(ell(at(-.004, -.004, -.004), (.0080, .0200, .0100), ear), .010)
    rim = [at(*p) for p in ((.003, -.002, -.010), (.006, .014, -.0125), (.009, .027, -.004), (.011, .030, .008), (.012, .020, .0185), (.011, .004, .0195), (.009, -.012, .0145), (.007, -.022, .006))]
    rad = (.0022, .0024, .0026, .0028, .0028, .0026, .0026, .0030)
    for i in range(len(rim) - 1):
        B(cone(rim[i], rim[i + 1], rad[i], rad[i + 1]), .003)
    B(ell(at(.0065, -.027, .0015), (.0040, .0080, .0070), ear), .005)
    C(ell(at(.0115, -.003, .0010), (.0070, .0120, .0078), ear), .003)
    C(cone(at(.0125, .013, .0130), at(.0120, .021, .004), .0032, .0030), .003)
    B(cone(at(.0085, .008, .0105), at(.0075, -.011, .0105), .0026, .0026), .003)
    B(ell(at(.0055, -.004, -.0100), (.0034, .0060, .0040), ear), .003)
    # Neck: from the skull down into the collar.
    v.add(sweep([(0, -.040, .022, .050 * neck, .052), (0, -.085, .017, .053 * neck, .055), (0, -.140, .022, .056 * neck, .056), (0, -.200, .030, .064 * neck, .060), (0, -.262, .036, .085 * neck, .066)], axis=-Y), .028)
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
