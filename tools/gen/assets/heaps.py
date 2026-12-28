"""Loose and growing things, scattered by Geometry Nodes over surfaces built in code."""
import numpy as np
from kit.mesh import *
from kit.noise import *
from kit.registry import generator
from kit.solid import Nodes, Solid, block, hull


def _bumps(seed, k=5):
    """Cheap smooth 3D noise: a few random plane waves per octave."""
    r = np.random.default_rng(seed)
    w = [(r.normal(size=3) * f, r.random() * 6.28, 1 / f) for f in (1, 2.1, 4.3) for _ in range(k)]
    return lambda p: sum(a * np.sin(p @ d + o) for d, o, a in w) / k


def _grid(fn, nu, nv):
    """Open sheet as a Solid, for scattering on."""
    u, v = np.meshgrid(np.linspace(0, 1, nu + 1), np.linspace(0, 1, nv + 1))
    i = np.arange((nu + 1) * (nv + 1)).reshape(nv + 1, nu + 1)
    return Solid(fn(u, v).reshape(-1, 3), np.stack([i[:-1, :-1], i[:-1, 1:], i[1:, 1:], i[1:, :-1]], -1).reshape(-1, 4))


def _scatter(m, on, pieces, mat, seed, gap, size, upright=.0, keep=None, col=None, sink=0.0):
    """Instance pieces over a surface with Geometry Nodes: evenly spaced, randomly turned, sized by a skewed random number."""
    g = Nodes()
    pts = g('DistributePointsOnFaces', distribute_method='POISSON', Mesh=g.input, Distance_Min=gap, Density_Max=1.2 / gap ** 2, Seed=seed)
    where = pts['Points']
    if keep:
        # Patchy growth: a noise field decides where nothing takes hold.
        n = g('ShaderNodeTexNoise', Vector=g('InputPosition'), Scale=keep[0], Detail=3.0)
        where = g('DeleteGeometry', domain='POINT', Geometry=pts['Points'], Selection=g.math('LESS_THAN', n['Factor'] if 'Factor' in [s.name for s in n.n.outputs] else n['Fac'], keep[1]))
    turn = g('FunctionNodeRandomValue', data_type='FLOAT_VECTOR', Min=(-upright, -upright, 0.0), Max=(upright, upright, 6.283), Seed=seed + 1)
    skew = g.math('POWER', g('FunctionNodeRandomValue', data_type='FLOAT', Seed=seed + 2), 2.2)
    scale = g.math('ADD', g.math('MULTIPLY', skew, size[1] - size[0]), size[0])
    rot_ = g('FunctionNodeRotateRotation', Rotation=pts['Rotation'], Rotate_By=g('FunctionNodeEulerToRotation', Euler=turn), rotation_space='LOCAL')
    inst = g('InstanceOnPoints', Points=where, Instance=g.object(pieces), Pick_Instance=True, Rotation=rot_, Scale=scale)
    tag = g('StoreNamedAttribute', data_type='FLOAT', domain='INSTANCE', Geometry=inst, Name='rid', Value=g('FunctionNodeRandomValue', data_type='FLOAT', Seed=seed + 3))
    s, rid = g.run(on, g('RealizeInstances', Geometry=tag), ['rid'])
    P = s.points
    from mathutils.kdtree import KDTree
    kd = KDTree(len(P))
    for i, p in enumerate(P):
        kd.insert(p, i)
    kd.balance()

    def c(Q, N):
        out = np.zeros((len(Q), 4), np.float32)
        out[:, 0] = 1
        out[:, 2] = [rid[kd.find(q)[1]] for q in Q]
        return out
    s.into(m, mat, bevel=0, smooth=38, col=c)


def _stone(seed, squash=.8):
    r = np.random.default_rng(seed)
    p = r.normal(size=(12, 3))
    p /= np.linalg.norm(p, axis=1, keepdims=True)
    return hull(np.sign(p) * np.abs(p) ** .7 * np.array([1, .82, squash]) * .5)


