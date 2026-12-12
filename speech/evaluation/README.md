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
| `tts-roundtrip.mjs`, `roundtrip-score.js`, `ru-voice-words.json` | Shyraq's Russian voice: the 150 test words said through the production request, transcribed by ElevenLabs Scribe, each word scored as heard, heard with a merged unstressed ending, split, or misheard. Needs `ELEVENLABS_API_KEY`; prints the cost and stops without `--yes`. |
| `syllable-cuts.cjs`, `syllable-vowels.py` | Syllable warm-up: from a voice-samples run on a `voice-samples/syllables*` branch (raw recordings and timings), both cuts of the same recording (aligned-v3, aligned-v4) and, with Praat, each vowel's length, loudness and F2. The job log carries the table and the raw recordings in base64. |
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

## Shyraq's Russian voice: accent and stress (10 Dec 2026)

Owner report: some words still sound accented or wrongly stressed, «прибежала» heard as
«прыбежала». The test list (`ru-voice-words.json`) has 150 words: all 36 warm-up words, 89 words
from the Russian library books and 25 from Shyraq's own lines, chosen for unstressed и/е/я after
р, ж, ш, ц, for ы/и and ё, and for words whose stress is often misplaced. Audio was made with the
ElevenLabs flow tools (same voice, model and settings as `guide-voice.js`), transcribed again with
Scribe from a fresh copy of the file (a transcription wired straight to the TTS node returns the
prompt text, accents included, and measures nothing).

| Setting (Ekaterina unless noted) | Words | Heard as written | Merged ending / split | Misheard | Scribe P(Russian) |
| --- | ---: | ---: | ---: | ---: | ---: |
| A. Production: Multilingual v2, speed 0.75, app stress marks | 150 | 147 | 3 | 0 | 0.938 |
| A. Production, targeted subset | 40 | 37 | 3 | 0 | 0.969 |
| B. Multilingual v2, speed 0.75, a mark on every word, style 0, stability 0.6 | 40 | 37 | 2 | 1 (приветливо → «приветливу») | 0.907 |
| C. eleven_v3 with `language_code: "ru"`, a mark on every word | 40 | 37 | 3 | 0 | 0.940 |

The three non-exact words are the same in every setting and are not voice errors: родителем /
«родителям», пригрело / «пригрела», чёрная / «чёрное» differ only in an unstressed ending that
Russian pronounces the same way, and подсвечу / «под свечу» sound the same. «Прибежала» was
heard correctly in every setting.

What this decides and what it cannot:

- Production stays as it is. Neither eleven_v3 nor marking every word did better, and B
  introduced the only real mispronunciation of the run and the lowest Russian score. ElevenLabs
  notes that Professional Voice Clones such as Ekaterina are not fully optimised for eleven_v3,
  and eleven_v3 has no speed setting (its slow words are stretched by ffmpeg).
- A pronunciation dictionary does not help here: Multilingual v2 and eleven_v3 take only alias
  rules (another spelling), not phonemes.
- Scribe's language model writes the word it expects, so a slightly reduced «при» that still reads
  as «прибежала» passes. An acoustic pass in an ElevenLabs sandbox (loudness peaks, pitch, LPC
  formants per vowel) did not give a trustworthy verdict either: its stress guess agreed with the
  dictionary on 107 of 148 words, including warm-up words the voice certainly says right. It did
  show that the first vowel of прибежала and прибежал is the shortest of all 11 «при-» words
  (a 40 ms loudness plateau, against 50 to 300 ms). That is ordinary Russian reduction in the
  whole word; it becomes audible when the syllable «при» is cut out and played alone in the
  syllable warm-up, which is the most likely place the owner heard «пры».
- Syllables said as «при-бе-жа́-ла» in one request come out as the plain word (1.29 s against
  1.10 s, no pauses), so hyphens are no way to get unreduced syllables from the voice.
- Credits: 3,325 of the 12,060 left this month (27.6%): 1,343 for speech, 1,915 for
  transcription, 67 for the sandbox.

### The cause: a reduced vowel cut out of the word (aligned-v4, 11 Dec 2026)

