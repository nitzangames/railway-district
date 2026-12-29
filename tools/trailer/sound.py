"""The trailer's soundtrack, calculated: score, footsteps, coins, trains. Reads what was heard in each shot from shots/trailer/<shot>.film
and the order of the shots from order.json next to them. Writes shots/trailer/sound.wav. Run with Blender's Python (needs numpy only)."""
import json, os, sys, wave
import numpy as np

SR, BEAT = 48000, .5
D = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'shots', 'trailer')
order = json.load(open(os.path.join(D, 'order.json'), encoding='utf8'))          # [[id, beats, speed], ...]
total = sum(b for _, b, _ in order) * BEAT
N = int((total + 1) * SR)
rng = np.random.default_rng(7)
music, fx, wet = (np.zeros((N, 2)) for _ in range(3))                          # wet: what also goes into the big room


def t_(sec): return np.arange(int(sec * SR)) / SR


def put(bus, at, x, gain=1., pan=0., room=0.):
    """Lay a mono or stereo sound down at a time in seconds."""
    i = int(at * SR)
    if i >= N: return
    if i < 0: x, i = x[-i:], 0
    if x.ndim == 1:
        a = (pan * .8 + 1) * np.pi / 4
        x = np.stack([x * np.cos(a), x * np.sin(a)], 1) * 1.3
    x = x[:N - i] * gain
    bus[i:i + len(x)] += x
    if room: wet[i:i + len(x)] += x * room


def band(x, lo=0, hi=1e9, soft=.35):
    """Keep what lies between two frequencies, with soft edges (share of an octave)."""
    F = np.fft.rfft(x, axis=0)
    f = np.maximum(np.fft.rfftfreq(len(x), 1 / SR), 1e-3)
    g = 1 / (1 + (f / hi) ** (2 / soft)) if hi < 1e8 else np.ones_like(f)
    if lo > 0: g = g / (1 + (lo / f) ** (2 / soft))
    return np.fft.irfft(F * (g if x.ndim == 1 else g[:, None]), len(x), axis=0)


def env(n, a, d, s=0., r=None):
    """Up in a seconds, then falling away with time constant d to s."""
    t = np.arange(n) / SR
    e = np.minimum(1, t / max(a, 1e-4)) * (s + (1 - s) * np.exp(-np.maximum(0, t - a) / d))
    if r: e *= np.minimum(1, (n / SR - t) / r)
    return e


def saw(f, sec, spread=.0, voices=1, top=0):
    """Sawtooth without the false tones a plain one has: its corner is rounded off over one sample."""
    n, x = int(sec * SR), 0
    for v in range(voices):
        d = f * 2 ** (spread * ((v + .5) / voices - .5) / 12) / SR
        p = (rng.random() + d * np.arange(n)) % 1
        y = 1 - 2 * p
        i = p < d; q = p[i] / d; y[i] += q + q - q * q - 1
        i = p > 1 - d; q = (p[i] - 1) / d; y[i] += q * q + q + q + 1
        x = x + y
    return x / voices * .94


def note(n): return 440 * 2 ** ((n - 69) / 12)                                   # midi


def noise(sec): return rng.standard_normal(int(sec * SR))


# ---------------------------------------------------------------- instruments
def kick(low=46, len_=.42):
    t = t_(len_)
    return np.tanh(1.8 * np.sin(2 * np.pi * (low * t + 26 * (1 - np.exp(-t * 26)) / 6.5)) * np.exp(-t * 8)) + .25 * band(noise(len_), 1500, 6000) * np.exp(-t * 180)


def snare():
    t = t_(.38)
    return .75 * band(noise(.38), 900, 7500) * np.exp(-t * 15) + .6 * np.sin(2 * np.pi * (178 * t + 1.1 * (1 - np.exp(-t * 60)))) * np.exp(-t * 19)


def rail(f=620, d=.5, sec=1.6):
    """A hammer on a rail: partials of a bar, not of a string."""
    t = t_(sec)
    return sum(a * np.sin(2 * np.pi * f * r * t + r) * np.exp(-t / d * (1 + .35 * i)) for i, (r, a) in enumerate([(1, 1), (2.757, .7), (5.404, .45), (8.933, .25), (1.51, .3)])) * .4 * np.minimum(1, t / .0008)