def _brickbat(seed):
    """Broken brick: a whole one with an end knocked off along a rough plane."""
    r = np.random.default_rng(seed)
    b = block((.215, .102, .065))
    if seed % 4:
        cut = block((.4, .4, .4), (.2 + r.uniform(-.06, .05), 0, 0), rot('z', r.uniform(-28, 28)) @ rot('y', r.uniform(-25, 25)))
        b.cut(cut.split(.12).displace(lambda p, n: .012 * r.normal(size=len(p))))
    return b


@generator('street', lods=(12, 32), ao=.18, ground=-.12, refine=None, width=(1, 5, 'm across'), height=(.2, 1.6, 'm'), kind=(('rubble', 'spoil'), 'demolition brick and concrete, or dug-out stone'))
def heap(seed=24, width=2.4, height=.62, kind='rubble'):
    """Heap of broken brick and concrete, or of spoil, lying at a natural slope with fines underneath."""
    m = Mesh(seed)
    wob = _bumps(seed)

    def top(x, z):
        # Two loads tipped side by side.
        q = np.minimum(np.hypot(x + .13 * width, z * 1.15) / (width * .37), np.hypot(x - .19 * width, z * 1.2 - .05 * width) / (width * .31) + .12)
        p = np.stack([x, 0 * x, z], -1)
        body = np.clip(1 - q, 0, 1) ** .85
        return height * body * (1 + .35 * wob(p * 2.2 + 9)) + .035 * wob(p * 7) * np.clip(1.2 - q, 0, 1) - .03 * np.clip(q - .8, 0, 1) * 4

    def sheet(u, v):
        x, z = (u - .5) * width * 1.16, (.5 - v) * width * 1.05
        return np.stack([x, top(x, z), z], -1)
    m.surface(sheet, 40, 36, (width * 1.16, width * 1.05), 'fines')
    on = _grid(sheet, 40, 36)
    if kind == 'rubble':
        lumps = [_stone(seed + i, .6).split(.25).displace(lambda p, n: .03 * _bumps(5)(p * 9)) for i in range(5)]
        _scatter(m, on, lumps, 'concrete', seed, .21, (.10, .42), .6, sink=.1)
        _scatter(m, on, [_brickbat(i) for i in range(9)], 'brickarch', seed + 10, .105, (.92, 1.08), .7)
        _scatter(m, on, [_stone(seed + 20 + i) for i in range(6)], 'ballast', seed + 20, .055, (.018, .06), .5)
    else:
        _scatter(m, on, [_stone(seed + i) for i in range(10)], 'ballast', seed, .10, (.06, .20), .5)
        _scatter(m, on, [_stone(seed + 20 + i) for i in range(8)], 'ballast', seed + 20, .045, (.02, .06), .5)
    return m


@generator('vegetation', lods=(7, 20, 42), ao=.05, stage='wall', width=(.6, 4, 'm along the wall'), height=(0, 1.2, 'm up the wall'), depth=(.05, .8, 'm out on the ground'), cover=(.2, .9, 'share that has taken hold'))
def moss(seed=25, width=2.0, height=.30, depth=.22, cover=.55):
    """Cushions of moss where a wall meets the ground: thick in the corner, thinning out up the wall and across the paving."""
    m = Mesh(seed)
    pads = []
    for i in range(6):
        w = _bumps(seed + i)
        pads.append(block((1, 1, .24)).subdivide(2).displace(lambda p, n, w=w: .07 * w(p * 5) + .045 * w(p * 15)))
    level = .30 + .36 * cover
    for on, k in ((_grid(lambda u, v: np.stack([(u - .5) * width, v * height, 0 * u + .002], -1), 20, 6), 1), (_grid(lambda u, v: np.stack([(u - .5) * width, 0 * u + .001, (1 - v) * depth], -1), 20, 6), 2)):
        if (height, depth)[k - 1] > .02:
            _scatter(m, on, pads, 'moss', seed + 10 * k, .021, (.035, .13), .10, keep=(3.2, level))
    # Fall-off with distance from the corner.
    for p in m.parts:
        t = p['tri']
        c = p['pos'][t].mean(1)
        d = np.maximum(c[:, 1] / max(height, .01), c[:, 2] / depth)
        gone = p['col'][t[:, 0], 2] < d ** 1.6 * 1.05
        t = t[~gone]
        used, back = np.unique(t, return_inverse=True)
        for k in ('pos', 'nrm', 'uv', 'edge', 'col'):
            p[k] = p[k][used]
        p['tri'] = back.reshape(-1, 3)
    return m