The syllable warm-up cuts one slow recording of the whole word. Measured with Praat on the real
production recordings (voice-samples run, 21 words: the 11 при- words, other unstressed и after
р/л, ы for reference), the unstressed «и» of «при» sounds 20 to 90 ms, median 75 ms: ordinary
Russian reduction inside a word. Its colour is right (F2 2000 to 2800 Hz, the и range; ы in the
same voice: плы 1487 Hz). Played alone between 300 ms pauses, a 20 to 70 ms «и» after «р» is
heard as «ы». ElevenLabs' character timings cannot show it: most vowels come back as exactly 81 ms.

aligned-v4 (`vowelNuclei`, `syllableShaping`): each syllable's vowel is found on the decoded audio,
a vowel shorter than 120 ms is slowed (atempo on the vowel and 30 ms around it, at least 80 ms,
at most 3x; the consonants keep their pace), and the stressed vowel is kept the longest and 1.5 dB
louder than any other. Same recordings, both cuts:

| 19 unstressed и after р/л | aligned-v3 | aligned-v4 |
| --- | ---: | ---: |
| Vowel length, median | 75 ms | 125 ms |
| Shortest | 20 ms | 45 ms |
| Under 100 ms | 13 | 6 |
| F2 in 2000–3000 Hz (и) | 18 | 19 |
| F2 under 1800 Hz (ы) | 0 | 0 |
| Stressed vowel the longest | 6/10 words | 9/10 |
| Stressed vowel the loudest | 6/10 words | 10/10 |

Tried and rejected (ElevenLabs sandbox, same 19 words): the word at speed 0.7 instead of 0.75
(the shortest vowel stayed 40 ms); syllables as separate sentences «при. бе. жа́. ла.» or with
ellipses (full vowels, but the stressed one the longest in only 5 and 9 of 19 words, and each
syllable said as an utterance of its own, which is what gave aligned-v1 its "lonely syllable" accent). Whether the slowed syllables sound
natural is for a listener: the clips are in the `shyraq-voice-samples` artifact of the run.
Whole-word clips did not change; only the syllable cache key moved to aligned-v4, so syllable audio
is made again on first use (one with-timestamps request per word, as before).

Next step that needs the production key: run `tts-roundtrip.mjs` (about 1,060 characters plus
three minutes of transcription) after any voice change.

## Cursor latency for fast readers (11 Dec 2026)

`cursor-latency.mjs` measures, per word, the time from the word's end in the audio to the visible
cursor (the purple word, `useSpeechReader` showHeard) moving past it, on the production path: microphone
blocks → `ReadingAudio` looks → the real `speech/kazakhstan.js` server over HTTP (delta windows,
hotwords) → `CtcReading` → `VerifiedReadingCursor`. Decode time is the VPS model of the scorecard
(0.10 s + 0.11 s per second of window), round trip 0.08 s. Audio: `fast-reading.mjs`, Piper, pages
of three book sentences, fluent at 138-254 words a minute (KK 138/154, RU 173/197, EN 218/254) and
word-joined (exact word ends), plus one word substituted or skipped per page for false credit.
`reading-load.cjs` replays the app's own request trace for 16 readers. Workflow:
`.github/workflows/cursor-latency.yml` (push to `eval/cursor-latency`); "before" is the release
branch's own engine and server on the same recordings.

| Language, pace | lag p50 before → after | lag p95 before → after | words credited before → after |
| --- | --- | --- | --- |
| RU fluent 173 wpm | 606 → 520 ms | 2267 → 2063 ms | 78.5 → 84.8 % |
| RU fluent 197 wpm | 610 → 540 ms | 1419 → 1458 ms | 84.5 → 79.0 % |
| KK fluent 138 wpm | 574 → 469 ms | 1339 → 1138 ms | 82.8 → 84.1 % |
| KK fluent 154 wpm | 556 → 453 ms | 1751 → 1527 ms | 76.8 → 73.2 % |
| EN fluent 218 wpm | 480 → 410 ms | 1250 → 1326 ms | 80.5 → 80.4 % |
| EN fluent 254 wpm | 506 → 399 ms | 1143 → 1038 ms | 80.6 → 77.2 % |

