"""All parts of a dressed person, their shading data, and the file the game loads."""
import hashlib, json, os, pickle, struct, subprocess, sys, time
import numpy as np
from kit import noise as KN                                                  # noqa: F401
from kit.export import ROOT, bake_ao
from kit.implicit import Vox, ball, cone, ell, half, neighbours, resample, smooth, sweep, trim, vertex_normals
from . import garment as G, shoe as S, work
from .body import dress_form
from .finish import FAR, Part, garment_parts, hem, join, seams, unwrap
from .garment import STAND, ELBOWS, rims, tris
from .hand import hand
from .express import RED, ROWS, Express, bite, brow_line, lining, slit, strip
from .head import EYE, EYE_R, Face, Lips, across, eyeball, head, lids
from .rig import _seg, Neighbours, between, bind, lbs, pose, top4, unpose
from .skeleton import SIDES, Skeleton, X, Y, Z, rot

OUT = os.path.join(ROOT, 'public', 'gen', 'human')
smoothstep = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((np.asarray(x, float) - a) / (b - a), 0, 1))


def decimate(V, F, ratio, keep=None):
    """Fewer triangles where the surface is flat. keep: 0 to 1 per point, where they are to stay."""
    import bpy
    F = tris(F)
    me = bpy.data.meshes.new('d')
    me.from_pydata(V.tolist(), [], F.tolist())
    ob = bpy.data.objects.new('d', me)
    bpy.context.scene.collection.objects.link(ob)
    m = ob.modifiers.new('d', 'DECIMATE')
    m.ratio = ratio
    if keep is not None:
        g = ob.vertex_groups.new(name='k')
        for w in range(1, 11):
            i = np.nonzero(np.round(keep * 10) == w)[0]
            if len(i):
                g.add(i.tolist(), w / 10, 'REPLACE')
        m.vertex_group, m.invert_vertex_group, m.vertex_group_factor = 'k', True, 6
    q = ob.evaluated_get(bpy.context.evaluated_depsgraph_get()).data
    q.calc_loop_triangles()
    v, f = np.empty(len(q.vertices) * 3, np.float32), np.empty(len(q.loop_triangles) * 3, np.int32)
    q.vertices.foreach_get('co', v)
    q.loop_triangles.foreach_get('vertices', f)
    bpy.data.objects.remove(ob)
    return v.reshape(-1, 3).astype(float), f.reshape(-1, 3)


def subdivide(T, F):
    """One Catmull-Clark step on a table of values per point. Quads may be triangles that name their last point twice."""
    F = np.asarray(F)
    n, C = len(T), T.shape[1]
    isq = F[:, 3] != F[:, 2]
    cnt = np.where(isq, 4, 3)
    fp = (T[F[:, 0]] + T[F[:, 1]] + T[F[:, 2]] + T[F[:, 3]] * isq[:, None]) / cnt[:, None]
    nx = [np.where((i == 2) & ~isq, F[:, 0], F[:, (i + 1) % 4]) for i in range(4)]
    use = [np.ones(len(F), bool)] * 3 + [isq]
    E = np.concatenate([np.sort(np.stack([F[u, i], nx[i][u]], 1), 1) for i, u in enumerate(use)])
    ef = np.concatenate([np.nonzero(u)[0] for u in use])
    uq, inv, num = np.unique(E, axis=0, return_inverse=True, return_counts=True)
    inv = inv.ravel()
    eid = np.full((len(F), 4), -1)
    o = 0
    for i, u in enumerate(use):
        eid[u, i] = inv[o:o + u.sum()]
        o += u.sum()
    fs = np.zeros((len(uq), C))
    np.add.at(fs, inv, fp[ef])
    mid = (T[uq[:, 0]] + T[uq[:, 1]]) / 2
    edge = num == 1
    ep = np.where(edge[:, None], mid, mid / 2 + fs / np.maximum(num, 1)[:, None] / 2)
    Fs, fc = np.zeros((n, C)), np.zeros(n)
    for i, u in enumerate(use):
        np.add.at(Fs, F[u, i], fp[u])
        np.add.at(fc, F[u, i], 1)
    Rs, rc, Bs, bc = np.zeros((n, C)), np.zeros(n), np.zeros((n, C)), np.zeros(n)
    for j in (0, 1):
        np.add.at(Rs, uq[:, j], mid)
        np.add.at(rc, uq[:, j], 1)
        np.add.at(Bs, uq[edge, j], mid[edge])
        np.add.at(bc, uq[edge, j], 1)
    k = np.maximum(fc, 1)[:, None]
    inner = (Fs / k + 2 * Rs / np.maximum(rc, 1)[:, None] + (k - 3) * T) / k
    rim = T * .5 + Bs / np.maximum(bc, 1)[:, None] * .5
    vp = np.where((bc > 0)[:, None], rim, inner)
    q = []
    for i, u in enumerate(use):
        j = np.where(u, (i - 1) % 4, 0) if i else np.where(isq, 3, 2)
        prev = eid[np.arange(len(F)), j]
        q.append(np.stack([F[:, i], n + eid[:, i], n + len(uq) + np.arange(len(F)), n + prev], 1)[u])
    return np.concatenate([vp, ep, fp]), np.concatenate(q)


def finer(g):
    """Subdivide a draped garment with everything it carries."""
    names = list(g.poses)
    P = [g.sewn, g.V] + [g.poses[k] for k in names] + [g.W]
    w = np.cumsum([0] + [p.shape[1] for p in P])
    T, g.F = subdivide(np.concatenate(P, 1).astype(float), g.F)
    P = [T[:, w[i]:w[i + 1]] for i in range(len(P))]
    g.sewn, g.V, g.W = P[0], P[1], P[-1]
    g.poses = {k: P[2 + i] for i, k in enumerate(names)}


def around(P, F, c, r, front=False):
    """UV wrapped round a vertical axis, in metres; points on the join are doubled. Returns source points, faces, uv."""
    a = np.arctan2(P[:, 0] - c[0], (P[:, 2] - c[2]) * (-1 if front else 1))
    A = a[F]
    wrap = A.max(1) - A.min(1) > np.pi
    key = np.stack([F.ravel(), (np.repeat(wrap, 3) & (A.ravel() < 0)).astype(int)], 1)
    uq, inv = np.unique(key, axis=0, return_inverse=True)
    s = uq[:, 0]
    return s, inv.reshape(-1, 3), np.stack([(a[s] + 2 * np.pi * uq[:, 1]) * r, P[s, 1]], 1)


def rigid(sk, n, *bones):
    W = np.zeros((n, len(sk.bones)))
    for b, w in bones:
        W[:, sk.bones.index(b)] += w
    return W


def cut_off(V, F, keep):
    F = F[keep[F].all(1)]
    u, f = np.unique(F, return_inverse=True)
    return V[u], f.reshape(F.shape)


def bare_head(f, neck):
    """The surface of the head. Kept for the next time: it takes half a minute, and most changes to a face are made after it."""
    here = os.path.dirname(os.path.abspath(__file__))
    h = hashlib.sha1(json.dumps([sorted(f.__dict__.items()), neck]).encode())
    for q in ('head.py', 'skeleton.py', os.path.join('..', 'kit', 'implicit.py')):
        with open(os.path.join(here, q), 'rb') as s:
            h.update(s.read().replace(b'\r\n', b'\n'))
    path = os.path.join(ROOT, '.cache', 'human', f'head_{h.hexdigest()[:12]}.npz')
    if os.path.exists(path):
        z = np.load(path)
        return z['V'], z['Q']
    V, Q, _ = head(f, neck=neck).mesh()
    os.makedirs(os.path.dirname(path), exist_ok=True)
    np.savez_compressed(path, V=V, Q=Q)
    return V, Q


