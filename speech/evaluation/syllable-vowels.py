"""Shyraq's syllables before and after aligned-v4, measured on the audio a child hears.

    node speech/evaluation/syllable-cuts.cjs SAMPLES_DIR > SAMPLES_DIR/cuts.json
    python3 speech/evaluation/syllable-vowels.py SAMPLES_DIR SAMPLES_DIR/cuts.json

SAMPLES_DIR comes from a voice-samples run with VOICE_SAMPLES=syllables. Needs numpy, librosa and
praat-parselmouth. Each cut (WORD-v3.mp3, WORD-v4.mp3) is split at its 300 ms gaps; in every piece
Praat finds the vowel on its own (voiced frames within 6 dB of the loudest), independently of
guide-voice.js, and gives its length, loudness and F2 (Burg, female ceiling 5500 Hz, median over
its middle half). и and ы differ mainly in F2: и about 2000 to 2800 Hz in this voice, ы lower.
"""
import json, sys
import numpy as np, librosa, parselmouth

dir_, cuts = sys.argv[1], json.load(open(sys.argv[2], encoding="utf8"))


def vowel(snd, a, b):
    formant = snd.to_formant_burg(0.005, 5, 5500)
    intensity = snd.to_intensity(120)
    pitch = snd.to_pitch(0.005, 120, 600)
    ts = np.arange(a, b, 0.005)
    loud = np.array([intensity.get_value(t) for t in ts])
    voiced = np.array([pitch.get_value_at_time(t) == pitch.get_value_at_time(t) for t in ts])
    loud = np.where(voiced & (loud == loud), loud, -np.inf)
    if not len(ts) or not np.isfinite(loud.max()):
        return None
    peak = int(np.argmax(loud)); lo = hi = peak
    while lo > 0 and loud[lo - 1] > loud[peak] - 6: lo -= 1
    while hi < len(ts) - 1 and loud[hi + 1] > loud[peak] - 6: hi += 1
    x, y = ts[lo], ts[hi] + 0.005
    f2 = [v for v in (formant.get_value_at_time(2, t) for t in np.arange(x + (y - x) * .25, x + (y - x) * .75 + 1e-9, .005)) if v == v]
    return dict(dur=y - x, F2=float(np.median(f2)) if f2 else float("nan"), db=float(loud[peak]))


def pieces(path, count):
    y, sr = librosa.load(path, sr=22050)
    spans = []
    for a, b in librosa.effects.split(y, top_db=40, frame_length=512, hop_length=64):
        if spans and a - spans[-1][1] < int(0.15 * sr): spans[-1][1] = b
        else: spans.append([a, b])
    if len(spans) != count:
        return None
    snd = parselmouth.Sound(y.astype(np.float64), sr)
    return [vowel(snd, a / sr, b / sr) for a, b in spans]


measured, rows = {}, []
for word in (w for w in cuts if w.get("syllables")):
    for cut in ("v3", "v4"):
        measured[(word["word"], cut)] = pieces(f"{dir_}/cuts/{word['word']}-{cut}.mp3", len(word["syllables"]))
print("| word | syllable | v3 vowel ms / F2 Hz | v4 vowel ms / F2 Hz |")
print("| --- | --- | ---: | ---: |")
unstressed = {"v3": [], "v4": []}
stress = {cut: [0, 0, 0] for cut in ("v3", "v4")}
for word in (w for w in cuts if w.get("syllables")):
    stressed = next((i for i, s in enumerate(word["syllables"]) if s["stressed"]), -1)
    for cut in ("v3", "v4"):
        got = measured[(word["word"], cut)]
        if got and stressed >= 0 and all(got):
            stress[cut][0] += 1
            stress[cut][1] += int(np.argmax([x["dur"] for x in got]) == stressed)
            stress[cut][2] += int(np.argmax([x["db"] for x in got]) == stressed)
    a, b = measured[(word["word"], "v3")], measured[(word["word"], "v4")]
    for i, s in enumerate(word["syllables"]):
        v = s.get("vowel")
        if s["stressed"] or not v or v["letter"] != "и" or v["before"] not in "рл" or not a or not b or not a[i] or not b[i]:
            continue
        unstressed["v3"].append(a[i]); unstressed["v4"].append(b[i])
        print(f"| {word['word']} | {s['text']} | {1000 * a[i]['dur']:.0f} / {a[i]['F2']:.0f} | {1000 * b[i]['dur']:.0f} / {b[i]['F2']:.0f} |")
print()
for cut in ("v3", "v4"):
    d = [x["dur"] for x in unstressed[cut]]; f = [x["F2"] for x in unstressed[cut]]
    print(f"{cut}: unstressed и after р/л (n={len(d)}): vowel median {1000 * np.median(d):.0f} ms, shortest {1000 * min(d):.0f} ms, "
          f"under 100 ms {sum(x < 0.1 for x in d)}; F2 median {np.median(f):.0f} Hz, 2000-3000 Hz {sum(2000 <= x <= 3000 for x in f)}, under 1800 Hz {sum(x < 1800 for x in f)}")
    print(f"{cut}: stressed vowel the longest in {stress[cut][1]}/{stress[cut][0]} words, the loudest in {stress[cut][2]}/{stress[cut][0]}")