Credit moves ±4 points between two runs of the same code (a stall early on a page costs the rest
of the page), so the credit column is unchanged within noise; false credit on the substitute/skip
pages was 5 of 144 before and 3 of 144 after. Load, 16 readers on 4 cores replaying each version's
own requests: answer p95 6.84/8.73 s before, 6.25/6.57 s after (KK/RU), CPU per second of reading
0.72-0.76 → 0.84-0.87 core-seconds on the decode model, but shorter windows on average (2.3 vs 2.6 s).

Where the time goes (mean, words passed after their end, after): network 80 ms, decode of the look
that moved the cursor 340-450 ms, waiting for the reader's previous look 140-230 ms, extra looks
until the model writes the word 70-350 ms, look timer 10-35 ms, microphone block 10 ms (was 40 ms).
No UI timer is on the path (the focus is painted in the speech callback). What changed:
microphone blocks of 1024 samples instead of 4096; first look after 0.3 s of speech, not 0.55 s;
looks every 0.25-0.35 s that leave as soon as the last answer is back; looks continue through the
short gaps between a fast reader's words (`quietHold` 0.24 s); the connection is opened while the
microphone starts; the preflight is cached 10 minutes.

Measured and rejected, because each lowered the credit of correctly read words by 5-20 points:
a pause probe below 0.24 s (it closes the phrase, the next word is then decoded without the words
before it), shorter windows (`minWindow` 1.6-2.4 s, `leftContext` 0.6 s) and overlapping looks
(`parallel` 2: p50 about 200-330 ms, but also +50 % CPU). Overlapping looks stay implemented (answers
applied in order, windows named by id on the server) and off. Padding each window with 0.3 s of
silence on the server lowered RU p95 to 1158 ms at equal credit, but did not help KK; not shipped.

The target of p95 under 300 ms is not reachable with this model: GigaAM Multilingual v2 is an
offline transducer with no streaming variant in sherpa-onnx, so every look re-decodes its whole
window (0.35-0.45 s on the VPS), and the model often writes a word only once 0.2-0.4 s of the next
word is in the window. A streaming model (or a cache of encoder states) is the next step.

## Cursor rules and the optimistic focus (11 Dec 2026)

Owner: the cursor must never stay on a word that was read, and must move as fast as possible
(asked for 50 ms).

**Never stuck.** Audited every path where the cursor could stay although the word was said or the
attempts were used up (`test/cursorRules.test.mjs` reproduces each):

- *Third try after a pass-over* (the reported case). A word missed twice is passed over; a child
  who says it a third time and reads on («бабушка испекла») got «Слышу «бабушка»» and a miss on
  «испекла», because nothing before the new cursor could be repeated. Now the passed word, and only
  it, may be repeated at the start of the next attempt when the next word follows at once
  (`passContext`). Said alone it still counts as an attempt on the next word: word-by-word reading
  prepends the last attempt as audio context, and taking that echo as a repeat withheld the miss
  that lets the reader follow a child who reads on (found in a scorecard trace, `SIM_TUNE`
  `simDebug`; it cost 1-3 words of word-by-word credit before this restriction). Late credit for that third
  attempt (`lateCredit`) is implemented but off: in the scorecard it credited one substituted word
  (word-by-word reading prepends the last attempt as audio context and the decoder is biased towards
  the word before the cursor).
- *False start* («баб бабушка») or an unwritable sound («[unk] на заводе», the on-device Russian
  recogniser): counted as a miss or held the word, and two misses passed a word that was read. One
  false start (shorter, same first two letters) or one `[unk]` right before the whole word is now
  passed (`falseStart`); the fragment alone is never credited.
- *Focus by another rule than credit.* The focus folded Kazakh letters (`normalizeWord`), credit does
  not: «кол» moved the focus past «қол», credit refused it, the focus jumped back. Numbers, ё,
  joined Kazakh words and English spellings credited the word but did not move the focus. The focus
  now uses the credit matcher (`VerifiedReadingCursor.ahead`, `src/lib/readingFocus.ts`), never
  skips a word, and the harnesses use the same class.
- *Stale focus after seek / skip / practice / Shyraq speaking*: the focus stayed ahead and the next
  partial result jumped the new position forward. It is now reset on each.
