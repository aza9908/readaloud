"""Vowel quality and length of Shyraq's syllables, from a voice-samples run (VOICE_SAMPLES=syllables).

    node speech/evaluation/syllable-cuts.cjs SAMPLES_DIR > cuts.json
    python3 speech/evaluation/syllable-vowels.py SAMPLES_DIR cuts.json

Needs numpy, librosa and praat-parselmouth. For every syllable: F2 of its vowel (Praat Burg, female
voice ceiling 5500 Hz, median over the middle half of the vowel as ElevenLabs timed it), its
loudness, and how long the vowel plays with the aligned-v3 and aligned-v4 cuts. и and ы differ
mainly in F2 (и high, ы low); the stressed vowels of the same words are the reference.
"""
import json, sys
import numpy as np, librosa, parselmouth

VOW_I_SOFT = set("рлсдтнмвбп")
dir_, cuts = sys.argv[1], json.load(open(sys.argv[2], encoding="utf8"))

rows = []
for word in cuts:
    if "syllables" not in word: continue
    y, sr = librosa.load(f"{dir_}/{word['raw']}", sr=22050, mono=True)
    snd = parselmouth.Sound(y.astype(np.float64), sampling_frequency=sr)
    formant = snd.to_formant_burg(time_step=0.005, max_number_of_formants=5, maximum_formant=5500)
    intensity = snd.to_intensity(minimum_pitch=120)
    for i, s in enumerate(word["syllables"]):
        v = s.get("vowel")
        if not v: continue
        a, b = v["start"], v["end"]
        mid_a, mid_b = a + (b - a) * 0.25, a + (b - a) * 0.75
        times = np.arange(mid_a, mid_b + 1e-9, 0.005) if mid_b > mid_a else np.array([(a + b) / 2])
        f2 = [formant.get_value_at_time(2, t) for t in times]
        f2 = [x for x in f2 if x == x]
        db = [intensity.get_value(t) for t in np.arange(a, b + 1e-9, 0.005)]
        db = [x for x in db if x == x]
        dur = max(0.0, b - a)
        rows.append(dict(word=word["word"], syl=s["text"].replace("́", ""), i=i, stressed=s["stressed"], letter=v["letter"], before=v["before"],
                         F2=float(np.median(f2)) if f2 else float("nan"), db=float(max(db)) if db else float("nan"),
                         v3=dur / s["tempoV3"], v4=dur / s["tempoV4"], tempo=s["tempoV4"]))

def kind(r):
    if r["letter"] == "ы" or (r["letter"] == "и" and r["before"] in "шжц"): return "ы (reference)"
    if r["letter"] == "и" and r["before"] in VOW_I_SOFT: return "и stressed (reference)" if r["stressed"] else "и unstressed"
    return None

print("| word | syllable | kind | F2 Hz | vowel ms v3 → v4 | tempo |")
print("| --- | --- | --- | ---: | ---: | ---: |")
groups = {}
for r in rows:
    k = kind(r)
    if not k: continue
    groups.setdefault(k, []).append(r)
    print(f"| {r['word']} | {r['syl']} | {k} | {r['F2']:.0f} | {1000 * r['v3']:.0f} → {1000 * r['v4']:.0f} | {r['tempo']} |")
print()
for k, g in groups.items():
    f2 = [r["F2"] for r in g if r["F2"] == r["F2"]]
    print(f"{k}: n={len(g)}, F2 median {np.median(f2):.0f} Hz (range {min(f2):.0f}-{max(f2):.0f}), "
          f"vowel median {1000 * np.median([r['v3'] for r in g]):.0f} → {1000 * np.median([r['v4'] for r in g]):.0f} ms, "
          f"shortest {1000 * min(r['v3'] for r in g):.0f} → {1000 * min(r['v4'] for r in g):.0f} ms")
for cut in ("v3", "v4"):
    longest = loudest = total = 0
    for word in {r["word"] for r in rows}:
        rs = [r for r in rows if r["word"] == word]
        if len(rs) < 2 or not any(r["stressed"] for r in rs): continue
        total += 1
        longest += int(max(rs, key=lambda r: r[cut])["stressed"])
        loudest += int(max(rs, key=lambda r: r["db"])["stressed"])
    print(f"{cut}: stressed vowel plays longest in {longest}/{total} words, loudest in {loudest}/{total}")
