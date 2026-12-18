import numpy as np, wave, os, sys

SR = 48000
DUR = 41.0
N = int(SR * DUR)
t = np.arange(N) / SR
BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
A = os.path.join(BASE, "assets")

def write_wav(path, st):
    st = np.clip(st, -1, 1)
    pcm = (st * 32767).astype(np.int16)
    with wave.open(path, "wb") as w:
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes(pcm.tobytes())

def one_pole(x, fc):
    a = np.exp(-2 * np.pi * fc / SR)
    y = np.empty_like(x); acc = 0.0
    for i in range(len(x)):
        acc = a * acc + (1 - a) * x[i]
        y[i] = acc
    return y

# ---------------- MUSICA ----------------
rng = np.random.default_rng(7)
beat = 0.5
bpm_env = np.ones(N)

def place(trk, sig, at, gain=1.0):
    i = int(at * SR)
    if i >= N: return
    n = min(len(sig), N - i)
    trk[i:i + n] += sig[:n] * gain

# kick 4-on-floor
kick = np.zeros(N)
for b in range(0, int(DUR / beat) + 1):
    at = b * beat
    if 31.15 < at < 32.2: continue
    n = int(0.28 * SR); tt = np.arange(n) / SR
    f = 150 * np.exp(-tt * 28) + 44
    ph = 2 * np.pi * np.cumsum(f) / SR
    s = np.sin(ph) * np.exp(-tt * 14)
    place(kick, s, at, 0.55)

# bass 8ths (A1) com gate
bass = np.zeros(N)
pattern = [1, 0, 1, 1, 0, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0]
for k in range(int(DUR / 0.25)):
    at = k * 0.25
    if 31.15 < at < 32.2: continue
    if not pattern[k % 16]: continue
    n = int(0.22 * SR); tt = np.arange(n) / SR
    s = np.zeros(n)
    for h in range(1, 5):
        s += np.sin(2 * np.pi * 55 * h * tt) / h
    s += 0.5 * np.sin(2 * np.pi * 55.4 * tt)
    env = np.minimum(1, tt / 0.01) * np.exp(-tt * 9)
    place(bass, s * env, at, 0.34)

# pad chords (Am Am F F Dm Dm E E) a cada 2 barras (4 s)
def chord(root, third, gain=0.1):
    sig = np.zeros(int(4.2 * SR)); tt = np.arange(len(sig)) / SR
    for f in (root, root * 1.5 if third == "5" else root * 1.2, root * 2.0, root * 2.4):
        for det in (-0.6, 0.6):
            ff = f + det
            for h in range(1, 7):
                sig += np.sin(2 * np.pi * ff * h * tt + h) / (h * h)
    env = np.minimum(1, tt / 0.6) * np.minimum(1, (4.2 - tt) / 0.8)
    return sig * env * gain / 12

pad = np.zeros(N)
prog = [(110.0, "m"), (110.0, "m"), (87.31, "M"), (87.31, "M"), (73.42, "m"), (73.42, "m"), (82.41, "M"), (82.41, "M"),
        (110.0, "m"), (110.0, "m"), (87.31, "M"), (87.31, "M")]
for i, (r, q) in enumerate(prog):
    at = i * 4.0
    if at >= DUR: break
    place(pad, chord(r, q), at)

# pad lento, lowpass aproximado via media móvel
def lowpass(x, win):
    w = np.hanning(win); w /= w.sum()
    return np.convolve(x, w, mode="same")
pad = lowpass(pad, 96)

# hats (16ths, fracos)
hats = np.zeros(N)
for k in range(int(DUR / 0.125)):
    at = k * 0.125
    if 31.15 < at < 32.2: continue
    if k % 4 in (1, 3) or (k % 8 == 2):
        n = int(0.035 * SR)
        nz = rng.standard_normal(n)
        nz = np.diff(nz, prepend=0.0) * np.exp(-np.arange(n) / (0.012 * SR))
        place(hats, nz, at, 0.05 if k % 4 == 1 else 0.03)

