"""Street furniture and yard clutter."""
import numpy as np
from kit.mesh import *
from kit.parts import *
from kit.registry import generator
from assets.track import lay_rail

def pallet(m, pos=(0, 0, 0), r=None):
    with m.push(pos, r):
        for z in (-.36, 0, .36):
            for x in (-.53, 0, .53):
                m.box((.145, .078, .10), (x, .061, z), .004, 'palletwood')
            m.box((1.2, .022, .10), (0, .011, z), .003, 'palletwood')
        for x in (-.53, 0, .53):
            m.box((.145, .022, .80), (x, .111, 0), .003, 'palletwood')
        for i, z in enumerate(np.linspace(-.35, .35, 5)):
            m.box((1.2, .022, .13 if i % 2 == 0 else .10), (m.rng.normal() * .004, .133, z), .003, 'palletwood', rot('y', m.rng.normal() * .5))

def drum(m, pos, mat, r=None, lod=0):
    with m.push(pos, r):
        p = [(0, .015), (.265, .015), (.272, 0), (.292, 0), (.292, .02), (.285, .03)]
        for y in (.29, .58):
            p += [(.285, y - .03), (.298, y - .012), (.298, y + .012), (.285, y + .03)]
        p += [(.285, .85), (.292, .86), (.292, .88), (.272, .88), (.265, .862), (0, .862)]
        m.lathe(p, 28 if lod == 0 else 14, mat=mat, smooth=40)
        m.cyl(.035, .016, (.17, .87, 0), None, .004, 12, 'castgrey')
        m.cyl(.018, .014, (-.19, .87, .05), None, .003, 10, 'castgrey')

def _cone(m, pos, r=None):
    with m.push(pos, r):
        m.box((.42, .035, .42), (0, .018, 0), .012, 'rubber')
        for a, b, mt in ((.03, .24, 'conered'), (.24, .36, 'conewhite'), (.36, .50, 'conered'), (.50, .60, 'conewhite'), (.60, .74, 'conered')):
            f = lambda y: .145 - .155 * (y / .75) ** .95 + .02
            m.lathe([(f(a), a), (f(b), b)], 22, mat=mt)
        m.lathe([(.030, .74), (.022, .745), (.02, .70)], 16, mat='conered')

@generator('street', lods=(16, 45), ground=0, count=(1, 14, 'in the stack'))
def pallet_stack(seed=50, count=5):
    """Stack of pallets that nobody squared up, with one leaning on it."""
    m = Mesh(seed)
    for i in range(count):
        pallet(m, (m.rng.normal() * .03, i * .144, m.rng.normal() * .03), rot('y', m.rng.normal() * 3))
    pallet(m, (1.02, .42, .10), rot('z', 74) @ rot('y', 4))
    return m

@generator('street', lods=(14, 40), ground=0)
def drum_group(seed=51):
    """Oil drums, one of them on its side."""
    m = Mesh(seed)
    for x, z, mt in ((0, 0, 'drumblue'), (.63, .08, 'drumrust'), (.28, .56, 'drumblue'), (-.52, .40, 'drumrust')):
        drum(m, (x, 0, z), mt, rot('y', m.rng.random() * 360))
    drum(m, (1.45, .295, .75), 'drumrust', rot('y', 30) @ rot('z', 90))
    return m

@generator('street', lods=(16, 45), ground=0, length=(1.2, 4, 'm'))
def barrier(length=2.4):
    """Precast concrete barrier with lifting slots, link eyes and a worn yellow band."""
    m = Mesh(63)
    p = [(-.29, 0), (.29, 0), (.29, .085), (.135, .30), (.082, .88), (.055, .905), (-.055, .905), (-.082, .88), (-.135, .30), (-.29, .085)]
    with m.push(r=rot('y', 90)):
        m.prism(p, length, b=.012, mat='concrete')
        for s in (-1, 1):
            m.box((.004, .10, length * .30), (s * .0852, .825, 0), .001, 'yellowpaint', rot('z', s * 5.2))
            m.box((.60, .055, .22), (0, .028, s * length * .28), .006, 'void')
            for y in (.24, .66):
                m.cyl(.020, .05, (0, y, s * (length / 2 + .012)), rot('x', 90), .003, 10, 'castgrey')
    return m

@generator('street', ground=0)
def cone():
    """Traffic cone."""
    m = Mesh(52)
    _cone(m, (0, 0, 0))
    return m

@generator('street', ground=0)
def spare_rails(seed=53):
    """Rails left on timber bearers for a job that never came."""
    m = Mesh(seed)
    for z in (-2.3, 0, 2.3):
        m.box((1.5, .12, .14), (0, .06, z), .006, 'sleeperwood')
    for k in range(6):
        with m.push((-.5 + k * .185, .108, m.rng.normal() * .18), rot('y', m.rng.normal() * .5)):
            lay_rail(m, 5.6, 1, 4)
    with m.push((.30, .47, .3), rot('y', 2.4) @ rot('z', 180)):
        lay_rail(m, 5.2, 1, 4)
    for p in m.parts:
        if p['mat'] == 'rail':
            p['col'][:, 3] = 0
    return m

