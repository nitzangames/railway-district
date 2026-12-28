"""Procedural HDR sky: Rayleigh/Mie single scattering plus a ray-marched broken cloud deck lit by the same sun.

Writes public/gen/sky.bin (equirectangular, RGB9E5, sun disc excluded) and sky.json (sun direction, colour).
Direction convention (matches three.js equirect lookup): u = atan2(z, x) / 2pi + .5, v = asin(y) / pi + .5.
"""
import json, os, sys, time
import multiprocessing as mp
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from kit import noise as N
from textures import write_png, srgb, u8

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
W, H = (1024, 512) if '--preview' in sys.argv else (3072, 1536)
SUN = np.array([.40, .43, -.81])
SUN = SUN / np.linalg.norm(SUN)
F = np.float32

BR = np.array([5.8e-6, 13.5e-6, 33.1e-6], F)
BM = np.array([12e-6, 12e-6, 12e-6], F)
HR, HM, RE, RA = 8000., 1500., 6371e3, 6471e3


def depth_to_space(p, d, steps=6):
    b = (p * d).sum(-1)
    t = -b + np.sqrt(np.maximum(b * b - (p * p).sum(-1) + RA * RA, 0))
    odr = odm = 0
    for i in range(steps):
        q = p + d * (t * (i + .5) / steps)[..., None]
        h = np.maximum(np.linalg.norm(q, axis=-1) - RE, 0)
        odr = odr + np.exp(-h / HR) * t / steps
        odm = odm + np.exp(-h / HM) * t / steps
    return odr, odm


def atmosphere(dirs, steps=14):
    """Clear-sky radiance for unit solar irradiance at the top of the atmosphere."""
    o = np.zeros_like(dirs)
    o[..., 1] = RE + 60
    b = (o * dirs).sum(-1)
    t = -b + np.sqrt(b * b - (RE + 60) ** 2 + RA * RA)
    mu = (dirs * SUN).sum(-1)
    pr = 3 / (16 * np.pi) * (1 + mu * mu)
    g = .76
    pm = 3 / (8 * np.pi) * (1 - g * g) * (1 + mu * mu) / ((2 + g * g) * (1 + g * g - 2 * g * mu) ** 1.5)
    odr = odm = 0
    out = 0
    s = np.linspace(0, 1, steps + 1) ** 2.2
    sun = np.broadcast_to(SUN, dirs.shape)
    for i in range(steps):
        ds = t * (s[i + 1] - s[i])
        q = o + dirs * (t * (s[i] + s[i + 1]) / 2)[..., None]
        h = np.maximum(np.linalg.norm(q, axis=-1) - RE, 0)
        dr, dm = np.exp(-h / HR) * ds, np.exp(-h / HM) * ds
        odr, odm = odr + dr / 2, odm + dm / 2
        lr, lm = depth_to_space(q, sun)
        tr = np.exp(-(BR * (odr + lr)[..., None] + BM * 1.1 * (odm + lm)[..., None]))
        # Isotropic term stands in for higher scattering orders.
        out = out + tr * (BR * (dr * (pr + .035))[..., None] + BM * (dm * (pm + .035))[..., None])
        odr, odm = odr + dr / 2, odm + dm / 2
    return out


_nz = {}


