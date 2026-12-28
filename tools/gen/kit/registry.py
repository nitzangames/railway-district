"""Generators declare themselves here; catalog.py then says which assets to build from them.

    @generator('vehicles', lods=3, stage='rail', ao=.32, ground=0, refine=.7,
               length=(10, 18, 'm over the headstocks'), brand='lettering on the barrel')
    def tank_wagon(lod=0, seed=1, length=13.4, brand='KORVAL'):
        ...
        return mesh

A generator is a plain function that returns one Mesh for one level of detail. Defaults live in its signature. The decorator adds what a
signature cannot say: the range that still gives a believable object, a note, and how to bake and show the result.
"""
import fnmatch, hashlib, importlib, inspect, types
import numpy as np

MODULES = ('vehicles', 'track', 'turnout', 'ground', 'lineside', 'arch', 'works', 'street', 'paint', 'veg', 'civil', 'shed', 'heaps', 'course', 'pickups', 'swatch')
STAGES = ('ground', 'rail', 'track', 'wall', 'platform', 'open')     # what the inspection scene puts under or behind it
GENERATORS = {}


class Generator:
    def __init__(self, fn, family, lods, stage, bake, spec):
        self.fn, self.name, self.family, self.lods, self.stage, self.bake = fn, fn.__name__, family, lods, stage, bake
        self.doc = inspect.getdoc(fn).split('\n')[0] if fn.__doc__ else ''
        self.params = {}
        sig = {k: p.default for k, p in inspect.signature(fn).parameters.items() if k != 'lod'}
        unknown = set(spec) - set(sig)
        if unknown or stage not in STAGES or any(v is inspect.Parameter.empty for v in sig.values()):
            raise TypeError(f'{self.name}: declares {unknown or stage}, or has a parameter without a default')
        for k, d in sig.items():
            s = spec.get(k, 'variation' if k == 'seed' else '')
            p = dict(default=d)
            if isinstance(s, str):
                p['note'] = s
            elif isinstance(s[0], (tuple, list)):
                p['choices'], p['note'] = list(s[0]), (s[1:] or [''])[0]
            else:
                p['min'], p['max'], p['note'] = s
            self.params[k] = p

    def resolve(self, given):
        """Defaults filled in, everything checked against the declared ranges."""
        bad = [k for k in given if k not in self.params]
        if bad:
            raise ValueError(f'{self.name} has no parameter {", ".join(bad)}; it takes {", ".join(self.params)}')
        out = {k: given.get(k, p['default']) for k, p in self.params.items()}
        for k, v in out.items():
            p = self.params[k]
            if 'choices' in p and v not in p['choices']:
                raise ValueError(f'{self.name}: {k}={v!r} is not one of {p["choices"]}')
            if 'min' in p and not p['min'] <= v <= p['max']:
                raise ValueError(f'{self.name}: {k}={v} is outside {p["min"]}..{p["max"]}')
        return out

    def make(self, given):
        p = self.resolve(given)
        if isinstance(self.lods, int):
            takes = 'lod' in inspect.signature(self.fn).parameters
            return [self.fn(**p, **(dict(lod=i) if takes else {})) for i in range(self.lods)]
        # Distances: detail levels derived from the full model by what a pixel can still show there.
        from .solid import simplify
        full = self.fn(**p)
        return [full] + [simplify(full, d) for d in self.lods]


def generator(family, lods=1, stage='ground', ao=.35, ground=None, refine=None, **spec):
    """lods: a count when the function draws its own levels, or a tuple of distances in metres to have them derived."""
    def deco(fn):
        GENERATORS[fn.__name__] = Generator(fn, family, lods, stage, dict(ao=ao, ground=ground, refine_to=refine), spec)
        return fn
    return deco


def load():
    for m in MODULES:
        importlib.import_module('assets.' + m)
    return GENERATORS


# -- what an asset depends on ------------------------------------------------------------------------------------------
def _names(code):
    out = set(code.co_names)
    for c in code.co_consts:
        if isinstance(c, types.CodeType):
            out |= _names(c)
    return out


def _collect(o, name, seen):
    if isinstance(o, types.FunctionType):
        key = (o.__module__, o.__qualname__)
        if key in seen or not o.__module__.startswith(('kit.', 'assets.')):
            return
        seen[key] = inspect.getsource(o)
        for n in sorted(_names(o.__code__)):
            if n in o.__globals__:
                _collect(o.__globals__[n], n, seen)
    elif isinstance(o, type):
        key = (o.__module__, o.__qualname__)
        if key in seen or not o.__module__.startswith(('kit.', 'assets.')):
            return
        seen[key] = ''
        for f in vars(o).values():
            _collect(f.fget if isinstance(f, property) else f, '', seen)
    elif isinstance(o, (int, float, str, tuple, list, dict, np.ndarray)):
        seen[('constant', name)] = np.array2string(o, threshold=10 ** 6) if isinstance(o, np.ndarray) else repr(o)


def digest(gen, params):
    """Hash of the parameters and of every function and constant the generator reaches, so only what changed is rebuilt."""
    from . import check, export
    seen = {}
    for f in (gen.fn, export.save, check.check) + (() if isinstance(gen.lods, int) else (importlib.import_module('kit.solid').simplify,)):
        _collect(f, '', seen)
    return hashlib.sha1(repr((sorted(seen.items()), sorted(gen.resolve(params).items()), gen.lods, sorted(gen.bake.items(), key=str))).encode()).hexdigest()[:16]


def select(catalog, patterns):
    """Asset names by exact name, wildcard, generator name or 'family:<name>'. No patterns selects everything."""
    if not patterns:
        return list(catalog)
    out = []
    for q in patterns:
        hit = [n for n, (g, _) in catalog.items() if fnmatch.fnmatch(n, q) or g == q or q == 'family:' + GENERATORS[g].family]
        if not hit:
            raise SystemExit(f'nothing in the catalogue matches "{q}"')
        out += [n for n in hit if n not in out]
    return out
