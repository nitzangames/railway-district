"""Skin weights, posing and its inverse. The same rules as src/character/rig.js: every bone turns by a rotation given in the neutral, upright axes."""
import numpy as np
from .skeleton import FINGERS, SIDES, X, Y, Z, rot


class Neighbours:
    """Fast repeated averaging over a mesh's edges."""

    def __init__(self, n, edges):
        a = np.concatenate([edges[:, 0], edges[:, 1]])
        b = np.concatenate([edges[:, 1], edges[:, 0]])
        o = np.argsort(a, kind='stable')
        a, b = a[o], b[o]
        deg = np.bincount(a, minlength=n)
        start = np.r_[0, np.cumsum(deg)[:-1]]
        k = np.arange(len(a)) - start[a]
        self.idx = np.tile(np.arange(n)[:, None], (1, max(deg.max(), 1)))
        self.idx[a, k] = b                                                   # points with few neighbours average in themselves

    def rims(self, F):
        """Let points on an open edge follow only their neighbours along it, so that smoothing keeps the edge a clean line."""
        n, F = len(self.idx), np.asarray(F)
        E = np.concatenate([np.stack([F[:, i], F[:, (i + 1) % F.shape[1]]], 1) for i in range(F.shape[1])])
        E = E[E[:, 0] != E[:, 1]]
        key = np.sort(E, 1) @ np.array([n, 1])
        u, i, c = np.unique(key, return_index=True, return_counts=True)
        e = E[i[c == 1]]
        a, b = np.r_[e[:, 0], e[:, 1]], np.r_[e[:, 1], e[:, 0]]
        o = np.argsort(a, kind='stable')
        a, b = a[o], b[o]
        first = np.searchsorted(a, np.unique(a))
        num = np.diff(np.r_[first, len(a)])
        for p, f, m in zip(a[first], first, num):
            self.idx[p] = np.resize(b[f:f + m], self.idx.shape[1])
        return self

    def smooth(self, x, times=1, amount=.5, hold=None):
        for _ in range(times):
            y = x + (x[self.idx].mean(1) - x) * amount
            if hold is not None:
                y[hold] = x[hold]
            x = y
        return x


def _seg(P, a, b):
    """Parameter along a->b (unclamped) and distance to the segment."""
    d = b - a
    t = (P - a) @ d / (d @ d)
    q = P - a - np.clip(t, 0, 1)[:, None] * d
    return t, np.linalg.norm(q, axis=1)


def arm_side(sk, P, s):
    """Metres beyond the armhole plane of side s, positive on the arm."""
    m = dict(SIDES)[s]
    a, b, w = sk.J['upperarm_' + s], sk.J['forearm_' + s], sk.J['middle_tip_' + s]
    q = (P - a + np.array([m * .018, 0, 0]) * sk.k) @ np.array([m * .995, .10, 0])
    # Beyond the shoulder, but also nearer to the arm's surface than to the flank: the border runs through the armpit.
    t, d = _seg(P, a, b)
    limb = np.minimum(d - np.interp(t, [0, 1], [.070, .052]) * sk.k, _seg(P, b, b + (w - b) * 1.1)[1] - .050 * sk.k)
    near = ((P[:, 0] * m - .172 * sk.k) - limb) * .6
    h = np.maximum(.04 - np.abs(q - near), 0) / .04
    return np.minimum(q, near) - h * h * .01


