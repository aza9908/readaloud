# Speech evaluation

Scripts that measure the reading recogniser on Bookser's own material. Everything runs in GitHub
Actions (`.github/workflows/word-bench.yml`, `engine-latency.yml`, `asr-bench.yml`) on 4-core
runners; the model is downloaded by `npm ci --prefix speech`. The numbers below are from runs of
4 December 2026 on the GigaAM Multilingual v2 int8 export the site runs today.

| Script | What it measures |
| --- | --- |
| `word-cases.mjs` | Builds the word benchmark: every book word said alone (two Piper voices, child-like pitch shifts), the same word after the previous page word (as `readingAudio.keepContext` sends it), wrong words one letter away, random words, truncated words, noise. |
| `production-words.cjs` | Decodes the cases with `speech/model.js`: `greedy` (the old decoder), `beam2` (modified_beam_search, 2 paths, no text), `hot2:S` (beam + the page words as hotwords, total bonus S per word), `only:S` (only the target and the word before it). Also times 1 s / 2 s / 4 s windows with 1 and 4 threads. |
| `word-score.mjs` | Acceptance (the cursor's exact match) and false acceptance per variant, with an optional guard on the model's token log-probabilities. |
| `engine-sim.mjs` | Replays book sentences through the live engine (`ReadingAudio` → server decode → `VerifiedReadingCursor`) on a simulated clock: words credited, pages finished, how long after a word ends the cursor moves. |
| `asr-bench.py`, `tts-reading.mjs`, `reading-prepare.py`, `fleurs.py` | `tts-reading.mjs` speaks book sentences (RU, KK, EN) for the simulator and the word benchmark. Model comparison (FLEURS, book sentences, single words) across GigaAM v2/v3/v4 and others. Result: GigaAM Multilingual v2 stays the best choice for RU + KK. |
| `ctc-verify-bench.py` | Exploration (Python, onnx-asr): CTC forced alignment of the expected word as a second check. The production version is `speech/verify.js` + `speech/ctc-model.js`. |
| `production-words.cjs` with `BENCH_SET=levers` (`second-opinion.yml`) | The levers of 7 December through the production `recognizeReading`: context before the first word of a window, pitch normalisation, the CTC second opinion and a few guards; `word-score.mjs` derives F0 triggers and thresholds offline from the same decodes. |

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

## First word, second opinion, child voices (7 December 2026)

Three levers aimed at the word said alone (64–70 % before), each behind a server switch and
measured on the word benchmark through the production `recognizeReading`
(`second-opinion.yml`, 120 book words per language, every second case, all variants decoded on the
same cases in one run; numbers move by a few points between runs because Piper speaks a little
differently each time, so only rows of the same run are compared). *alone* = a word said alone
is credited, *after a word* = credited after the previous page word, *FA* = a different sound
credited as the target over all negatives said alone (near words, random words, truncations, noise),
*near* = the one-letter-off words among them.

### Lever 1: context before the first word (`BOOKSER_FIRST_WORD_CONTEXT`)

The server puts a short piece of speech before a window that starts with a word (the app says
so with `lead`), so the first real word follows a `▁` and the page hotwords can bias it; the
prepended words are dropped from the answer by their timestamps and the rest are shifted back
(`speech/context.js`). Sources: `session` = the end of the last word this reading session heard
(memory only, frozen when an utterance begins, gone after 30 s), `voice` = a fixed word spoken
once by the server's Piper voice (`speech/context-voice.js`).

| RU | alone | after a word | FA | near |
| --- | --- | --- | --- | --- |
| shipped decoder (before) | 64.6 % | 76.7 % | 3.9 % | 7.8 % |
| + session tail 0.9 s | 82.9 % | 76.7 % | 11.1 % | 22.1 % |
| + session tail 0.45 s | 81.2 % | 76.7 % | 10.0 % | 19.8 % |
| + session tail 0.45 s, bonus 2 on such windows | 79.4 % | 76.7 % | 9.0 % | 17.8 % |
| + Piper word | 78.0 % | 79.2 % | 8.0 % | 15.9 % |
| + Piper word, bonus 2 | 73.0 % | 73.3 % | 6.8 % | 13.6 % |

| KK | alone | after a word | FA | near |
| --- | --- | --- | --- | --- |
| shipped decoder (before) | 70.0 % | 84.2 % | 6.7 % | 10.5 % |
| + session tail 0.9 s | 83.5 % | 84.2 % | 11.5 % | 17.2 % |
| + session tail 0.45 s | 81.8 % | 84.2 % | 10.3 % | 15.0 % |
| + session tail 0.45 s, bonus 2 on such windows | 80.4 % | 84.2 % | 9.2 % | 13.7 % |
| + Piper word | 81.0 % | 86.7 % | 11.5 % | 17.6 % |
| + Piper word, bonus 2 | 78.5 % | 82.5 % | 9.8 % | 15.2 % |

| EN (one voice, lessac) | alone | after a word | FA | near |
| --- | --- | --- | --- | --- |
| shipped decoder (before) | 63.6 % | 85.0 % | 4.0 % | 6.8 % |
| + session tail 0.9 s | 81.3 % | 85.0 % | 8.9 % | 15.0 % |
| + session tail 0.45 s | 77.8 % | 85.0 % | 8.4 % | 14.2 % |
| + session tail 0.45 s, bonus 2 on such windows | 76.0 % | 85.0 % | 7.7 % | 13.0 % |
| + Piper word (Kazakh voice saying «вот») | 68.4 % | 83.3 % | 8.1 % | 13.6 % |

English (separate run of the same day) behaves the same way: +14 points alone with the tail, +4.4
points of false acceptance.

The first word now gets the bias: a word said alone reaches 78–83 % in both languages (child-like
voices too: RU 93 %, KK 82 % with the 0.9 s tail). The price is the same as for a word after a
word, but larger: near words said alone are pulled to the page word (RU near 7.8 → 19.8 %, KK
10.5 → 15.0 %), so overall false acceptance rises by 2.5–7 points, more than the 1-point bar set
for this lever. Two guards were tried on the same decodes and dropped: refusing a first word whose
own token probability is low (the decoder is as sure of the pulled near words as of the right
ones; at p ≥ 0.6 the gain is gone before the FA is back), and a CTC veto (below). So the switch
stays off by default; `BOOKSER_FIRST_WORD_CONTEXT=session,voice` turns it on, with
`BOOKSER_CONTEXT_HOTWORD_SCORE=2` as the milder setting. The session tail is cut to 0.45 s: nearly
the credit of 0.9 s at about half the extra decode time.

### Lever 2: second opinion on a near miss at the cursor (`BOOKSER_SECOND_OPINION`)

When the word heard at the cursor's place (`at`, sent by the app) is a near miss of the expected
word (edit distance 1–2 for 4+ letters, or same first letter and similar length), its audio is
checked with GigaAM Multilingual CTC (220M int8, MIT, letters of ru/kk/en; GigaAM v3 log-mel
features in JS, checked against onnx-asr to 4e-6): the expected word forced onto the frames with
free stretches around it against the model's own best path, as a loss per letter; a verified word
is respelled as the page word so the cursor credits it (`speech/verify.js`, `speech/ctc-model.js`).

| Variant (one run, 7 Dec) | RU alone | RU FA | KK alone | KK FA |
| --- | --- | --- | --- | --- |
| shipped decoder (before) | 64.9 % | 4.5 % | 63.9 % | 7.3 % |
| + second opinion, loss ≤ 0.03 per letter, target fits at least as well as the heard word | 68.1 % | 7.6 % | 70.2 % | 10.6 % |
| + second opinion, loss ≤ 0.25, same | 69.0 % | 7.6 % | 70.8 % | 10.9 % |
| + second opinion, loss ≤ 0.6, same | 69.3 % | 8.2 % | 71.9 % | 11.5 % |
| + second opinion, loss ≤ 0.6, no comparison with the heard word | 73.3 % | 10.9 % | 74.9 % | 12.9 % |

A model-free tolerant match at the cursor (one edit away, 5+ letters) was scored on the decodes
of the lever 1 run: RU 64.6 → 73.6 % alone with FA 3.9 → 15.0 %, KK 70.0 → 76.6 % with FA
6.7 → 18.2 %.

Even at the strictest threshold the extra false acceptance is about 3 points (the bar was 2): on
these recordings the CTC model hears the expected word in many of the one-letter-off words too
(the loss of right words and of near words overlaps: median 0.70 against 1.53 per letter in RU,
and 10 % of near words cost nothing). Used the other way, as a veto on a first word heard exactly,
it removes right words as fast as wrong ones. It costs 40–60 ms per checked word (0.8–1.2 s of
audio, one thread) and +400 MB of resident memory (the server process went from 980 to 1383 MB
with the model loaded). So it stays off; `BOOKSER_SECOND_OPINION=on` (or `PER_LETTER[:MARGIN]`)
turns it on and makes `npm ci` install the model. The n-best fallback is not available: the
sherpa-onnx 2.0.3 Node result has only the best path.

### Lever 3: pitch normalisation for high voices (`BOOKSER_PITCH_NORMALIZE`)

The window's F0 is estimated on its voiced frames (autocorrelation, 30 frames at most, 2–7 ms);
above the trigger it is lowered by a few semitones before decoding, keeping its length (resample
plus WSOLA in JS, the inverse of how the child-like test voices were made; 2–3 ms). Measured
offline on the same decodes for every trigger (run of 7 Dec, 09:22):

| | RU alone | RU child-like | RU adult | KK alone | KK child-like | KK adult |
| --- | --- | --- | --- | --- | --- | --- |
| shipped decoder (before) | 70.1 % | 69.0 % | 77.2 % | 68.6 % | 61.8 % | 68.4 % |
| −3 semitones, always | 67.8 % | 71.4 % | 74.0 % | 53.2 % | 63.2 % | 51.0 % |
| −3, only above 250 Hz | 70.1 % | 69.0 % | 77.2 % | 68.6 % | 64.7 % | 67.5 % |
| −3 formant-kept (rubberband), above 250 Hz | 69.9 % | 69.0 % | 76.7 % | 68.9 % | 64.7 % | 68.0 % |
| −2, only above 200 Hz | 70.7 % | 73.8 % | 77.2 % | 63.6 % | 61.8 % | 61.7 % |

F0 of the test voices: RU child-like (male and female voices +4/+6 semitones) 158–206 Hz median,
KK child-like 282–311 Hz, the adult Kazakh woman 222 Hz. No trigger works for both: at 250 Hz
(where real children's voices are) Russian is untouched and Kazakh child-like words gain 2.9
points with adult words 0.4–0.9 lower; at 200 Hz the adult woman is shifted and Kazakh drops 5
points (adult words 7). Overall the gain is under the 2-point bar, so it stays off;
`BOOKSER_PITCH_NORMALIZE=auto[:SEMITONES[:HZ]]` (default 3 semitones above 235 Hz) turns it on.
English (child-like lessac 279–337 Hz, adult 225 Hz): −3 semitones always 63.6 → 60.4 %, above
250 Hz 60.9 % (formant-kept 60.9 %), so it hurts there too.

### Latency, load and pages

Decode of a 2 s window with one thread (as production), medians of 8 windows, same runner:
shipped decoder 572 ms (a slow runner; 299 ms on the runner of 4 Dec), with the Piper word
+22–24 %, with the 0.45 s session tail +28 %, with the 0.9 s tail +50 %. Scaled to the 4 Dec
runner that is about 0.37 s, 0.38 s and 0.45 s, so the 0.45 s tail stays within the 0.40 s
budget and the 0.9 s tail does not. Only windows that start with a word get the context; the
app's own windows after a credited word or with its previous-word context get none.

Load test (`load-test.yml`, the real server in one process, a 2.4 s Kazakh window per request,
4 decodes × 1 thread as in production), median answer time:

| Requests | 4 readers | 8 readers | 16 readers | RSS |
| --- | --- | --- | --- | --- |
| plain windows, release before this work | 0.58 s | 1.16 s | 2.34 s | |
| plain windows, this branch (no lever touches them) | 0.61 s | 1.23 s | 2.47 s | 1.03 GB |
| as the app sends them (session, page words, `at`), levers off | 0.75 s | 1.47 s | 2.96 s | 1.04 GB |
| + first-word context (session tail) on every request | 1.05 s | 2.11 s | 4.22 s | 1.06 GB |
| + second opinion on every request (each one a near miss) | 1.25 s | 1.89 s | 3.63 s | 1.41 GB |
| + pitch shift on every request | 0.75 s | 1.52 s | 3.04 s | 1.06 GB |
| all three on every request | 1.39 s | 2.25 s | 4.49 s | 1.48 GB |

With the levers off (the default) 16 readers answer within 6 % of the release, inside the 20 %
bar. The rows with a lever are the worst case (every request gets it); in reading only windows
that start a new utterance get the context, and only near misses at the cursor get a CTC check.
Even so the context alone would cost +43 % at 16 readers, another reason it stays a switch.

Pages (engine simulator, `engine-latency.yml`, 24 book sentences per language, one run, VPS decode
scale), word credit / pages finished / median lag:

| | RU word by word | RU fluent | KK word by word | KK fluent | EN word by word | EN fluent |
| --- | --- | --- | --- | --- | --- | --- |
| shipped decoder (levers off, the default) | 63.9 %, 54 %, 0.95 s | 89.8 %, 88 %, 0.55 s | 78.7 %, 79 %, 1.34 s | 82.8 %, 71 %, 0.97 s | 66.9 %, 67 %, 1.23 s | 91.0 %, 88 %, 0.76 s |
| + first-word context | 69.9 %, 58 %, 0.92 s | 89.8 %, 88 %, 0.58 s | 77.0 %, 79 %, 1.39 s | 82.8 %, 71 %, 1.10 s | 67.4 %, 58 %, 1.20 s | 89.3 %, 88 %, 0.94 s |
| + context, bonus 2 | 62.0 %, 50 %, 0.93 s | 89.8 %, 88 %, 0.58 s | 75.3 %, 75 %, 1.46 s | 82.2 %, 67 %, 1.11 s | 55.1 %, 58 %, 1.27 s | 79.2 %, 79 %, 0.94 s |
| + second opinion | 65.7 %, 58 %, 0.94 s | 89.8 %, 88 %, 0.55 s | 79.3 %, 79 %, 1.34 s | 82.8 %, 71 %, 0.94 s | 66.9 %, 67 %, 1.23 s | 91.0 %, 88 %, 0.76 s |
| + pitch normalisation | 63.3 %, 50 %, 0.97 s | 89.8 %, 88 %, 0.55 s | 78.7 %, 79 %, 1.34 s | 82.8 %, 71 %, 0.97 s | 68.0 %, 67 %, 1.23 s | 91.0 %, 88 %, 0.76 s |

On whole pages the context helps only Russian word-by-word reading (+6 points of credit) and
costs lag elsewhere (KK fluent +0.13 s, EN fluent +0.18 s); the second opinion and the pitch shift
move credit by about a point. Nothing here changes the decision to keep the three switches off.

### Summary: what was kept and what was dropped

| Lever | Alone, before → with it (RU / KK / EN) | FA change | Decision |
| --- | --- | --- | --- |
| Context before the first word (session tail 0.45 s, Piper word fallback) | 64.6 → 81.2 / 70.0 → 81.8 / 63.6 → 77.8 % | +6.1 / +3.6 / +4.4 | off by default (FA bar of +1 not met), `BOOKSER_FIRST_WORD_CONTEXT=session,voice` |
| CTC second opinion on a near miss | 64.9 → 68.1 / 63.9 → 70.2 % | +3.1 / +3.3 | off (bar of +2 not met, +400 MB), `BOOKSER_SECOND_OPINION=on` |
| Tolerant match at the cursor | 64.6 → 73.6 / 70.0 → 76.6 % | +11 / +11.5 | dropped, not in the code |
| Decoder-probability guard on the first word | gain lost before FA returns | | dropped, not in the code |
| Pitch normalisation above 250 Hz | 70.1 → 70.1 / 68.6 → 68.6–68.9 / 63.6 → 60.9 % | ±0.6 | off, `BOOKSER_PITCH_NORMALIZE=auto` |

The app-side protocol (`at`, `lead`) and the server code stay in, so any lever can be switched on
for a trial without a new release; with all switches off the server decodes exactly as before.

### Next steps the measurements point to

1. The false acceptance of the first-word bias is mostly synthetic near words. A consented set of
   real children's recordings (wrong words included) would show whether the +4–7 points hold for
   real speech; if they do not, `BOOKSER_FIRST_WORD_CONTEXT=session,voice` is the switch to try.
2. A better second opinion needs a verifier that is strong on isolated words (GigaAM ML CTC
   hears only 31 % of Kazakh single words exactly in `asr-bench`); the NVIDIA kk-ru FastConformer
   CTC branch (73.6 % single words) is the candidate, through the same `ctcScores`.
3. English reading goes through this server too (`src/lib/readingEngine.ts`), with the same
   text-aware decoding; the device and browser engines are its fallback.

## GOP accept (BOOKSER_GOP_ACCEPT), scored with the ASR scorecard (11 Dec 2026)

A near miss at the cursor is credited only when GigaAM Multilingual CTC scores the page word above
the heard spelling and every likely misreading of the page word (one letter changed, a consonant
dropped, a vowel slipped in; Russian unstressed-vowel pairs and final voicing pairs are not rivals),
each summed over all alignments inside its best stretch of frames (`speech/gop.js`). Off by default.

Margins come from public adult read speech, not from synthetic speech (`gop-calibrate.cjs`,
`gop-calibrate.yml`): FLEURS (CC BY 4.0) for ru, kk, en, plus the ISSAI KSC test sample (CC BY 4.0)
for kk, as recorded and raised 3 and 5 semitones. Share of true words the check would credit (hit)
and of misreadings it would credit (slip):

| Margin | ru hit / slip | kk hit / slip | en hit / slip |
| --- | --- | --- | --- |
| 2 (adult) | 66.0 / 0.0 | 63.2 / 0.0 | 24.1 / 0.2 |
| 3 (adult) | 47.3 / 0.0 | 49.6 / 0.0 | 14.7 / 0.0 |
| 3 (+3 semitones) | 36.7 / 0.0 | 40.6 / 0.0 | 9.4 / 0.0 |

Scorecard gate (control = the same branch with the switch off, same audio, run 48617865854):
margin 3 PASSES (accept +1.4 / +1.7 / +0.5, FA +0.5 / +0.9 / +0.5); margin 2 failed (RU FA +1.1).
The other levers of the research report failed the gate and were not kept: the veto direction of
the same test (no FA reduction, accept −0.8 / −3.1), the veto with the first-word context (FA +3 to
+4), and likely misreadings as weaker hotwords (no effect).