@generator('street', ground=0, layers=(1, 6, 'high'))
def sleeper_stack(seed=54, layers=4):
    """Used timber sleepers, stacked."""
    m = Mesh(seed)
    r = m.rng
    for lay, n in enumerate((6, 6, 5, 3, 2, 1)[:layers]):
        for k in range(n):
            p = ((k - (n - 1) / 2) * .275 + r.normal() * .012, .085 + lay * .158, r.normal() * .05)
            m.box((.25, .15, 2.55), p, .010, 'sleeperwood', rot('y', r.normal() * 1.1))
    return m

@generator('street', lods=(14, 40), ground=0)
def cable_drum(seed=55):
    """Timber cable drum, part used."""
    m = Mesh(seed)
    with m.push((0, .78, 0), rot('z', 90)):
        for y in (-.42, .42):
            m.lathe([(.06, -.03), (.77, -.03), (.78, -.02), (.78, .02), (.77, .03), (.06, .03)], 40, (0, y, 0), mat='palletwood')
        m.lathe([(.34, -.39), (.34, .39)], 30, mat='palletwood')
        c = np.linspace(0, 1, 420)
        m.tube(np.stack([.40 * np.cos(c * 2 * np.pi * 14), -.36 + .72 * c, .40 * np.sin(c * 2 * np.pi * 14)], 1), .026, 6, 'rubberhose')
        for k in range(6):
            a = k * np.pi / 3
            for y in (-.455, .455):
                m.bolt((.24 * np.cos(a), y, .24 * np.sin(a)), (0, np.sign(y), 0), .016, 'castrust')
    return m

@generator('street', ground=0, stage='platform', width=(1.2, 3, 'm'))
def bench(width=1.9):
    """Slatted platform bench on cast legs."""
    m = Mesh(56)
    for x in (-width / 2 + .13, 0, width / 2 - .13):
        for a, b in (((x, 0, .20), (x, .40, .13)), ((x, 0, -.24), (x, .42, -.18)), ((x, .40, .21), (x, .41, -.22))):
            m.bar(a, b, .045, .035, .006, 'lampiron')
        m.bar((x, .40, -.20), (x, .86, -.32), .05, .035, .006, 'lampiron')
    for i in range(5):
        m.box((width, .028, .072), (0, .435 + .006 * abs(i - 2), .19 - i * .092), .006, 'benchwood')
    for i in range(3):
        m.box((width, .072, .026), (0, .56 + i * .105, -.225 - i * .028), .006, 'benchwood', rot('x', -14))
    return m

@generator('street', ground=0, stage='platform')
def bin():
    """Slatted litter bin."""
    m = Mesh(57)
    m.lathe([(.20, 0), (.215, .02), (.235, .78), (.25, .80), (.25, .83), (.22, .84), (.21, .80), (.19, .10), (0, .10)], 28, mat='lampiron', smooth=30)
    for k in range(24):
        a = k * np.pi / 12
        m.bar((.222 * np.cos(a), .06, .222 * np.sin(a)), (.240 * np.cos(a), .74, .240 * np.sin(a)), .030, .008, .002, 'lampiron', up=(np.cos(a), 0, np.sin(a)))
    return m

