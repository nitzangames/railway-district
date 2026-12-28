"""Tileable 2D noise and image operators. Everything wraps, so every texture tiles by construction."""
import numpy as np

F = np.float32


def rng(seed):
    return np.random.default_rng(seed)


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def mix(a, b, t):
    return a + (b - a) * t


def mix3(a, b, t):
    """Blend colours (tuples or HxWx3) by a HxW mask."""
    a = np.asarray(a, F)
    b = np.asarray(b, F)
    return a + (b - a) * t[..., None]


def norm01(x, lo=0.5, hi=99.5):
    s = x[::4, ::4]
    a, b = np.percentile(s, [lo, hi])
    return np.clip((x - a) / (b - a + 1e-9), 0, 1).astype(F)


def _freq(n):
    fy = np.fft.fftfreq(n, 1 / n)[:, None].astype(F)
    fx = np.fft.rfftfreq(n, 1 / n)[None, :].astype(F)
    return fx, fy


def spectral(n, beta, lo, hi, seed, stretch=(1.0, 1.0)):
    """Band-limited power-law noise in 0..1. lo/hi in cycles per tile; stretch>1 elongates along that axis."""
    fx, fy = _freq(n)
    f = np.sqrt((fx * stretch[0]) ** 2 + (fy * stretch[1]) ** 2)
    f[0, 0] = 1
    amp = f ** (-beta / 2) * smooth(lo * 0.5, lo, f) * (1 - smooth(hi, hi * 1.5, f))
    amp[0, 0] = 0
    w = np.fft.rfft2(rng(seed).standard_normal((n, n), F))
    x = np.fft.irfft2(w * amp, s=(n, n)).astype(F)
    x /= x.std() + 1e-9
    # Gaussian -> uniform so thresholds behave as coverage fractions.
    return (0.5 * (1 + np.tanh(x * 0.86))).astype(F)


def blur(x, sigma):
    n = x.shape[0]
    fx, fy = _freq(n)
    g = np.exp(-2 * (np.pi * sigma / n) ** 2 * (fx * fx + fy * fy))
    return np.fft.irfft2(np.fft.rfft2(x) * g, s=x.shape).astype(F)


def sample(img, u, v):
    """Bilinear wrapped lookup at pixel coordinates."""
    n = img.shape[0]
    x0 = np.floor(u).astype(np.int32)
    y0 = np.floor(v).astype(np.int32)
    fx = (u - x0).astype(F)
    fy = (v - y0).astype(F)
    if img.ndim == 3:
        fx = fx[..., None]
        fy = fy[..., None]
    x0 %= n
    y0 %= n
    x1 = (x0 + 1) % n
    y1 = (y0 + 1) % n
    return (img[y0, x0] * (1 - fx) + img[y0, x1] * fx) * (1 - fy) + (img[y1, x0] * (1 - fx) + img[y1, x1] * fx) * fy


def grid(n):
    y, x = np.mgrid[0:n, 0:n].astype(F)
    return x, y


def warp(img, dx, dy):
    x, y = grid(img.shape[0])
    return sample(img, x + dx, y + dy)


def worley(n, cells, seed, jitter=1.0, warp_px=None, aspect=(1, 1)):
    """Cellular noise. Returns F1, F2 (in cell units), and a random id per cell (0..1)."""
    cx, cy = int(cells * aspect[0]), int(cells * aspect[1])
    r = rng(seed)
    px = (0.5 + (r.random((cy, cx), F) - 0.5) * jitter).astype(F)
    py = (0.5 + (r.random((cy, cx), F) - 0.5) * jitter).astype(F)
    ids = r.random((cy, cx), F)
    x, y = grid(n)
    if warp_px is not None:
        x = x + warp_px[0]
        y = y + warp_px[1]
    x = x * (cx / n)
    y = y * (cy / n)
    ix = np.floor(x).astype(np.int32)
    iy = np.floor(y).astype(np.int32)
    fx = (x - ix).astype(F)
    fy = (y - iy).astype(F)
    f1 = np.full((n, n), 9, F)
    f2 = np.full((n, n), 9, F)
    cid = np.zeros((n, n), F)
    for oy in (-1, 0, 1):
        for ox in (-1, 0, 1):
            jx = (ix + ox) % cx
            jy = (iy + oy) % cy
            d = np.hypot(ox + px[jy, jx] - fx, oy + py[jy, jx] - fy)
            near = d < f1
            f2 = np.where(near, f1, np.minimum(f2, d))
            cid = np.where(near, ids[jy, jx], cid)
            f1 = np.where(near, d, f1)
    return f1, f2, cid


def stamp(n, items, fn, base=None, mode='max'):
    """Splat small wrapped sprites. items: (x, y, half_size, *args); fn(dx, dy, *args) -> values."""
    out = np.zeros((n, n), F) if base is None else base
    for it in items:
        x, y, h = it[0], it[1], int(np.ceil(it[2]))
        xi, yi = int(x), int(y)
        gx = np.arange(xi - h, xi + h + 1)
        gy = np.arange(yi - h, yi + h + 1)
        dx, dy = np.meshgrid(gx - x, gy - y)
        v = fn(dx.astype(F), dy.astype(F), *it[3:])
        ix = np.ix_(gy % n, gx % n)
        out[ix] = np.maximum(out[ix], v) if mode == 'max' else out[ix] + v
    return out


