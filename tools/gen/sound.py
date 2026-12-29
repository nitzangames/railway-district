"""Everything one hears in the game, calculated: no recordings. Writes public/gen/sound.bin (16-bit samples, one sound after the other) and
public/gen/sound.json (where each one is). Run with Blender's Python, needs numpy only: tools/gen/sound.py [--sheet name...] [--wav folder]
How loud each sound is in the game is not decided here but in src/game/sound.js: here all of them are brought to the same loudness."""
import json, os, struct, sys, time, wave, zlib
import numpy as np

SR, LOW, DULL = 44100, 22050, 11025                                             # the lower two for what has no high tones anyway; the game brings all of it to SR
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'public', 'gen')
rng = np.random.default_rng(1908)


# ---------------------------------------------------------------- tools
def T(sec, sr=SR): return np.arange(int(round(sec * sr))) / sr


def noise(sec, sr=SR, ch=1): return rng.standard_normal(int(round(sec * sr)) if ch == 1 else (int(round(sec * sr)), ch))


def band(x, lo=0, hi=1e9, soft=.35, sr=SR):
    """Keep what lies between two frequencies, with soft edges (share of an octave). What goes in as a loop comes out as a loop."""
    F = np.fft.rfft(x, axis=0)
    f = np.maximum(np.fft.rfftfreq(len(x), 1 / sr), 1e-3)
    g = 1 / (1 + (f / hi) ** (2 / soft)) if hi < 1e8 else np.ones_like(f)
    if lo > 0: g = g / (1 + (lo / f) ** (2 / soft))
    return np.fft.irfft(F * (g if x.ndim == 1 else g[:, None]), len(x), axis=0)


def shape(sec, *points, sr=SR):
    """A curve through (time, value) points."""
    return np.interp(T(sec, sr), [p[0] for p in points], [p[1] for p in points])


def hit(n, attack=.001, sr=SR): return np.minimum(1, np.arange(n) / sr / attack)


def fit(x, n): return x[:n] if len(x) >= n else np.concatenate([x, np.zeros((n - len(x),) + x.shape[1:])])


def lay(*parts):
    """Sounds on top of each other: (seconds, gain, sound), ..."""
    n = max(int(at * SR) + len(x) for at, _, x in parts)
    out = np.zeros((n,) + parts[0][2].shape[1:])
    for at, g, x in parts: i = int(at * SR); out[i:i + len(x)] += g * x
    return out


def around(n, *parts, sr=SR):
    """The same for a loop: what runs over the end goes on at the beginning."""
    out = np.zeros((n,) + parts[0][2].shape[1:])
    for at, g, x in parts: np.add.at(out, (int(at * sr) + np.arange(len(x))) % n, g * x)
    return out


def modes(sec, list_, sr=SR):
    """Something hard that rings: (frequency, seconds until it has faded to a third, strength), ..."""
    t = T(sec, sr)
    return sum(a * np.sin(2 * np.pi * f * t + rng.random() * 6.28 * .15) * np.exp(-t / d) for f, d, a in list_) * hit(len(t), .0006, sr) * np.minimum(1, (1 - t / sec) / .2)


def plate(sec, low, high, n, ring, sr=SR, fall=.5):
    """A sheet of metal: many tones without any order, the higher ones fading sooner."""
    f = np.sort(low * (high / low) ** rng.random(n))
    return modes(sec, [(v, ring * (low / v) ** .55 * rng.uniform(.6, 1.3), (low / v) ** fall * rng.uniform(.3, 1)) for v in f], sr)


def grains(sec, dense, lo=700, hi=9000, bands=10, size=1., sr=SR):
    """Stones: a great many tiny knocks of stone on stone. dense: knocks per second along the way (a curve)."""
    n, out = len(dense), np.zeros(len(dense)); calm = .25 + .75 * np.sqrt(dense / dense.max())                       # the last ones only roll
    for f in np.geomspace(lo, hi, bands) * rng.uniform(.9, 1.1, bands):
        knocks = (rng.random(n) < dense / bands / sr) * np.minimum(3.2, rng.lognormal(0, .7, n)) * calm * rng.choice([-1, 1], n)
        t = T(.03, sr)
        k = np.sin(2 * np.pi * f * t) * np.exp(-t * f / (2.6 * size)) * (f / lo) ** .16
        m = 1 << int(np.ceil(np.log2(n + len(k))))
        out += np.fft.irfft(np.fft.rfft(knocks, m) * np.fft.rfft(k, m), m)[:n]
    return band(out, lo * .8, 1e9, .5, sr)


