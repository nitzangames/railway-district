"""Shared RGBA8 weathering masks. R broad drifts, G mid breakup, B vertical runs (V is up), A fine speckle."""
import json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from kit import noise as N
from textures import OUT, write_png, PRE, u8
n = 1024
r = N.spectral(n, 2.7, 2, 60, 901)
g = N.spectral(n, 1.7, 10, 300, 902)
# Runs: long vertical streaks that start abruptly at the top and thin out as they fall.
x, y = N.grid(n)
rg = N.rng(903)
b = np.zeros((n, n), np.float32)
for _ in range(520):
    cx, y0, L, w, i = rg.random() * n, rg.random() * n, 60 + 520 * rg.random() ** 2, 1.2 + 9 * rg.random() ** 3, .35 + .65 * rg.random()
    rows = np.arange(int(L))
    t = rows / L
    c = cx + np.cumsum(rg.normal(size=len(rows)) * .22)
    for k, (cc, tt) in enumerate(zip(c, t)):
        ww = w * (1 - tt * .6)
        xs = np.arange(int(cc - 3 * ww) - 1, int(cc + 3 * ww) + 2)
        v = i * np.exp(-((xs - cc) / ww) ** 2) * (1 - tt) ** .7 * min(1, k / 5)
        yy = int(y0 - k) % n
        b[yy, xs % n] = np.maximum(b[yy, xs % n], v)
b = np.clip(b * (.6 + .8 * g), 0, 1)
a = N.spectral(n, .9, 60, 500, 904)
os.makedirs(OUT, exist_ok=True)
u8(np.stack([r, g, b, a], -1)).tofile(os.path.join(OUT, 'masks.bin'))
json.dump(dict(size=n), open(os.path.join(OUT, 'masks.json'), 'w'))
write_png(os.path.join(PRE, 'masks.png'), u8(np.concatenate([np.concatenate([r, g], 1), np.concatenate([b[::-1], a], 1)])[::2, ::2, None].repeat(3, -1)))