def bind(sk, P, F, blend=.045, only=None, step=None):
    """Weights (points x bones) of a skin or cloth: hard regions along the joints, then spread over the surface by about `blend` metres."""
    from kit.implicit import neighbours
    J, k = sk.J, sk.k
    names = [b for b in sk.bones]
    at = {b: i for i, b in enumerate(names)}
    W = np.zeros((len(P), len(names)), np.float32)
    region = np.full(len(P), at['pelvis'])
    y = P[:, 1]
    for b, lim in (('spine1', J['spine1'][1] + .02 * k), ('spine2', J['spine2'][1] + .015 * k), ('chest', J['chest'][1]), ('neck', J['neck'][1] + .020 * k), ('head', J['head'][1] + .012 * k)):
        region[y > lim] = at[b]
    crease = J['thigh_r'][1] - .015 * k
    for s, m in SIDES:
        side = P[:, 0] * m > 0
        arm = (arm_side(sk, P, s) > 0) & side & (y < J['neck'][1])
        leg = side & (y - crease < -(np.abs(P[:, 0]) - .092 * k) * -.35) & ~arm & (y < crease + .05 * k)
        for on, chain in ((arm, ('upperarm', 'forearm', 'hand')), (leg, ('thigh', 'shin', 'foot', 'toe'))):
            for i, b in enumerate(chain):
                if i == 0:
                    region[on] = at[f'{b}_{s}']
                    continue
                a, j = J[f'{chain[i - 1]}_{s}'], J[f'{b}_{s}']
                nxt = J.get(f'{chain[i + 1]}_{s}') if i + 1 < len(chain) else J.get('toe_tip_' + s if b == 'toe' else 'middle1_' + s)
                u = _n(j - a) + _n(nxt - j)
                if b == 'foot':
                    u = np.array([0, -1., -.55])
                on = on & ((P - j) @ _n(u) > 0)
                region[on] = at[f'{b}_{s}']
        clav = side & ~arm & (y > J['chest'][1] + .07 * k) & (np.abs(P[:, 0]) > .075 * k) & (y < J['neck'][1] + .02 * k)
        region[clav] = at['clavicle_' + s]
        hand = region == at['hand_' + s]
        if hand.any():
            i = np.nonzero(hand)[0]
            best, own = np.full(len(i), 9.), np.full(len(i), at['hand_' + s])
            w = J['hand_' + s]
            D = sk.hand[s][0]
            for f in FINGERS:
                q = [J[f'{f}{j}_{s}'] for j in (1, 2, 3)] + [J[f'{f}_tip_{s}']]
                for j in range(3):
                    t, d = _seg(P[i], q[j], q[j + 1])
                    ok = (t > 0) if j == 0 else np.ones(len(i), bool)
                    own[(d < best) & ok] = at[f'{f}{j + 1}_{s}']
                    best = np.where(ok, np.minimum(best, d), best)
                t, d = _seg(P[i], w + D * .02 * k if f != 'thumb' else q[0] - (q[1] - q[0]) * .6, q[0])
                own[d < best] = at['hand_' + s]
                best = np.minimum(best, d)
            region[i] = own
    W[np.arange(len(P)), region] = 1
    e = neighbours(len(P), F)
    step = step or np.median(np.linalg.norm(P[e[:, 0]] - P[e[:, 1]], axis=1))
    nb = Neighbours(len(P), e)
    on = W.any(0)                                                            # bones that are nowhere near stay out of it
    W[:, on] = nb.smooth(W[:, on], max(int((blend / step) ** 2 * .8), 1), .7)
    # Hands bend sharper than limbs.
    for s, _ in SIDES:
        for b in ('upperarm', 'forearm', 'thigh'):
            tw, (b0, b1) = f'{b}_twist_{s}', sk.twist[f'{b}_twist_{s}']
            t, _d = _seg(P, J[b0], J[b1])
            f = np.clip(t * 1.1 - .05, 0, 1)
            f = f * f * (3 - 2 * f)
            W[:, at[tw]], W[:, at[b0]] = W[:, at[b0]] * f, W[:, at[b0]] * (1 - f)
    return top4(W)


def top4(W):
    """Keep the four strongest bones per point."""
    if W.shape[1] > 4:
        cut = np.partition(W, -4, axis=1)[:, -4][:, None]
        W = np.where(W >= np.maximum(cut, 1e-4), W, 0)
    return W / W.sum(1, keepdims=True)


def _n(v):
    return v / np.linalg.norm(v)


def pose(sk, turns=None, root=(0, 0, 0)):
    """turns: bone -> 3x3 rotation in neutral axes. Returns one 4x4 per bone (in sk.bones order) taking modelled points to posed ones."""
    turns = turns or {}
    N, R0 = sk.neutral()
    A, p, out = {}, {}, []
    for b in sk.bones:
        q = sk.parent[b]
        L = turns.get(b, np.eye(3))
        if b in sk.twist and b not in turns:
            L = np.eye(3)
        A[b] = L if q is None else A[q] @ L
        p[b] = N[b] + root if q is None else p[q] + A[q] @ (N[b] - N[q])
        R = A[b] @ R0[b]
        M = np.eye(4)
        M[:3, :3], M[:3, 3] = R, p[b] - R @ sk.J[b]
        out.append(M)
    return np.array(out)


def lbs(W, M, P):
    B = np.einsum('vb,bij->vij', W, M)
    return np.einsum('vij,vj->vi', B[:, :3, :3], P) + B[:, :3, 3]


def unpose(W, M, P):
    """Where points would have to be modelled to end up at P."""
    B = np.einsum('vb,bij->vij', W, M)
    return np.linalg.solve(B[:, :3, :3], (P - B[:, :3, 3])[..., None])[..., 0]


def between(a, b, t):
    """Partial turns on the way from pose a to pose b (dicts of axis-angle: bone -> (axis, degrees))."""
    out = {}
    for k in {**a, **b}:
        ax = (b.get(k) or a.get(k))[0]
        x, y = a.get(k, (ax, 0))[1], b.get(k, (ax, 0))[1]
        out[k] = rot(ax, x + (y - x) * t)
    return out
