"""Puts a person together: python figure.py (or through ./assets) builds public/gen/human/<name>.glb.

    blender -b --factory-startup --python tools/gen/human/figure.py -- drape <garment> <pose> <out.npz> key=value ...
    blender -b --factory-startup --python tools/gen/human/figure.py -- build <name> <folder with drapes> key=value ...
"""
import os, pickle, sys, time
import numpy as np
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
from human import garment as G                                                # noqa: E402
from human.body import dress_form                                            # noqa: E402
from human.rig import bind                                                   # noqa: E402
from human.skeleton import Skeleton                                          # noqa: E402

DRAPES = (('hoodie', 'stand'), ('hoodie', 'elbows'), ('joggers', 'stand'), ('joggers', 'knees'))
# What makes one person different from another. Metres for stature and sheet (the cloth's resolution), 1 = average for the rest.
PERSON = dict(stature=1.76, shoulders=1.0, hips=1.0, limbs=1.0, muscle=1.0, fat=0.0, neck=1.0, seed=1,
              face_width=1.0, jaw=.97, nose=1.0, nose_width=1.0, lips=1.0, brow=1.0, cheek=1.0, chin=1.0, eyes=1.0, gaunt=1.0, lines=.45, sheet=.0105,
              uniform=0, whiskers=0.0)                                        # uniform 1: the watchman's working clothes; whiskers 0 to 1


def settings(args):
    p = dict(PERSON)
    for a in args:
        k, v = a.split('=', 1)
        if k not in p:
            raise SystemExit(f'no setting called {k}; there are {", ".join(p)}')
        p[k] = type(PERSON[k])(float(v))
    return p


def fitted(p, what):
    """Skeleton, the form clothes hang on, and a garment cut for it."""
    sk = Skeleton(p['stature'], p['shoulders'], p['hips'], p['limbs'])
    fit, V, Q, head = dress_form(sk, muscle=p['muscle'], fat=p['fat'], neck=p['neck'])
    F = G.tris(Q)
    W = bind(sk, V, F)
    W[head] = 0
    W[head, sk.bones.index('head')] = 1
    g = (G.Hoodie if what == 'hoodie' else G.Joggers)(sk, fit, h=p['sheet'])
    return sk, (V, F, W, head), g


def drape(what, pose_, out, p):
    t = time.time()
    sk, (V, F, W, head), g = fitted(p, what)
    P, M = g.hang(V, F, W, pose_, **(dict(head=head) if what == 'hoodie' else {}))
    np.savez_compressed(out, P=P, M=M)
    print(f'DRAPED {what} {pose_} {len(P)} points {time.time() - t:.0f}s', flush=True)


if __name__ == '__main__':
    a = sys.argv[sys.argv.index('--') + 1:]
    if a[0] == 'list':
        for k, v in PERSON.items():
            print('SETTING', k, '=', v, flush=True)
    elif a[0] == 'drape':
        drape(a[1], a[2], a[3], settings(a[4:]))
    elif a[0] == 'piece':                                                    # one part of a build, for build() itself
        import bpy
        from human.assemble import person
        bpy.ops.wm.read_factory_settings(use_empty=True)
        with open(a[3], 'wb') as f:
            pickle.dump(person(settings(a[4:]), a[2], a[1]), f)
    else:
        from human.assemble import build
        build(a[1], a[2], settings(a[3:]))