def thud(f, sec, drop=.5, fade=18, sr=SR):
    """A blow without a tone of its own."""
    t = T(sec, sr)
    return np.sin(2 * np.pi * f * (t + drop * (1 - np.exp(-t * 40)) / 40)) * np.exp(-t * fade) * hit(len(t), .002, sr) * np.minimum(1, (1 - t / sec) / .2)


def cloth(sec, lo=300, hi=2600):
    x, t = noise(sec), T(sec) / sec
    return band(x, lo, hi) * np.sin(np.pi * t) ** 2 * (1 + .5 * np.sin(2 * np.pi * (2.3 * t + rng.random())))


def room(x, sec, lo, hi, wet, gap=.012, sr=SR):
    """Put it into a place with an echo. Mono in, stereo out."""
    n = int(sec * sr)
    ir = band(noise(sec, sr, 2), lo, hi, sr=sr) * np.exp(-T(sec, sr) * 6.9 / sec)[:, None]
    ir[:int(gap * sr)] = 0
    ir /= np.sqrt((ir ** 2).sum(0))
    dry = np.stack([x, x], 1) if x.ndim == 1 else x
    m = len(dry) + n
    return fit(dry, m) + wet * np.fft.irfft(np.fft.rfft(dry, m, axis=0) * np.fft.rfft(ir, m, axis=0), m, axis=0)


def ends(x, a=.0, r=.01, sr=SR):
    """No clicks where it starts and stops."""
    n = len(x); e = np.minimum(1, (n - 1 - np.arange(n)) / sr / r)
    if a: e = e * hit(n, a, sr)
    return x * (e if x.ndim == 1 else e[:, None])


# ---------------------------------------------------------------- feet
def step_gravel(heavy=0.):
    """Heel, then toes, on crushed stone; a few stones roll on."""
    sec = .30
    d = shape(sec, (0, 5200), (.012, 9000), (.045, 2600), (.07, 5200), (.10, 1500), (.18, 260), (sec, 30)) * (1 + .3 * heavy)
    low = 60 - 10 * heavy
    return lay((0, .34, grains(sec, d, 1000 - 260 * heavy, 9500 - 2600 * heavy)), (0, .55 + .5 * heavy, thud(low, .16, .9, 34)),
               (.0, .50, band(noise(.2), 240, 1500 - 300 * heavy) * np.exp(-T(.2) * 46)), (.055, .26, band(noise(.2), 500, 3200) * np.exp(-T(.2) * 40)))


def step_wood():
    return lay((0, 1, modes(.22, [(168, .035, 1), (251, .028, .8), (397, .022, .6), (640, .014, .4), (1180, .008, .3)])), (0, .5, band(noise(.1), 700, 4000) * np.exp(-T(.1) * 90)), (0, .6, thud(74, .15, .8, 36)))


def step_roof(heavy=0.):
    """A shoe on the roof of a wagon: the sheet booms, and something loose on it answers."""
    k = 1 - .16 * heavy
    return lay((0, .55, plate(.42, 88 * k, 700 * k, 8, .10)), (0, .62, plate(.26, 300 * k, 2300 * k, 13, .055, fall=.35)), (0, .6, thud(72 * k, .2, 1.0, 24)), (0, .55, band(noise(.09), 700, 4600) * np.exp(-T(.09) * 95)), (.018 + .01 * rng.random(), .10, plate(.12, 1300, 5200, 8, .02)))


def land_gravel():
    d = shape(.6, (0, 9000), (.02, 17000), (.08, 6500), (.2, 1900), (.4, 380), (.6, 20))
    return lay((0, .42, grains(.6, d, 700, 8800)), (0, 1.25, thud(50, .32, 1.2, 15)), (0, .7, band(noise(.3), 160, 1200) * np.exp(-T(.3) * 26)))


def land_roof():
    return lay((0, .9, plate(.95, 62, 640, 12, .22)), (0, .75, plate(.6, 260, 2100, 16, .11, fall=.35)), (0, 1.15, thud(47, .4, 1.3, 11)), (0, .4, band(noise(.14), 400, 3000) * np.exp(-T(.14) * 60)), (.03, .20, plate(.4, 1100, 4800, 12, .05)), (.10, .10, plate(.3, 1100, 4800, 9, .05)))


def slide_gravel():
    """Down on one side, and a metre and more of stones pushed along."""
    sec = 1.0
    e = shape(sec, (0, .2), (.03, 1), (.12, .72), (.55, .6), (.75, .32), (sec, 0))
    wob = 1 + .35 * band(noise(sec), 3, 14) / .025 * .02
    return lay((0, .30, grains(sec, 15000 * e, 800, 8800)), (0, .62, band(noise(sec), 300, 3600) * e * wob * .8), (0, .8, band(noise(sec), 40, 160) * e * 2), (0, .7, thud(56, .25, 1, 20)))


