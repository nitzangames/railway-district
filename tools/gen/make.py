"""Build every asset that is missing or out of date, a few Blender processes at a time, and write public/gen/catalog.json.

python tools/gen/make.py [name | wildcard | generator | family:<name>] ...   [--force] [--list] [--jobs=3]
python tools/gen/make.py short_tank=tank_wagon length=11 seed=4              one-off variation; delete public/gen/mesh/short_tank.* to drop it

Run it with Blender's own Python (it has NumPy). FAST=1 bakes draft occlusion.
"""
import glob, json, os, subprocess, sys, threading, time
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from kit import registry
from kit.export import OUT, ROOT
from catalog import CATALOG

BLENDER = os.environ.get('BLENDER') or next(iter(sorted(glob.glob('C:/Program Files/Blender Foundation/Blender 5*/blender.exe'))[::-1]), 'blender')


def record(name):
    try:
        return json.load(open(os.path.join(OUT, name + '.json')))
    except (OSError, ValueError):
        return {}


def run(batch, fails):
    p = subprocess.Popen([BLENDER, '-b', '--factory-startup', '--python', os.path.join(HERE, 'build.py'), '--', *batch], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding='utf8', errors='replace')
    tail = []
    for line in p.stdout:
        tail = (tail + [line])[-25:]
        if line.startswith(('DONE', 'WARN', 'FAILED')):
            print(line.rstrip(), flush=True)
        if line.startswith('FAILED'):
            fails.append(''.join(tail))
    if p.wait() and not any('FAILED' in f for f in fails):
        fails.append(''.join(tail))


def write_catalog(gens):
    """One file for everything that lists assets: the inspection scenes read it."""
    assets = {}
    for n, (g, _) in CATALOG.items():
        r = record(n)
        if r:
            assets[n] = {k: v for k, v in r.items() if k not in ('digest', 'seconds')}
    # One-off variations are listed for as long as their files are there.
    for f in sorted(glob.glob(os.path.join(OUT, '*.json'))):
        n = os.path.basename(f)[:-5]
        r = record(n)
        if n not in CATALOG and r.get('generator') in gens and os.path.exists(f[:-5] + '.glb'):
            assets[n] = dict({k: v for k, v in r.items() if k not in ('digest', 'seconds')}, own=True)
    spec = {g.name: dict(family=g.family, stage=g.stage, doc=g.doc, params=g.params) for g in gens.values()}
    with open(os.path.join(ROOT, 'public', 'gen', 'catalog.json'), 'w') as f:
        json.dump(dict(generators=spec, assets=assets), f)
    return assets


if __name__ == '__main__':
    t = time.time()
    opt = {a.split('=')[0]: a.split('=')[-1] for a in sys.argv[1:] if a.startswith('--')}
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    gens = registry.load()
    os.makedirs(OUT, exist_ok=True)
    fails = []
    if args and '=' in args[0]:
        run(args, fails)
        write_catalog(gens)
        if not fails:
            print(f'Look at it: inspect.html?asset={args[0].split("=")[0]}')
        sys.exit(''.join(fails) or 0)
    names = registry.select(CATALOG, args)
    old = {n: record(n) for n in names}
    stale = [n for n in names if '--force' in opt or old[n].get('digest') != registry.digest(gens[CATALOG[n][0]], CATALOG[n][1]) or not os.path.exists(os.path.join(OUT, n + '.glb'))]
    if '--list' in opt:
        for n in names:
            print(f'{"build" if n in stale else "ok   "} {n:20} {CATALOG[n][0]:18} {CATALOG[n][1] or ""}')
        sys.exit()
    # Longest first into the emptiest batch, going by how long each took last time.
    cost = lambda n: old[n].get('seconds', 6)
    batches = [[] for _ in range(min(int(opt.get('--jobs', 3)), len(stale)) or 1)]
    for n in sorted(stale, key=cost, reverse=True):
        min(batches, key=lambda b: sum(map(cost, b))).append(n)
    th = [threading.Thread(target=run, args=(b, fails)) for b in batches if b]
    [x.start() for x in th]
    [x.join() for x in th]
    assets = write_catalog(gens)
    print(f'{len(stale)} built, {len(names) - len(stale)} up to date, {len(CATALOG)} in the catalogue, {sum(len(a["warnings"]) for a in assets.values())} warnings, {time.time() - t:.0f}s')
    if fails:
        sys.exit('\n'.join(fails))
