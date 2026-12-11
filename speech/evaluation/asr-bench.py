"""Compare speech recognition models on what Bookser needs, with the same data and scoring.

Usage: asr-bench.py LANG FLEURS_DIR BOOK_DIR MODEL [MODEL ...]
  FLEURS_DIR: manifest.json + *.s16 (reading-prepare.py), adult read speech
  BOOK_DIR:   manifest.json (fluent-* rows) and isolated.json (single words) from tts-reading.mjs
Prints one JSON line per model: WER on FLEURS, WER on book sentences, single-word accuracy,
and decode time of a 2 s window. Models load through onnx-asr (int8 where available).
"""
import gc, json, re, statistics, sys, time
from pathlib import Path
import numpy as np
import onnx_asr

lang, fleurs_dir, book_dir, *models = sys.argv[1:]
fleurs_dir, book_dir = Path(fleurs_dir), Path(book_dir)

def load(path):
    return np.fromfile(path, dtype="<i2").astype(np.float32) / 32768

def words(text):
    text = text.lower().replace("ё", "е")
    return re.findall(r"[\w]+", text)

def edits(a, b):
    row = list(range(len(b) + 1))
    for i in range(1, len(a) + 1):
        nxt = [i]
        for j in range(1, len(b) + 1):
            nxt.append(min(row[j] + 1, nxt[j - 1] + 1, row[j - 1] + (a[i - 1] != b[j - 1])))
        row = nxt
    return row[-1]

def wer(pairs):
    errors = total = 0
    for ref, hyp in pairs:
        r, h = words(ref), words(hyp)
        errors += edits(r, h); total += len(r)
    return round(100 * errors / max(1, total), 2)

fleurs = json.loads((fleurs_dir / "manifest.json").read_text())
book = [row for row in json.loads((book_dir / "manifest.json").read_text()) if row.get("pacing") == "fluent"]
isolated = json.loads((book_dir / "isolated.json").read_text())

for name in models:
    started = time.time()
    if name.startswith("production:"):
        # Transcripts of the model the site runs today, made by production-transcribe.cjs.
        saved = json.loads(Path(name.split(":", 1)[1]).read_text())
        run = None
        texts = saved["texts"]
        fleurs_pairs = [(row["reference"], texts[str(fleurs_dir / row["path"])]) for row in fleurs]
        book_pairs = [(row["reference"], texts[str(book_dir / row["path"])]) for row in book]
        hits = sum(words(texts[str(book_dir / row["path"])]) == words(row["reference"]) for row in isolated)
        print("ASR " + json.dumps({
            "model": "production (gigaam-multilingual-v2 rnnt, sherpa-onnx)", "language": lang,
            "fleursWER": wer(fleurs_pairs), "bookWER": wer(book_pairs),
            "singleWordAccuracy": round(100 * hits / max(1, len(isolated)), 1), "singleWords": len(isolated),
            "decode2sMs": round(statistics.median(saved["decode2sMs"])),
            "examples": [h for _, h in book_pairs[:2]],
        }, ensure_ascii=False), flush=True)
        continue
    try:
        try:
            model = onnx_asr.load_model(name, quantization="int8")
        except Exception:
            model = onnx_asr.load_model(name)
    except Exception as error:
        print("ASR " + json.dumps({"model": name, "language": lang, "error": str(error)[:300]}), flush=True)
        continue
    run = lambda samples: model.recognize(samples, sample_rate=16000, **({"language": lang} if "whisper" in name or "canary" in name else {}))
    load_s = round(time.time() - started, 1)
    fleurs_pairs = [(row["reference"], run(load(fleurs_dir / (row["path"] + ".s16")))) for row in fleurs]
    book_pairs = [(row["reference"], run(load(book_dir / (row["path"] + ".s16")))) for row in book]
    hits = 0
    for row in isolated:
        heard = words(run(load(book_dir / (row["path"] + ".s16"))))
        hits += heard == words(row["reference"])
    times = []
    for row in fleurs[:12]:
        window = load(fleurs_dir / (row["path"] + ".s16"))[:32000]
        run(window)
        t = time.perf_counter(); run(window); times.append((time.perf_counter() - t) * 1000)
    print("ASR " + json.dumps({
        "model": name, "language": lang,
        "fleursWER": wer(fleurs_pairs), "bookWER": wer(book_pairs),
        "singleWordAccuracy": round(100 * hits / max(1, len(isolated)), 1), "singleWords": len(isolated),
        "decode2sMs": round(statistics.median(times)), "loadS": load_s,
        "examples": [h for _, h in book_pairs[:2]],
    }, ensure_ascii=False), flush=True)
    del model; gc.collect()