# -- skin -----------------------------------------------------------------------------------------------------------------
def face_parts(sk, p):
    k = sk.k
    f = Face(p['face_width'], p['jaw'], p['nose'], p['nose_width'], p['lips'], p['brow'], p['cheek'], p['chin'], p['eyes'], p['gaunt'], p['lines'])
    V, Q = bare_head(f, p['neck'])
    # Nothing shows under the hat or below the collar.
    hat = V[:, 1] - hat_line(V)
    keep = (hat < (.075 if p['uniform'] else .012)) & (V[:, 1] > -.225) & ((V[:, 1] > -.16) | (np.hypot(V[:, 0], V[:, 2] - .02) < .105))
    V, F = cut_off(V, Q, keep)
    V, F = G.biggest(V, tris(F))
    V, F = decimate(V, F, .34, busy(V))
    ex = Express(f)
    V, F, of, upper, lower = slit(V, F, ex.lips)                             # of: which lip a point belongs to
    ex.corner = np.abs(V[upper[[0, -1]], 0]).min()
    N = vertex_normals(V, F)
    x, y, z = np.abs(V[:, 0]), V[:, 1], V[:, 2]
    blob = lambda c, r: np.exp(-(((x - c[0]) / r[0]) ** 2 + ((y - c[1]) / r[1]) ** 2 + ((z - c[2]) / r[2]) ** 2))
    red = .30 + .45 * blob((.040, -.032, -.075), (.022, .016, .03)) + .55 * blob((0, -.040, -.112), (.016, .014, .016)) + .55 * blob((.080, 0, .015), (.012, .05, .03)) + .25 * blob((.031, -.012, -.085), (.016, .007, .02)) - .10 * blob((0, .05, -.09), (.05, .025, .05))
    lip = Lips(f).mask(x, y) * (z < -.07)
    brow = smoothstep(.0044, .0010, np.abs(y - brow_line(x)) * np.interp(x, [.010, .03, .054], [.9, 1.0, 2.2])) * smoothstep(.0085, .013, x) * smoothstep(.055, .049, x) * (z < -.03)
    jaw = smoothstep(-.046, -.066, y + .28 * np.maximum(z + .02, 0)) * smoothstep(-.150, -.125, y) * smoothstep(.030, .0, z) * (1 - lip)
    low, high = (-.040, .030) if p['uniform'] else (-.015, .010)              # clipped short at the neck, longer further up
    side = smoothstep(low, high, y + np.where(z > .03, .050, 0)) * smoothstep(-.036, -.022, z) * smoothstep(-.052, -.036, y + .1 * (z - .05))
    tash = smoothstep(-.0535, -.0565, y) * smoothstep(-.068, -.063, y) * smoothstep(.028, .020, x) * (z < -.08)
    skull = .0745 * f.width * np.maximum(1 - (np.abs(y - .032) / .079) ** 2.1 - (np.abs(z - .012) / .096) ** 2.1, 0) ** (1 / 2.1)
    ears = (blob((.080 * f.width, -.002, .014), (.012, .036, .024)) > .30) & (x > skull + .0012)
    beard = p['whiskers']
    hair = np.maximum.reduce([(.30 + .13 * beard) * jaw, (.34 + .50 * beard) * tash, .85 * side * ~ears, .78 * brow * smoothstep(.010, .018, x)])
    col = np.stack([np.ones(len(V)), np.clip(red, 0, 1), np.clip(hair, 0, 1), lip], 1)
    e = np.array([0, sk.top[1] - .111 * k, 0])
    P = V * k + e
    W = bind(sk, P, F, blend=.040)
    # The face and the jaw turn with the skull. Only the neck gives, below a line from under the chin to the nape.
    h, held = sk.bones.index('head'), smoothstep(-.022, .018, y - np.interp(z, [-.090, -.060, -.030, 0, .060], [-.145, -.130, -.108, -.085, -.050]))[:, None]
    W[:, sk.bones.index('neck')] += W[:, h]
    W[:, h] = 0
    W = W * (1 - held) + np.eye(len(sk.bones))[h] * held
    assert W[lip > .3, h].min() > .99, 'the mouth has to turn with the skull, or it is dragged across the face'
    moves = ex.skin(V, N, of)
    V2, F2, col2, W2, moves2, inside = mouth(sk, V, F, N, of, upper, lower, col, W, moves, ex, e, k)
    N2 = vertex_normals(V2, F2)
    s, F3, uv = around(V2, F2, (0, 0, .005), .085, front=True)
    bent = {n: V2 + d for n, d in moves2.items()}
    out = [Part('face', V2[s] * k + e, F3, W2[s], uv, {n: q[s] * k + e for n, q in bent.items()}, col=col2[s], N=N2[s], morphN={n: vertex_normals(q, F2)[s] for n, q in bent.items()}), inside]
    # Eyes.
    ev, eq, ang = eyeball()
    ef = tris(eq)[:, ::-1]
    fn = np.cross(ev[ef[:, 1]] - ev[ef[:, 0]], ev[ef[:, 2]] - ev[ef[:, 0]])
    if (fn * ev[ef].mean(1)).sum() < 0:
        ef = ef[:, ::-1]
    for s, m in SIDES:
        c = EYE * (m, 1, 1)
        n = len(ev)
        col = np.stack([np.ones(n), np.zeros(n), np.zeros(n), ang / np.pi], 1)
        out.append(Part('eye', (ev + c) * k + e, ef, rigid(sk, n, ('eye_' + s, 1)), ev[:, :2] / EYE_R, col=col))
    out += brows_and_lashes(sk, V, N, e, k, p['seed'], f, ex, moves)
    if beard > .5:
        out += work.moustache(sk, V, N, e, k, p['seed'], moves)
    return out


def busy(V):
    """Where a face moves, and needs the points for it: 1 round the eyes and the mouth."""
    a, c = across(V[:, 0], V[:, 1])
    eye = smoothstep(.021, .013, np.hypot(a, c * 1.15)) * (V[:, 2] < -.045)
    lips = smoothstep(1.5, .9, np.hypot(V[:, 0] / .031, (V[:, 1] + .073) / .015)) * (V[:, 2] < -.06)
    brow = .6 * smoothstep(.016, .006, np.abs(V[:, 1] - .017)) * (np.abs(V[:, 0]) < .055) * (V[:, 2] < -.05)
    return np.maximum.reduce([eye, lips, brow])


def carried(P, i, moves):
    """Hairs that go with the point of the skin they grow from. i: that point for each hair."""
    m = len(P) // len(i)
    return {n: P + np.repeat(d[i], m, 0) for n, d in moves.items()}


