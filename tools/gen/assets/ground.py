"""Formation cross-section: ballast bed, shoulders, cess and yard, as a 12 m module that tiles along Z."""
import numpy as np
from kit.mesh import *
from kit.registry import generator
from assets.track import bed_height

L = 12.0


def wave(x, z, seed, octaves=4, base=1, kx=.35):
    """Smooth undulation, periodic over the module length."""
    r = np.random.default_rng(seed)
    out = 0
    for o in range(octaves):
        for _ in range(3):
            f = base * 2 ** o + r.integers(0, 2)
            out = out + np.sin(2 * np.pi * (f * z / L) + x * kx * 2 ** o * (r.random() * 2 - 1) * 3 + r.random() * 7) * .5 ** o / 3
    return out


def strip(m, x0, x1, nx, nz, hf, mat, col=None):
    def fn(u, v):
        x = x0 + (x1 - x0) * u
        z = L / 2 - L * v
        return np.stack([x, hf(x, z), z], -1)
    m.surface(fn, nx, nz, (x1 - x0, L), mat, col=col)


def bed(x, z):
    t = np.clip(np.round(x / 4.2), -1, 1)
    h = bed_height(x - t * 4.2) - .030
    ax = np.abs(x)
    sh = np.clip(ax - 6.05, 0, None)
    h = np.where(ax > 6.05, bed_height(1.85) - .03 - sh * .42, h)
    return h + wave(x, z, 5, 3, 2, 1.2) * .012


def cess(x, z):
    return -.40 + wave(x, z, 8, 4, 1) * .045 + .05 * np.clip((np.abs(x) - 8.6) / 2, -1, 1)


def yard(x, z):
    return -.30 + wave(x, z, 11, 3, 1) * .018


@generator('track', lods=2, ao=0, stage='open')
def ground(lod=0):
    """Formation cross-section: ballast bed, shoulders, cess and yard over 12 m of line."""
    m = Mesh(1)
    a, b = (1, 1) if lod == 0 else (2, 6)                                    # far away only the profile across the track shows
    strip(m, -7.0, 7.0, 112 // a, 60 // b, bed, 'bed')
    strip(m, -10.9, -6.7, 26 // a, 60 // b, cess, 'cess')
    strip(m, -46, -10.7, 40 // a, 30 // b, yard, 'yard')
    strip(m, 6.6, 46, 40 // a, 30 // b, cess, 'cess')
    return m
