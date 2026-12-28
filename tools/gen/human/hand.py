"""Hands: bones and pads along the skeleton's finger joints."""
import numpy as np
from kit.implicit import Vox, ball, cone, ell, sweep, half
from .skeleton import FINGERS


def hand(sk, s, h=.0017):
    """Hand and wrist of side s as a Vox."""
    J, k = sk.J, sk.k
    D, T, N = sk.hand[s]                     # along the fingers, towards the thumb, out of the palm
    R = np.stack([T, D, N], 1)
    if np.linalg.det(R) < 0:
        R = np.stack([-T, D, N], 1)
    w = J['hand_' + s]
    at = lambda d, a, n: w + (D * d + T * a + N * n) * k
    pts = np.array([J[b] for b in J if b.endswith('_' + s) and b.split('_')[0].rstrip('123') in FINGERS] + [w - D * .075 * k])
    v = Vox(pts.min(0) - .034, pts.max(0) + .034, h, reach=.016)
    E = lambda c, r, kk: v.add(ell(c, np.array(r) * k, R), kk * k)
    # Wrist and palm.
    v.add(sweep([(*at(-.075, 0, 0), .0300 * k, .0235 * k), (*at(-.035, 0, 0), .0282 * k, .0205 * k), (*at(-.004, 0, 0), .0275 * k, .0195 * k), (*at(.020, .001, 0), .0330 * k, .0180 * k),
                 (*at(.050, .001, .0), .0390 * k, .0150 * k), (*at(.078, .0, .0), .0400 * k, .0125 * k)], side=T, p=2.3))
    v.add(ball(at(-.014, -.0175, -.0090), .0072 * k), .018 * k)                                              # wrist bone
    E(at(.036, .025, .0115), (.0165, .030, .0145), .016)                                                      # ball of the thumb
    E(at(.044, -.026, .0080), (.0130, .034, .0110), .014)                                                     # heel of the hand
    E(at(.082, .001, .0060), (.036, .0130, .0090), .012)                                                      # pads under the knuckles
    v.cut(ell(at(.052, .000, .0225), np.array([.0130, .026, .0085]) * k, R), .012 * k)
    rad = dict(thumb=(.0125, .0112, .0108, .0098), index=(.0106, .0093, .0085, .0078), middle=(.0108, .0096, .0087, .0080), ring=(.0102, .0090, .0082, .0076), little=(.0090, .0078, .0072, .0067))
    for f in FINGERS:
        q = [J[f'{f}{i}_{s}'] for i in (1, 2, 3)] + [J[f'{f}_tip_{s}']]
        r = np.array(rad[f]) * k
        back = -N if f != 'thumb' else _n(np.cross(q[1] - q[0], sk.turn['axis'][f + '_' + s]))
        up = back
        if f != 'thumb':
            v.add(cone(at(.012, (J[f'{f}1_{s}'] - w) @ T / k * .55, -.0045), q[0] + up * .001 * k, .0085 * k, .0098 * k), .009 * k)     # metacarpal
            v.add(ball(q[0] + up * .0022 * k, .0098 * k), .012 * k)                                          # knuckle
        else:
            v.add(cone(at(.012, .016, .006), q[0], .0125 * k, .0130 * k), .012 * k)
            v.add(cone(at(.050, .022, .003), q[1], .0060 * k, .0060 * k), .020 * k)                          # web
        g = None
        for i in range(3):
            a, b = q[i], q[i + 1]
            d = _n(b - a)
            up = _n(back - (back @ d) * d)
            end = b if i < 2 else b - d * r[3] * .9
            s1 = cone(a, end, r[i] * .97, r[i + 1] * (1.0 if i < 2 else .98))
            v.add(s1, (.007 if i == 0 else .0035) * k)
            v.add(ell((a + end) / 2 + d * (.12 * r[i] if i == 2 else 0) - up * r[i] * .26, np.array([r[i] * .84, np.linalg.norm(end - a) * (.52 if i == 2 else .38), r[i] * .76]), _frame(d, up)), .004 * k)   # pad
            if i:
                v.add(ell(a + up * r[i] * .24, np.array([r[i] * .90, r[i] * .95, r[i] * .78]), _frame(d, up)), .003 * k)                             # joint, back
                v.cut(cone(a - up * r[i] * 1.12 - np.cross(d, up) * r[i] * .7, a - up * r[i] * 1.12 + np.cross(d, up) * r[i] * .7, .0011 * k, .0011 * k), .0035 * k)   # crease, palm
        # Nail: a shallow plate in a bed.
        d, b = _n(q[3] - q[2]), q[3]
        nl = r[3] * 1.55
        c, rc = b - d * nl * .56, r[3] * 1.03
        v.cut(ell(c + up * rc * 1.17, np.array([rc * .92, nl * .60, rc * .27]), _frame(d, up)), .0018 * k)
        v.add(ell(c + d * nl * .08 + up * rc * .46, np.array([rc * .80, nl * .60, rc * .52]), _frame(d, up), p=2.4), .0006 * k)
    return v


def _n(v):
    return v / np.linalg.norm(v)


def _frame(d, up):
    u = _n(up - (up @ d) * d)
    return np.stack([np.cross(d, u), d, u], 1)