def mouth(sk, V, F, N, side, upper, lower, col, W, moves, ex, e, k):
    """Lips rolled inwards from the opening, and what is behind them. Returns the skin with its new points, and the inside as a Part."""
    ring, rs, rows = lining(V, F, upper, lower, ex)
    n = len(ring)
    # Which way round: a neighbour's edge runs against ours.
    fwd = {(int(a), int(b)) for a, b in np.concatenate([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 0]]])}
    turned = (int(ring[1]), int(ring[2])) in fwd
    band = lambda ia, ib: (lambda q: q[:, ::-1] if turned else q)(np.r_[ia, ib][strip(n, 0, n)])
    share, lips = ex.jaw_share(V, side)[ring], ex.pull(V, N, side)

    def moved(r, follow):
        S = {q: lips[q][ring] * follow if q in lips else np.zeros((n, 3)) for q in moves}
        S['open'] = S['open'] + ex.jaw(rows[r], share)
        return S
    V2, F2, more, at = [V], [F], [], ring
    for r in range(1, RED + 1):
        here = len(V) + (r - 1) * n + np.arange(n)
        V2.append(rows[r])
        F2.append(band(at, here))
        more.append(moved(r, ROWS[r - 1][3]))
        at = here
    red = np.tile([1., .3, 0, 1.], (n * RED, 1))
    head_ = rigid(sk, n * RED, ('head', 1))
    skin = np.concatenate(V2), np.concatenate(F2), np.r_[col, red], np.r_[W, head_], {q: np.concatenate([moves[q]] + [m[q] for m in more]) for q in moves}
    # The inside. Colour: how much light gets there, -, 0 flesh to 1 teeth, how wet.
    P, G, C, S = [], [], [], []
    m = len(rows) - RED
    for j, r in enumerate(range(RED, len(rows))):
        P.append(rows[r])
        C.append(np.tile([(.62, .40, .30, .12)[j], 0, 0, 1.], (n, 1)))
        S.append(moved(r, ROWS[r - 1][3]))
        if j:
            G.append(band((j - 1) * n + np.arange(n), j * n + np.arange(n)))
    P.append(rows[-1].mean(0)[None] + (0, 0, .004))
    C.append(np.array([[.05, 0, 0, 1.]]))
    S.append({q: d.mean(0)[None] for q, d in S[-1].items()})
    i = np.arange(n)
    cap = np.stack([(m - 1) * n + i, (m - 1) * n + (i + 1) % n, np.full(n, m * n)], 1)
    G.append(cap[:, ::-1] if turned else cap)
    off = m * n + 1
    front = V[upper[len(upper) // 2], 2]
    for Q, H, kind, jaw in bite(ex.lips, front):
        P.append(Q)
        G.append(H + off)
        off += len(Q)
        deep = np.clip((Q[:, 2] - front - .004) / .040, 0, 1)
        C.append(np.stack([.80 - .68 * deep ** .6, np.zeros(len(Q)), np.full(len(Q), kind), np.ones(len(Q))], 1))
        S.append({q: ex.jaw(Q, np.full(len(Q), jaw)) if q == 'open' else np.zeros_like(Q) for q in moves})
    P, G = np.concatenate(P), np.concatenate(G)
    bent = {q: (P + np.concatenate([d[q] for d in S])) * k + e for q in moves}
    return *skin, Part('mouth', P * k + e, G, rigid(sk, len(P), ('head', 1)), np.stack([np.arctan2(P[:, 0], -P[:, 2]) * .06, P[:, 1]], 1), bent, col=np.concatenate(C))


def strands(P0, D, N, ln, w, curl):
    """Tapering hairs: roots, directions, surface normals, lengths."""
    n, m = len(P0), 4
    t = np.linspace(0, 1, m)
    S = np.cross(D, N)
    S /= np.linalg.norm(S, axis=1, keepdims=True)
    P = P0[:, None] + D[:, None] * (t[None, :, None] * ln[:, None, None]) + N[:, None] * (curl[:, None, None] * (t * (1 - .55 * t))[None, :, None] * ln[:, None, None])
    half_ = (w[:, None] * (1 - t[None] ** 1.6 * .92))[..., None] * S[:, None]
    V = np.stack([P - half_, P + half_], 2).reshape(-1, 3)
    i, j = np.meshgrid(np.arange(n), np.arange(m - 1), indexing='ij')
    b = (i * m + j).ravel() * 2
    F = np.concatenate([np.stack([b, b + 1, b + 3], 1), np.stack([b, b + 3, b + 2], 1)])
    return V, F, np.repeat(N, m * 2, 0), np.tile(np.repeat(t, 2), n)


def brows_and_lashes(sk, V, N, e, k, seed, f, shapes, moves):
    r = np.random.default_rng(seed + 40)
    out = []
    near = lambda q: np.argmin(((V[None] - q[:, None]) ** 2).sum(2), 1)
    for s, m in SIDES:
        n = 820
        x = .0105 + .0435 * r.random(n) ** .9
        y = brow_line(x) + r.normal(0, 1, n) * np.interp(x, [.010, .03, .054], [.0019, .0016, .0006])
        front = np.interp(x, [.01, .03, .054], [-.094, -.093, -.070])
        i = near(np.stack([x * m, y, front], 1))
        nn = N[i]
        d = np.stack([m * np.interp(x, [.010, .020, .054], [.55, 1, 1]), np.interp(x, [.010, .022, .038, .054], [.85, .36, -.12, -.55]) + r.normal(0, .11, n), np.interp(x, [.01, .054], [0, .75])], 1)
        d -= nn * (d * nn).sum(1, keepdims=True)
        d /= np.linalg.norm(d, axis=1, keepdims=True)
        A = strands(V[i] - nn * .0001, d, nn, .0050 + .0028 * r.random(n), np.full(n, .00013), .15 + .10 * r.random(n))
        # Upper lashes along the edge of the lid.
        n2 = 120
        t = np.linspace(-.90, .95, n2)
        long, upper, _ = lids(f)
        ex = EYE[0] + long * t
        ey = EYE[1] + upper(t) + long * t * .070 + .0001
        ez = EYE[2] - np.sqrt(np.maximum((EYE_R + .0014) ** 2 - (ex - EYE[0]) ** 2 - (ey - EYE[1]) ** 2, 1e-6))
        root = np.stack([ex * m, ey, ez], 1)
        d = np.stack([m * t * .45, .12 + .05 * r.random(n2), np.full(n2, -1.)], 1)
        d /= np.linalg.norm(d, axis=1, keepdims=True)
        B = strands(root, d, np.tile([0, 1., 0], (n2, 1)), .0062 + .0018 * r.random(n2), np.full(n2, .00026), np.full(n2, .55))
        # Brows go with the skin, lashes turn with the lid.
        lid = {q: B[0] for q in moves}
        for q, share in (('half', .5), ('shut', 1.)):
            lid[q] = B[0] + shapes.lashes(B[0], np.repeat(root, len(B[0]) // n2, 0), share)
        for (V_, F_, N_, t_), to in ((A, carried(A[0], i, moves)), (B, lid)):
            c = np.stack([np.ones(len(V_)), np.zeros(len(V_)), np.full(len(V_), .5), t_], 1)
            out.append(Part('hair', V_ * k + e, F_, rigid(sk, len(V_), ('head', 1)), V_[:, :2], {q: v * k + e for q, v in to.items()}, col=c, N=N_, morphN={q: N_ for q in to}))
    return out


def hand_parts(sk, p):
    out = []
    for s, m in SIDES:
        v = hand(sk, s)
        V, Q, _ = v.mesh()
        D, T_, Np = sk.hand[s]
        w = sk.J['hand_' + s]
        V, F = cut_off(V, Q, (V - w) @ D > -.050 * sk.k)
        V, F = decimate(V, tris(F), .34)
        N = vertex_normals(V, F)
        V = V - N * (.0042 * smoothstep(.004, -.012, (V - w) @ D))[:, None]    # clear of the cuff
        W = bind(sk, V, F, blend=.0075)
        # Wrists turn with the hand further up the arm than fingers do.
        red, nail = np.full(len(V), .30), np.zeros(len(V))
        for f in ('thumb', 'index', 'middle', 'ring', 'little'):
            for i in (1, 2, 3):
                red += .30 * np.exp(-(np.linalg.norm(V - sk.J[f'{f}{i}_{s}'], axis=1) / .0125) ** 2) * (N @ -Np > 0)
            tip, last = sk.J[f'{f}_tip_{s}'], sk.J[f'{f}3_{s}']
            d = (tip - last) / np.linalg.norm(tip - last)
            red += .35 * np.exp(-(np.linalg.norm(V - tip, axis=1) / .010) ** 2)
            back = -Np if f != 'thumb' else np.cross(d, sk.turn['axis'][f + '_' + s])
            back = back - (back @ d) * d
            back /= np.linalg.norm(back)
            q = V - tip
            along, across = q @ d, np.abs(q @ np.cross(d, back))
            nail = np.maximum(nail, smoothstep(.0, .0012, np.minimum(np.minimum(.0052 * sk.k - across, along + .0125), .0005 - along)) * (N @ back > .35))
        col = np.stack([np.ones(len(V)), np.clip(red, 0, 1), np.zeros(len(V)), .5 * nail], 1)
        q = V - w
        out.append(Part('skin', V, F, W, np.stack([q @ T_ + (q @ Np) * .8, q @ D], 1) + (m * .3, .4), col=col, N=N))
    return out


# -- hat ------------------------------------------------------------------------------------------------------------------
def hat_line(P):
    """Height of the hat's edge in the head frame: low on the nape, above the brows."""
    return .018 - .235 * P[:, 2] + .06 * np.maximum(P[:, 2] - .02, 0) + .10 * np.maximum(-P[:, 2] - .05, 0)


def hat_parts(sk, p):
    k = sk.k
    v = Vox((-.105, -.05, -.125), (.105, .150, .135), .0030, reach=.03)
    v.add(ell((0, .034, .0105), (.0795, .0860, .1040), p=2.45)).add(ell((0, .112, .028), (.030, .014, .036)), .04)
    w = v.like()
    w.add(ell((0, .034, .0095), (.0860, .0960, .1110), p=2.45))
    from kit.implicit import Shape
    lowest = lambda x, y, z: hat_line(np.stack([0 * z.ravel(), 0 * z.ravel(), z.ravel()], 1)).reshape(z.shape) - y
    band = lambda x, y, z: np.maximum(lowest(x, y, z), y - .050 + lowest(x, 0 * y, z) * -1)
    big = lambda fn: Shape(fn, [-.2] * 3, [.2] * 3)
    w.keep(big(lambda x, y, z: np.broadcast_to(band(x, y, z), w.d.shape)), .008)
    v.keep(big(lambda x, y, z: np.broadcast_to(lowest(x, y, z) + .010, v.d.shape)), .002)
    v.d = np.minimum(v.d, w.d)
    r = KNoise(p['seed'] + 7)
    V, Q, _ = v.mesh(relax=4)
    a = np.arctan2(V[:, 0], V[:, 2])
    h = V[:, 1] - hat_line(V)
    N = vertex_normals(V, Q)
    # A knitted tube drawn together at the crown: soft folds that grow towards the top, and a band that is not quite even.
    fold = np.sin(a * 7 + 1.3 * np.sin(a * 2 + 1) + h * 14) * .5 + np.sin(a * 11 + 2.1 * np.sin(a * 3) - h * 9) * .35
    V = V + N * ((fold * smoothstep(.055, .110, h) * .0032 + np.sin(a * 3 + .7) * smoothstep(.05, .03, h) * .0010 + r(V * 30) * .0016)[:, None])
    F = tris(Q)
    F = F[~((N[F].mean(1)[:, 1] < -.85) & (h[F].mean(1) < .004))]
    s, F2, uv = around(V, F, (0, 0, .013), .083)
    n = vertex_normals(V, F)
    e = np.array([0, sk.top[1] - .111 * k, 0])
    h2 = h[s]
    uv[:, 1] = h2 * 1.15
    col = np.stack([np.ones(len(s)), .15 * smoothstep(.02, 0, h2), np.where(h2 < .0515, .2, .7), smoothstep(.002, -.002, np.abs(h2 - .0515) - .001)], 1)
    P = V[s] * k + e
    out = [Part('beanie', P, F2, rigid(sk, len(s), ('head', 1)), uv, col=col, N=n[s])]
    # A small sewn label on the band.
    i, j = np.meshgrid(np.linspace(-1, 1, 13), np.linspace(-1, 1, 9), indexing='ij')
    q = np.stack([.055 + i.ravel() * .0185, .0265 + j.ravel() * .0110], 1)              # metres round the head from the back seam, and up
    x = i.ravel() * .0185
    y = hat_line(np.stack([0 * x, 0 * x, np.full(len(x), -.10)], 1)) + q[:, 1]
    zz = np.array([v.front(a, b) for a, b in zip(x, y)])
    fitz = np.linalg.lstsq(np.stack([np.ones(len(x)), x ** 2, y, y ** 2], 1), zz, rcond=None)[0]      # lies smoothly on the knit
    B = np.stack([x, y, np.stack([np.ones(len(x)), x ** 2, y, y ** 2], 1) @ fitz - .0026], 1)
    a_ = np.arange(12)[:, None] * 9 + np.arange(8)[None]
    f = np.stack([a_, a_ + 1, a_ + 10, a_ + 9], -1).reshape(-1, 4)
    f = tris(f)
    if vertex_normals(B, f)[:, 2].mean() > 0:
        f = f[:, ::-1]
    edge = np.minimum(1 - np.abs(i.ravel()), (1 - np.abs(j.ravel())) * .6) * .0185
    out.append(Part('label', B * k + e, f, rigid(sk, len(B), ('head', 1)), np.stack([.5 - i.ravel() * .5, .5 + j.ravel() * .5], 1), seam=np.stack([edge, i.ravel() * .02 + j.ravel() * .01], 1)))
    return out


class KNoise:
    """Smooth 3D noise in -1..1 at points."""

    def __init__(self, seed):
        self.t = np.random.default_rng(seed).random((64, 64, 64)) * 2 - 1

    def __call__(self, P):
        i = np.floor(P).astype(int)
        f = P - i
        f = f * f * (3 - 2 * f)
        g = lambda a, b, c: self.t[(i[:, 0] + a) % 64, (i[:, 1] + b) % 64, (i[:, 2] + c) % 64]
        x = lambda b, c: g(0, b, c) * (1 - f[:, 0]) + g(1, b, c) * f[:, 0]
        y = lambda c: x(0, c) * (1 - f[:, 1]) + x(1, c) * f[:, 1]
        return y(0) * (1 - f[:, 2]) + y(1) * f[:, 2]


def calm(V, nb, limit, rounds=24):
    """Take out creases tighter than cloth of this weight can make. limit: largest bend per point."""
    for _ in range(rounds):
        L = nb.smooth(V, 1, 1.0) - V
        d = np.linalg.norm(L, axis=1, keepdims=True)
        V = V + L * .7 * np.clip(1 - np.reshape(limit, (-1, 1)) / np.maximum(d, 1e-9), 0, 1)
    return V


def off_body(fit, V, on, least=None, most=None):
    """Hold cloth between two distances from the body, by weight."""
    i = np.nonzero(on > 0)[0]
    P = V[i].copy()
    for _ in range(3):
        d = fit.at(P)
        want = d.copy()
        if least is not None:
            want = np.maximum(want, least[i] if np.ndim(least) else least)
        if most is not None:
            want = np.minimum(want, most[i] if np.ndim(most) else most)
        P += fit.normal(P) * ((want - d) * on[i])[:, None]
    V = V.copy()
    V[i] = P
    return V


def like(P, other, k=12):
    """Weights for points lying on another garment: those of its nearest points."""
    V, W = other.sewn.astype(np.float32), np.zeros((len(P), other.W.shape[1]))
    for i in range(0, len(P), 500):
        q = P[i:i + 500].astype(np.float32)
        D = np.maximum((q * q).sum(1)[:, None] + (V * V).sum(1)[None] - 2 * q @ V.T, 0)
        n = np.argpartition(D, k, 1)[:, :k]
        w = 1 / (np.take_along_axis(D, n, 1) + 1e-4)
        W[i:i + 500] = (other.W[n] * (w / w.sum(1, keepdims=True))[..., None]).sum(1)
    return W


RIB = .16                                                                    # metres of ribbing in one texture tile


RAISED, HIGHEST, BEHIND = 55, 92, -28                                        # degrees of the thigh in the hem's fold shapes


def bends(sk, names):
    """The pose each fold shape was made for: its one joint bent, and all else as modelled. (A person at rest lets the arms hang, which folds up the armpits.)"""
    turn = {'elbow_': ('forearm_', ELBOWS['forearm_r']), 'knee_': ('shin_', (X, -100)), 'hip_': ('thigh_', (X, RAISED)), 'high_': ('thigh_', (X, HIGHEST)), 'back_': ('thigh_', (X, BEHIND))}
    rest, out = pose(sk), {}
    for n in names:
        joint, by = turn[n[:-1]]
        joint += n[-1]
        M, back = pose(sk, between({}, {joint: by}, 1)), np.linalg.inv(rest[sk.bones.index(sk.parent[joint])])
        for i, b in enumerate(sk.bones):
            q = b
            while q and q != joint:
                q = sk.parent[q]
            M[i] = back @ M[i] if q else np.eye(4)
        out[n] = M
    return out


def over_thigh(sk, g, under, s, angle, hip, arm, start=None):
    """The hem with one thigh turned: it stays where the hips hold it, and slides up over the thigh as far as that pushes it, without stretching.
    start: the shape for a smaller angle, to go on from."""
    M = pose(sk, between({}, {'thigh_' + s: (X, angle)}, 1))
    S = lbs(under.W, M, under.V)
    n = vertex_normals(S, under.F)
    on = np.nonzero((g.sewn[:, 1] < hip + .16 * sk.k) & (arm < .02))[0]
    free = smoothstep(hip + .15 * sk.k, hip + .07 * sk.k, g.sewn[on, 1])[:, None]
    W = g.W[on].astype(float)
    legs = [i for i, b in enumerate(sk.bones) if b.startswith('thigh')]
    Wp = W.copy()
    Wp[:, sk.bones.index('pelvis')] += W[:, legs].sum(1)
    Wp[:, legs] = 0
    held = lbs(W, M, g.V[on])
    P = held + (lbs(Wp, M, g.V[on]) - held) * free if start is None else lbs(W, M, start[on])
    at = np.full(len(g.V), -1)
    at[on] = np.arange(len(on))
    e = at[g.edges()]
    e = e[(e >= 0).all(1)]
    rest = np.linalg.norm(g.V[on][e[:, 0]] - g.V[on][e[:, 1]], axis=1)
    many = np.maximum(np.bincount(e.ravel(), minlength=len(on)), 1)[:, None]
    S4 = S.astype(np.float32)
    s2 = (S4 * S4).sum(1)[None]
    for i in range(90 if start is None else 15):
        for _ in range(3):
            d = P[e[:, 1]] - P[e[:, 0]]
            ln = np.maximum(np.linalg.norm(d, axis=1), 1e-9)
            c = d * ((ln - np.clip(ln, rest * .80, rest * 1.02)) / ln * .5)[:, None]
            move = np.stack([np.bincount(e[:, 0], c[:, j], len(on)) - np.bincount(e[:, 1], c[:, j], len(on)) for j in range(3)], 1)
            P += move / many * 1.6 * free
        if i % 5 == 0:
            q = P.astype(np.float32)
            near = np.argpartition((q * q).sum(1)[:, None] + s2 - 2 * q @ S4.T, 5, 1)[:, :5]
        out = ((P[:, None] - S[near]) * n[near]).sum(2)
        away = n[near].mean(1)
        P += away / np.maximum(np.linalg.norm(away, axis=1, keepdims=True), 1e-9) * np.clip(.0075 - out.min(1), 0, .02)[:, None] * free
    V = g.V.copy()
    V[on] += (unpose(W, M, P) - g.V[on]) * free
    return V


# -- clothes --------------------------------------------------------------------------------------------------------------
def hoodie_parts(sk, fit, p, folder):
    gm = G.Hoodie(sk, fit, h=p['sheet'])
    g = gm.g
    at = sk.bones.index
    # The hood hangs from the collar on a bone of its own.
    n = gm.lines(g.sewn)['neck'][0]
    hood = n > 0
    up = smoothstep(.0, .13, n)
    g.W[hood] = 0
    g.W[hood, at('chest')] = 1 - up[hood] * .85
    g.W[hood, at('hood')] = up[hood] * .85
    # The hem lies on the trousers and moves exactly as they do, or they come through it. Behind, it hangs from the hips.
    hip = sk.J['thigh_r'][1]
    low = np.nonzero(g.sewn[:, 1] < hip + .11 * sk.k)[0]
    own = like(g.sewn[low], G.Joggers(sk, fit, h=p['sheet']).g)
    th = [[i for i, b in enumerate(sk.bones) if b.startswith('thigh') and b.endswith(q)] for q in ('_r', '_l')]
    legs = own[:, th[0] + th[1]].sum(1)
    half = smoothstep(-.08, .08, g.sewn[low, 0])
    both = own.copy()
    both[:, th[0] + th[1]] = 0
    both[:, at('thigh_r')], both[:, at('thigh_l')] = .25 * legs * half, .25 * legs * (1 - half)
    both[:, at('pelvis')] += .75 * legs
    own += (both - own) * smoothstep(-.03, .05, g.sewn[low, 2])[:, None]
    g.W[low] += (own - g.W[low]) * smoothstep(hip + .104 * sk.k, hip + .004 * sk.k, g.sewn[low, 1])[:, None]
    # The cap of the sleeve turns with the arm gradually, or it stands up like padding.
    cap = np.minimum(*[np.linalg.norm(g.sewn - (sk.J['upperarm_' + j] + (0, .02, 0)), axis=1) for j in 'rl'])
    Wc = Neighbours(len(g.sewn), g.edges()).smooth(g.W.astype(float), 40, .8)
    g.W = g.W + (Wc - g.W) * (smoothstep(.13, .06, cap) * smoothstep(-.03, .03, g.sewn[:, 1] - sk.J['upperarm_r'][1]))[:, None]
    near = (np.abs(n) < .05) & (np.hypot(g.sewn[:, 0], g.sewn[:, 2] - .02) < .14)
    Ws = Neighbours(len(g.sewn), g.edges()).smooth(g.W.astype(float), 6)
    g.W = np.where(near[:, None], Ws, g.W)
    sim = {q: np.load(os.path.join(folder, f'hoodie_{q}.npz'))['P'] for q in ('stand', 'elbows')}
    if len(sim['stand']) != len(g.sewn):
        raise SystemExit('the drapes were made for other settings; drape again')
    g.V = unpose(g.W, pose(sk, between({}, STAND, 1)), sim['stand'])
    bent = unpose(g.W, pose(sk, between({}, ELBOWS, 1)), sim['elbows'])
    arm = g.W[:, [i for i, b in enumerate(sk.bones) if b.startswith(('upperarm', 'forearm', 'hand'))]].sum(1)
    d = (bent - g.V) * smoothstep(.25, .9, arm)[:, None]
    ln = np.linalg.norm(d, axis=1, keepdims=True)
    d *= np.minimum(1, .05 / np.maximum(ln, 1e-9))
    nb = Neighbours(len(g.V), g.edges()).rims(g.F)
    side = g.sewn[:, 0] > 0
    limit = np.where(hood, .0011, .0017) * p['sheet'] / .0105
    # Sleeves keep their folds, but not the crumbs between them.
    def iron(V, elbow=0):
        V = hug(V, elbow)
        q = V
        for i in range(44):
            q = nb.smooth(nb.smooth(q, 1, .62), 1, -.64)
            if i == 8:
                first = q
        q = first + (q - first) * lower[:, None]
        return V + (q - V) * smoothstep(.3, .8, arm)[:, None]

    # Spare cloth under the arm lies against the body instead of spanning from the arm to the ribs.
    def hug(V, elbow):
        q = off_body(fit, V, pit, most=roomy + elbow * np.exp(-((tip - 1) / .35) ** 2))
        return V + (nb.smooth(q, 3, .6) - V) * smoothstep(.02, .3, pit)[:, None]
    tip = np.maximum(*[_seg(g.sewn, sk.J['upperarm_' + q], sk.J['forearm_' + q])[0] * (g.sewn[:, 0] * m > 0) for q, m in SIDES])
    lower = smoothstep(.75, 1.0, tip) * (arm > .5)
    lift = np.minimum(*[np.linalg.norm(g.sewn - (sk.J['upperarm_' + q] + np.array([-m * .012, -.085, .004]) * sk.k), axis=1) for q, m in SIDES]) / sk.k
    pit = np.maximum(smoothstep(.13, .07, lift), smoothstep(.4, .9, arm)) * ~hood
    roomy = np.interp(tip, [0, .3, .9, 1.1], [.026, .022, .021, .019]) * sk.k
    limit = np.where(arm > .5, .55, 1) * limit
    bent = iron(calm(g.V + nb.smooth(d, 2), nb, limit), .06)      # a bent elbow needs its slack
    g.V = iron(calm(g.V, nb, limit))
    d = bent - g.V
    # Cuffs lie round the wrist, not in it.
    for s, m in SIDES:
        a, b = sk.J['forearm_' + s], sk.J['hand_' + s]
        ax = _n(b - a)
        q = g.V - b
        t = q @ ax
        rad = q - t[:, None] * ax
        ln = np.linalg.norm(rad, axis=1, keepdims=True)
        on = (np.abs(t) < .10) & (g.sewn[:, 0] * m > .3 * sk.k)
        least = np.interp(t, np.array([-.10, -.05, -.01, .02]) * sk.k, np.array([.030, .0315, .0335, .0350]) * sk.k)[:, None]
        g.V = np.where((on[:, None]) & (ln < least), g.V + rad / np.maximum(ln, 1e-6) * (least - ln) * .9, g.V)
    # Room for the trousers under the hem.
    low = smoothstep(gm.hem_y + .20 * sk.k, gm.hem_y + .10 * sk.k, g.sewn[:, 1]) * (arm < .02)
    g.V = nb.smooth(off_body(fit, g.V, low, least=.0125), 1, .4)
    # A bent elbow moves the sleeve from the middle of the upper arm on, not the armpit: raised arms would tear that open.
    for s, m in SIDES:
        a, b = sk.J['upperarm_' + s], sk.J['forearm_' + s]
        on = g.sewn[:, 0] * m > 0
        d[on] *= smoothstep(.30, .62, (g.sewn[on] - a) @ (b - a) / ((b - a) @ (b - a)))[:, None]
    # One bent arm must not fold the other sleeve.
    g.poses = {'elbow_r': g.V + d * side[:, None], 'elbow_l': g.V + d * ~side[:, None]}
    tips = smoothstep(.060, .025, np.minimum(*[np.linalg.norm(g.sewn - (sk.J['forearm_' + j] + np.array([0, -.005, .035]) * sk.k), axis=1) for j in 'rl']) / sk.k)[:, None]
    for k in [''] + list(g.poses):
        q = g.V if not k else g.poses[k]
        q = q + (nb.smooth(q, 30, .8) - q) * tips                            # no pinch at the point of the elbow
        q = nb.smooth(nb.smooth(q, 1, .5), 1, -.5)
        if k:
            g.poses[k] = q
        else:
            g.V = q
    for s, _ in SIDES:
        unfold(sk, g, 'elbow_' + s, {'forearm_' + s: ELBOWS['forearm_' + s]})
    under = trousers(sk, fit, p, folder)[0].g
    for s in 'rl':
        made = {}
        for n, angle in (('hip_', RAISED), ('back_', BEHIND)):
            made[n] = over_thigh(sk, g, under, s, angle, hip, arm)
            g.poses[n + s] = g.V + nb.smooth(made[n] - g.V, 3, .6)
        # Higher up it has to be pushed along bit by bit, or parts of it end up on the wrong side of the thigh.
        q = made['hip_']
        for angle in (60, 65, 70, 75, 80, 86, HIGHEST):
            q = over_thigh(sk, g, under, s, angle, hip, arm, q)
        g.poses['high_' + s] = g.V + nb.smooth(q - g.V, 3, .6)
    finer(g)
    if p['uniform']:                                                         # a pullover: without the hood, but with a collar
        q = work.crop(g, lambda P: gm.lines(P)['neck'][0] + .001)
        g.sewn, g.V, g.W, g.F, g.poses = q.sewn, q.V, q.W, q.F, q.poses
    gm.cut()
    g.W = top4(np.maximum(g.W, 0))
    J, k = sk.J, sk.k
    sleeve = lambda s: (lambda C: _n(J['upperarm_' + s] - J['forearm_' + s]) * (np.linalg.norm(C - J['upperarm_' + s], axis=1) < .285 * k)[:, None] + _n(J['forearm_' + s] - J['hand_' + s]) * (np.linalg.norm(C - J['upperarm_' + s], axis=1) >= .285 * k)[:, None])
    grain = {0: Y, 1: Y, 2: sleeve('r'), 3: sleeve('l'), 4: Y, 5: Y, 6: sleeve('r'), 7: sleeve('l'), 8: Y, 9: Y}

    def dirt(P):
        q = gm.lines(P)
        elbow = sum(np.exp(-(np.linalg.norm(P - J['forearm_' + s] - (0, -.03, .035), axis=1) / .055) ** 2) for s in 'rl')
        gr = .45 * smoothstep(.10, 0, P[:, 1] - gm.hem_y) + .10 * elbow + .45 * sum(np.where(q['cuff_' + s][2], smoothstep(.03, -.05, q['cuff_' + s][0]), 0) for s in 'rl')
        return np.stack([np.ones(len(P)), np.clip(gr, 0, 1), np.full(len(P), .5), ((work.outline(gm)(P) < -.030) & (q['neck'][0] < -.17 * k)) * 1. if p['uniform'] else np.zeros(len(P))], 1)
    parts = garment_parts(gm, lambda q: 'rib' if q in ((4, 5, 6, 7, 8, 9) if p['uniform'] else (4, 5, 6, 7)) else 'fleece', grain, lining=(8, 9), bends=bends(sk, g.poses), inside=lambda c: c[:, 1] > sk.J['neck'][1] - (.26 if p['uniform'] else .13) * sk.k, colour=dirt, t=.0030, slit=lambda P: (lambda q: (q[0], q[2]))(gm.lines(P)['under']), tubes={
        **{q: (lambda P: (np.arctan2(P[:, 0], P[:, 2]), P[:, 1]), 6 * RIB / .92) for q in (4, 5)},
        **{q: (lambda P, s=s: (lambda c: (c[1] / .05, c[0]))(gm.lines(P)['cuff_' + s]), RIB / .92) for q, s in ((6, 'r'), (7, 'l'))}})
    if p['uniform']:                                                         # what the vest covers is never seen
        seen = [q.take(~(q.col[q.F, 3] > .5).all(1)) for q in parts]
        for q in seen:
            q.col[:, 3] = 0
        return seen + [work.collar(gm, .92 / RIB)] + work.vest_parts(gm, KNoise(p['seed'] + 21))
    parts.append(pocket(gm, dirt))
    parts += cords(sk, g)
    return parts


def _n(v):
    return v / np.linalg.norm(v)


def pocket(gm, dirt):
    """The front pouch: its own layer of cloth over the body, open at the slanted sides."""
    g = gm.g
    f = np.nonzero(g.pocket)[0]
    u, i = np.unique(g.F[f], return_inverse=True)
    F = i.reshape(-1, 3)
    shapes = {}
    sew = g.sewn[u]
    q = gm.lines(sew)['pocket'][0]
    lift = .0030 + .0070 * smoothstep(.0, -.05, q) * smoothstep(0, .10, sew[:, 1] - gm.hem_y - gm.rib_h)     # hands have stretched it
    for k, V in {'': g.V, **g.poses}.items():
        shapes[k] = V[u] + vertex_normals(V, g.F)[u] * lift[:, None]
    X_, F2, src = hem(shapes, F, rims(F), .0030, .012)
    s = np.r_[np.arange(len(u)), src]
    uv = np.stack([sew[s, 0], sew[s, 1]], 1)
    seam = np.stack([np.abs(q[s]), sew[s, 1] + np.abs(sew[s, 0])], 1)
    seam[len(u):, 0] = FAR
    N = {k: vertex_normals(v, F2) for k, v in X_.items()}
    return Part('fleece', X_[''], F2, g.W[u][s], uv, {k: v for k, v in X_.items() if k}, seam, dirt(sew)[s], N[''], {k: v for k, v in N.items() if k})


def cords(sk, g):
    """Two drawstrings from the edge of the hood down the chest, knotted at the ends."""
    out = []
    k, dy = sk.k, sk.J['thigh_r'][1] - .916 * sk.k
    N = vertex_normals(g.V, g.F)
    for s, m, ln in (('r', 1, .205), ('l', -1, .175)):
        y = np.linspace(1.447, 1.447 - ln, 14) * k + dy
        x = m * (.034 + .010 * np.sin(np.linspace(0, 2.4, 14)) + .006 * np.linspace(0, 1, 14)) * k
        P = []
        for a, b in zip(x, y):
            c = (np.abs(g.V[:, 0] - a) < .012) & (np.abs(g.V[:, 1] - b) < .012) & (g.V[:, 2] < .02)
            P.append((a, b, g.V[c, 2].min() if c.any() else P[-1][2]))
        P = np.array(P)
        P[:, 2] = np.convolve(np.r_[P[0, 2], P[:, 2], P[-1, 2]], [.25, .5, .25], 'valid') - .0045
        P[0, 2] += .006
        V, Q, uv = S.tube(resample(P, 40), .0031, .0026, (0, 0, -1), 8)
        w = smoothstep(0, 1, np.linspace(0, 1, 40)).repeat(9)
        knots = [(V, Q, uv, w)]
        end = P[-1]
        a = np.linspace(0, 2 * np.pi, 15)
        kn = end + np.stack([.0042 * np.cos(a), .0046 * np.sin(2 * a) * .6, .0036 * np.sin(a)], 1) + (0, .010, 0)
        V, Q, uv = S.tube(kn, .0030, .0026, (0, .3, -1), 8, close=False)
        knots.append((V, Q, uv, np.ones(len(V))))
        V, Q, uv = S.tube(np.array([end + (0, .002, 0), end + (0, -.010, 0), end + (0, -.021, .0005)]), .0027, .0025, (0, 0, -1), 10)
        aglet = (V, Q, uv, np.ones(len(V)))
        for mat, items in (('cord', knots), ('aglet', [aglet])):
            for V, Q, uv, w in items:
                W = rigid(sk, len(V))
                W[:, sk.bones.index('chest')] = 1 - w
                W[:, sk.bones.index('cord_' + s)] = w
                out.append(Part(mat, V, Q, W, uv))
    return out


def unfold(sk, g, name, turns, at=(.5, .8, 1.1), most=100):
    """A fold shape must not turn cloth inside out. Where it does, at any of these shares of the bend, it is flattened until it no longer does."""
    d = g.poses[name] - g.V
    nb = Neighbours(len(g.V), g.edges())
    F = tris(g.F)
    e = np.concatenate([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 0]]])
    order = np.argsort(np.sort(e, 1) @ np.array([len(g.V), 1]), kind='stable')
    key = np.sort(e, 1)[order] @ np.array([len(g.V), 1])
    own = np.tile(np.arange(len(F)), 3)[order]
    two = np.nonzero(key[1:] == key[:-1])[0]
    A, B = own[two], own[two + 1]
    keep = np.ones(len(g.V))
    lim = np.cos(np.radians(most))

    def bad(P):
        n = np.cross(P[F[:, 1]] - P[F[:, 0]], P[F[:, 2]] - P[F[:, 0]])
        return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)
    first = None
    for step in range(40):
        hit = np.zeros(len(g.V))
        for s in at:
            M = pose(sk, between({}, turns, min(s, 1.0)))
            flat, now = bad(lbs(g.W, M, g.V)), bad(lbs(g.W, M, g.V + d * (keep * s)[:, None]))
            # Inside out against the plain bend, or folded back sharply onto its neighbour where the plain bend is not.
            f = (flat * now).sum(1) < .10
            pair = ((now[A] * now[B]).sum(1) < lim) & ((flat[A] * flat[B]).sum(1) > .3)
            f[A[pair]] = f[B[pair]] = True
            hit[F[f].ravel()] = 1
        first = int(hit.sum()) if first is None else first
        if not hit.any():
            break
        wide = nb.smooth(hit, 8, .9)
        keep *= 1 - .35 * np.clip(wide * 4, 0, 1)
        keep = np.minimum(keep, nb.smooth(keep, 6, .8))
    print(f'UNFOLD {name}: {first} points turned over, {int(hit.sum())} left after {step} steps', flush=True)
    g.poses[name] = g.V + d * keep[:, None]


def trousers(sk, fit, p, folder):
    gm = G.Joggers(sk, fit, h=p['sheet'])
    g = gm.g
    sim = {q: np.load(os.path.join(folder, f'joggers_{q}.npz'))['P'] for q in ('stand', 'knees')}
    if len(sim['stand']) != len(g.sewn):
        raise SystemExit('the drapes were made for other settings; drape again')
    g.V = unpose(g.W, pose(sk, {}), sim['stand'])
    bent = unpose(g.W, pose(sk, between({}, gm.POSES['knees'], 1)), sim['knees'])
    J, k = sk.J, sk.k
    y = g.sewn[:, 1]
    low = smoothstep(J['thigh_r'][1] - .10 * k, J['shin_r'][1] + .12 * k, y)
    d = (bent - g.V) * low[:, None]
    ln = np.linalg.norm(d, axis=1, keepdims=True)
    d *= np.minimum(1, .055 / np.maximum(ln, 1e-9))
    nb = Neighbours(len(g.V), g.edges()).rims(g.F)
    d = nb.smooth(d, 2)
    side = g.sewn[:, 0] > 0
    limit = .0017 * p['sheet'] / .0105
    g.V = calm(g.V, nb, limit)
    d = calm(g.V + d, nb, limit) - g.V
    # Flat under the top, whose hem hangs just below the hips.
    hem_y = J['thigh_r'][1] - .055 * k
    g.V = off_body(fit, g.V, smoothstep(hem_y - .075, hem_y - .012, y), least=.002, most=.0058)
    g.poses = {'knee_r': g.V + d * side[:, None], 'knee_l': g.V + d * ~side[:, None]}
    g.V = nb.smooth(nb.smooth(g.V, 1, .5), 1, -.5)
    g.poses = {q: nb.smooth(nb.smooth(v, 1, .5), 1, -.5) for q, v in g.poses.items()}
    for s, _ in SIDES:
        unfold(sk, g, 'knee_' + s, {'shin_' + s: gm.POSES['knees']['shin_' + s]})
    return gm, hem_y


def jogger_parts(sk, fit, p, folder):
    gm, hem_y = trousers(sk, fit, p, folder)
    g, J, k = gm.g, sk.J, sk.k
    keep = g.sewn[:, 1] < hem_y + (.040 + (.150 * smoothstep(-.02, .02, g.sewn[:, 2] / k) if p['uniform'] else 0)) * k      # the rest is never seen
    if p['uniform']:                                                         # tucked into the boots
        keep &= g.sewn[:, 1] > (work.SHAFT - .036) * k
    g.F = g.F[keep[g.F].all(1)]
    u, f = np.unique(g.F, return_inverse=True)
    g.sewn, g.V, g.W, g.F = g.sewn[u], g.V[u], g.W[u], f.reshape(g.F.shape)
    g.poses = {q: v[u] for q, v in g.poses.items()}
    # What is left above the hem is only there for when the hem slides up: it draws in, or it would come through the cloth over it.
    under = .014 * k * smoothstep(-.004, .034, (g.sewn[:, 1] - hem_y) / k)[:, None]
    g.V, g.poses = g.V - vertex_normals(g.V, g.F) * under, {q: v - vertex_normals(v, g.F) * under for q, v in g.poses.items()}
    finer(g)
    gm.cut()
    g.W = top4(np.maximum(g.W, 0))

    def dirt(P):
        knee = sum(np.exp(-(((P[:, 0] - J['shin_' + s][0]) / .06) ** 2 + ((P[:, 1] - J['shin_' + s][1]) / .075) ** 2)) for s in 'rl') * (P[:, 2] < 0)
        gr = .70 * smoothstep(.34, .10, P[:, 1]) + .62 * knee
        # Reflecting bands round the shins, as a distance the material can draw a sharp edge from.
        band = np.clip(.5 + (.0245 - np.minimum(np.abs(P[:, 1] - .345 * k), np.abs(P[:, 1] - .262 * k))) / .08, 0, 1) if p['uniform'] else np.zeros(len(P))
        return np.stack([np.ones(len(P)), np.clip(gr, 0, 1), np.full(len(P), .5), band], 1)
    return garment_parts(gm, lambda q: 'legrib' if q >= 4 else 'jersey', {i: Y for i in range(8)}, colour=dirt, t=.0022, bends=bends(sk, g.poses))


def under_parts(sk, fit):
    """What shows between the clothes: the collar of a T-shirt and socks."""
    J, k = sk.J, sk.k
    dy = J['thigh_r'][1] - .916 * k
    v = fit.like()
    n0, nn = np.array([0, 1.4905 * k + dy, .045 * k]), _n(np.array([0, 1, -.46]))
    V, Q, _ = v.mesh(iso=.0045, relax=3)
    band = (V[:, 1] > 1.33 * k + dy) & (np.abs(V[:, 0]) < .15 * k)
    V, F = cut_off(V, Q, band)
    V, F, _ = trim(V, F, lambda q: (q - n0) @ nn)
    V, F = G.biggest(V, tris(F))
    loops = [lp for lp in rims(F) if ((V[lp] - n0) @ nn).max() > -.004][:1]
    X_, F2, src = hem({'': V}, F, loops, .0024, .010)
    s = np.r_[np.arange(len(V)), src]
    P = X_['']
    W = bind(sk, V, F, blend=.05)[s]
    d = -((P - n0) @ nn)
    a = np.arctan2(P[:, 0], -P[:, 2] + .03)
    out = [Part('tee', P, F2, W, np.stack([a * .075, P[:, 1]], 1), seam=np.stack([np.abs(d - .019), a * .075], 1), col=np.stack([np.ones(len(P)), np.zeros(len(P)), np.where(d < .019, .2, .7), smoothstep(.021, .017, d)], 1))]
    V, Q, _ = v.mesh(iso=.0025, relax=3)
    for s_, m in SIDES:
        a = J['foot_' + s_]
        keep = (V[:, 1] > .045 * k) & (V[:, 1] < a[1] + .105 * k) & (V[:, 0] * m > 0) & (V[:, 2] > a[2] - .080 * k)
        P, F = cut_off(V, Q, keep)
        P, F = G.biggest(P, tris(F))
        q = P - a                                                            # slim enough for the shoe's opening
        r_ = np.interp(P[:, 1], np.array([.05, .075, .11, .15]) * k, np.array([.0215, .0235, .0290, .06]) * k)
        q[:, 0] *= np.minimum(1, r_ / np.maximum(np.abs(q[:, 0]), 1e-6)) * .6 + .4 * np.minimum(1, r_ / .030)
        q[:, 0] = np.clip(q[:, 0], -r_, r_)
        q[:, 2] = np.clip(q[:, 2], -r_ * 1.5, r_ * 1.18)
        P = a + q
        P = Neighbours(len(P), neighbours(len(P), F)).smooth(P, 6)
        s, F2, uv = around(P, F, a, .042)
        out.append(Part('sock', P[s], F2, bind(sk, P, F, blend=.03)[s], uv))
    return out


def shoe_parts(sk):
    sv, uv_, tv = S.sole(), S.upper(), S.tongue()
    ls, eyes = S.laces(uv_, tv)
    made = []
    V, Q, _ = sv.mesh(relax=3)
    F = tris(Q)
    N = vertex_normals(V, F)
    under = (V[:, 1] < S.LOW(V[:, 2]) + .0062)
    for mat, on, r in (('foam', ~under[F].all(1), .42), ('outsole', under[F].all(1), .55)):
        f = F[on]
        u, i = np.unique(f, return_inverse=True)
        v, f = decimate(V[u], i.reshape(-1, 3), r)
        n = vertex_normals(v, f)
        t = (v[:, 1] - S.LOW(v[:, 2])) / np.maximum(S.TOP(v[:, 2]) - S.LOW(v[:, 2]), 1e-3)
        made.append((mat, v, f, np.stack([v[:, 2], v[:, 1] if mat == 'foam' else v[:, 0]], 1), None, np.stack([np.ones(len(v)), smoothstep(.75, .0, t), np.full(len(v), .5), np.zeros(len(v))], 1), n))
    V, Q, _ = uv_.mesh(relax=3)
    V, F = decimate(V, tris(Q), .45)
    z, x, y = V[:, 2] / S.L, V[:, 0], V[:, 1]
    # Overlays: toe guard, heel counter, eyestays and two slanted bands; positive inside, metres.
    top = S.TOP(V[:, 2])
    toe = np.minimum((z - .865 + .10 * np.clip((y - top) / .04, 0, 1) ** 2) * S.L, .030 - (y - top) * .9)
    heel = np.minimum((.200 - z - .9 * np.maximum(y - .062, 0)) * S.L, .080 - y)
    stay = .0118 - np.abs(np.abs(x - .0045) - .0185)
    stay = np.minimum(np.minimum(stay, (V[:, 2] - S.THROAT[0] + .004)), S.THROAT[1] + .010 - V[:, 2])
    stay = np.where(y > .060, stay, -.05)
    over = np.maximum.reduce([toe, heel, stay])                               # the bands are drawn by the material
    along = V[:, 2] + V[:, 1]
    made.append(('shoe', V, F, np.stack([V[:, 2], V[:, 1] + np.abs(V[:, 0]) * .6], 1), np.stack([over, along], 1),
                 np.stack([np.ones(len(V)), smoothstep(.030, .0, y - top) * .8, np.full(len(V), .4), smoothstep(-.0012, .0012, over)], 1), vertex_normals(V, F)))
    V, Q, _ = tv.mesh(relax=3)
    V, F = decimate(V, tris(Q), .5)
    made.append(('tongue', V, F, np.stack([V[:, 0], V[:, 2]], 1), None, None, vertex_normals(V, F)))
    for V, Q, u in ls:
        made.append(('lace', V, tris(Q), u, None, None, None))
    for c in eyes:
        a = np.linspace(0, 2 * np.pi, 13)
        V, Q, u = S.tube(c + (0, -.0012, 0) + np.stack([.0030 * np.cos(a), .0014 * np.sin(a) * 0, .0030 * np.sin(a)], 1), .0011, .0009, (0, 1, 0), 6, close=False)
        made.append(('eyelet', V, tris(Q), u, None, None, None))
    out = []
    k = sk.k
    for s, m in SIDES:
        a = sk.J['foot_' + s]
        yaw = np.arctan2(.010, .146)
        c, sn = np.cos(yaw), np.sin(yaw)
        for mat, V, F, u, seam, col, N in made:
            q = V - S.ANKLE * (1, 0, 1)
            P = np.stack([m * (q[:, 0] * c + q[:, 2] * sn), q[:, 1], -(q[:, 2] * c - q[:, 0] * sn)], 1) * k + (a[0], 0, a[2])
            # Mapping (x, y, z) -> (x, y, -z) mirrors; the left shoe mirrors once more.
            F_ = F[:, ::-1] if m > 0 else F
            w = smoothstep(.188, .232, V[:, 2])
            W = rigid(sk, len(V))
            W[:, sk.bones.index('foot_' + s)], W[:, sk.bones.index('toe_' + s)] = 1 - w, w
            out.append(Part(mat, P, F_, W, u, seam=seam, col=col))
    return out


# -- everything -----------------------------------------------------------------------------------------------------------
def person(p, folder, only=None):
    import bpy
    sk = Skeleton(p['stature'], p['shoulders'], p['hips'], p['limbs'])
    k = sk.k
    dy = sk.J['thigh_r'][1] - .916 * k
    sk.loose('hood', 'chest', np.array([0, 1.468, .085]) * k + (0, dy, 0))
    for s, m in SIDES:
        sk.loose('cord_' + s, 'chest', np.array([m * .034, 1.44, -.095]) * k + (0, dy, 0))
    for s, m in SIDES:
        sk.loose('eye_' + s, 'head', EYE * (m, 1, 1) * k + (0, sk.top[1] - .111 * k, 0))
    fit, *_ = dress_form(sk, muscle=p['muscle'], fat=p['fat'], neck=p['neck'])
    t = time.time()
    log = lambda n: print(f'  {n} {time.time() - t:.0f}s', flush=True)
    make = dict(small=lambda: work.boot_parts(sk) + under_parts(sk, fit)[:1] + work.helmet_parts(sk, p) + work.torch_parts(sk) if p['uniform'] else shoe_parts(sk) + under_parts(sk, fit) + hat_parts(sk, p), hands=lambda: hand_parts(sk, p), face=lambda: face_parts(sk, p),
                joggers=lambda: jogger_parts(sk, fit, p, folder), hoodie=lambda: hoodie_parts(sk, fit, p, folder))
    if only:
        return make[only]()
    # The pieces do not depend on each other, so each gets a Blender of its own.
    jobs, again = {}, [n for n in os.environ.get('PIECES', '').split(',') if n]    # .\person name --only=face
    for n in make:
        out = os.path.join(folder, f'piece_{n}.pkl')
        if again and n not in again and os.path.exists(out) and os.path.getsize(out):   # an interrupted build leaves an empty one
            jobs[n] = out, None
            continue
        if os.path.exists(out):
            os.remove(out)
        jobs[n] = out, subprocess.Popen([bpy.app.binary_path, '-b', '--factory-startup', '--python-exit-code', '1', '--python', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'figure.py'), '--', 'piece', n, folder, out] + [f'{a}={b}' for a, b in p.items()],
                                        stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, errors='replace')
    parts = []
    for n, (out, job) in jobs.items():
        said = job.communicate()[0] if job else ''
        if job and job.returncode or not os.path.exists(out):
            raise SystemExit(f'{n} failed:\n{said[-3000:]}')
        with open(out, 'rb') as f:
            parts += pickle.load(f)
        if not again:
            os.remove(out)
        log(n)
    by = {}
    for q in parts:
        by.setdefault(q.mat, []).append(q)
    return sk, {m: join(v) for m, v in by.items()}