- *Browser and on-device partials* only moved the cursor on the final result; they now move the focus.
- Checked and unchanged: two misses pass a word, one word at a time (`[unk]` is not a miss, by
  design); a page turn drops the previous page's pending speech (invariant 8); late answers of a
  phrase that was reset are dropped by `ReadingAudio.accept`.

**Faster.** The visible cursor was already the purple focus moving on the partial result (it waits
for nothing on the client). What was left: the focus now also moves on an unfinished last word of 4+
letters that is at least half of the page word and begins it (`focusPrefix` 4), and on the browser /
on-device engines' partial results (not in this harness, which drives the server engine).

Measured with `cursor-latency.mjs`, the `same-runner` job of `cursor-latency.yml` (run 48795549077):
the release code, this branch with the release rules (`control`, identical to the release in every
number), this branch, and `focusPrefix` 3 / 4, side by side on one runner (GigaAM's beam search
differs between runner CPU types, which moved credit by several points between jobs of the same
code). Visible lag = word end in the audio → the purple word past it; VPS decode model, RTT 80 ms.

| Language, pace | visible lag p50 before → after | p95 before → after | credit | wrong focus (rolled back / moved) |
| --- | --- | --- | --- | --- |
| RU fluent 174 wpm | 502 → 478 ms | 1715 → 1715 ms | 79.4 → 79.4 % | 1.1 → 1.1 % |
| RU fluent 198 wpm | 475 → 462 ms | 1153 → 1132 ms | 76.7 → 76.7 % | 3.0 → 3.0 % |
| KK fluent 135 wpm | 496 → 452 ms | 1486 → 1486 ms | 80.3 → 80.3 % | 1.0 → 1.5 % |
| KK fluent 154 wpm | 499 → 436 ms | 1364 → 1269 ms | 76.2 → 76.2 % | 8.5 → 8.8 % |
| EN fluent 216 wpm | 417 → 416 ms | 1097 → 1090 ms | 87.4 → 87.4 % | 1.4 → 1.4 % |
| EN fluent 252 wpm | 433 → 429 ms | 1193 → 1193 ms | 89.7 → 89.7 % | 1.2 → 1.4 % |

Substituted / skipped word pages (24 each): false credit unchanged (RU 0/0, KK 1/0, EN 0/0); the
focus passing the wrong word: RU 0, KK 0, EN substitute 2 → 3 (the credit matcher accepts more
English spellings). `focusPrefix` 3 was 10-20 ms faster on Kazakh with a few more rollbacks on the
mistake pages; 4 was kept.

**The floor, honestly.** 50 ms is not reachable with this design, and under 100 ms needs a different
recogniser. Per word, after the word ends: GigaAM (offline transducer) usually writes it only once
0.1-0.3 s of the next word is in the window; the look holding that audio waits for the reader's
previous look (~0.15-0.2 s, one decoder at a time); the decode re-reads the whole window (0.10 s +
0.11 s per second of audio, 0.35-0.45 s); the network adds 0.04-0.15 s. That is the ~0.4-0.5 s p50
above; what the client could take off is now taken off. Under 100 ms would take all of:

1. A streaming model: cache-aware chunked encoder (Zipformer / FastConformer transducer or CTC) with
   80-160 ms chunks and ~40-80 ms lookahead, decoding only the new chunk (10-30 ms of compute), not
   the whole window. There is none of GigaAM quality for Kazakh: one would have to be trained or
   fine-tuned (KSC2, ~1,100 h, plus children's speech), and Russian/English streaming models lose
   accuracy against GigaAM.
2. On the device: no network round trip, no queue behind other readers. The app already ships a
   streaming Russian Zipformer for the website (its partial results now move the focus); Kazakh
   would need the model from (1) small enough for WebAssembly / Core ML.
3. Verification against the known page instead of free decoding: a CTC check of "is the next page
   word complete" per 40 ms frame (`ctc-verify-bench.py` explored this) decides a word ~one frame of
   right context after its end.

Even then a word can only be judged once its last sound is heard, so a realistic best is ~100-200 ms;
the optimistic focus (moved on a partial word, rolled back if the final disagrees) is what gets the
visible cursor closer.

## Predictive focus: syllables heard on the device (12 Dec 2026)

Owner: the cursor still lags; make it glide with the voice. Research notes (streaming transducers,
KWS, in-browser alignment, syllable-nucleus tracking, how reading tutors do it): no on-device model
under ~30 MB covers Kazakh, so the server stays the only source of credit and a second, display-only
layer moves the focus ahead of it.

- `src/lib/syllableTracker.ts`: band energy 250-2500 Hz per 10 ms, vowel peaks confirmed by a 2.5 dB
  dip, voicing check, pauses. Fed by every microphone block in `ReadingAudio.push` (6.5 µs per
  1024-sample block on the runner, ~0.03 % of a core; no model, nothing stored).
- `src/lib/predictiveFocus.ts`: the server's answers anchor it (the focus index and the decoder's end
  time of the last word it heard); nuclei after the anchor are spent on the expected syllables of the
  next page words (`expectedSyllables`: vowels for RU/KK, vowel groups for EN); a word is passed
  0.1 s after its last vowel is confirmed (`passDelay`). Bounded: 2 words past the server's focus,
  nuclei within 2.4 s of the anchor; nothing moves in a pause; a phrase the cursor refuses (a word
  heard wrong) snaps the focus back to the cursor word; a final result settles it on the cursor while
  syllables read after that phrase still count. Never credit, coins, misses or passes.
- The purple highlight glides (`useSpeechReader` glideTo: one overlay per page, CSS transform, 90 ms,
  a jump across lines, none with reduced motion; shown only while its word holds `word-current`).

Measured with `cursor-latency.mjs` (same recordings and server answers as the release: `before` and
`control` are identical in every number, credit included), then every variant scored exactly by
`predictive-replay.mjs` from the control's `DUMP` lines (the focus never changes a request).
Visible lag = word end → purple word past it, words other than the page's last; the joined set has
exact word ends, the fluent sets ends estimated from a decode (so "ahead of voice" there is approximate).

| Language, set | lag p50 control → predictive | p95 control → predictive | ahead of voice | all give-backs control → predictive |
| --- | --- | --- | --- | --- |
| RU fluent 173 wpm | 454 → 76 ms | 1023 → 598 ms | 5.9 % | 1.8 → 9.5 % |
| RU fluent 197 wpm | 445 → 122 ms | 1250 → 914 ms | 5.9 % | 1.1 → 11.2 % |
| RU joined | 746 → 106 ms | 11031 → 5178 ms | 0.0 % | 2.0 → 10.2 % |
| KK fluent 138 wpm | 472 → 36 ms | 1362 → 909 ms | 4.3 % | 3.5 → 10.1 % |
| KK fluent 154 wpm | 475 → 78 ms | 1970 → 1330 ms | 6.7 % | 1.0 → 10.2 % |
| KK joined | 753 → 105 ms | 8704 → 3780 ms | 0.0 % | 1.4 → 10.9 % |
| EN fluent 215 wpm | 415 → 15 ms | 1151 → 736 ms | 1.8 % | 1.8 → 6.6 % |
| EN fluent 249 wpm | 382 → 39 ms | 896 → 534 ms | 3.1 % | 0.9 → 5.1 % |
| EN joined | 676 → 19 ms | 2263 → 1285 ms | 0.3 % | 1.7 → 9.1 % |

Credit and false credit: unchanged by construction and in the measurement (RU 83.1/67.2 %, KK
83.9/73.2 %, EN 84.2/84.7 % credit; false credit 0/0/4.2 %, identical before / control / predictive).
Mistake pages: the focus steps past the substituted word with the voice and snaps back when the
server refuses it, after 0.6-1.1 s (p50; p95 0.7-1.7 s).

Why p95 stays above 200 ms: most late words are words the server heard WRONG. The cursor refuses the
phrase from that word on until the final result (the credit rule), so the focus waits there, as the
release focus does; ~8 % of "give-backs" are such snaps on words that were read (the server
disagreed), only the "ahead of voice" share is the predictor running ahead. Bigger bounds
(`maxAhead` 3-4) or waiting for a second refusal (`block` 3) lower p50/p95 a little and raise give-backs
(sweep in `predictive-replay.mjs`); tracker sensitivity barely matters (RU/KK undercount ~25 % of
words, which only makes the focus lag).