def hat(d=60): return band(noise(.12), 6500, 15000) * np.exp(-t_(.12) * d)


def tom(f): t = t_(.6); return np.sin(2 * np.pi * (f * t + f * .10 * (1 - np.exp(-t * 18)) / 1.8)) * np.exp(-t * 6.5) + .12 * band(noise(.6), 200, 1800) * np.exp(-t * 30)


def braam(root, sec=2.6):
    x = sum(saw(note(root + i), sec, .22, 5, 40) * g for i, g in [(0, 1), (12, .55), (7, .45), (-12, .7)])
    t = t_(sec)
    open_ = np.exp(-t * 1.5)
    return np.tanh(1.5 * (band(x, 30, 420) + band(x, 420, 2600) * open_)) * env(len(x), .02, 1.0, .0, .3)


def boom(sec=3.5): t = t_(sec); return np.tanh(2.2 * np.sin(2 * np.pi * (31 * t + 5.2 * (1 - np.exp(-t * 7)))) * np.exp(-t * 1.35)) + .35 * band(noise(sec), 30, 260) * np.exp(-t * 3)


def riser(sec):
    x, t = noise(sec), t_(sec) / sec
    return (band(x, 300, 1200) * (1 - t) + band(x, 1500, 9000) * t) * t ** 2.4 + .25 * np.sin(2 * np.pi * np.cumsum(180 * 2 ** (t * 2.6)) / SR) * t ** 3


def pad(notes, sec, hi=1100, a=.6):
    L, R = (sum(band(saw(note(n), sec, .16, 3, 24), 60, hi) for n in notes) / len(notes) ** .7 for _ in range(2))
    return np.stack([L, R], 1) * env(len(L), a, 1e3, 1, min(.6, sec / 3))[:, None]


def horn(sec=1.7, far=1.):
    """A train's horn: five notes that do not quite agree."""
    t = t_(sec)
    x = sum(np.tanh(2 * np.sin(2 * np.pi * f * t * (1 + .002 * np.sin(5 * t + i)))) for i, f in enumerate([233.1, 277.2, 311.1, 370, 466.2]))
    return band(x, 180, 2600 / far) * env(len(t), .09, 1e3, 1, .35) * .2


# ---------------------------------------------------------------- score. Beats 0..32 quiet, 32 the chase, 64 the roofs, 96 caught, 104 title
B = lambda b: b * BEAT
start, b = {}, 0
for id_, beats, _ in order: start[id_] = b; b += beats
END = b

# Quiet: a drone, air, a hammer somewhere on the line.
x = band(saw(note(26), B(26), .12, 4, 30), 25, 190); swell = np.linspace(.25, 1, len(x)) * (1 + .18 * np.sin(2 * np.pi * .23 * t_(B(26)))[:len(x)])
swell[int(B(start['made']) * SR):] *= np.linspace(1, .35, len(x) - int(B(start['made']) * SR))
put(music, 0, x * swell * env(len(x), 2, 1e3, 1, 1.2), .20)
put(music, 0, pad([62, 69, 74], B(18), 700, 4), .055, room=.8)
put(music, B(12), pad([58, 65, 70], B(6), 900, 1.5), .055, room=.8)
put(fx, 0, band(noise(B(32)), 120, 700) * (.6 + .4 * np.sin(2 * np.pi * .11 * t_(B(32)))) * env(int(B(32) * SR), 2.5, 1e3, 1, 2), .016)       # wind
for beat, f, g in [(0.6, 620, .10), (7, 700, .16), (12, 554, .16), (18, 415, .22)]: put(music, B(beat), rail(f, 1.1, 3.5), g, .25, .9)
for i in range(7, 18): put(music, B(i), rail(2400, .03, .1), .020 + .003 * (i - 7), -.3 if i % 2 else .3, .4)
put(music, B(18), boom(3), .22, room=.3)
put(music, B(20), riser(B(2)), .035, room=.3)
for i in range(22, 26): put(music, B(i), kick(40), .15); put(music, B(i) + .19, kick(40), .09)                                    # heartbeat
put(music, B(22), pad([50, 57, 62, 65], B(4.2), 800, .8), .05, room=.5)