def slide_roof():
    sec = 1.0
    e = shape(sec, (0, .2), (.03, 1), (.12, .66), (.6, .55), (.78, .26), (sec, 0))
    rub = band(noise(sec), 180, 5200) * e
    ringing = sum(band(rub, f * .985, f * 1.015, .05) * g for f, g in [(312, 5), (517, 4), (893, 4), (1424, 3.4), (2210, 3)])
    return lay((0, .55, rub), (0, .8, ringing), (0, .7, plate(.6, 70, 700, 9, .15)))


def jump_gravel():
    d = shape(.3, (0, 6000), (.02, 8500), (.07, 2400), (.3, 60))
    return lay((0, .30, grains(.3, d, 950, 9500)), (0, .5, thud(66, .14, .8, 36)), (.01, .55, cloth(.34)))


def jump_roof(): return lay((0, .7, step_roof()), (.01, .5, cloth(.34)))


def vault():
    """A hand on the edge of the barrier, and clothes in the wind."""
    return lay((0, .9, plate(.35, 210, 1900, 9, .07)), (0, .8, band(noise(.05), 700, 4200) * np.exp(-T(.05) * 130)), (.02, .55, cloth(.42)))


def stumble():
    """A shin against something that gives way, and stones flying."""
    d = shape(.6, (0, 0), (.05, 800), (.09, 9000), (.2, 2600), (.6, 30))
    return lay((0, 1.0, modes(.3, [(142, .05, 1), (223, .04, .9), (361, .035, .6), (704, .02, .5), (1490, .012, .35)])), (0, .55, plate(.5, 380, 3200, 12, .08)), (0, .8, thud(62, .25, 1.1, 20)), (0, .34, grains(.6, d, 850, 9000)), (.13, .5, thud(54, .2, .9, 24)))


def crash():
    """Full length into a train."""
    return lay((0, 1.0, plate(1.7, 46, 560, 18, .36)), (0, .8, plate(1.1, 240, 2300, 22, .17, fall=.35)), (0, 1.4, thud(41, .5, 1.6, 9)), (0, .7, band(noise(.2), 200, 3400) * np.exp(-T(.2) * 38)), (.05, .3, plate(.9, 700, 5200, 20, .12)), (.16, .2, plate(.7, 900, 5600, 14, .09)), (.31, .11, plate(.5, 900, 5600, 10, .08)))


def thump():
    d = shape(.6, (0, 4000), (.03, 11000), (.12, 3600), (.35, 500), (.6, 20))
    return lay((0, .32, grains(.6, d, 700, 8000)), (0, 1.2, thud(46, .3, 1.1, 15)), (.09, .6, thud(58, .2, .9, 22)), (0, .5, band(noise(.25), 150, 900) * np.exp(-T(.25) * 24)))


def grab():
    return lay((0, .9, cloth(.13, 500, 5200)), (.05, .7, band(noise(.12), 260, 2600) * np.exp(-T(.12) * 50)), (.06, .7, thud(84, .16, .7, 30)), (.10, .5, cloth(.3, 300, 2200)))


# ---------------------------------------------------------------- what there is to get
def coin():
    """A gold coin struck with a fingernail. Its first tone is a G, so that a row of them can climb."""
    f = 1568.
    return ends(lay((0, 1, modes(.55, [(f, .085, 1), (f * 2.0, .060, .50), (f * 2.76, .050, .42), (f * 4.07, .032, .26), (f * 5.42, .020, .18), (f * 1.004, .10, .5)])), (0, .10, band(noise(.02), 4000, 12000) * np.exp(-T(.02) * 300))), r=.1)


def bar(f, d=.5, sec=1.4):
    """A hammer on a length of rail: tones of a bar, not of a string."""
    return modes(sec, [(f * r, d / (1 + .5 * i), a) for i, (r, a) in enumerate([(1, 1), (2.757, .55), (5.404, .30), (8.933, .14), (1.51, .22)])])


def note(n): return 440 * 2 ** ((n - 69) / 12)


def coil():
    """A steel spring let go: high tones run through it sooner than low ones, again and again."""
    sec = .75; t = T(sec); x = np.zeros(len(t))
    for i, at in enumerate([0, .052, .108, .17, .238]):
        s = np.maximum(0, t - at); on = t >= at
        x += on * .72 ** i * np.sin(2 * np.pi * (170 * s + 900 * .02 * np.log1p(s / .0025) * .55)) * np.exp(-s * 13)
    return lay((0, .8, x), (0, .5, modes(sec, [(236, .16, 1), (411, .13, .7), (668, .10, .5), (1012, .07, .35), (1475, .05, .25)])), (0, .5, thud(74, .15, .8, 30)))