def pits(n, count, rmin, rmax, seed, power=3.0):
    """Round pits with a power-law size distribution; returns depth 0..1."""
    r = rng(seed)
    s = rmin + (rmax - rmin) * r.random(count) ** power
    items = zip(r.random(count) * n, r.random(count) * n, s + 1, s, 0.4 + 0.6 * r.random(count))
    return stamp(n, items, lambda dx, dy, rad, d: d * np.sqrt(np.clip(1 - (dx * dx + dy * dy) / (rad * rad), 0, 1)))


def scratches(n, count, lmin, lmax, width, seed, angle=None, spread=np.pi):
    """Thin, slightly curved line marks; returns intensity 0..1."""
    r = rng(seed)
    out = np.zeros((n, n), F)
    base = 0 if angle is None else angle
    for _ in range(count):
        L = lmin + (lmax - lmin) * r.random() ** 2.5
        a = base + (r.random() - 0.5) * spread
        k = (r.random() - 0.5) * 0.6 / max(L, 1)
        m = max(int(L * 1.5), 4)
        t = np.linspace(0, L, m)
        ang = a + k * t
        x = r.random() * n + np.cumsum(np.cos(ang)) * L / m
        y = r.random() * n + np.cumsum(np.sin(ang)) * L / m
        i = (0.25 + 0.75 * r.random()) * np.sin(np.linspace(0, np.pi, m)) ** 0.4
        w = width * (0.5 + r.random())
        for o in np.arange(-np.ceil(w), np.ceil(w) + 1):
            xx = np.round(x - np.sin(ang) * o).astype(int) % n
            yy = np.round(y + np.cos(ang) * o).astype(int) % n
            np.maximum.at(out, (yy, xx), (i * np.exp(-(o / w) ** 2 * 1.5)).astype(F))
    return out


def cracks(n, cells, seed, width=0.03, wobble=14, coverage=0.4):
    """Hairline crack network from warped cell borders, broken up so that it never forms a full web."""
    wx = (spectral(n, 2.4, 3, 90, seed + 1) - 0.5) * wobble * 2
    wy = (spectral(n, 2.4, 3, 90, seed + 2) - 0.5) * wobble * 2
    f1, f2, _ = worley(n, cells, seed, 1.0, (wx, wy))
    line = 1 - smooth(0, width, f2 - f1)
    return line * smooth(1 - coverage, 1 - coverage + 0.12, spectral(n, 2.2, 1, 6, seed + 3))


def normals(height_m, texel_m):
    """Tangent-space normal XY in -1..1 from a metric height field (+Y up in UV space, V flipped to image rows)."""
    dx = (np.roll(height_m, -1, 1) - np.roll(height_m, 1, 1)) / (2 * texel_m)
    dy = (np.roll(height_m, -1, 0) - np.roll(height_m, 1, 0)) / (2 * texel_m)
    inv = 1 / np.sqrt(dx * dx + dy * dy + 1)
    return np.stack([-dx * inv, -dy * inv], -1).astype(F)


def cavity(height_m, texel_m, radii=(0.002, 0.008, 0.03)):
    """Multi-scale height-field occlusion estimate: 1 open, 0 buried."""
    occ = 0
    for r in radii:
        s = max(r / texel_m, 0.7)
        occ = occ + np.clip((blur(height_m, s) - height_m) / (r * 0.6), 0, 1)
    return np.clip(1 - occ / len(radii) * 1.6, 0, 1).astype(F)


def stones(n, count, dmin, dmax, seed, base, embed=0.35, rise=0.0, power=1.6, rough=None):
    """Pile up faceted stones on a height field (pixel units for size and height).

    Each stone is the upper hull of a random polyhedron: the minimum of its facet planes. Stones rest on the
    local mean of what is already there, so later ones overlap earlier ones like a real tipped layer.
    Returns (height, id, facet shade).
    """
    r = rng(seed)
    H = base.astype(F).copy()
    ID = np.full((n, n), -1, F)
    for _ in range(count):
        d = dmin + (dmax - dmin) * r.random() ** power
        R = d * .5
        x, y = r.random() * n, r.random() * n
        h = int(R * 1.35) + 1
        gx, gy = np.arange(int(x) - h, int(x) + h + 1), np.arange(int(y) - h, int(y) + h + 1)
        dx = (gx - x)[None, :].astype(F)
        dy = (gy - y)[:, None].astype(F)
        # Side facets close to vertical, a few sloped shoulders and one tilted top.
        k = r.integers(5, 8)
        a = (np.arange(k) + r.random(k) * .8) * (2 * np.pi / k)
        ex = 1 + .35 * r.random()
        ea = r.random() * np.pi
        top = R * (.55 + .4 * r.random())
        z = top + dx * ((r.random() - .5) * .5) + dy * ((r.random() - .5) * .5)
        for i, ang in enumerate(a):
            c, s = np.cos(ang), np.sin(ang)
            rad = R * (.78 + .3 * r.random()) / np.sqrt(np.cos(ang - ea) ** 2 / ex ** 2 + np.sin(ang - ea) ** 2 * ex ** 2)
            slope = .7 + 3.2 * r.random() ** 2
            z = np.minimum(z, (rad - (dx * c + dy * s)) * slope)
        ix = np.ix_(gy % n, gx % n)
        cur = H[ix]
        m = z > 0
        if not m.any():
            continue
        z0 = cur[m].mean() - embed * top + rise * r.random()
        hh = z0 + z
        on = m & (hh > cur)
        H[ix] = np.where(on, hh, cur)
        ID[ix] = np.where(on, r.random(), ID[ix])
    return H, ID
