"""Anatomy: bones and muscles as volumes that melt into one skin."""
import numpy as np
from kit.implicit import Vox, ball, box, cone, ell, half, sweep
from .skeleton import SIDES, X, Y, Z, rot


def _axes(d, side=X):
    """Rotation whose Y column runs along d."""
    d = d / np.linalg.norm(d)
    u = side - (side @ d) * d
    u /= np.linalg.norm(u)
    return np.stack([u, d, np.cross(u, d)], 1)


def torso_and_limbs(sk, h=.006, muscle=1.0, fat=0.0, neck=1.0):
    """Everything below the jaw except hands; the feet are bare stumps meant for shoes. Returns a Vox."""
    J, k = sk.J, sk.k
    dy = J['thigh_r'][1] - .916 * k
    w = abs(J['upperarm_r'][0]) / (.178 * k)                                 # breadth of shoulders and hips against the average
    q = abs(J['thigh_r'][0]) / (.092 * k)
    lo = np.minimum.reduce(list(J.values())) - .14
    hi = np.maximum.reduce(list(J.values())) + .16
    lo[1] = -.03
    v = Vox(lo, hi, h)
    P = lambda x, y, z: np.array([x, y, z]) * k + (0, dy, 0)
    f, g = fat * .02, muscle
    v.add(sweep([(*P(0, y, z), a * k + f, b * k + f) for y, z, a, b in (
        (.875, .010, .150 * q, .095), (.930, .008, .164 * q, .102), (.985, .008, .155 * q, .100), (1.045, .006, .141 * q, .093), (1.105, .004, .134, .090),
        (1.180, .002, .140 * w, .096), (1.260, -.002, .153 * w, .106), (1.335, .001, .160 * w, .110), (1.395, .010, .146 * w, .098), (1.440, .018, .105 * w, .072))], p=2.35, axis=Y))
    v.add(sweep([(*P(0, 1.42, .022), .062 * k, .060 * k), (*P(0, 1.49, .024), .059 * neck * k, .058 * neck * k), (*P(0, 1.56, .008), .056 * neck * k, .057 * neck * k), (*P(0, 1.62, -.002), .056 * neck * k, .058 * neck * k)], axis=Y), .05)
    B = lambda s, kk: v.add(s, kk * k, True)
    B(cone(P(.022, 1.560, .034), P(.128 * w, 1.462, .024), .030 * k, .030 * k * g), .05)                              # trapezius
    B(ell(P(.066 * w, 1.335, -.070), np.array([.082 * w, .078, .030 * g]) * k, rot(Y, 10) @ rot(Z, -10)), .07)        # chest
    B(ell(P(.112 * w, 1.262, .046), np.array([.050, .120, .052]) * k, rot(Z, 8)), .05)                                 # back
    B(ell(P(.082 * w, 1.366, .078), np.array([.066, .086, .032]) * k, rot(Z, 14)), .05)                                # shoulder blade
    B(ell(P(.074 * q, .912, .068), np.array([.078, .088, .064]) * k + f), .045)                                        # buttock
    B(cone(P(.030, 1.05, .078), P(.034, 1.27, .088), .026 * k, .026 * k), .04)                                         # along the spine
    B(cone(P(.024, 1.436, -.040), P(.150 * w, 1.452, -.006), .012 * k, .013 * k), .02)                                 # collarbone
    for s, m in SIDES:
        a, b, c = J['upperarm_' + s], J['forearm_' + s], J['hand_' + s]
        R = _axes(b - a)
        fr = -Z                                                              # towards the front of the arm
        v.add(cone(a, b, .047 * k, .036 * k), .03 * k)
        v.add(ell(a + np.array([m * .014, -.012, -.002]) * k, np.array([.050, .074, .056]) * k * (.92 + .08 * g), R), .035 * k)     # deltoid
        v.add(ell(a + (b - a) * .55 + fr * .012 * k, np.array([.034, .092, .036 * g]) * k, R), .02 * k)                              # biceps
        v.add(ell(a + (b - a) * .48 - fr * .016 * k, np.array([.038, .110, .036 * g]) * k, R), .02 * k)                              # triceps
        R = _axes(c - b)
        v.add(ball(b, .037 * k), .02 * k)
        v.add(sweep([(*(b + (c - b) * t), u * k, d * k) for t, u, d in ((0, .037, .037), (.22, .045, .043), (.5, .038, .036), (.8, .029, .025), (1.0, .0285, .0205))], side=np.cross(c - b, X * m)), .02 * k)
        hp, kn, an = J['thigh_' + s], J['shin_' + s], J['foot_' + s]
        out = X * m
        v.add(sweep([(*(hp + (kn - hp) * t + np.array([m * x, 0, z]) * k), r1 * k + f, r2 * k + f) for t, x, z, r1, r2 in (
            (-.04, -.006, .006, .080, .088), (.12, -.004, .004, .086, .092), (.35, 0, -.004, .079, .084), (.62, 0, -.006, .066, .069), (.85, 0, -.002, .055, .057), (1.0, 0, 0, .049, .052))]), .035 * k)
        v.add(ell(hp + (kn - hp) * .52 + np.array([m * .012, 0, -.036]) * k, np.array([.050, .150, .036 * g]) * k), .03 * k)          # front of the thigh
        v.add(ell(hp + (kn - hp) * .55 + np.array([0, 0, .040]) * k, np.array([.050, .140, .034 * g]) * k), .03 * k)                  # back of the thigh
        v.add(ell(kn + np.array([0, .004, -.030]) * k, np.array([.026, .036, .020]) * k), .02 * k)                                    # kneecap
        v.add(sweep([(*(kn + (an - kn) * t + np.array([0, 0, z]) * k), r1 * k, r2 * k) for t, z, r1, r2 in (
            (0, .004, .049, .051), (.14, .008, .051, .053), (.30, .014, .055, .058), (.50, .010, .048, .050), (.75, .002, .036, .040), (.92, .0, .033, .040), (1.0, 0, .034, .042))]), .02 * k)
        v.add(ell(kn + (an - kn) * .30 + np.array([-m * .017, 0, .032]) * k, np.array([.030, .088, .034 * g]) * k), .022 * k)          # calf, inner head
        v.add(ell(kn + (an - kn) * .26 + np.array([m * .019, 0, .030]) * k, np.array([.027, .078, .030 * g]) * k), .022 * k)          # calf, outer head
        v.add(cone(an + np.array([0, -.03, .008]) * k, J['toe_' + s] + np.array([0, .012, 0]) * k, .032 * k, .028 * k), .03 * k)
    return v