def magnet():
    """It pulls: a deep hum that swells, and small iron things snapping onto it."""
    sec = .9; t = T(sec)
    x = sum(a * np.sin(2 * np.pi * 100 * k * t) for k, a in [(1, 1), (2, .7), (3, .5), (4, .24), (6, .2)]) * np.minimum(1, t / .25) ** 2 * np.exp(-np.maximum(0, t - .3) * 4)
    clicks = [(at, g, plate(.14, 900, 6200, 9, .03)) for at, g in [(.20, .5), (.26, .7), (.29, .55), (.36, .5), (.47, .3)]]
    return lay((0, .5, x), (.05, .7, bar(note(79), .3, .9)), *clicks)


def sign():
    """Two bright blows on enamel, one for each time the points count."""
    return lay((0, .8, bar(note(79), .28)), (.11, 1, bar(note(86), .42)), (0, .16, band(noise(.03), 2500, 9000) * np.exp(-T(.03) * 160)))


def higher(): return lay((0, .7, bar(note(74), .2, .8)), (.075, .85, bar(note(81), .3, 1.)))                 # the multiplier goes up
def away(): return lay((0, .6, bar(note(74), .3, 1.)), (.10, .55, bar(note(69), .45, 1.2)))                  # shaken off
def running_out(): return ends(modes(.07, [(1240, .010, 1), (2480, .006, .4), (620, .012, .5)]))
def over(): return lay((0, .5, coil()[::-1][int(.42 * SR):] * .5), (.02, .6, bar(note(62), .3, .9)))         # a power-up has ended
def record(): return ends(lay(*[(i * .11, g, bar(note(n), .5, 1.8)) for i, (n, g) in enumerate([(69, .7), (74, .75), (78, .8), (81, .9), (86, 1)])]), r=.3)
def brush(): return lay((0, 1, cloth(.30, 420, 5200)), (.02, .5, band(noise(.26), 90, 420) * np.sin(np.pi * T(.26) / .26) ** 2 * 1.6))        # just missed


# ---------------------------------------------------------------- the watchman
def whistle(*blows):
    """A pea whistle: the pea runs round inside and chops the tone about 38 times a second."""
    sec = sum(b for b, _ in blows) + sum(g for _, g in blows) + .05
    t, x, at = T(sec), np.zeros(int(round(sec * SR))), 0.
    for blow, gap in blows:
        n = int(blow * SR); u = T(blow)[:n]
        rate = 38 + 5 * np.sin(2 * np.pi * 3.1 * u) + rng.normal(0, .5); pea = np.cumsum(np.full(n, 1.) * rate) / SR
        f = 2870 * (1 - .16 * np.exp(-u / .018)) * (1 + .028 * np.sin(2 * np.pi * pea)) * (1 - .05 * np.maximum(0, (u - blow + .06) / .06))
        p = 2 * np.pi * np.cumsum(f) / SR
        chop = .62 + .38 * np.cos(2 * np.pi * pea + .9)
        y = (np.sin(p) + .42 * np.sin(p * 1.058 + 1) + .14 * np.sin(2 * p) + .06 * np.sin(3 * p)) * chop + .16 * band(noise(blow)[:n], 2200, 7000)
        y *= np.minimum(1, u / .012) * np.minimum(1, (blow - u) / .03)
        i = int(at * SR); x[i:i + n] += y; at += blow + gap
    return np.tanh(1.3 * x)


def voice(sec, pitch, formants, loud, breath, rough=.02):
    """A throat: pulses of air through a tube that changes its shape. pitch, loud, breath: curves; formants: [(curve of Hz, width of it), ...]."""
    n = int(round(sec * SR)); f0 = shape(sec, *pitch) * (1 + rough * band(noise(sec), 0, 45) / .045 * .05)
    p = np.cumsum(f0) / SR; q = p % 1; k = np.floor(p).astype(int)
    size = 1 + rng.normal(0, 3 * rough, k[-1] + 2)[k] - .10 * (k % 2)                                               # a shout is never quite even
    o = .56
    flow = np.where(q < o * .72, .5 - .5 * np.cos(np.pi * q / (o * .72)), np.where(q < o, np.cos(np.pi / 2 * (q - o * .72) / (o * .28)), 0)) * size
    x = np.diff(flow, prepend=0) * SR / 260 * shape(sec, *loud) + .5 * band(noise(sec), 900, 9000) * shape(sec, *breath)
    for curve, wide in formants:
        f, r = shape(sec, *curve), np.exp(-np.pi * wide / SR); c = -r * r; b = 2 * r * np.cos(2 * np.pi * f / SR); a = 1 - b - c
        y = np.empty(n); y1 = y2 = 0.
        for i in range(n): y1, y2 = a[i] * x[i] + b[i] * y1 + c * y2, y1; y[i] = y1
        x = y
    x = np.diff(x, prepend=0); x = x + 1.6 * band(x, 1500, 5200, .8)                                                # what makes a raised voice carry
    return np.tanh(2.4 * x / np.abs(x).max()) * hit(n, .004)