# The shout, and six beats to get away in.
put(music, B(26), braam(26, 3), .50, room=.35); put(music, B(26), boom(), .5)
put(fx, B(26) - .02, horn(1.5, 2.2), .22, .5, 1.)
for i in range(24):
    at = 26 + i / 4
    if i % 4 == 0 or i > 11: put(music, B(at), tom([98, 82, 110, 73][i % 4]), .16 + .012 * i, [-.4, .1, .4, -.1][i % 4], .25)
put(music, B(28), riser(B(4)), .20, room=.3)

chords = {32: 38, 36: 38, 40: 34, 44: 36, 48: 38, 52: 38, 56: 41, 60: 36, 64: 38, 68: 34, 72: 41, 76: 36, 80: 38, 84: 34, 88: 41, 92: 36, 96: 38, 100: 38}
third = {38: 3, 34: 4, 36: 4, 41: 4}
quiet = [(start['leap6'] + 1, start['spring']), (start['leap'] + 1, start['train'])]                            # slow motion: the drums hold their breath
hold = lambda b: any(a <= b < e for a, e in quiet)
CATCH = start['grab'] + (next((s[0] / 60 for s in json.load(open(os.path.join(D, 'grab.film'), encoding='utf8'))['sounds'] if s[1] == 'caught'), .5)) / BEAT
K, S, H, bass = kick(), snare(), hat(), {}
for i in range(int((CATCH - 32) * 4)):
    b16 = 32 + i / 4; s = i % 16; bar = 32 + (i // 16) * 4; root = chords[bar]; late = b16 >= 64; at = B(b16)
    if hold(b16):
        if s % 8 == 0: put(music, at, kick(38), .30)
        continue
    if s in (0, 3, 6, 10) or (late and s == 14): put(music, at, K, .62 if s % 8 == 0 else .46)
    if s in (4, 12): put(music, at, S, .46, 0, .30)
    if late and s in (7, 15): put(music, at, S, .11, .3, .2)
    put(music, at, H, (.10 if i % 4 == 2 else .055) * (1.2 if late else 1), .35 if i % 2 else -.35)
    if s in (2, 11): put(music, at, rail(930, .09, .35), .10, .5, .3)
    if s == 9: put(music, at, rail(1240, .07, .3), .07, -.5, .3)
    n = root + (0, 0, 12, 0, 0, 7, 0, 12, 0, 0, 10 if root == 38 else 7, 0, 12, 0, 7, 5 if root == 38 else 7)[s]
    if n not in bass: q = saw(note(n), .17, .10, 3, 40); bass[n] = np.tanh(1.7 * (band(q, 35, 700) + .5 * band(q, 700, 2400) * np.exp(-t_(.17) * 22))) * env(len(q), .004, .10, .25, .03)
    put(music, at, bass[n], .30 if s % 4 else .36)
for bar, root in chords.items():
    long = min(4, CATCH - bar)
    if long <= 0: continue
    up = [root + 12, root + 19, root + 24, root + 24 + third[root]]
    put(music, B(bar), pad(up, B(long) + .15, 900 if bar < 64 else 2300, .05), .13 if bar < 64 else .19, room=.5)
    if bar >= 64 and long == 4:                                                                                 # high strings, climbing
        for j, n in enumerate([0, 7, 12, 12 + third[root], 19, 12 + third[root], 12, 7]):
            q = saw(note(root + 36 + n), .42, .14, 3, 14); put(music, B(bar + j / 2), band(q, 300, 3800) * env(len(q), .02, .22, .1, .08), .075, .4 if j % 2 else -.4, .7)
for beat, g in [(32, .62), (48, .42), (64, .62), (80, .42), (96, .55)]: put(music, B(beat), braam(26, 2.4), g * .8, room=.3); put(music, B(beat), boom(2.4), g * .8)
for beat, long in [(60, 4), (77, 2), (90, 2), (94, 2), (CATCH - 2.3, 2.6)]: put(music, B(beat), riser(B(long)), .17, room=.25)
# Held: the drums are gone, a low chord and a heartbeat stay until the title.
put(music, B(CATCH), pad([26, 38, 45, 53], B(104 - CATCH), 700, .25) * np.linspace(1, .55, int(B(104 - CATCH) * SR))[:, None], .20, room=.6)
for i in range(1, int(104 - CATCH)): put(music, B(CATCH + i), kick(40), .20); put(music, B(CATCH + i) + .19, kick(40), .12)
for a, e in quiet: put(music, B(a), boom(2.6), .55, room=.3); put(music, B(a), pad([74, 77, 81], B(e - a), 2600, .3), .09, room=1.)
for i in range(16): put(music, B(94 + i / 8), S, .05 + .013 * i, 0, .2)

# Caught: everything stops at once.
put(music, B(CATCH), braam(25, 2.2), .60, room=.7); put(music, B(CATCH), boom(3), .75, room=.4)

# The name.
put(music, B(104), boom(4.5), .85, room=.5); put(music, B(104), braam(26, 3.4), .50, room=.8)
put(music, B(104), pad([38, 50, 57, 62, 64, 69], B(10.5), 1500, .06) * np.exp(-t_(B(10.5)) / 3.2)[:, None], .34, room=.8)
for beat, n in [(105, 74), (106, 77), (107, 76), (108, 69), (110, 74)]: put(music, B(beat), rail(note(n) , .9, 3.4), .11, .2, 1.)

# ---------------------------------------------------------------- what is seen
def step(kind, low):
    s = .20
    t = t_(s * low)
    if kind == 'step roof': return .7 * sum(np.sin(2 * np.pi * f / low * t) * np.exp(-t * d / low) for f, d in [(128, 24), (296, 34), (517, 48), (1130, 90)]) * .5 + .25 * band(noise(s * low), 400, 4000) * np.exp(-t * 70)
    heavy = kind == 'step boot'
    return band(noise(s * low), 260 / low, (3000 if heavy else 4800) / low) * np.exp(-t * 34 / low) * (.6 + .4 * np.sin(2 * np.pi * 61 * t)) + (.9 if heavy else .55) * np.sin(2 * np.pi * (64 if heavy else 82) / low * t) * np.exp(-t * 30 / low)


def coin(k):
    t = t_(.7); f = 1318.5 * 2 ** (min(k, 9) * [0, 2, 4, 7, 9][min(k, 9) % 5] / 60)
    return sum(a * np.sin(2 * np.pi * f * r * t) * np.exp(-t * d) for r, a, d in [(1, .7, 9), (1.5, .8, 6), (2.76, .3, 16), (4.1, .14, 24)]) * np.minimum(1, t / .001)


def whoosh(sec, lo, hi): x, t = noise(sec), t_(sec) / sec; return band(x, lo, hi) * np.sin(np.pi * np.clip(t, 0, 1)) ** 2


heard = {}
for id_, beats, speed in order:
    f = os.path.join(D, id_ + '.film')
    if not os.path.exists(f): print('no film of', id_); continue
    sounds, t0, low, rides, coins = json.load(open(f, encoding='utf8'))['sounds'], B(start[id_]), 1 + .55 * (1 - min(1, speed)) * 1.6, {}, 0
    cut = B(start[id_] + beats)
    for s in sounds:
        fr, what, far, pan = s[:4]
        at, near = t0 + fr / 60, 1 / (1 + (far / 4) ** 1.3)
        if what == 'train': rides[fr] = (far, pan); continue
        heard[what] = heard.get(what, 0) + 1
        if what.startswith('step'): put(fx, at, step(what, low if id_ != 'step' else 2.6), (.62 if id_ == 'step' else .34) * near * (1.25 if what == 'step boot' else 1), pan, .12 if id_ != 'tunnel' else .7)
        elif what == 'coin': put(fx, at, coin(coins), .085 * near ** .5, pan, .35); coins += 1
        elif what == 'land': put(fx, at, step('step roof', 1.7) + .6 * tom(58)[:len(step('step roof', 1.7))], .55 * near, pan, .3)
        elif what in ('jump', 'vault'): put(fx, at, whoosh(.45 * low, 300, 2400), .20 * near, pan, .2)
        elif what == 'slide': put(fx, at, band(noise(.75 * low), 500, 5200) * env(int(.75 * low * SR), .04, .28, .05, .15), .24 * near, pan, .2)
        elif what == 'power': put(fx, at, coin(0) + .7 * np.roll(coin(4), int(.07 * SR)), .16, pan, .6)
        elif what == 'stumble': put(fx, at, tom(70), .5 * near, pan, .3)
        elif what == 'caught': put(fx, at, whoosh(.22, 700, 5000), .5, pan, .3)
    if rides:                                                                                                  # a train: thunder that opens up as it comes near, wheels over joints
        n = int(beats * BEAT * SR); k = np.array(sorted(rides)); d = np.interp(np.arange(n) / SR * 60, k, [rides[i][0] for i in k]); p = np.interp(np.arange(n) / SR * 60, k, [rides[i][1] for i in k])
        g = 1 / (1 + (d / 5.5) ** 1.5); q = noise(n / SR)
        x = band(q, 28, 170) * 2.2 * g + band(q, 170, 1400) * 1.2 * g ** 1.7 + band(q, 1400, 7000) * .7 * g ** 2.6
        clack = np.zeros(n)
        for c in np.arange(.05, beats * BEAT, .19 / max(.4, speed)):
            for o in (0, .055): i = int((c + o) * SR); w = step('step roof', 1.3); w = w[:max(0, n - i)]; clack[i:i + len(w)] += w
        x = (x + clack * .8 * g ** 1.5) * env(n, .02, 1e3, 1, .04); a = (p * .7 + 1) * np.pi / 4
        put(fx, t0, np.stack([x * np.cos(a), x * np.sin(a)], 1), .50, room=.12 if id_ != 'tunnel' else .5)
        if id_ in ('oncoming', 'tunnel', 'train'): put(fx, t0 + (.25 if id_ != 'train' else .1), horn(1.1 if id_ != 'train' else 1.35, 1.), .20, float(p[0]), .5)
    if t0 >= B(32) and id_ != 'title': put(fx, t0 - .16, whoosh(.3, 500, 5200), .09, 0, .2)
print('heard:', heard)

# ---------------------------------------------------------------- room and mix
ir = np.stack([noise(3.2), noise(3.2)], 1) * np.exp(-t_(3.2) * 2.1)[:, None]
ir = band(ir, 180, 5200); ir[:int(.018 * SR)] = 0; ir /= np.sqrt((ir ** 2).sum(0))
size = 1 << int(np.ceil(np.log2(N + len(ir))))
room = np.fft.irfft(np.fft.rfft(wet, size, axis=0) * np.fft.rfft(ir, size, axis=0), size, axis=0)[:N]
mix = music * .80 + fx * 1.15 + room * .42
# The music makes room for whatever is loud in front of it.
pw = np.sqrt(np.maximum(0, np.convolve((fx ** 2).sum(1), np.ones(2400) / 2400, 'same')))
mix -= music * .80 * np.clip(pw * 1.4, 0, .35)[:, None]
mix = band(mix, 26, 17500)
end = int(END * BEAT * SR); fade = np.ones(N); fade[end - int(1.6 * SR):end] = np.linspace(1, 0, int(1.6 * SR)) ** 1.5; fade[end:] = 0
mix = (mix * fade[:, None])[:end]


def loud(x):
    """Roughly how loud it is heard (LUFS, without the finer points of the standard)."""
    q = band(x, 90, 1e9); q = q + .58 * band(q, 1600, 1e9); w = int(.4 * SR); p = np.array([(q[i:i + w] ** 2).mean(0).sum() for i in range(0, len(q) - w, w // 4)]); l = -.691 + 10 * np.log10(p + 1e-12); l = l[l > -70]; return -.691 + 10 * np.log10((10 ** ((l[l > l.mean() - 10] + .691) / 10)).mean())


for _ in range(3): mix = np.tanh(mix * 10 ** ((-14.5 - loud(mix)) / 20) * .8) / .8
mix *= min(1, .89 / np.abs(mix).max())
print(f'{len(mix) / SR:.2f} s, {loud(mix):.1f} LUFS, peak {20 * np.log10(np.abs(mix).max()):.1f} dB')
for id_, beats, _ in order:
    a, e = int(B(start[id_]) * SR), int(B(start[id_] + beats) * SR); print(f'  {id_:9s} {20 * np.log10(np.sqrt((mix[a:e] ** 2).mean()) + 1e-9):6.1f} dB', end='')
print()
with wave.open(os.path.join(D, 'sound.wav'), 'wb') as w:
    w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes((np.clip(mix, -1, 1) * 32767 + rng.random(mix.shape) - .5).astype('<i2').tobytes())
