"""Worker: builds catalogue assets inside Blender. Use make.py, which decides what needs building and starts these.

blender -b --factory-startup --python tools/gen/build.py -- <asset> [...]
blender -b --factory-startup --python tools/gen/build.py -- <new name>=<generator> key=value ...      one-off variation
"""
import json, os, sys, time, traceback
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import registry
from kit.export import OUT, save
from catalog import CATALOG

args = sys.argv[sys.argv.index('--') + 1:]
GEN = registry.load()
if args and '=' in args[0]:
    name, gen = args[0].split('=')
    par = {}
    for a in args[1:]:
        k, v = a.split('=', 1)
        d = GEN[gen].params[k]['default'] if k in GEN[gen].params else v
        par[k] = v == 'true' if isinstance(d, bool) else type(d)(v)
    jobs = {name: (gen, par)}
else:
    jobs = {a: CATALOG[a] for a in args}
for name, (gen, par) in jobs.items():
    t = time.time()
    g = GEN[gen]
    try:
        # Taken first: some modules fill caches while they work, and those must not count as a change.
        key = registry.digest(g, par)
        info = save(name, g.make(par), extras=None if isinstance(g.lods, int) else dict(lods=list(g.lods)), **g.bake)
        info = dict(generator=gen, params=g.resolve(par), digest=key, seconds=round(time.time() - t, 1), **info)
        with open(os.path.join(OUT, name + '.json'), 'w') as f:
            json.dump(info, f)
        print(f'DONE {name} {info["seconds"]}s {info["tris"]}', flush=True)
        for w in info['warnings']:
            print(f'WARN {name} {w}', flush=True)
    except Exception:
        traceback.print_exc()
        print(f'FAILED {name}', flush=True)
        os._exit(1)