def dress_form(sk, h=.008, **kw):
    """The body clothes are draped on: no neck above the collar, stumps for hands, and a plain head that comes down once a hood has fallen back.

    Returns the volume for fitting, points and quads of the form, and which points are head.
    """
    J, k = sk.J, sk.k
    v = torso_and_limbs(sk, h=h, **kw)
    for s, _ in SIDES:
        v.add(cone(J['hand_' + s], J['middle1_' + s], .024 * k, .034 * k), .02)
    fit = v.like()
    v.keep(half((0, J['neck'][1] + .045 * k, 0), (0, 1, 0)), .01)
    V, Q, _ = v.mesh(relax=2)
    e = np.array([0, sk.top[1] - .111 * k, 0])
    q = Vox(e - (.12, .20, .15), e + (.12, .14, .15), h)
    q.add(ell(e + (0, .032, .012), (.0755, .079, .097))).add(ell(e + (0, -.040, -.040), (.055, .065, .055)), .03)
    q.add(sweep([(*(e + (0, -.04, .022)), .052, .052), (*(e + (0, -.13, .024)), .056, .056)]), .02)
    HV, HQ, _ = q.mesh(relax=2)
    return fit, np.concatenate([V, HV]), np.concatenate([Q, HQ + len(V)]), np.r_[np.zeros(len(V), bool), np.ones(len(HV), bool)]