def clouds(a):
    """Ray-march one band of rows through a thin stratocumulus deck."""
    rows, W, H, sun_col, up = a
    n = 1024
    tile = 11000.0
    if not _nz:
        big = N.spectral(n, 2.9, 2, 22, 5)
        puff = N.spectral(n, 2.2, 12, 260, 6)
        _nz['c'] = np.clip(big * .62 + puff * .38, 0, 1)
        _nz['f'] = N.spectral(n, 1.9, 40, 420, 7)
    big, fine = _nz['c'], _nz['f']
    v, u = np.meshgrid(rows.astype(F), np.arange(W, dtype=F), indexing='ij')
    el = ((v + .5) / H - .5) * np.pi
    az = ((u + .5) / W - .5) * 2 * np.pi
    d = np.stack([np.cos(el) * np.cos(az), np.sin(el), np.cos(el) * np.sin(az)], -1)
    base, thick, steps = 1400.0, 380.0, 22
    y = np.maximum(d[..., 1], .012)
    # Curved-earth slab intersection keeps the deck finite at the horizon.
    dist = lambda h: -RE * y + np.sqrt((RE * y) ** 2 + 2 * RE * h + h * h)
    t_in, t_out = dist(base), dist(base + thick)
    seg = (t_out - t_in) / steps
    jit = np.random.default_rng(int(rows[0])).random(y.shape, F)
    T = np.ones(y.shape, F)
    L = np.zeros(y.shape + (3,), F)
    mu = (d * SUN).sum(-1)
    hg = lambda g: (1 - g * g) / (4 * np.pi * (1 + g * g - 2 * g * mu) ** 1.5)
    phase = .42 * hg(.80) + .58 * hg(.12) + .02
    warm = sun_col * np.array([1.0, .97, .93], F) * 20
    zen = np.array([.71, .745, .79], F) * .66
    s2 = n / tile

    def dens(px, pz, h, detail=True):
        c = N.sample(big, px * s2 + h * 5, pz * s2)
        # Rounded bases, softer tops; threshold rises with height so that cells taper.
        prof = N.smooth(0, .25, h) * (1 - N.smooth(.55, 1.0, h))
        q = np.clip((c - (.07 + .36 * h)) * 1.7, 0, 1) * prof
        if detail:
            q = np.clip(q - (1 - q) * N.sample(fine, px * s2 * 2 + h * 22, pz * s2 * 2) * .22, 0, 1)
        return q
    for i in range(steps):
        t = t_in + (i + jit) * seg
        h = np.clip((i + jit) / steps, 0, 1).astype(F)
        px, pz = d[..., 0] * t, d[..., 2] * t
        q = dens(px, pz, h)
        od = 0
        for st in (90., 280., 620.):
            hs = h + SUN[1] * st / thick
            od = od + dens(px + SUN[0] * st, pz + SUN[2] * st, np.minimum(hs, 1), False) * st * .8 * (hs < 1)
        sg = .0125
        # Two-lobe Beer term: the slow lobe stands in for light diffusing through the deck.
        beer = np.exp(-od * sg) * .55 + np.exp(-od * sg * .16) * .45
        src = warm * (beer * phase * 1.25)[..., None] + (.45 + .55 * h)[..., None] * zen
        a_ = 1 - np.exp(-q * seg * sg)
        L += (T * a_)[..., None] * src
        T *= 1 - a_
    haze = np.exp(-t_in / 26000)[..., None]
    veil = (1 - T)[..., None]
    lum = up.mean(-1, keepdims=True)
    up = lum + (up - lum) * .55        # humid air: desaturated gaps
    return (up * (1 - veil) + L * haze + up * veil * (1 - haze)).astype(F)


