"""Pieces for the inspection scenes: the object materials are judged on, a scale reference, and neutral surroundings."""
import numpy as np
from kit.mesh import *
from kit.parts import *
from kit.registry import generator


@generator('stage', ao=.35, ground=0, refine=.06)
def material_test():
    """Test object: a sphere for highlights, a machined block for edges and joints, a tall panel for rain runs and dirt."""
    m = Mesh(1)
    S = 'swatch'
    m.box((2.36, .10, 1.30), (0, .05, 0), .012, 'concrete')
    # Sphere with a turned groove, on a short stem.
    r, g = .40, np.radians(5)
    up = [(r * np.cos(a), r * np.sin(a)) for a in np.linspace(g, np.pi / 2, 30)]
    lo = [(r * np.cos(a), r * np.sin(a)) for a in np.linspace(-np.pi / 2 + .32, -g, 26)]
    m.lathe(lo + [(r * .93, -r * np.sin(g) * .8), (r * .93, r * np.sin(g) * .8)] + up, 72, (-.62, .59, .10), mat=S, smooth=40, col=(-1, 0, .42, 0))
    m.lathe([(.20, .10), (.17, .14), (.12, .20), (.12, .26)], 40, (-.62, 0, .10), mat=S, col=(-1, .4, .8, 0))
    # Block: chamfers of three widths, a slot, bolts.
    m.box((.62, .30, .56), (.62, .25, .12), .014, S, col=(-1, 0, .3, 0))
    m.box((.46, .24, .42), (.62, .52, .12), .035, S, col=(-1, 0, .55, 0))
    m.cyl(.13, .14, (.62, .71, .12), None, .006, 48, S, col=(-1, 0, .7, 0))
    for x in (-.25, .25):
        for z in (-.22, .22):
            m.bolt((.62 + x, .40, .12 + z), (0, 1, 0), .030, S, col=(-1, .5, -1, 0))
    # Panel: pressed frame, two sheets with a lapped seam, a pipe bracket that leaks.
    m.box((2.20, 1.60, .03), (0, .90, -.50), .004, S, col=(-1, 0, .2, 0))
    for x in (-1.08, 1.08):
        m.box((.06, 1.64, .09), (x, .92, -.48), .008, S, col=(-1, 0, .6, 0))
    for y in (.13, 1.71):
        m.box((2.10, .06, .09), (0, y, -.48), .008, S, col=(-1, 0, .6, 0))
    m.box((.012, 1.52, .012), (.06, .92, -.482), .004, S, col=(-1, .3, .4, 0))
    m.box((.34, .06, .05), (-.55, 1.32, -.46), .008, S, col=(-1, .8, .1, 0))
    return m


@generator('stage', ao=.1)
def ranging_pole():
    """Surveyor's pole, 2 m tall in half-metre bands, for scale."""
    m = Mesh(2)
    for i in range(4):
        m.lathe([(.016, i * .5), (.016, i * .5 + .5)], 16, mat='conewhite' if i % 2 else 'conered', col=(-1, 0, .4, 0))
    m.lathe([(.016, 2.0), (.012, 2.012), (0, 2.016)], 16, mat='conewhite')
    m.lathe([(.10, 0), (.10, .012), (.03, .03), (.016, .06)], 24, mat='rubber')
    return m


@generator('stage', ao=0)
def stage_floor():
    """Plain floor under whatever is being inspected."""
    m = Mesh(3)
    m.surface(lambda u, v: np.stack([(u - .5) * 1600, 0 * u, (.5 - v) * 1600], -1), 40, 40, (1600, 1600), 'studio')
    return m


@generator('stage', ao=.6, refine=.9)
def stage_wall():
    """Plain brick wall to carry things that hang on walls."""
    m = Mesh(4)
    m.box((14, 9, .4), (0, 4.5, -.2), .006, 'brick')
    m.box((14.1, .5, .52), (0, .25, -.2), .015, 'concrete')
    m.box((14.1, .14, .60), (0, 9.05, -.2), .015, 'stonetrim')
    return m
