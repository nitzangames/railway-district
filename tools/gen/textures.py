"""Bake recipes to block-compressed mip chains. Usage: python textures.py <name> [...]"""
import json, os, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from kit import bc, noise as N
import recipes

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'public', 'gen', 'tex')
PRE = os.path.join(ROOT, 'shots', 'tex')


def lin(c):
    return np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4)


def srgb(c):
    return np.where(c <= .0031308, c * 12.92, 1.055 * np.maximum(c, 1e-9) ** (1 / 2.4) - .055)


def half(x):
    return (x[::2, ::2] + x[1::2, ::2] + x[::2, 1::2] + x[1::2, 1::2]) / 4


u8 = lambda x: np.clip(np.round(x * 255), 0, 255).astype(np.uint8)


def write_png(path, rgb):
    import struct, zlib
    h, w, _ = rgb.shape
    raw = np.concatenate([np.zeros((h, 1), np.uint8), rgb.reshape(h, -1)], 1).tobytes()
    ch = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    with open(path, 'wb') as f:
        f.write(b'\x89PNG\r\n\x1a\n' + ch(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)) + ch(b'IDAT', zlib.compress(raw, 4)) + ch(b'IEND', b''))


def bake(name, m):
    n = m['height'].shape[0]
    texel = m['size'] / n
    xy = N.normals(m['height'], texel)
    nz = np.sqrt(np.clip(1 - (xy ** 2).sum(-1), 0, 1))
    nrm = np.concatenate([xy, nz[..., None]], -1)
    h = m['height']
    lo, hi = np.percentile(h[::4, ::4], [.2, 99.8])
    h01 = np.clip((h - lo) / (hi - lo + 1e-9), 0, 1)
    col = np.concatenate([lin(m['albedo']).astype(np.float32), h01[..., None]], -1)
    ra = np.stack([m['rough'], m['ao']], -1).astype(np.float32)
    parts = {'c': [], 'n': [], 'r': []}
    size, mips = n, 0
    while size >= 4:
        parts['c'].append(bc.bc7(u8(np.concatenate([srgb(col[..., :3]), col[..., 3:]], -1)), (1, 1.4, .8, .5)))
        ln = np.linalg.norm(nrm, axis=-1, keepdims=True)
        parts['n'].append(bc.bc5(u8(nrm[..., :2] / np.maximum(ln, 1e-4) * .5 + .5)))
        # Normal variance lost to filtering becomes roughness, which stops distant specular shimmer.
        var = np.clip((1 - ln[..., 0]) / np.maximum(ln[..., 0], 1e-3), 0, .35)
        r = np.sqrt(np.sqrt(np.clip(ra[..., 0] ** 4 + 2 * var, 0, 1)))
        parts['r'].append(bc.bc5(u8(np.stack([r, ra[..., 1]], -1))))
        col, nrm, ra = half(col), half(nrm), half(ra)
        size //= 2
        mips += 1
    os.makedirs(OUT, exist_ok=True)
    meta = dict(size=n, mips=mips, metres=m['size'], heightRange=float(hi - lo), chunks={})
    off = 0
    with open(os.path.join(OUT, name + '.bin'), 'wb') as f:
        for k, chain in parts.items():
            meta['chunks'][k] = off
            for b in chain:
                f.write(b)
                off += len(b)
    with open(os.path.join(OUT, name + '.json'), 'w') as f:
        json.dump(meta, f)
    # Raked-light preview for review.
    os.makedirs(PRE, exist_ok=True)
    L = np.array([-.55, -.5, .67], np.float32)
    lit = np.clip((np.concatenate([xy, nz[..., None]], -1) * L).sum(-1), 0, 1) * 1.15 + .28 * m['ao']
    write_png(os.path.join(PRE, name + '.png'), u8(srgb(np.clip(lin(m['albedo']) * lit[..., None], 0, 1)))[:1024, :1024])


if __name__ == '__main__':
    for nm in sys.argv[1:]:
        t = time.time()
        bake(nm, getattr(recipes, nm)())
        print(f'{nm} {time.time() - t:.1f}s', flush=True)