def outdoors(x): return lay((0, 1, x), (.041, .10, band(x, 200, 3000)), (.152, .13, band(x, 250, 2400)), (.231, .07, band(x, 250, 2000)))


def oi():
    return outdoors(ends(voice(.58, [(0, 172), (.05, 214), (.16, 262), (.30, 236), (.58, 138)], [
        ([(0, 560), (.06, 660), (.22, 640), (.38, 430), (.58, 380)], 95), ([(0, 860), (.18, 930), (.30, 1500), (.40, 2020), (.58, 2100)], 120), ([(0, 2450), (.22, 2480), (.40, 2700), (.58, 2720)], 170),
        ([(0, 3400), (.58, 3500)], 260), ([(0, 4300), (.58, 4400)], 340)], [(0, 0), (.012, 1), (.26, 1), (.42, .62), (.56, 0)], [(0, .05), (.4, .06), (.58, .03)], .03), r=.04))


def hey():
    return outdoors(ends(voice(.52, [(0, 190), (.08, 232), (.18, 284), (.30, 250), (.52, 150)], [
        ([(0, 600), (.16, 640), (.34, 440), (.52, 380)], 100), ([(0, 1650), (.16, 1720), (.34, 2080), (.52, 2140)], 130), ([(0, 2500), (.34, 2720), (.52, 2750)], 180),
        ([(0, 3450), (.52, 3550)], 260), ([(0, 4350), (.52, 4450)], 340)], [(0, 0), (.055, 0), (.085, 1), (.24, 1), (.38, .55), (.50, 0)], [(0, 0), (.015, .85), (.05, .8), (.09, .08), (.52, .03)], .03), r=.04))


# ---------------------------------------------------------------- trains
def horn(sec=1.5, notes=(233.1, 277.2, 311.1, 370., 466.2)):
    """Five trumpets that do not quite agree, slow to speak."""
    t = T(sec); x = 0
    for i, f in enumerate(notes):
        up = np.minimum(1, t / (.05 + .02 * i)); g = f * (1 - .035 * np.exp(-t / .05)) * (1 + .0016 * np.sin(2 * np.pi * (.8 + .13 * i) * t + i))
        p = 2 * np.pi * np.cumsum(g) / SR
        x = x + np.tanh(2.4 * (np.sin(p) + .35 * np.sin(2 * p + .5))) * up
    x = band(x, 190, 3600) + .06 * band(noise(sec), 700, 4200)
    return ends(np.tanh(.42 * x), .02, .22)


def rolling():
    """A train passing at 14 m/s, heard from beside the track. Eight coaches make one turn of the loop; every coach has four axles."""
    coach, turns = 20 / 14, 4; sec = coach * turns; n = int(round(sec * SR))
    x = band(noise(sec), 30, 150) * 3.0 + band(noise(sec), 150, 900) * 1.5 + band(noise(sec), 900, 6500) * .42
    x = x * (1 + .16 * np.sin(2 * np.pi * T(sec) / coach) + .10 * np.sin(2 * np.pi * 3 * T(sec) / coach + 1))
    parts = []
    for c in range(turns):
        for bogie in (0, 6.6 / 14):
            for axle, g in ((0, 1.), (2.6 / 14, .86)):
                w = lay((0, .9, plate(.3, 150, 2400, 12, .045)), (0, 1.2, thud(68, .16, 1, 26)), (.004, .3, band(noise(.06), 1500, 7000) * np.exp(-T(.06) * 120)))
                parts.append((.12 + c * coach + bogie + axle + rng.normal(0, .003), g * rng.uniform(.8, 1.1) * 1.25, w))
    # Motors, and now and then a wheel flange that sings.
    whole = lambda f: round(f * sec) / sec
    t = T(sec); hum = sum(a * np.sin(2 * np.pi * whole(f) * t + .8 * np.sin(2 * np.pi * whole(5.6) * t)) for f, a in [(118, .30), (236, .22), (472, .20), (708, .11), (944, .07)])
    sing = band(noise(sec), 2650, 2790, .05) * 5 * np.maximum(0, np.sin(2 * np.pi * t / sec * 2 + 1)) ** 6
    return x + around(n, *parts) + hum * .55 + sing * .35