def occlude(sk, parts, samples=40):
    """Bake how much each point sees, in a relaxed pose."""
    M = pose(sk, between({}, {**STAND, 'upperarm_r': (Z, 14), 'upperarm_l': (Z, -14), 'forearm_r': (X, 22), 'forearm_l': (X, 22)}, 1))
    groups = {}
    parts = {m: q for m, q in parts.items() if m != 'mouth'}                 # brings its own: it is dark while shut
    for m, q in parts.items():
        B = np.einsum('vb,bij->vij', q.W, M)
        groups[m] = dict(pos=lbs(q.W, M, q.P).astype(np.float32), nrm=np.einsum('vij,vj->vi', B[:, :3, :3], q.N).astype(np.float32), tri=q.F.astype(np.int64), col=q.col)
    bake_ao(groups, .22, -.001, samples)
    nb = {m: Neighbours(len(q.P), neighbours(len(q.P), q.F)) for m, q in parts.items()}
    for m, q in parts.items():
        a = nb[m].smooth(q.col[:, :1].astype(float), 4 if m in ('fleece', 'jersey', 'rib') else 1)[:, 0]
        least = {'jersey': .38, 'tee': .30, 'fleece': .20, 'rib': .22, 'skin': .10, 'face': .10}.get(m, .12)  # cloth lets light through, and moves
        q.col[:, 0] = least + (1 - least) * a