def main():
    t0 = time.time()
    v, u = np.mgrid[0:H, 0:W].astype(F)
    el = ((v + .5) / H - .5) * np.pi
    az = ((u + .5) / W - .5) * 2 * np.pi
    D = np.stack([np.cos(el) * np.cos(az), np.sin(el), np.cos(el) * np.sin(az)], -1)
    lo = np.stack([D[::8, ::8, 0], np.maximum(D[::8, ::8, 1], .004), D[::8, ::8, 2]], -1).astype(np.float64)
    a = atmosphere(lo / np.linalg.norm(lo, axis=-1, keepdims=True)).astype(F) * 20
    yy, xx = np.clip((v - 3.5) / 8, 0, a.shape[0] - 1.001), (u - 3.5) / 8 % (a.shape[1])
    y0, x0 = yy.astype(int), xx.astype(int)
    fy, fx = (yy - y0)[..., None], (xx - x0)[..., None]
    x1 = (x0 + 1) % a.shape[1]
    sky = (a[y0, x0] * (1 - fx) + a[y0, x1] * fx) * (1 - fy) + (a[y0 + 1, x0] * (1 - fx) + a[y0 + 1, x1] * fx) * fy
    lr, lm = depth_to_space(np.array([[0, RE + 60., 0]]), SUN[None])
    sun_col = np.exp(-(BR * lr[0] + BM * 1.1 * lm[0]))
    print('atmosphere %.1fs' % (time.time() - t0), flush=True)

    k0 = H - int((D[:, 0, 1] < -.012).sum())
    rows = np.arange(H - k0, H)
    # Interleaved bands balance the load between workers.
    bands = np.array_split(rows, 24)
    with mp.Pool(4) as pool:
        res = pool.map(clouds, [(b, W, H, sun_col.astype(F), sky[b]) for b in bands], chunksize=1)
    for b, r_ in zip(bands, res):
        sky[b] = r_
    d = D[H - k0:]
    y = np.maximum(d[..., 1], .012)
    mu = (d * SUN).sum(-1)
    hg = lambda g: (1 - g * g) / (4 * np.pi * (1 + g * g - 2 * g * mu) ** 1.5)
    fine = N.spectral(1024, 2.4, 6, 200, 7)
    # Thin cirrostratus veil: raises and whitens the whole dome, strongest around the sun.
    glow = (.10 + .55 * hg(.62) + .05 * hg(.93))[..., None]
    cir = N.sample(fine, d[..., 0] / y * 130, d[..., 2] / y * 130 * .4)
    wisps = (.55 + .9 * N.smooth(.35, .9, cir))[..., None] * N.smooth(.02, .30, d[..., 1])[..., None] + .45
    sky[H - k0:] += glow * wisps * np.array([1.0, .94, .87], F) * .55
    ground = np.array([.105, .10, .095], F)
    hz = sky[H - k0 + 4].mean(0) * .5
    m = N.smooth(0, -.10, D[:H - k0, :, 1])[..., None]
    sky[:H - k0] = hz * (1 - m) + ground * m
    print('clouds %.1fs' % (time.time() - t0), flush=True)

    # Normalise: horizontal sky irradiance of pi * 0.42.
    w = np.cos(el)[..., None] * (np.pi / H) * (2 * np.pi / W)
    E = (sky * np.maximum(D[..., 1:2], 0) * w).sum((0, 1))
    k = np.pi * .42 / E.mean()
    sky *= k
    E *= k
    out = os.path.join(ROOT, 'public', 'gen')
    c = np.clip(sky, 0, 60000)
    e = np.clip(np.floor(np.log2(np.maximum(c.max(-1), 1e-9))) + 16, 0, 31).astype(np.int64)
    s = 2.0 ** (e - 24)
    ov = np.round(c.max(-1) / s) > 511
    e = e + ov
    s = 2.0 ** (e - 24)
    q = np.clip(np.round(c / s[..., None]), 0, 511).astype(np.uint32)
    (q[..., 0] | q[..., 1] << 9 | q[..., 2] << 18 | e.astype(np.uint32) << 27).astype('<u4').tofile(os.path.join(out, 'sky.bin'))
    sc = sun_col / sun_col.max()
    json.dump(dict(w=W, h=H, sun=SUN.tolist(), sunColor=[1.0, float(sc[1]) ** .8, float(sc[2]) ** .8], skyIrradiance=E.tolist()), open(os.path.join(out, 'sky.json'), 'w'))
    pv = sky[::-1][:H // 2 + 60, :, :][::2, ::2] * .9
    pv = pv * (2.51 * pv + .03) / (pv * (2.43 * pv + .59) + .14)
    write_png(os.path.join(ROOT, 'shots', 'sky.png'), u8(srgb(np.clip(pv, 0, 1))))
    print('sky %.1fs' % (time.time() - t0), 'E', E.round(2), 'sun', sc.round(2), 'max', sky.max().round(1))


if __name__ == '__main__':
    main()
