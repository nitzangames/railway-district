"""Proportions to joints. Metres, Y up, facing -Z, the figure's right at +X, soles at y = 0.

`Skeleton` holds the pose the body is modelled in (arms held away, elbows and fingers slightly bent, so that cloth and skin have room), and the
neutral pose the movement code counts its angles from: standing straight, arms hanging, palms to the thighs.
"""
import numpy as np

SIDES = (('r', 1), ('l', -1))
FINGERS = ('thumb', 'index', 'middle', 'ring', 'little')


def rot(axis, deg):
    """Turn about any axis, right-handed."""
    a = np.asarray(axis, float)
    a = a / np.linalg.norm(a)
    t = np.radians(deg)
    K = np.array([[0, -a[2], a[1]], [a[2], 0, -a[0]], [-a[1], a[0], 0]])
    return np.eye(3) + np.sin(t) * K + (1 - np.cos(t)) * K @ K


X, Y, Z = np.eye(3)


class Skeleton:
    """stature in metres; shoulders and hips scale breadth; limbs scales arms and legs against the trunk."""

    def __init__(self, stature=1.76, shoulders=1.0, hips=1.0, limbs=1.0):
        k = stature / 1.76
        self.k, self.stature = k, stature
        J, P = {}, {}
        self.J, self.parent = J, P                                           # joint positions as modelled, and each bone's parent
        self.turn = {}                                                       # bone -> rotation from modelled to neutral, in model axes

        def put(name, parent, pos):
            J[name], P[name] = np.asarray(pos, float), parent
        leg = .833 * k * limbs
        hip = .083 * k + leg
        lift = np.array([0, hip - .916 * k, 0])
        t = lambda *p: np.array(p) * k + lift
        put('pelvis', None, t(0, .955, .012))
        put('spine1', 'pelvis', t(0, 1.045, .022))
        put('spine2', 'spine1', t(0, 1.165, .020))
        put('chest', 'spine2', t(0, 1.285, .014))
        put('neck', 'chest', t(0, 1.478, .030))
        put('head', 'neck', t(0, 1.590, .006))
        self.top = t(0, 1.76, 0)
        for s, m in SIDES:
            w = np.array([m, 1, 1])
            put('clavicle_' + s, 'chest', t(.026, 1.432, -.028) * w)
            sh = t(.178 * shoulders, 1.436, .016) * w
            put('upperarm_' + s, 'clavicle_' + s, sh)
            # Arm as modelled: 40 degrees out, elbow 14 degrees bent.
            A = rot(Z, m * 40) @ rot(X, 3)
            B = A @ rot(X, 14)
            el = sh + A @ (-Y) * .284 * k * limbs
            wr = el + B @ (-Y) * .252 * k * limbs
            put('forearm_' + s, 'upperarm_' + s, el)
            put('hand_' + s, 'forearm_' + s, wr)
            self.turn['upperarm_' + s] = A.T
            self.turn['forearm_' + s] = self.turn['hand_' + s] = B.T
            # Hand axes: out along the fingers, towards the thumb, out of the palm.
            D, T_, N = B @ -Y, B @ -Z, B @ (X * -m)
            self.hand = getattr(self, 'hand', {})
            self.hand[s] = (D, T_, N)
            H = lambda d, a, n: (D * d + T_ * a + N * n) * k
            for f, (d, a, n), lens, curl, fan in (
                    ('thumb', (.024, .026, .012), (.043, .032, .024), (6, 10, 8), 0),
                    ('index', (.093, .029, .001), (.041, .025, .020), (10, 16, 9), 3),
                    ('middle', (.096, .0085, -.001), (.045, .029, .021), (12, 18, 10), 1),
                    ('ring', (.091, -.012, .0), (.042, .027, .021), (14, 20, 11), -1.5),
                    ('little', (.083, -.031, .003), (.033, .020, .019), (16, 21, 12), -5)):
                p = wr + H(d, a, n)
                if f == 'thumb':
                    e = _n(D * .74 + T_ * .60 + N * .30)
                    ax = _n(np.cross(e, _n(N * .55 - T_ * .75 + D * .1)))    # bends across the palm
                else:
                    e = rot(N, -m * fan) @ D
                    ax = _n(np.cross(e, N))
                par, tot = 'hand_' + s, 0
                self.turn.setdefault('axis', {})[f + '_' + s] = ax
                for i in range(3):
                    tot += curl[i]
                    name = f'{f}{i + 1}_{s}'
                    put(name, par, p)
                    self.turn[name] = B.T @ rot(ax, tot).T if f != 'thumb' else B.T
                    p, par = p + rot(ax, tot) @ e * lens[i] * k, name
                J[f'{f}_tip_{s}'] = p
            hp = np.array([m * .092 * hips * k, hip, .006 * k])
            put('thigh_' + s, 'pelvis', hp)
            kn = np.array([m * (.092 * hips + .008) * k, .083 * k + .413 * k * limbs, -.004 * k])
            put('shin_' + s, 'thigh_' + s, kn)
            an = np.array([m * (.092 * hips + .012) * k, .083 * k, .022 * k])
            put('foot_' + s, 'shin_' + s, an)
            put('toe_' + s, 'foot_' + s, an + np.array([m * .010, -.058, -.146]) * k)
            J['toe_tip_' + s] = an + np.array([m * .008, -.062, -.222]) * k
            J['heel_' + s] = an + np.array([-m * .002, -.083, .052]) * k
        # Bones that only share a twist out along a limb, and those that hang loose on springs.
        self.twist = {}
        for s, _ in SIDES:
            for b, end in (('upperarm', 'forearm'), ('forearm', 'hand'), ('thigh', 'shin')):
                self.twist[f'{b}_twist_{s}'] = (f'{b}_{s}', f'{end}_{s}')
                put(f'{b}_twist_{s}', f'{b}_{s}', J[f'{b}_{s}'] + (J[f'{end}_{s}'] - J[f'{b}_{s}']) * .5)
                self.turn[f'{b}_twist_{s}'] = self.turn.get(f'{b}_{s}', np.eye(3))

    def loose(self, name, parent, pos):
        """A bone for something that swings: hood, pack, hem."""
        self.J[name], self.parent[name] = np.asarray(pos, float), parent

    @property
    def bones(self):
        """Names, parents first."""
        out, left = [], list(self.parent)
        while left:
            for b in list(left):
                if self.parent[b] is None or self.parent[b] in out:
                    out.append(b)
                    left.remove(b)
        return out

    def neutral(self):
        """Joint positions standing straight, and the turn of every bone from modelled to neutral."""
        N, R = {}, {}
        for b in self.bones:
            p = self.parent[b]
            R[b] = self.turn.get(b, R[p] if p else np.eye(3))
            N[b] = self.J[b].copy() if p is None else N[p] + R[p] @ (self.J[b] - self.J[p])
        return N, R


def _n(v):
    return v / np.linalg.norm(v)
