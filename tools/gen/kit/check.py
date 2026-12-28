"""Automatic checks on a finished asset. They find the mistakes a glance at one side of a model misses."""
import numpy as np


def check(name, lods, info):
    """lods: {LOD name: {material: arrays}}. Returns a list of plain-language warnings."""
    out = []
    for lod, groups in lods.items():
        for mat, g in groups.items():
            p, n, t = g['pos'], g['nrm'], g['tri']
            if not (np.isfinite(p).all() and np.isfinite(n).all() and np.isfinite(g['uv']).all()):
                out.append(f'{lod} {mat}: values that are not numbers')
                continue
            f = np.cross(p[t[:, 1]] - p[t[:, 0]], p[t[:, 2]] - p[t[:, 0]]).astype(float)
            a = np.linalg.norm(f, axis=1)
            total = a.sum() + 1e-12
            # A face whose winding disagrees with its own shading normals is drawn from the wrong side.
            back = ((f * n[t].sum(1)).sum(1) < -.2 * a * np.linalg.norm(n[t].sum(1), axis=1)) & (a > 1e-10)
            if a[back].sum() > .004 * total:
                out.append(f'{lod} {mat}: {100 * a[back].sum() / total:.1f} % of the surface is inside out')
            if (np.linalg.norm(n, axis=1) < .2).mean() > .001:
                out.append(f'{lod} {mat}: missing normals')
    for (i, a), b in zip(enumerate(info[:-1]), info[1:]):
        if b > .8 * a and a > 2000:
            out.append(f'LOD{i + 1} saves little: {a} to {b} triangles')
    return out
