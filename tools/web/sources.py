"""Full-size channels of texture recipes, before block compression, for pack.mjs. Usage: python sources.py <folder> <name> [...]
Writes <name>.raw: colour (3 bytes a pixel, sRGB), then height, normal x, normal y, roughness, occlusion (1 byte a pixel each)."""
import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'gen'))
import numpy as np
from kit import noise as N
from textures import u8
import recipes

for name in sys.argv[2:]:
    m = getattr(recipes, name)()
    h = m['height']
    xy = N.normals(h, m['size'] / h.shape[0])
    ln = np.maximum(np.sqrt((xy ** 2).sum(-1) + np.clip(1 - (xy ** 2).sum(-1), 0, 1)), 1e-4)
    lo, hi = np.percentile(h[::4, ::4], [.2, 99.8])
    path = os.path.join(sys.argv[1], name + '.raw')
    with open(path + '.tmp', 'wb') as f:
        f.write(u8(m['albedo']).tobytes())
        for c in (np.clip((h - lo) / (hi - lo + 1e-9), 0, 1), xy[..., 0] / ln * .5 + .5, xy[..., 1] / ln * .5 + .5, m['rough'], m['ao']):
            f.write(u8(c).tobytes())
    os.replace(path + '.tmp', path)
    print(name, flush=True)
