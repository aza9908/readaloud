# Speech evaluation

Scripts that measure the reading recogniser on Bookser's own material. Everything runs in GitHub
Actions (`.github/workflows/word-bench.yml`, `engine-latency.yml`, `asr-bench.yml`) on 4-core
runners; the model is downloaded by `npm ci --prefix speech`. The numbers below are from runs of
4 December 2026 on the GigaAM Multilingual v2 int8 export the site runs today.

**ASR scorecard:** one fixed set of metrics for the production configuration of each language,
weekly and on demand, with a PASS/FAIL gate for any proposed change: `SCORECARD.md`,
`scorecard.mjs`, `scorecard-gate.mjs`, `.github/workflows/asr-scorecard.yml`. Latest numbers:
`scorecard/latest.md`.

| Script | What it measures |
| --- | --- |
| `word-cases.mjs` | Builds the word benchmark: every book word said alone (two Piper voices, child-like pitch shifts), the same word after the previous page word (as `readingAudio.keepContext` sends it), wrong words one letter away, random words, truncated words, noise. |
| `production-words.cjs` | Decodes the cases with `speech/model.js`: `greedy` (the old decoder), `beam2` (modified_beam_search, 2 paths, no text), `hot2:S` (beam + the page words as hotwords, total bonus S per word), `only:S` (only the target and the word before it). Also times 1 s / 2 s / 4 s windows with 1 and 4 threads. |
| `word-score.mjs` | Acceptance (the cursor's exact match) and false acceptance per variant, with an optional guard on the model's token log-probabilities. |
| `engine-sim.mjs` | Replays book sentences through the live engine (`ReadingAudio` → server decode → `VerifiedReadingCursor`) on a simulated clock: words credited, pages finished, how long after a word ends the cursor moves. |
| `asr-bench.py`, `tts-reading.mjs`, `reading-prepare.py`, `fleurs.py` | `tts-reading.mjs` speaks book sentences (RU, KK, EN) for the simulator and the word benchmark. Model comparison (FLEURS, book sentences, single words) across GigaAM v2/v3/v4 and others. Result: GigaAM Multilingual v2 stays the best choice for RU + KK. |
| `ctc-verify-bench.py` | Exploration: CTC forced alignment of the expected word as a second check. Not wired into production. |

## Text-aware decoding (hotwords): what was measured

Idea: the client sends the page words around the cursor (`expect`, the word before the cursor
and the next eleven); the server decodes with `modified_beam_search` and those words as per-stream
sherpa-onnx hotwords (`speech/hotwords.js`).

### Finding 1: hotwords can only bias a word that follows another word

GigaAM's vocabulary keeps the word boundary as a standalone `▁` token which the model emits only
*between* words, never before the first word of a window (`SPELLED 0/48`: not one correctly heard
isolated word started with `▁`). sherpa-onnx 2.0.3 accepts pre-tokenised hotwords only when the
phrase starts with `▁` (`utils.cc EncodeHotwords`), and its Aho-Corasick graph has no entry that
starts mid-phrase. So a word said alone after a long pause is decoded exactly as before; a word
that follows another word (which is what the app sends for word-by-word reading, because the
previous word's audio is prepended) can be biased.

### Finding 2: the cost is per graph, not per phrase

`ContextGraph::Build` gives a shared trie node the maximum per-token score of all phrases, so the
`▁` node carries the full bonus and enters the top-k at almost every frame, and the NeMo beam
decoder switches its same-frame early stop off whenever a context graph exists
(`can_gain = ... || context_graphs[b] != nullptr`). One hotword costs the same as ten. Decode time
of a 2 s window with 1 thread (production runs one thread per decode), medians over 8 windows,
same runner (RU run of 4 Dec, 08:30 UTC):

| Variant | 1 s | 2 s | 4 s | vs greedy (2 s) |
| --- | --- | --- | --- | --- |
| greedy (before) | 137 ms | 212 ms | 334 ms | |
| beam, 2 paths | 137 ms | 223 ms | 350 ms | +5 % |
| beam, 4 paths | 156 ms | 254 ms | 395 ms | +20 % |
| beam 2 paths + hotwords (shipped) | 172 ms | 299 ms | 481 ms | +41 % |
| beam 4 paths + hotwords | 228 ms | 410 ms | 671 ms | +93 % |

The +20 % latency bar is therefore not met by any setting that actually biases the decoder; two
paths is the cheapest one that does. On the VPS greedy takes 0.22–0.26 s for a 2 s window, so the
shipped setting is about 0.30–0.36 s. With 4 threads per decode the beam variants get slower,
not faster (small per-step ops), so one thread per decode stays.

### Single words (word benchmark, 120 book words per language, every second case, 4 Dec 2026)

Columns: *alone* = a word said alone is credited by the cursor's exact match; *after a word* =
the same word after the previous page word (what the app sends while a child reads word by word)
is credited; *FA* = a different sound (near word, random word, truncation, noise) credited as the
target, over all negatives; *near, after a word* = a one-letter-off word after a page word credited
as the target (the price of the bias; RU only, the KK sample had none in this run).

RU (1102 decoded cases)

| Variant | alone | after a word | FA | near, after a word |
| --- | --- | --- | --- | --- |
| greedy (before) | 66.1 % | 62.5 % | 3.7 % | 4.8 % |
| beam 2 paths | 68.4 % | 63.3 % | 3.7 % | 5.6 % |
| **beam 2 + hotwords 3 (shipped)** | 69.3 % | **79.2 %** | 3.9 % | 7.2 % |
| beam 2 + hotwords 1.5 | 69.3 % | 68.3 % | 3.9 % | 7.2 % |
| only the target biased | 69.3 % | 77.5 % | 3.9 % | 7.2 % |

KK (1143 decoded cases)

| Variant | alone | after a word | FA | near, after a word |
| --- | --- | --- | --- | --- |
| greedy (before) | 66.1 % | 66.7 % | 7.6 % | – |
| beam 2 paths | 64.2 % | 66.7 % | 7.7 % | – |
| **beam 2 + hotwords 3 (shipped)** | 64.2 % | **81.7 %** | 7.6 % | – |
| beam 2 + hotwords 1.5 | 63.9 % | 76.7 % | 7.4 % | – |
| only the target biased | 64.2 % | 80.8 % | 7.4 % | – |

EN (1741 decoded cases, 200 book words, 7 Dec 2026; one Piper voice, lessac, with child-like
pitch shifts: the other English voices on Hugging Face need a newer Piper than the pinned one)

| Variant | alone | after a word | FA | near, after a word |
| --- | --- | --- | --- | --- |
| greedy | 62.2 % | 68.0 % | 6.8 % | 3.0 % |
| beam 2 paths | 64.0 % | 68.0 % | 6.9 % | 3.6 % |
| **beam 2 + hotwords 3 (shipped)** | 64.0 % | **82.0 %** | 6.8 % | 6.6 % |
| beam 2 + hotwords 1.5 | 64.4 % | 75.5 % | 6.9 % | 5.4 % |
| beam 2 + hotwords 4.5 | 63.8 % | 85.5 % | 6.5 % | 9.0 % |

English behaves like Russian and Kazakh: the bias lifts a word read after another word from 68 %
to 82 % with overall false acceptance unchanged; the price is again in near words after a page
word (3.0 → 6.6 %). GigaAM's tokens.txt has 914 lowercase Latin pieces, none uppercase, and a "'"
piece, so `hotwords.js` spells "don't" both as `don ' t` and as `dont`. Most English misses alone
are a sound away («chelf» for «shelf», «toll» for «tall», «ear» for «your»).

So the 80 % bar is reached for a word that follows another word (KK 81.7 %, RU 79.2 %), with
false acceptance within 0.3 points of the old decoder overall (the KK FA baseline of 7.6 % is
the model's own: most of it is synthetic near words the TTS cannot say distinctly). A word said
alone after a long pause stays where it was (64–69 %), for the reason in finding 1; the misses are
mostly one letter off («воку» for «волку», «затрещал» for «затрещала», «балых» for «балық»,
«тапқан» for «тапқанын»), which is where a second check has to act: CTC verification of the
expected word (`ctc-verify-bench.py`) or a tolerant match at the cursor. A confidence guard on
the model's token log-probabilities changes nothing (the sweep is in the workflow log).

### Pages (engine simulator, 24 book sentences per language, VPS decode scale)

`wordCredit` = share of page words credited, `pages` = pages finished without a stall,
`lag` = median seconds between the end of a word and its credit.

| Language, pacing | greedy (before) | beam 2 paths | beam 2 + hotwords 3 |
| --- | --- | --- | --- |
| KK, word by word | 68.0 % credit, 58 % pages, lag 1.10 s | 69.7 %, 63 %, 1.12 s | **72.5 %, 67 %, 1.23 s** |
| KK, fluent | 81.5 % credit, 67 % pages, lag 0.81 s | 81.5 %, 67 %, 0.81 s | **89.9 %, 79 %, 0.86 s** |
| RU, word by word | 51.7 % credit, 58 % pages, lag 1.41 s | 50.0 %, 54 %, 1.49 s | 54.1 %, 50 %, 1.43 s |
| RU, fluent | 84.9 % credit, 83 % pages, lag 0.62 s | 85.5 %, 88 %, 0.66 s | **89.0 %, 92 %, 0.84 s** |

English (7 Dec 2026, 24 sentences of the English books, Piper lessac, same settings):

| Language, pacing | greedy | beam 2 paths | beam 2 + hotwords 3 (shipped) |
| --- | --- | --- | --- |
| EN, word by word | 59.0 % credit, 58 % pages, lag 1.04 s | 58.0 %, 71 %, 1.05 s | **66.8 %, 67 %, 1.24 s** |
| EN, fluent | 83.9 % credit, 71 % pages, lag 0.63 s | 84.9 %, 75 %, 0.66 s | **94.6 %, 88 %, 0.78 s** |

Decode time of a 2 s English window on the GitHub runner (one thread): greedy 410 ms, beam 2 paths
470 ms, beam 2 + hotwords 717 ms. Short Latin pieces give each English word more spellings, so the
hotword graph costs more than in Russian (+75 % over greedy against +41 %); scaled to the VPS that
is about 0.4 s per 2 s window. The simulator's English decode mean with the shipped setting was
272 ms at the VPS scale.

Beam with 4 paths and hotwords gives the same credit at twice the decoder time (RU fluent lag
1.18 s), so production uses 2 paths. `BOOKSER_TEXT_AWARE=0` restores the greedy decoder,
`BOOKSER_TEXT_AWARE_LANGUAGES` limits the bias to some languages, `BOOKSER_HOTWORD_SCORE` and
`BOOKSER_BEAM_PATHS` change the operating point.

### Next steps the measurements point to

1. The first word of a window cannot be biased with sherpa-onnx 2.0.3 hotwords. Prepending the
   tail of the previous utterance on the server (it already holds the session's last window)
   would turn most "alone" cases into "after a word" cases; it needs the token timestamps shifted
   and the context tokens dropped before the answer goes back.
2. A second check for the word the cursor waits on when the hypothesis is one letter off:
   CTC forced alignment of the expected word (`ctc-verify-bench.py`) or a tolerant match in
   `verifiedReading.ts` for words the child has already failed once.
3. English reading now goes through this server too (`src/lib/readingEngine.ts`), with the
   same text-aware decoding; the device and browser engines are its fallback.