# riser 28.2 -> 31.2
riser = np.zeros(N)
i0, i1 = int(28.2 * SR), int(31.2 * SR)
n = i1 - i0; tt = np.arange(n) / SR / 3.0
nz = rng.standard_normal(n)
lp = lowpass(nz, 8)
hp = nz - lowpass(nz, 3)
sweep = tt ** 2.5
riser[i0:i1] = (lp * 0.4 * (1 - sweep) + hp * 0.5 * sweep) * (tt ** 2) * 0.5
tone = np.sin(2 * np.pi * np.cumsum(180 + 900 * tt) / SR) * (tt ** 2) * 0.07
riser[i0:i1] += tone

# boom 32.2
boom = np.zeros(N)
i0 = int(32.2 * SR)
n = int(1.4 * SR); tt = np.arange(n) / SR
f = 95 * np.exp(-tt * 5) + 32
ph = 2 * np.pi * np.cumsum(f) / SR
b = np.sin(ph) * np.exp(-tt * 2.6) * 0.9 + lowpass(rng.standard_normal(n), 40) * np.exp(-tt * 9) * 0.35
if i0 + n <= N: boom[i0:i0 + n] += b * 0.8

mixM = kick * 0.9 + bass + pad * 1.2 + hats + riser * 0.55 + boom

# envelope geral: fade in, buraco na pausa do V10, fade out
env = np.ones(N)
env[: int(0.25 * SR)] = np.linspace(0, 1, int(0.25 * SR))
p0, p1 = int(31.17 * SR), int(32.2 * SR)
env[p0:p1] = 0.0
# ramp suave 40 ms antes/depois
r = int(0.04 * SR)
env[p0 - r:p0] = np.linspace(1, 0, r)
env[p1:p1 + r] = np.linspace(0, 1, r)
fo = int(0.8 * SR)
env[-fo:] = np.linspace(1, 0, fo)
mixM *= env

# stereo: leve widening por atraso no pad/hats
mono = mixM
st = np.stack([mono, mono], axis=1)
# pad em fase invertida parcial p/ largura
pad_w = np.stack([pad * 0.25, np.roll(pad, 240) * 0.25], axis=1)
st = st + pad_w * (env[:, None])
# normaliza pico
st = st / max(1e-9, np.max(np.abs(st))) * 0.85
write_wav(os.path.join(A, "music.wav"), st)

# ---------------- SFX ----------------
sfx = np.zeros(N)

def whoosh(at, dur=0.42, gain=0.5, up=True):
    n = int(dur * SR); tt = np.arange(n) / SR
    nz = rng.standard_normal(n)
    lp = lowpass(nz, 14)
    hp = nz - lowpass(nz, 4)
    x = tt / dur if up else 1 - tt / dur
    s = (lp * (1 - x) + hp * x) * np.sin(np.pi * tt / dur) ** 1.5
    place(sfx, s, at - dur * 0.55, gain * 0.35)

def tick(at, gain=0.5):
    n = int(0.05 * SR); tt = np.arange(n) / SR
    s = np.sin(2 * np.pi * 1700 * tt) * np.exp(-tt * 90)
    place(sfx, s, at, gain * 0.4)

def impact(at, gain=0.8):
    n = int(0.6 * SR); tt = np.arange(n) / SR
    f = 120 * np.exp(-tt * 20) + 40
    s = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-tt * 7)
    place(sfx, s, at, gain * 0.5)

impact(0.0, 0.7)
whoosh(2.3, 0.35, 0.35); whoosh(7.5, 0.3, 0.3)
whoosh(9.9, 0.4, 0.4); impact(9.9, 0.4)
tick(10.0); tick(13.42); tick(17.02); tick(18.98)
whoosh(15.95, 0.3, 0.3)
whoosh(23.4, 0.4, 0.4)
whoosh(25.5, 0.35, 0.35); tick(25.7)
whoosh(29.1, 0.3, 0.3)
whoosh(31.2, 0.45, 0.45, up=False) if False else None
impact(32.2, 0.55)
tick(33.08); tick(35.08)
whoosh(38.0, 0.4, 0.35)
whoosh(40.75, 0.5, 0.3, up=False)
sfx_st = np.stack([sfx, sfx], axis=1)
sfx_st = sfx_st / max(1e-9, np.max(np.abs(sfx_st))) * 0.6
write_wav(os.path.join(A, "sfx.wav"), sfx_st)
print("ok", len(st))