def trolley():
    """A platelayer's trolley: small wheels, loose boards."""
    sec = 1.8; n = int(round(sec * SR)); parts = []
    for i in range(18): parts.append((i * .1 + rng.normal(0, .008) + .02, rng.uniform(.3, .8), lay((0, .8, plate(.12, 420, 3600, 9, .02)), (0, .6, modes(.1, [(196, .02, 1), (337, .015, .7)])))))
    return band(noise(sec), 90, 1800) * .8 + around(n, *parts)


# ---------------------------------------------------------------- places
def slow(sec, sr, low, lowest=1, ch=None):
    """A curve that wanders and ends where it began. low: no faster than this."""
    n = int(round(sec * sr)); k = np.arange(lowest, max(lowest + 1, int(low * sec) + 1)); t = np.arange(n) / n
    make = lambda: sum(rng.normal() * np.sin(2 * np.pi * (i * t + rng.random())) / np.sqrt(len(k) / 2) for i in k)
    return make() if ch is None else np.stack([make() for _ in range(ch)], 1)


def city():
    """Far streets behind the walls: a floor of traffic, single cars, air."""
    sec, sr = 17., DULL; n = int(sec * sr)
    x = band(noise(sec, sr, 2), 45, 210, sr=sr) * 1.7 * (1 + .18 * slow(sec, sr, .4, ch=2)) + band(noise(sec, sr, 2), 210, 900, sr=sr) * .34 * (1 + .3 * slow(sec, sr, .5, ch=2)) + band(noise(sec, sr, 2), 900, 3600, sr=sr) * .05
    cars = []
    for i in range(7):
        d = rng.uniform(3, 5.5); u = T(d, sr) / d; pan = rng.uniform(.15, .85); go = rng.choice([-1, 1]) * .3
        c = band(noise(d, sr), 130, 700, sr=sr) * np.sin(np.pi * u) ** 3; a = np.clip(pan + go * (u - .5), 0, 1) * np.pi / 2
        cars.append((i * sec / 7 + rng.uniform(0, 1.4), rng.uniform(.25, .7), np.stack([c * np.cos(a), c * np.sin(a)], 1)))
    return x + around(n, *cars, sr=sr)


def wind():
    """Air past the ears while running."""
    sec, sr = 9., LOW
    a, b, c = (np.maximum(.1, 1 + q * slow(sec, sr, f, ch=2)) for q, f in [(.22, 1.2), (.34, 2.5), (.5, 5)])
    return band(noise(sec, sr, 2), 55, 260, sr=sr) * 1.5 * a + band(noise(sec, sr, 2), 260, 1100, sr=sr) * .9 * b + band(noise(sec, sr, 2), 1100, 5200, sr=sr) * .26 * c


def tunnel():
    """Inside the hill: the hum of a long pipe, and water coming through the brickwork."""
    sec, sr = 11., DULL; n = int(sec * sr)
    x = band(noise(sec, sr, 2), 32, 120, sr=sr) * 2.0 * (1 + .2 * slow(sec, sr, .5, ch=2)) + sum(band(noise(sec, sr, 2), f * .96, f * 1.04, .08, sr=sr) * g for f, g in [(61, 3), (92, 2.2), (137, 1.8), (214, 1.1), (330, .6)])
    drops = []
    for i in range(9):
        t = T(.09, sr); f = rng.uniform(900, 2100); d = np.sin(2 * np.pi * (f * t + f * 2.2 * t * t)) * np.exp(-t * 55) * hit(len(t), .002, sr); a = rng.uniform(.2, .8) * np.pi / 2
        drops.append((i * sec / 9 + rng.uniform(0, .9), rng.uniform(.3, 1), room(d, 2.2, 250, 4500, 1.6, sr=sr) * np.array([np.cos(a), np.sin(a)]) * 1.4))
    return x + 1.1 * around(n, *drops, sr=sr)


def pull():
    """The magnet at work."""
    sec = 2.; t = T(sec)
    x = sum(a * np.sin(2 * np.pi * f * t + p) for f, a, p in [(100, 1, 0), (101, .5, 1), (200, .7, .4), (201.5, .35, 2), (300, .45, 1.2), (400, .2, .3), (600, .16, 2), (601, .1, .1), (900, .07, 1)])
    return x * (1 + .14 * np.sin(2 * np.pi * 3 * t)) + .10 * band(noise(sec), 1800, 5200) * np.maximum(0, np.sin(2 * np.pi * 100 * t)) ** 4


def far(x, hi, sec=3.2, wet=1.5):
    """The same thing a few streets away."""
    y = band(x, 90, hi)[::4]
    return ends(room(y, sec, 120, hi, wet, .03, DULL), .01, .4, DULL)