@generator('street', lods=(12, 30), ground=0, stage='platform', title='lettering on the header')
def ticket_machine(title='TICKETS'):
    """Ticket machine: lit header, hooded touch screen with a fare menu, card reader, keypad, coin slot and tray."""
    m = Mesh(59)
    m.box((.94, .10, .70), (0, .05, 0), .01, 'lampiron')
    m.box((.86, 1.62, .62), (0, .90, 0), .022, 'signblue')
    # Header box stands proud of the cabinet, with a lit strip under its lip.
    m.box((.92, .24, .72), (0, 1.83, .03), .025, 'signalblack')
    m.box((.80, .012, .03), (0, 1.706, .35), .002, 'screenlight')
    with m.push((0, 1.79, .3905)):
        text(m, title, .105, (0, 0, 0), mat='screenlight')
    # Door seam, hinges and lock.
    for x in (-.405, .405):
        m.box((.006, 1.52, .004), (x, .90, .311), .001, 'void')
    for y in (.30, .90, 1.50):
        m.cyl(.011, .09, (-.424, y, .306), None, .002, 10, 'alu')
    m.lathe([(0, .012), (.016, .012), (.020, 0)], 16, (.365, .62, .311), rot('x', 90), 'alu', smooth=40)
    # Screen in a bezel, set back under side cheeks.
    m.plate(rrect(.70, .52, .03, 4), .028, (0, 1.40, .322), b=.005, mat='signalblack')
    m.box((.60, .42, .004), (0, 1.40, .3375), .001, 'screen')
    z = .3405
    m.box((.60, .055, .002), (0, 1.5825, z), 0, 'screenbar')
    with m.push((-.19, 1.572, z + .0012)):
        text(m, 'WHERE TO', .026, (0, 0, 0), mat='screenlight')
    with m.push((.235, 1.572, z + .0012)):
        text(m, '16.42', .026, (0, 0, 0), mat='screenlight')
    for k, (name, fare) in enumerate((('HARBOUR', '2.40'), ('MILLGATE', '1.80'), ('CENTRAL', '2.40'), ('EAST DOCK', '3.10'))):
        y = 1.515 - k * .068
        m.box((.37, .056, .002), (-.095, y, z), 0, 'screenkey')
        with m.push((-.170, y - .010, z + .0012)):
            text(m, name, .021, (0, 0, 0), mat='screenlight')
        with m.push((.055, y - .010, z + .0012)):
            text(m, fare, .021, (0, 0, 0), mat='screenlight')
    for k, t in enumerate(('1 WAY', 'DAY', 'WEEK')):
        y = 1.505 - k * .092
        m.box((.15, .078, .002), (.195, y, z), 0, 'screenamber' if k == 0 else 'screenkey')
        with m.push((.195, y - .010, z + .0012)):
            text(m, t, .021, (0, 0, 0), mat='screenlight' if k else 'decal_dark')
    m.box((.56, .040, .002), (0, 1.222, z), 0, 'screenbar')
    # Payment: note slot, coin slot, keypad with a shroud, contactless reader.
    m.plate(rrect(.30, .20, .018, 4), .012, (-.20, .985, .314), b=.003, mat='alu')
    m.box((.17, .016, .02), (-.20, 1.020, .316), .003, 'void')
    m.box((.19, .035, .020), (-.20, .990, .326), .006, 'signalblack')
    m.box((.004, .034, .02), (-.29, .935, .316), .001, 'void')
    m.lathe([(0, .012), (.013, .012), (.016, 0)], 14, (-.13, .935, .320), rot('x', 90), 'alu', smooth=40)
    m.plate(rrect(.17, .24, .015, 4), .014, (.085, .965, .315), b=.003, mat='signalblack')
    for k in range(12):
        m.box((.032, .030, .010), (.040 + k % 3 * .045, 1.045 - k // 3 * .045, .325), .003, 'alu')
    m.box((.19, .014, .06), (.085, 1.095, .338), .004, 'signalblack')
    m.plate(rrect(.13, .19, .02, 5), .030, (.275, .985, .322), b=.006, mat='signalblack')
    m.box((.085, .055, .002), (.275, 1.025, .3380), 0, 'screen')
    for k in range(3):
        a = np.radians(np.linspace(-42, 42, 9))
        r = .012 + .010 * k
        m.tube(np.stack([.258 + r * np.cos(a), .955 + r * np.sin(a), 0 * a + .3385], 1), .0016, 5, 'conewhite', caps=False)
    # Tray with a clear flap, notices, vents.
    m.plate(rrect(.46, .20, .03, 5), .030, (0, .55, .320), b=.007, mat='alu')
    m.box((.38, .13, .02), (0, .545, .328), .006, 'void')
    m.box((.37, .070, .004), (0, .572, .342), .001, 'signalblack', rot('x', -14))
    m.box((.11, .15, .0016), (-.30, .74, .3115), 0, 'plate_white')
    with m.push((-.30, .755, .3128)):
        text(m, 'NO CASH', .018, (0, .018, 0), mat='decal_dark')
        text(m, 'AFTER 22', .018, (0, -.012, 0), mat='decal_dark')
    m.box((.10, .10, .0016), (.30, .75, .3115), 0, 'yellowpaint')
    for k in range(7):
        m.box((.50, .010, .012), (0, .20 + k * .026, .312), .002, 'signblue', rot('x', 35))
    for s in (-1, 1):
        for k in range(9):
            m.box((.010, .012, .30), (s * .431, 1.30 + k * .030, 0), .002, 'signblue', rot('z', s * 35))
    return m

@generator('street', ao=.2, stage='open')
def clock():
    """Double-sided platform clock on a drop rod."""
    m = Mesh(60)
    for s in (1, -1):
        R = rot('x', 90 * s)
        m.lathe([(.30, .02), (0, .02)], 40, (0, 0, s * .045), R, 'clockface')
        m.lathe([(.30, .015), (.30, .05), (.345, .05), (.35, .0), (.35, -.05)], 40, (0, 0, s * .045), R, 'lampiron', smooth=40)
        with m.push((0, 0, s * .068), None if s > 0 else rot('y', 180)):
            for h in range(12):
                a = np.radians(h * 30)
                m.box((.022 if h % 3 else .034, .055, .003), (.255 * np.sin(a), .255 * np.cos(a), 0), 0, 'signalblack', rot('z', -h * 30))
            m.box((.030, .17, .004), (.06, .05, .002), 0, 'signalblack', rot('z', -50))
            m.box((.020, .25, .004), (-.03, .11, .005), 0, 'signalblack', rot('z', 16))
    m.rod((0, .34, 0), (0, .95, 0), .022, 9, 'lampiron')
    return m
