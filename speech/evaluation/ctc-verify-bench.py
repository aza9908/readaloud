"""Text-aware verification, measured: how well does a CTC model tell "the expected page word was
said" from "something else was said"?

Usage: ctc-verify-bench.py LANG DIR PRODUCTION.json OUT.json MODEL [MODEL ...]
  DIR: cases.json, audio.json and *.s16 from word-cases.mjs
  PRODUCTION.json: free transcripts of the production model (production-words.cjs free)

For every case (target word, recording) and model it prints one "CTC {...}" line with
  g   the model's own free (greedy) transcript
  T   frames, Lb  log-likelihood of the best path
  e   the expected word forced onto the audio: V Viterbi log-likelihood, F forward (all
      alignments), pk the peak log-probability of each token of the best alignment, cp the
      strongest other token at the same frame
  h   the same V, F for what the production model heard, when that differs from the target
so that decision rules can be compared offline without running the models again.
Sub-word (BPE) vocabularies are handled by aligning over every segmentation of the word at once.
"""
import gc, json, math, statistics, sys, time
from pathlib import Path
import numpy as np
import onnx_asr
import onnxruntime as rt

lang, data_dir, production_file, out_file, *models = sys.argv[1:]
data_dir = Path(data_dir)
cases = json.loads((data_dir / "cases.json").read_text())
audio = json.loads((data_dir / "audio.json").read_text())
production = json.loads(Path(production_file).read_text())
NEG = -1e30


def load(path):
    return np.fromfile(data_dir / (path + ".s16"), dtype="<i2").astype(np.float32) / 32768


def norm(text):
    return "".join(c for c in text.lower().replace("ё", "е") if c.isalnum() or c == " ").split()


def log_softmax(x):
    m = x.max(axis=-1, keepdims=True)
    return x - m - np.log(np.exp(x - m).sum(axis=-1, keepdims=True))


class Scorer:
    def __init__(self, asr):
        self.asr = asr
        self.vocab = asr._vocab                      # id -> token text, word boundary as " "
        self.blank = asr._blank_idx
        self.ids = {}
        for index, token in self.vocab.items():
            if index != self.blank and not (token.startswith("<") and token.endswith(">")):
                self.ids.setdefault(token, index)
        self.longest = max(len(t) for t in self.ids)
        # Sub-word vocabularies mark the start of a word inside the piece (" ста" + "ру" + "ха").
        self.subword = sum(1 for t in self.ids if len(t.strip()) > 1) > 0.2 * len(self.ids)
        self.cased = any(t != t.lower() for t in self.ids) and any(t != t.upper() and t.lower() == t and t.strip().isalpha() for t in self.ids)

    def logprobs(self, samples):
        features, lens = self.asr._preprocessor(samples[None, :], np.array([len(samples)], dtype=np.int64))
        out, out_lens = self.asr._encode(features, lens)
        return log_softmax(out[0, : int(out_lens[0])].astype(np.float64))

    def text(self, words):
        return "".join(" " + w for w in words) if self.subword else " ".join(words)

    def greedy(self, lp):
        best = lp.argmax(axis=-1)
        pieces, previous = [], self.blank
        for k in best:
            if k != previous and k != self.blank:
                pieces.append(self.vocab[int(k)])
            previous = k
        return " ".join("".join(pieces).split())

    def edges(self, text):
        """Every vocabulary token that spells a stretch of the text: (from, to, token id)."""
        found = []
        for start in range(len(text)):
            for size in range(1, min(self.longest, len(text) - start) + 1):
                index = self.ids.get(text[start:start + size])
                if index is not None:
                    found.append((start, start + size, index))
        return found

    def force(self, lp, words):
        """Best alignment (Viterbi) and total likelihood (forward) of the words on these frames."""
        text = self.text(words)
        n = len(text)
        edges = self.edges(text)
        if not n or not edges:
            return None
        into = [[] for _ in range(n + 1)]
        for e, (_, to, _) in enumerate(edges):
            into[to].append(e)
        if not into[n]:
            return None
        E, T = len(edges), lp.shape[0]
        # Viterbi with back pointers; state e = token edge, state E + v = blank at position v.
        va = [NEG] * E; vb = [NEG] * (n + 1); vb[0] = 0.0
        fa = [NEG] * E; fb = [NEG] * (n + 1); fb[0] = 0.0
        back = []
        add = np.logaddexp
        for t in range(T):
            row = lp[t]
            blank = float(row[self.blank])
            na = [NEG] * E; nb = [NEG] * (n + 1); nfa = [NEG] * E; nfb = [NEG] * (n + 1)
            pointers = [0] * (E + n + 1)
            for e, (start, _, token) in enumerate(edges):
                best, source = va[e], e
                total = fa[e]
                if vb[start] > best: best, source = vb[start], E + start
                total = add(total, fb[start])
                for p in into[start]:
                    if edges[p][2] != token:
                        if va[p] > best: best, source = va[p], p
                        total = add(total, fa[p])
                score = float(row[token])
                na[e] = best + score; nfa[e] = total + score
                pointers[e] = source
            for v in range(n + 1):
                best, source = vb[v], E + v
                total = fb[v]
                for p in into[v]:
                    if va[p] > best: best, source = va[p], p
                    total = add(total, fa[p])
                nb[v] = best + blank; nfb[v] = total + blank
                pointers[E + v] = source
            va, vb, fa, fb = na, nb, nfa, nfb
            back.append(pointers)
        final, state = vb[n], E + n
        forward = fb[n]
        for p in into[n]:
            if va[p] > final: final, state = va[p], p
            forward = add(forward, fa[p])
        if final < -1e20:
            return None
        # Walk back: the frames of every token on the best path.
        spans = []
        for t in range(T - 1, -1, -1):
            if state < E:
                if spans and spans[-1][0] == state and spans[-1][1] == t + 1:
                    spans[-1][1] = t
                else:
                    spans.append([state, t, t])
            state = back[t][state]
        spans.reverse()
        peaks, rivals, frames, tokens = [], [], [], []
        for e, first, last in spans:
            token = edges[e][2]
            column = lp[first:last + 1, token]
            at = first + int(column.argmax())
            row = lp[at].copy()
            row[token] = NEG; row[self.blank] = NEG
            peaks.append(round(float(lp[at, token]), 2)); rivals.append(round(float(row.max()), 2))
            frames.append(at); tokens.append(self.vocab[token])
        return {"V": round(float(final), 2), "F": round(float(forward), 2), "pk": peaks, "cp": rivals, "fr": frames, "tk": tokens}