@generator('street', lods=(12, 32), ao=.25, ground=0, size=(.6, 1.1, 'm'), fill=(.4, 1, 'how full'), contents=(('ballast', 'closed'), 'open top showing stone, or tied shut'))
def bulk_bag(seed=26, size=.92, fill=.85, contents='ballast'):
    """Woven one-tonne sack: subdivided box that sags under its load, with lifting loops and folds."""
    m = Mesh(seed)
    S, H = size, size * (.55 + .5 * fill)
    w = _bumps(seed)
    bag = block((S, H, S), (0, H / 2, 0)).subdivide(5, crease=60)

    def sag(p, n):
        y = p[:, 1] / H
        side = np.abs(n[:, 1]) < .7
        belly = .085 * S * np.sin(np.pi * np.clip(y, 0, 1) ** .7) + .02 * S * (1 - y)
        ang = np.arctan2(p[:, 2], p[:, 0])
        folds = .013 * np.sin(ang * 24 + 4 * w(p * 3)) * np.clip(y * 2.4 - 1.2, 0, 1) + .010 * np.sin(ang * 9 + y * 7 + w(p * 2) * 2)
        d = np.where(side, belly + folds, 0) + .012 * w(p * 4)
        o = n * d[:, None]
        top = (n[:, 1] > .7)
        rad = np.hypot(p[:, 0], p[:, 2]) / (S / 2)
        o[top, 1] -= (.10 * np.clip(1 - rad[top] ** 2, 0, 1)) if contents == 'ballast' else -.09 * np.clip(1 - rad[top], 0, 1)
        return o
    bag.displace(sag)
    p = bag.points
    p[:, 1] = np.maximum(p[:, 1], 0)
    bag.points = p
    bag.into(m, 'bulkbag', bevel=0, smooth=55)
    # Lifting loops, sewn on at the corners and flopped over.
    for i, (sx, sz) in enumerate(((1, 1), (-1, 1), (-1, -1), (1, -1))):
        x, z = sx * S * .43, sz * S * .43
        lean = np.array([sx * (.10 + .08 * m.rng.random()), 0, sz * (.02 + .1 * m.rng.random())])
        path = spline([(x, H * .72, z + sz * .055), (x, H * .98, z + sz * .03), np.array([x, H + .16, z]) + lean, np.array([x, H + .15, z - sz * .07]) + lean, (x, H * .98, z - sz * .10), (x, H * .72, z - sz * .13)], 6)
        P, T, N = [], [], []
        for k, q in enumerate(path):
            t = path[min(k + 1, len(path) - 1)] - path[max(k - 1, 0)]
            side = np.array([sx, 0, 0.0])
            nn = np.cross(t, side)
            nn /= np.linalg.norm(nn)
            for e in (-.022, .022):
                P.append(q + side * e)
                N.append(nn)
            if k:
                b = 2 * k
                T += [(b - 2, b - 1, b + 1), (b - 2, b + 1, b)]
        P, N, T = np.array(P), np.array(N), np.array(T)
        f = np.cross(P[T[0][1]] - P[T[0][0]], P[T[0][2]] - P[T[0][0]])
        if f @ N[0] < 0:
            T = T[:, ::-1]
        uv = np.stack([np.tile([0, .044], len(path)), np.repeat(np.arange(len(path)) * .03, 2)], 1)
        m.add(P + N * .0025, N, uv, T, 'bulkbag')
        m.add(P - N * .0025, -N, uv, T[:, ::-1], 'bulkbag')
    if contents == 'ballast':
        disc = _grid(lambda u, v: np.stack([(u - .5) * S * .93, H - .045 + .05 * np.cos((u - .5) * 3) * np.cos((v - .5) * 3) - .05 * ((u - .5) ** 2 + (v - .5) ** 2), (.5 - v) * S * .93], -1), 12, 12)
        _scatter(m, disc, [_stone(40 + i) for i in range(10)], 'ballast', seed, .036, (.036, .066), .5)
    return m
