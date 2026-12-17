"""Clean campfire crackle, synthesised offline (the crackle in the screen recordings sits under music,
birdsong and AAC hiss and could not be cleaned without artefacts; clean beats authentic here).

Layers: a soft low roar (filtered brown noise, slow swell), a faint breathy flame band, wood crackles
(clustered noise bursts through resonant band-passes) and rare low pops. Stereo is two decorrelated
renders. The loop joins with an equal-power crossfade, is high-passed at 60 Hz, gently low-passed and
written as float WAV; ffmpeg then normalises it to -23 LUFS and encodes ogg/m4a (see README).

    python3 -I scripts/shyrak-media/fire_synth.py /tmp/fire.wav [seconds=24] [seed=11]
"""
import sys
import numpy as np
from scipy import signal
from scipy.io import wavfile

out = sys.argv[1]
LOOP = float(sys.argv[2]) if len(sys.argv) > 2 else 24.0
SEED = int(sys.argv[3]) if len(sys.argv) > 3 else 11
SR = 48000
FADE = 2.0
N = int((LOOP + FADE) * SR)


def smooth_lfo(rng, n, rate_hz, depth):
    """Slow random swell: low-passed noise, 0..1, ~rate_hz."""
    k = int(n / SR * rate_hz * 4) + 4
    pts = rng.random(k)
    x = np.interp(np.linspace(0, k - 1, n), np.arange(k), pts)
    sos = signal.butter(2, rate_hz, fs=SR, output="sos")
    x = signal.sosfiltfilt(sos, x)
    x = (x - x.min()) / (np.ptp(x) + 1e-9)
    return 1 - depth + depth * x


def band(rng, n, lo, hi, order=2):
    sos = signal.butter(order, [lo, hi], btype="band", fs=SR, output="sos")
    return signal.sosfilt(sos, rng.standard_normal(n))


def crackles(rng, n):
    y = np.zeros(n)
    t = 0.0
    total = n / SR
    while t < total:
        # clusters: a burst of 2-9 crackles, then a gap
        t += rng.exponential(0.42)
        count = rng.integers(1, 9)
        cluster_amp = rng.lognormal(-0.2, 0.55)
        for _ in range(count):
            t += rng.exponential(0.035)
            at = int(t * SR)
            if at >= n - 4000:
                break
            length = int(SR * rng.uniform(0.0015, 0.009))
            env = np.exp(-np.arange(length) / (length / rng.uniform(3, 6)))
            burst = rng.standard_normal(length) * env
            f0 = rng.uniform(1400, 5200)
            b, a = signal.iirpeak(f0, rng.uniform(1.5, 4.0), fs=SR)
            burst = signal.lfilter(b, a, np.concatenate([burst, np.zeros(600)]))
            amp = cluster_amp * rng.lognormal(-1.0, 0.6)
            y[at:at + len(burst)] += burst * amp
    # rare low pops (a knot bursting)
    t = 0.0
    while t < total:
        t += rng.exponential(2.6)
        at = int(t * SR)
        if at >= n - 6000:
            break
        length = int(SR * rng.uniform(0.012, 0.035))
        env = np.exp(-np.arange(length) / (length / 4))
        burst = rng.standard_normal(length) * env
        b, a = signal.iirpeak(rng.uniform(380, 900), 2.0, fs=SR)
        burst = signal.lfilter(b, a, np.concatenate([burst, np.zeros(2000)]))
        y[at:at + len(burst)] += burst * rng.uniform(0.9, 1.8)
    return y


def render(rng):
    n = N
    brown = signal.lfilter([1], [1, -0.997], rng.standard_normal(n))
    roar = signal.sosfilt(signal.butter(2, [70, 420], btype="band", fs=SR, output="sos"), brown)
    roar = roar / np.std(roar) * 0.06 * smooth_lfo(rng, n, 0.35, 0.55)
    breath = band(rng, n, 700, 2600)
    breath = breath / np.std(breath) * 0.012 * smooth_lfo(rng, n, 0.6, 0.8)
    crack = crackles(rng, n)
    crack = crack / (np.percentile(np.abs(crack), 99.9) + 1e-9)
    crack = 0.22 * np.tanh(crack * 1.2)  # soft-limit the loudest snaps: no clipping at -23 LUFS
    y = roar + breath + crack
    y = signal.sosfilt(signal.butter(4, 60, btype="high", fs=SR, output="sos"), y)
    y = signal.sosfilt(signal.butter(2, 9000, fs=SR, output="sos"), y)
    return y


rng = np.random.default_rng(SEED)
chans = []
for _ in range(2):
    y = render(rng)
    # equal-power loop: the tail (after LOOP) fades into the head
    L, F = int(LOOP * SR), int(FADE * SR)
    w = np.linspace(0, np.pi / 2, F)
    head = y[:F] * np.sin(w) + y[L:L + F] * np.cos(w)
    loop = np.concatenate([head, y[F:L]])
    chans.append(loop)
st = np.stack(chans, 1)
st = st / np.max(np.abs(st)) * 0.7
wavfile.write(out, SR, st.astype(np.float32))
print(out, st.shape[0] / SR, "s")