def write(path, sk, parts, extra):
    """GLB with one mesh per material: rest pose, weights, fold shapes. Bones and joints travel in the scene's extras."""
    bin_, views, accs, meshes, nodes, mats = bytearray(), [], [], [], [], []

    def acc(a, ctype, typ, target=34962, norm=False, mm=False):
        while len(bin_) % 4:
            bin_.append(0)
        a = np.ascontiguousarray(a)
        n = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}[typ]
        v = dict(buffer=0, byteOffset=len(bin_), byteLength=a.nbytes, target=target)
        if a.ndim > 1 and a.strides[0] != n * a.itemsize:
            v['byteStride'] = a.strides[0]
        views.append(v)
        bin_.extend(a.tobytes())
        d = dict(bufferView=len(views) - 1, componentType=ctype, count=len(a), type=typ)
        if norm:
            d['normalized'] = True
        if mm:
            d['min'], d['max'] = a.min(0).tolist(), a.max(0).tolist()
        accs.append(d)
        return len(accs) - 1

    def unit(n, k='<i2'):
        n = n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
        q = np.zeros((len(n), 4), k)
        q[:, :3] = np.round(n * 32767)
        return q
    for m, q in parts.items():
        order = np.argsort(-q.W, 1)[:, :4]
        w = np.take_along_axis(q.W, order, 1)
        w = w / w.sum(1, keepdims=True)
        wi = np.floor(w * 255).astype(int)
        wi[:, 0] += 255 - wi.sum(1)
        order = np.where(wi > 0, order, 0)
        at = dict(POSITION=acc(q.P.astype('<f4'), 5126, 'VEC3', mm=True), NORMAL=acc(unit(q.N), 5122, 'VEC3', norm=True), TEXCOORD_0=acc(q.uv.astype('<f4'), 5126, 'VEC2'), TEXCOORD_1=acc(q.seam.astype('<f4'), 5126, 'VEC2'),
                  COLOR_0=acc(np.round(np.clip(q.col, 0, 1) * 255).astype('u1'), 5121, 'VEC4', norm=True), JOINTS_0=acc(order.astype('u1'), 5121, 'VEC4'), WEIGHTS_0=acc(wi.astype('u1'), 5121, 'VEC4', norm=True))
        prim = dict(attributes=at, indices=acc(q.F.astype('<u4').ravel(), 5125, 'SCALAR', 34963), material=len(mats))
        mats.append(dict(name=m))
        mesh = dict(name=m, primitives=[prim])
        moved = [k for k in q.morphs if np.abs(q.morphs[k] - q.P).max() > 1e-7]  # teeth know nothing of brows
        if moved:
            n0 = q.N / np.maximum(np.linalg.norm(q.N, axis=1, keepdims=True), 1e-9)
            tg = []
            turns = any(np.abs(v - q.N).max() > 1e-6 for v in q.morphN.values())  # hair only moves along, without turning
            for k in moved:
                n1 = q.morphN[k] / np.maximum(np.linalg.norm(q.morphN[k], axis=1, keepdims=True), 1e-9)
                tg.append(dict(POSITION=acc((q.morphs[k] - q.P).astype('<f4'), 5126, 'VEC3', mm=True), **(dict(NORMAL=acc((n1 - n0).astype('<f4'), 5126, 'VEC3')) if turns else {})))
            prim['targets'] = tg
            mesh['extras'] = dict(targetNames=moved)
        meshes.append(mesh)
        nodes.append(dict(mesh=len(meshes) - 1, name=m))
    N, R = sk.neutral()
    bones = [dict(name=b, parent=sk.bones.index(sk.parent[b]) if sk.parent[b] else -1, rest=np.round(sk.J[b], 6).tolist(), neutral=np.round(N[b], 6).tolist(), turn=np.round(R[b], 7).ravel().tolist()) for b in sk.bones]
    axes = {}
    for f, ax in sk.turn['axis'].items():
        s = f[-1]
        axes[f] = np.round(R['hand_' + s] @ ax, 5).tolist()
    points = {b: np.round(v - sk.J[('toe_' if b.startswith('toe') else 'foot_') + b[-1]], 5).tolist() for b, v in sk.J.items() if b.startswith(('toe_tip', 'heel'))}
    ex = dict(bones=bones, fingers=axes, points=points, stature=sk.stature, scale=sk.k, **extra)
    js = dict(asset=dict(version='2.0', generator='railway kit'), extensionsUsed=['KHR_mesh_quantization'], extensionsRequired=['KHR_mesh_quantization'], scene=0, scenes=[dict(nodes=list(range(len(nodes))), extras=ex)], nodes=nodes, meshes=meshes,
              materials=mats, accessors=accs, bufferViews=views, buffers=[dict(byteLength=len(bin_))])
    j = json.dumps(js, separators=(',', ':')).encode()
    j += b' ' * (-len(j) % 4)
    while len(bin_) % 4:
        bin_.append(0)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'wb') as f:
        f.write(struct.pack('<4sIIII', b'glTF', 2, 28 + len(j) + len(bin_), len(j), 0x4E4F534A) + j + struct.pack('<II', len(bin_), 0x004E4942) + bytes(bin_))


def build(name, folder, p):
    import bpy
    bpy.ops.wm.read_factory_settings(use_empty=True)
    t = time.time()
    sk, parts = person(p, folder)
    occlude(sk, parts)
    path = os.path.join(OUT, name + '.glb')
    write(path, sk, parts, dict(settings=p))
    for m, q in parts.items():
        print(f'  {m:8} {len(q.P):7} points {len(q.F):7} triangles', 'folds: ' + ', '.join(q.morphs) if q.morphs else '')
    print(f'BUILT {name} {sum(len(q.F) for q in parts.values())} triangles, {os.path.getsize(path) / 1e6:.1f} MB, {time.time() - t:.0f}s', flush=True)
    return sk, parts