def far_horn(): return far(np.concatenate([horn(.9), np.zeros(int(.25 * SR)), horn(1.7)]), 780)
def far_hammer(): return far(lay(*[(.06 + i * .62 + rng.uniform(-.03, .03), rng.uniform(.6, 1), bar(612, .5, 1.5)) for i in range(4)]), 2600, 2.6, 1.0)
def far_buffers(): return far(lay(*[(i * .17 * 1.05 ** i, .95 ** i * rng.uniform(.7, 1), lay((0, 1, plate(.5, 95, 1500, 14, .10)), (0, 1, thud(52, .3, 1, 16)))) for i in range(9)]), 1500, 2.6, 1.1)
def far_creak():
    t = T(1.5); f = 310 + 70 * np.sin(2 * np.pi * .7 * t) + 18 * band(noise(1.5), 0, 9) / .02 * .3; p = np.cumsum(f) / SR
    return far(band(((p % 1) - .5) * np.sin(np.pi * t / 1.5) ** 2 * (.5 + .5 * np.sin(2 * np.pi * 23 * t)), 400, 2600), 2200, 2.4, 1.2)


def chime():
    """The station has something to say, but one only hears that it does."""
    ding = lambda n: modes(1.5, [(note(n), .5, 1), (note(n) * 2, .3, .3), (note(n) * 3.01, .16, .12)])
    x = band(lay((0, 1, ding(76)), (.48, .9, ding(72)), (.96, .9, ding(67))), 420, 3400)
    return ends(room(np.tanh(1.4 * x)[::2], 1.6, 300, 3600, .8, .022, LOW), .004, .4, LOW)


# ---------------------------------------------------------------- rooms: what comes back from a clap
def yard():
    """Open ground between brick walls: a few single echoes and a thin tail."""
    sec = .95; t = T(sec); x = band(noise(sec, SR, 2), 220, 4200) * (np.exp(-t * 7.5) * np.minimum(1, t / .05))[:, None] * .30
    for i in range(16):
        d = rng.uniform(.018, .42); k = int(d * SR); w = band(noise(.006, SR, 1), 300, 6000 - 9000 * d); x[k:k + len(w), i % 2] += 4.2 * w * np.exp(-d * 6.5) * rng.uniform(.5, 1)
    return x


def pipe():
    """The brick tube of the tunnel."""
    sec = 2.3; t = T(sec)
    x = band(noise(sec, SR, 2), 70, 700) * np.exp(-t * 2.7)[:, None] + band(noise(sec, SR, 2), 700, 3600) * np.exp(-t * 4.2)[:, None]
    x[:int(.009 * SR)] = 0
    return x


# ---------------------------------------------------------------- the list. name: (how to make one, how many, 'loop' or 'room' or '')
SOUNDS = {
    'step_gravel': (step_gravel, 8), 'step_wood': (step_wood, 3), 'step_roof': (step_roof, 8),
    'boot_gravel': (lambda: step_gravel(1.), 6), 'boot_roof': (lambda: step_roof(1.), 5),
    'jump_gravel': (jump_gravel, 3), 'jump_roof': (jump_roof, 3), 'land_gravel': (land_gravel, 4), 'land_roof': (land_roof, 4),
    'slide_gravel': (slide_gravel, 3), 'slide_roof': (slide_roof, 2), 'vault': (vault, 2), 'stumble': (stumble, 3), 'crash': (crash, 2), 'thump': (thump, 2), 'grab': (grab, 1),
    'coin': (coin, 1), 'coil': (coil, 2), 'magnet': (magnet, 1), 'sign': (sign, 1), 'higher': (higher, 1), 'away': (away, 1), 'running_out': (running_out, 1), 'over': (over, 1), 'record': (record, 1), 'brush': (brush, 3),
    'whistle': (lambda: whistle((.16, .07), (.62, 0)), 2), 'whistle_short': (lambda: whistle((.30, 0)), 2), 'oi': (oi, 1), 'hey': (hey, 2), 'horn': (horn, 1),
    'far_horn': (far_horn, 1), 'far_hammer': (far_hammer, 2), 'far_buffers': (far_buffers, 2), 'far_creak': (far_creak, 2), 'chime': (chime, 1),
    'rolling': (rolling, 1, 'loop'), 'trolley': (trolley, 1, 'loop'), 'city': (city, 1, 'loop'), 'wind': (wind, 1, 'loop'), 'tunnel': (tunnel, 1, 'loop'), 'pull': (pull, 1, 'loop'),
    'yard': (yard, 1, 'room'), 'pipe': (pipe, 1, 'room')
}
RATE = {'wind': LOW, 'chime': LOW, **dict.fromkeys(['city', 'tunnel', 'far_horn', 'far_hammer', 'far_buffers', 'far_creak'], DULL)}