def options(threads=None):
    if threads is None:
        return {}
    so = rt.SessionOptions()
    so.intra_op_num_threads = threads
    so.inter_op_num_threads = 1
    return {"sess_options": so}


def open_model(name, threads=None):
    try:
        return onnx_asr.load_model(name, quantization="int8", **options(threads)), "int8"
    except Exception:
        return onnx_asr.load_model(name, **options(threads)), "float"


results = {}
for name in models:
    started = time.time()
    try:
        model, precision = open_model(name)
        scorer = Scorer(model.asr)
        scorer.logprobs(np.zeros(16000, dtype=np.float32))
    except Exception as error:
        print("CTCMODEL " + json.dumps({"model": name, "language": lang, "error": repr(error)[:400]}), flush=True)
        continue
    sample = [scorer.vocab[i] for i in sorted(scorer.vocab)[:60]]
    print("CTCMODEL " + json.dumps({
        "model": name, "language": lang, "class": type(model.asr).__name__, "precision": precision,
        "vocab": len(scorer.vocab), "blank": scorer.blank, "subword": scorer.subword, "cased": scorer.cased,
        "longestToken": scorer.longest, "subsampling": model.asr._subsampling_factor, "loadS": round(time.time() - started, 1),
        "tokens": sample}, ensure_ascii=False), flush=True)

    cache = {}
    def frames(path):
        if path not in cache:
            cache[path] = scorer.logprobs(load(path))
        return cache[path]

    rows = []
    hits = {}
    for case in cases:
        lp = frames(case["audio"])
        target = norm(case["target"])
        heard = norm(production.get(case["audio"], {}).get("t", ""))
        row = {"m": name, "i": case["id"], "g": scorer.greedy(lp), "T": int(lp.shape[0]), "Lb": round(float(lp.max(axis=-1).sum()), 2)}
        row["e"] = scorer.force(lp, target)
        if heard and heard != target:
            forced = scorer.force(lp, heard)
            row["h"] = forced and {"V": forced["V"], "F": forced["F"]}
        rows.append(row)
        print("CTC " + json.dumps(row, ensure_ascii=False, separators=(",", ":")), flush=True)
        key = case["cls"]
        exact = norm(row["g"]) == target
        hits.setdefault(key, [0, 0]); hits[key][0] += exact; hits[key][1] += 1
    results[name] = rows
    del model, scorer, cache; gc.collect()

    # Decode time with one thread, like the production speech service: a 2 s and a 1.2 s window.
    try:
        single, _ = open_model(name, threads=1)
        timer = Scorer(single.asr)
        speech = np.concatenate([load(row["path"]) for row in audio[:6]])
        timing = {}
        for seconds in (1.2, 2.0, 4.0):
            window = speech[: int(16000 * seconds)]
            timer.logprobs(window)
            times = []
            for _ in range(12):
                t = time.perf_counter(); timer.logprobs(window); times.append((time.perf_counter() - t) * 1000)
            timing[str(seconds)] = round(statistics.median(times))
        del single, timer; gc.collect()
    except Exception as error:
        timing = {"error": repr(error)[:200]}
    print("CTCSUMMARY " + json.dumps({
        "model": name, "language": lang, "greedyExact": {k: f"{v[0]}/{v[1]}" for k, v in hits.items()},
        "oneThreadMs": timing, "seconds": round(time.time() - started)}, ensure_ascii=False), flush=True)

Path(out_file).write_text(json.dumps(results, ensure_ascii=False))