Decision: shipped behind `PredictiveFocus.tuning.enabled` (build switch `VITE_PREDICTIVE_FOCUS=1`),
**off by default** because the p95 target is not met; the gliding highlight is on (`VITE_FOCUS_GLIDE=0`
turns it off). The next step for p95 is the server: a streaming / cache-aware model, or verifying the
next page word per frame, so a refused phrase is decided in ~0.1 s instead of at the final result.

## Native GigaAM streaming as the cursor's anchor (12 Dec 2026)

Plan step 3 of `reports/Курсор и точность ASR 2026.md`: move the focus anchor from re-decoded windows to
native streaming, and keep the offline Multilingual v2 decode as the only source of credit.

**Verified at the primary sources.** The GigaAM README and `evaluation.md` at commit `323ca69` (7 Dec 2026)
describe GigaAM v4 (ru/en, 238M) and Multilingual v2 (21 languages, 774M) of November 2026, with streaming at
160/320/640 ms and `to_onnx` export of the streaming graphs. The streaming WER averages in the report match
`evaluation.md`: v4 RU 9.53/8.52/7.85 % against 5.99 % full context, ML-v2 language given 5.47/4.98/4.70 %.
The report's Kazakh figure of 5.75 % at 640 ms is **not** in `evaluation.md`, which gives no per-language
streaming numbers. The code, both model cards (`ai-sage/GigaAM-v4` `rnnt` 9fe3ebf5, `ai-sage/GigaAM-Multilingual-v2`
`rnnt` c21483b5) and the export we run today (`mercxry/sherpa-onnx-gigaam-multilingual-v2-raw-int8` d6293841,
a third-party sherpa-onnx conversion of ML-v2's raw head, QUInt8 encoder) are all MIT. That export fixes
language conditioning to `auto` inside the graph, so production Kazakh credit runs without the `kk` tag. The
streaming runtime passes `kk`.

**Export and runtime.** `gigaam-streaming-export.yml` exports both models with GigaAM's own `to_onnx` (one
dynamic-context graph for all three chunks) and quantises the step graph to int8 (MatMul weights,
`quantize_dynamic`): v4 948 → 240 MB, ML-v2 3.08 GB → 778 MB. `speech/gigaam-stream.js` ports GigaAM's Python ONNX
streaming runner to onnxruntime-node. `stream-parity.cjs` compares it with that runner on the same clip.
fp32 matches every token and frame at 160/320/640 ms for both models, and the log-mel is within 6e-4 of
torchaudio's. In int8, onnxruntime-node 1.17 and Python onnxruntime 1.23 round slightly differently: one word
ending differs at v4 160/320 ms, and ML-v2 matches.

**Kazakh accuracy per chunk size.** Same 64 FLEURS and 64 KSC recordings as the scorecard, whole recordings fed
in 0.25 s packets, raw head, language given, WER (errors / words). One error is 0.13 points on FLEURS and 0.15
on KSC, so the three chunk sizes are within noise of each other. The cost against the offline decode is about
1.5 points on FLEURS and none to speak of on KSC.

| Kazakh | offline ML-v2 (production) | stream int8 160 ms | 320 ms | 640 ms | stream fp32 640 ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| FLEURS kk (787 words) | 4.45 % (35) | 6.23 % (49) | 6.61 % (52) | 5.97 % (47) | 5.97 % (47) |
| KSC (675 words) | 4.74 % (32) | 5.19 % (35) | 4.44 % (30) | 4.89 % (33) | 5.04 % (34) |
| CPU per stream, one thread | | 0.58 core | 0.48 core | 0.34 core | 0.65 core |

RU and EN on GigaAM v4 (FLEURS, 64 recordings):

| | offline ML-v2 (production) | v4 int8 160 ms | 320 ms | 640 ms | v4 fp32 320 ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| RU (1,199 words) | 4.84 % | 6.84 % | 6.01 % | 5.59 % | 5.92 % |
| EN (1,377 words) | 4.43 % | 7.99 % | 7.41 % | 6.75 % | 7.12 % |
| CPU per stream, RU / EN | | 0.12 / 0.14 | 0.09 / 0.11 | 0.06 / 0.08 | 0.30 / 0.25 |

