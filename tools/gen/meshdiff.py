"""Compare two folders of built meshes, to tell a change in generator code apart from a change in what it makes.

python meshdiff.py <before> [after]      after defaults to public/gen/mesh

Positions may differ by 20 micrometres. Baked occlusion is path traced, so only its mean per part is compared.
"""
import glob, json, os, struct, sys
import numpy as np

MESH = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'public', 'gen', 'mesh')
KIND = {5121: 'u1', 5122: '<i2', 5123: '<u2', 5125: '<u4', 5126: '<f4'}
WIDTH = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}


def read(path):
    """GLB written by kit/export.py -> {(LOD, material): {attribute: array}}."""
    b = open(path, 'rb').read()
    n = struct.unpack('<I', b[12:16])[0]
    js, body = json.loads(b[20:20 + n]), b[28 + n:]

    def acc(i):
        a = js['accessors'][i]
        w = WIDTH[a['type']]
        return np.frombuffer(body, KIND[a['componentType']], a['count'] * w, js['bufferViews'][a['bufferView']]['byteOffset']).reshape(-1, w)
    return {(node['name'], js['materials'][p['material']]['name']): {**{k: acc(i) for k, i in p['attributes'].items()}, 'tri': acc(p['indices']).reshape(-1, 3)}
            for node in js['nodes'] for p in js['meshes'][node['mesh']]['primitives']}


def differs(a, b):
    if len(a['POSITION']) != len(b['POSITION']) or len(a['tri']) != len(b['tri']):
        return f'{len(a["tri"])} -> {len(b["tri"])} triangles'
    if (a['tri'] != b['tri']).any():
        return 'triangle order'
    for k, tol in (('POSITION', 2e-5), ('NORMAL', 40), ('TEXCOORD_0', 1e-3), ('_EDGE', 3)):
        d = np.abs(a[k].astype(float) - b[k]).max()
        if d > tol:
            return f'{k.lower()} by up to {d:.4g}'
    if (np.abs(a['COLOR_0'][:, 1:].astype(int) - b['COLOR_0'][:, 1:]) > 1).any():
        return 'grime, id or extra channel'
    d = abs(a['COLOR_0'][:, 0].mean() - b['COLOR_0'][:, 0].mean())
    return f'mean occlusion by {d:.1f} of 255' if d > 2.5 else None


if __name__ == '__main__':
    before, after = sys.argv[1], (sys.argv[2:] or [MESH])[0]
    names = lambda d: {os.path.basename(p)[:-4] for p in glob.glob(os.path.join(d, '*.glb'))}
    A, B = names(before), names(after)
    same = 0
    for n in sorted(A | B):
        if n not in A or n not in B:
            print(f'{n}: {"new" if n in B else "MISSING"}')
            continue
        a, b = read(os.path.join(before, n + '.glb')), read(os.path.join(after, n + '.glb'))
        out = [f'{"/".join(k)}: {"added" if k not in a else "removed" if k not in b else differs(a[k], b[k])}' for k in sorted(set(a) | set(b)) if k not in a or k not in b or differs(a[k], b[k])]
        same += not out
        if out:
            print(f'{n}: {len(out)} of {len(a)} parts, {out[0]}')
    print(f'{same} of {len(A)} identical')
