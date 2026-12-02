"""Render Bookser's original page and coin sounds as quiet mono WAV files."""
import math
import random
import struct
import sys
import wave
from pathlib import Path

destination = Path(sys.argv[1])
destination.mkdir(parents=True, exist_ok=True)
rate = 24000
rng = random.Random(52)


def save(name, duration, sample):
    with wave.open(str(destination / (name + ".wav")), "wb") as out:
        out.setparams((1, 2, rate, 0, "NONE", "not compressed"))
        out.writeframes(b"".join(struct.pack("<h", round(32767 * sample(i / rate)))
                                 for i in range(round(duration * rate))))


def page(t):
    breath = sum(rng.uniform(-1, 1) for _ in range(4)) / 4
    envelope = math.sin(math.pi * min(1, t / .22)) ** 2
    return envelope * (.079 * breath + .017 * math.sin(2 * math.pi * (177 + t * 190) * t))


def coins(t):
    value = 0
    for start, freq, volume in [(0, 523.25, .093), (.07, 659.25, .085), (.16, 783.99, .081)]:
        age = t - start
        if not 0 < age < .29:
            continue
        attack = min(1, age / .012)
        decay = math.exp(-12 * age) * max(0, 1 - age / .29)
        bell = math.sin(2 * math.pi * freq * age) + .16 * math.sin(4 * math.pi * freq * age)
        value += volume * attack * decay * bell
    return value


def discovery(t):
    value = 0
    for start, freq in [(0, 587.33), (.09, 880.0)]:
        age = t - start
        if 0 < age < .25:
            level = min(1, age / .016) * math.exp(-14 * age) * (1 - age / .25)
            value += .073 * level * (math.sin(2 * math.pi * freq * age) + .08 * math.sin(6 * math.pi * freq * age))
    return value


save("page", .22, page)
save("coins", .46, coins)
save("discovery", .34, discovery)