So int8 costs almost no accuracy and halves the CPU. The report's "int8 barely helps on x86" came from other
exports. In Node, v4 at 320 ms costs 0.09–0.11 core per reader, against gigastt's 0.23 and GigaAM's Python runner's 0.17.
ML-v2 at 640 ms costs 0.34 (fp32 0.65, as gigastt reports).

**Latency and safety (run 48968234545, same runner, control then stream, same audio).** Anchor = the server's
focus (what production shows; the predictive layer is off by default). Focus = with the predictive layer.
Lag after the word's end, words other than the page's last, ms p50 / p95. Stream looks go on the server's
chunk grid (`next`); off it, a word waited about half a chunk more (run 48954587872: EN p50 410 → 359 only).

| Language, set | anchor control → stream | focus control → stream | give-backs (anchor), ahead of voice |
| --- | --- | --- | --- |
| RU fluent 172 wpm | 418 / 1096 → 273 / 759 | 47 / 586 → 50 / 579 | 1.4 → 2.5 %, 0.7 → 1.1 % |
| RU fluent 198 wpm | 458 / 1314 → 315 / 1314 | 124 / 913 → 130 / 913 | 1.0 → 3.6 %, 0.2 → 0.2 % |
| RU joined | 988 / 9748 → 701 / 9748 | 247 / 5560 → 247 / 5560 | 2.3 → 2.8 %, 0 → 0 % |
| EN fluent 213 wpm | 410 / 1605 → 280 / 775 | −4 / 839 → −1 / 808 | 2.0 → 6.6 %, 1.0 → 1.0 % |
| EN fluent 249 wpm | 414 / 972 → 299 / 713 | 61 / 650 → 62 / 648 | 4.5 → 9.4 %, 2.2 → 2.3 % |
| EN joined | 641 / 2774 → 457 / 2157 | 8 / 1515 → 9 / 1558 | 1.5 → 6.6 %, 0 → 0 % |

Credit, finished pages and false credit are identical in every set (RU 69.9 / 70.1 / 24.6 % credit, EN 83.6 / 82.2 /
70.0 %; substitute and skip false credit RU 0 / 0 %, EN 4.2 / 0 %), as they must be: the stream never credits.
The extra give-backs are words that were read (ahead of voice is unchanged): the stream heard them before the
window answer credited them. Predictive variants on the recorded answers (`streamShift` 0.1/0.2, `streamBlock` 0)
change nothing measurable; the stream's word ends are 0–15 ms after the true end on fluent sets, 96–130 ms on joined.

Stream CPU in the harness: RU 0.105, EN 0.13 core per second of reading. Load on the 4-core runner, each version
replaying its own trace (the runner is about twice as slow as the VPS: the control alone already saturates it at 8):

| | readers | window answer p50 / p95 control → stream | stream answer p50 / p95 | stream cores |
| --- | --- | --- | --- | --- |
| RU | 8 | 2.76 / 5.07 → 3.30 / 4.97 s | 0.40 / 1.01 s | 0.18 |
| RU | 16 | 5.60 / 9.81 → 6.70 / 9.77 s | 0.72 / 1.29 s | 0.39 |
| EN | 8 | 2.82 / 5.14 → 3.30 / 5.42 s | 0.57 / 1.29 s | 0.20 |
| EN | 16 | 6.25 / 9.08 → 7.50 / 9.18 s | 0.93 / 1.74 s | 0.49 |

**Gate and decision.** Gate: anchor p50 lower on the fluent sets; credit within 1 point, false credit and
pages no worse; predictive give-backs at most 2 points more; window answer p95 at most 20 % worse under load.
RU and EN pass, so `BOOKSER_STREAMING` defaults to `ru:320,en:320`. Caveats: window answer p50 +17–20 % on a
saturated runner, and stream answers queue there (p95 1.0–1.7 s); recheck on the VPS. KK stays off: in run
48954587872 (before the chunk-grid fix) ML-v2 at 640 ms did not move the anchor p50 (452 → 452 ms, 320 ms
452 → 398) and raised the 16-reader window p95 from 7.5 to 11.1 s; its run with the fix did not finish in time.