def loudness(x, sr, w=.08):
    """How loud its loudest twelfth of a second is heard, in dB: lows count less, what is around 3 kHz a little more."""
    q = band(x, 110, 1e9, .8, sr); q = q + .5 * band(q, 1700, 1e9, .6, sr); q = (q ** 2).reshape(len(q), -1).mean(1); n = min(len(q), int(w * sr))
    c = np.concatenate([[0], np.cumsum(q)]); return 10 * np.log10(np.max(c[n:] - c[:-n]) / n + 1e-12)


def make(name):
    f, n, kind = (*SOUNDS[name], '')[:3]; sr = RATE.get(name, SR); out = []
    global rng
    rng = np.random.default_rng(zlib.crc32(name.encode()))                                                          # one sound more or less changes no other
    for _ in range(n):
        x = np.asarray(f(), float)
        x = x - x.mean(0)
        if kind == 'room': x = x / np.sqrt((x ** 2).sum(0)).mean() * .25; assert np.abs(x).max() < 1, name
        else:
            x = band(x, 28, 1e9, .5, sr) if kind == 'loop' else ends(x, 0, .012, sr)
            x = x * 10 ** ((-20 - loudness(x, sr, 1. if kind == 'loop' else .08)) / 20)
            # Peaks are rounded off rather than cut.
            top = .97; over_ = np.abs(x) > .6; x = np.where(over_, np.sign(x) * (.6 + (top - .6) * np.tanh((np.abs(x) - .6) / (top - .6))), x)
        assert np.isfinite(x).all(), name
        out.append(x)
    return name, kind, sr, out


def sheet(made, path):
    """Pictures of sounds, time to the right, pitch upwards, for judging them without ears."""
    H, rows = 200, []
    for name, _, sr, list_ in made:
        x = list_[0]; x = x if x.ndim == 1 else x.mean(1); n, hop, W = 1024, max(64, len(x) // 900), 900
        x = np.concatenate([np.zeros(n // 2), x, np.zeros(n)]); k = min(W, (len(x) - n) // hop)
        S = np.abs(np.fft.rfft(np.stack([x[i * hop:i * hop + n] * np.hanning(n) for i in range(k)]), axis=1)); f = np.fft.rfftfreq(n, 1 / sr)
        g = np.geomspace(60, 12000, H); m = np.stack([np.interp(g, f, s) for s in S], 1)[::-1]; m = np.clip((20 * np.log10(m + 1e-6) + 45) / 75, 0, 1)
        im = np.zeros((H + 6, W, 3)); im[:H, :k] = np.stack([m ** .8, m ** 1.6, .25 * m + .75 * m ** 4], 2); im[H:] = .4
        for v in (100, 1000, 10000): im[H - 1 - int(np.searchsorted(g, v)), ::6] = .6
        rows.append(im); print(f'  {name}: {len(list_[0]) / sr:.2f} s')
    im = (np.concatenate(rows) * 255).astype(np.uint8); chunk = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))
    raw = np.concatenate([np.zeros((len(im), 1), np.uint8), im.reshape(len(im), -1)], 1).tobytes()
    open(path, 'wb').write(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', im.shape[1], len(im), 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(raw, 6)) + chunk(b'IEND', b''))


if __name__ == '__main__':
    args = sys.argv[1:]; t0 = time.time()
    if args[:1] == ['--sheet']:
        sheet([make(n) for n in args[1:]], os.path.join(OUT, '..', '..', 'shots', 'sounds.png')); sys.exit()
    index, blob, at = {}, [], 0
    for name in SOUNDS:
        _, kind, sr, made = make(name); ch = 1 if made[0].ndim == 1 else 2; parts = []
        for x in made:
            q = np.clip(np.round(x * 32767), -32767, 32767).astype('<i2'); parts.append([at, len(q)]); at += q.size; blob.append(q.tobytes())
        index[name] = {'rate': sr, 'channels': ch, 'kind': kind, 'parts': parts}
        if args[:1] == ['--wav']:
            os.makedirs(args[1], exist_ok=True)
            with wave.open(os.path.join(args[1], name + '.wav'), 'wb') as w: w.setnchannels(ch); w.setsampwidth(2); w.setframerate(sr); w.writeframes(blob[-len(parts)])
    os.makedirs(OUT, exist_ok=True)
    open(os.path.join(OUT, 'sound.bin'), 'wb').write(b''.join(blob))
    json.dump(index, open(os.path.join(OUT, 'sound.json'), 'w'), separators=(',', ':'))
    print(f'{len(index)} sounds, {sum(len(v["parts"]) for v in index.values())} versions, {at * 2 / 1e6:.1f} MB, {time.time() - t0:.0f} s')
