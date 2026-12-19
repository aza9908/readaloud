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

## Russian cursor stuck (12 Dec 2026)

Owner: «русский опять курсор застревает». `stuck-words.mjs` replays the answers the cursor got
(`DUMP` lines of `cursor-latency.mjs` / `engine-sim.mjs`) and lists every word the cursor sat on for
more than 1.5 s after it was read, or never passed, with what the server wrote there.
`.github/workflows/ru-stuck.yml` (push to `eval/ru-stuck`) builds Russian library pages of every age
band (`fast-reading.mjs FAST_BANDS=1`, normal / fast / faster pace, joined word clips and whole
sentences, Piper ruslan) plus the scorecard's own 24 sentences (word by word and fluent), and runs the
control rules and the candidate side by side on one runner (`ru-stuck-variants.json`).

**Root causes** (control rules, 170 stall episodes on 96 + 48 pages): the cursor fell behind and could
not catch up (the heard word was a later page word) 29 %; nothing written at the cursor word (`[unk]`,
or only the audio-context echo) 21 %; one- or two-letter words heard as another short sound or not at
all 18 %; the word heard wrong 17 %; one letter off 7 %; endings / ё 3 %; a word split in two 2 %;
hyphenated words 1 %. Numbers and abbreviations: none in these pages. 6–7 words shown with hyphens
are stuck at the share they have of all 6–7 words (28 % vs 29 %): the display is not a cause.
Hotwords and beam settings were left as they are (nothing pointed at them).

The mechanisms behind them, each a rule in `VerifiedReadingCursor.rules` (Russian pages only, except
`phraseRetry`):

- A fast reader's sentence is one phrase; a word heard wrong at the cursor charged nothing until the
  phrase's final result, so the cursor stayed while the reader went on, then needed two more phrases
  to pass that one word and fell further behind. `partialMiss`: a partial result with a wrong word at
  the cursor and two more words after it is the attempt (once per phrase).
- More than six words behind, nothing could find the reader again. `catchUp`: after a failed attempt,
  three page words heard exactly in a row (or the page's last two), found once in the next 40 words.
- A pass on a partial result made the next answer of the same phrase unreadable (it was replayed from
  the phrase start and could not pass the word again): «малину свернула» left the cursor on
  «свернула». `phraseRetry`: continue from the cursor with the words after those already taken.
- The next word was spent as the second miss («ним» heard «нет», then «был»): the cursor stood a word
  behind and refused every word after it. `readOn`: after a failed attempt (or an `[unk]` / echo-only
  answer at the word), the next page word heard exactly moves the cursor one word on.
- `tinyMiss`: a one- or two-letter word said on its own and heard as another short sound («А» as «да»,
  «с» as «yes») is passed after that one miss.
- `ruSounds`: Russian homophone spellings («учится» / «учиться», «-ого» as «-ова», «что» as «што»),
  both sides; also in `word-score.mjs`, so the word benchmark's false acceptance includes it.

Nothing is credited that was not heard exactly; the first omission or misreading still holds the page
once (the tested product rule). Following at once (`ruReadOn`: an omission, `misreadOn`: a word heard
wrong followed by the next word) was measured too and left OFF for the owner to decide (`follow` below).
Folding unstressed vowels or endings (о/а, е/и/я, «лиса» / «лисы») was not shipped: the word benchmark
counts exactly those pairs as near-word false accepts, and endings were 3 % of stuck words.

Live, same runner, control → candidate (follow) (`ru-stuck.yml`, VPS decode model):

| Russian set | credit | pages finished | never passed | stuck over 1.5 s | FA (substitute / skip) |
| --- | --- | --- | --- | --- | --- |
| library pages, joined, normal 102 wpm | 20.4 → 66.9 (69.9) % | 0 → 50 (58) % | 74.5 → 9.1 % | 79.9 → 19.1 % | 0 / 0 → 0 / 0 |
| joined, fast 128 wpm | 35.6 → 72.6 (73.9) % | 0 → 58 (67) % | 55.9 → 5.2 % | 63.5 → 13.4 % | |
| joined, faster 157 wpm | 24.3 → 68.4 (72.3) % | 0 → 42 (58) % | 71.1 → 15.8 % | 75.4 → 22.5 % | |
| fluent, normal 165 wpm | 94.9 → 97.6 % | 67 → 100 % | 4.2 → 0 % | 8.1 → 2.8 % | |
| fluent, fast 179 wpm | 80.6 → 95.1 % | 50 → 92 (100) % | 19.0 → 0 % | 20.6 → 1.8 % | |
| fluent, faster 204 wpm | 92.8 → 96.0 % | 67 → 100 % | 7.2 → 0 % | 8.0 → 0.9 % | |
| scorecard sentences, word by word | 55.6 → 65.6 (68.9) % | 58 → 67 % | | 36.1 → 32.8 % (stalls 2.38 → 2.17 a page) | 4.2 / 0 → 4.2 / 0 |
| scorecard sentences, fluent | 83.9 → 93.9 (96.1) % | 75 → 92 % | | 2.9 → 5.7 % (more words reach a timed end) | |

By band (library pages, all paces; 12–14 replayed on the control's answers): 6–7 credit 55 → 81 %,
stuck over 1.5 s 45 → 11 %; 8–9 66 → 90 %, 36 → 9 %; 10–11 32 → 77 %, 64 → 11 %; 12–14 43 → 74 %,
56 → 19 %. The visible lag p95 of the words passed rises (fluent 1.1–1.2 → 1.6–1.9 s) because words
that were never passed before now are, late; the median is unchanged within 0.1 s.

ASR scorecard, same-run control (`asr-scorecard.yml` dispatched with `candidate_ref` this branch and
`control_env` `SIM_TUNE` with every new rule 0), control → candidate:

| Metric | RU | KK | EN |
| --- | --- | --- | --- |
| accept (alone) / after a word | 58.0 → 58.8 / 69.2 → 69.2 % | unchanged rules | unchanged rules |
| FA all / near / near after a word | 3.3 → 3.3 / 3.6 → 3.6 / 5.5 → 5.5 % | | |
| reading credit, word by word | 65.0 → 70.0 % | 72.0 → 74.7 % | 63.2 → 65.5 % |
| reading credit, fluent | 90.6 → 97.2 % | 94.5 → 94.5 % | 89.1 → 89.1 % |
| pages finished, word by word / fluent | 75.0 → 79.2 / 87.5 → 95.8 % | 66.7 → 79.2 / 95.8 → 95.8 % | 54.2 → 58.3 / 83.3 → 83.3 % |
| stalls per page, word by word / fluent | 1.96 → 1.38 / 0.04 → 0.04 | 2.04 → 1.96 / 0.04 → 0.04 | 1.83 → 1.79 / 0 → 0 |
| credit lag p90, word by word / fluent | 3.34 → 2.66 / 1.38 → 1.42 s | 3.87 → 3.71 / 1.50 → 1.50 s | 3.51 → 3.48 / 1.06 → 1.06 s |
| FA skipped / substituted / silent page | 4.2 / 0 / 0 → same | 0 / 0 / 0 → same | 4.2 / 4.2 / 0 → same |

Kazakh and English change only through `phraseRetry` (a bug fix in every language). The cursor latency
same-runner job (release code vs this branch, fluent 134–251 wpm) agrees: RU credit 78.2 → 94.4 % and
61.5 → 89.8 %, KK 68.7 → 82.1 % and 75.0 → 80.0 %, EN 87.8 → 92.5 % and 84.5 → 90.7 %, false credit
unchanged except one RU skip page where the cursor, now reaching it, credited a left-out «скорей»
matched to the same word two words on; a lone word repeated within three words no longer passes
anything (`repeatsSoon`, test in `cursorRules.test.mjs`).

## The cursor's tail: words held behind one word the server did not write (16 Dec 2026)

Owner: the cursor still lags and reading is not fluent; keep today's numbers («только не потеряй
нынешние показатели»). Release cde6541, Cursor latency run 49828043345 (production: predictive focus on):
fluent p50 0.22-0.44 s, but p95 1.5-3.6 s, joined reading p95 3.7-6.1 s and Russian joined p50 1.8 s.

`tail-causes.mjs` replays the `DUMP` lines exactly (as `predictive-replay.mjs`) and classifies the slowest
tenth of each set: first the word that held it (the earliest word not passed 0.3 s after this word's end;
"behind" when that is an earlier word), then why that word was held. Release rules, share of the slowest
tenth:

| Cause (holding word) | RU fluent | RU joined | KK fluent | KK joined | EN fluent | EN joined |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| not heard; passed only by the miss rules (two misses), the reader already on | 47-60 % | 78 % | 24-40 % | 10 % | 10-14 % | 23 % |
| heard exactly, but the focus held by a dispute (a revised answer) or a refused phrase | 3-35 % | 3 % | 17-43 % | 7 % | 30-45 % | 70 % |
| written late (nothing at the word until the look that passed it) | 27-31 % | 18 % | 38-43 % | 83 % | 3-20 % | 5 % |
| heard as another word, passed when credited | 2-6 % | 2 % | 0 % | 0 % | 5-21 % | 0 % |
| the page's last word (shown done only when credited) | 0 % | 0 % | 0-4 % | 0 % | 8-14 % | 0 % |

In the first two rows the server had already written the next page words exactly, in a partial answer
(often the tail of a refused phrase), 0.5-2.5 s before the focus moved: the earliest run of three exact page
words would have cut those words' median lag from 2.1-3.3 s to 0.6-1.5 s. One more mechanism showed up: a
window whose last verified word (a short one, «и») is not found again at its time (`lostBoundary`) gives
no tail at all, and the focus froze for up to 5 s until the phrase's final result.

What changed (display only; credit, misses, passes and every request are unchanged):

- `ReadingFocus.tuning.runCatchUp` 3: three page words heard exactly in a row in one server answer (or two
  words of 10+ letters followed by another token, `runPair`), unique within the search span and starting
  1-8 words past the cursor, move the focus to the end of the run; one dropped page word of one or two
  letters is allowed; inside the exact match from the cursor a run needs a fourth word (one unverified step
  at a time, as before). Never on browser interims or the opening look. The place is kept through a final
  result until the cursor gets there. Requiring the run in two answers (`runTwice`) lost most of the gain
  (RU fluent p95 1.7 → 2.7 s, KK 1.7 → 3.4 s): answers come every 0.5-0.8 s.
- `ReadingAudio.tuning.lostTail` 1: after a lost boundary the words heard after the last verified word's time
  still go to the focus (no verified words, no text).

Same runner, same recordings (run 49849813139, same-runner jobs): `before` = the release code, `control` =
this branch with `{"runCatchUp":0,"lostTail":0}` on the same server answers (identical to `before` in every
number), `after` = this branch. Lag: word end → purple focus past it, p50 over the words passed / p50 over
all words (a word never passed counted at the recording's end, so more words passed late cannot make it
look worse), p95 over the words passed.

| Language, set | lag p50 (passed / all) before → after | p95 before → after | never passed | given back (wa / aov / wrong) | credit |
| --- | --- | --- | --- | --- | --- |
| RU fluent 172 wpm | 337/366 → 351/358 ms | 2743 → 1425 ms | 4.4 → 1.2 % | 5.6/0.7/7.1 → 2.9/0.7/3.1 % | 90.5 = 90.5 % |
| RU fluent 195 wpm | 456/482 → 456/460 ms | 4067 → 1645 ms | 4.1 → 1.2 % | 5.2/1.2/8.1 → 4.3/1.2/4.6 % | 86.9 = 86.9 % |
| RU joined 124 wpm | 1796/2193 → 1318/1420 ms | 5775 → 4178 ms | 11.4 → 5.1 % | 11.2/0/26.7 → 7.3/0/9.9 % | 64.9 = 64.9 % |
| KK fluent 137 wpm | 262/282 → 238/254 ms | 2805 → 1737 ms | 2.5 → 2.5 % | 5.8/2.2/7.6 → 4.5/2.0/5.0 % | 94.5 = 94.5 % |
| KK fluent 155 wpm | 270/280 → 229/238 ms | 1491 → 1227 ms | 2.4 → 2.4 % | 4.7/2.5/5.7 → 3.6/1.7/3.7 % | 95.6 = 95.6 % |
| KK joined | 418/1154 → 492/1025 ms | 5906 → 4296 ms | 28.3 → 20.2 % | 5.7/0/11.7 → 4.3/0/6.0 % | 65.2 = 65.2 % |
| EN fluent 214 wpm | 262/280 → 262/272 ms | 1206 → 1183 ms | 6.0 → 3.7 % | 1.7/1.4/2.3 → 0.5/0.5/0.4 % | 93.3 = 93.3 % |
| EN fluent 253 wpm | 281/349 → 294/335 ms | 1287 → 1074 ms | 12.9 → 7.5 % | 1.2/0.6/1.6 → 0.4/0.3/0.5 % | 86.8 = 86.8 % |
| EN joined | 381/543 → 426/543 ms | 2279 → 1937 ms | 21.4 → 12.9 % | 3.7/0/5.5 → 2.3/0/2.7 % | 75.9 = 75.9 % |

False credit on the substitute / skip pages, requests and decode CPU per second of reading: identical
(display only). On those pages the focus now passes the substituted or skipped word with the reader more
often (focus past the wrong word, RU substitute 17 → 54 %, KK 46 → 71 %, EN 67 → 88 %) and stays past it until the cursor passes it by the miss
rules instead of snapping back to it: the purple focus shows where the reader is, the cursor (credit, the
word marks) still holds the word. `runCatchUp: 0` restores the release behaviour.

What is left of the tail is "written late": the model writes the word only in a later look (GigaAM re-decodes
the window, 0.35-0.9 s a look on a long uncut window), and the page's last word, shown done only when it is
credited. Russian joined reading p50 stays at 1.3 s for that reason (each answer covers audio up to ~0.8 s
old while the cursor waits and the window grows); moving it needs shorter looks or a streaming decoder, both
measured before to cost credit.

**Guard.** `cursor-guard.mjs` compares `after` with `before` in the same-runner job of `cursor-latency.yml`
and writes the table to the job summary: credit may not drop, false credit may not rise, given-back words at
most +1 point, p50 at most +30 ms (over all words), p95 at most +10 %, words never passed at most +1 point,
requests and decode CPU at most +10 %. It also warns when the release on that runner drifts from the stored
release numbers (`cursor-baseline.json`: this run's release lines and the release ASR scorecard of run
49828036596; `GUARD_SCORECARD` checks a scorecard against it, FA at most +0.5 point). The workflow runs on
pull requests into the release that touch the engine (audio + same-runner, at most three jobs at a time) and
fails the check on FAIL. Refresh the baseline with `GUARD_WRITE` after a release changes the numbers on purpose.

### English word acceptance and Kazakh word-by-word credit against the 10 Dec baseline (17 Dec 2026)

The release scorecard of 16 Dec (run 49828036596) showed English accept 63.1 % (-7.1) and accept after a
word 80.3 % (-6.6), and Kazakh word-by-word credit 73.2 % (-2.9), against the 10 Dec baseline. That
baseline used other audio: the library changed (five new English books, Kipling, Wilde and Aesop among
them; the word sample went from 228 to 241 words, the false-acceptance sample from 1077 to 1700 cases).

- **English accept**: the word benchmark decodes with `speech/model.js` and `speech/hotwords.js` and scores
  with `word-score.mjs`; none of them changed between 011fdb0 (the baseline's commit) and cde6541 except the
  Russian homophone rule in `word-score.mjs`. So the -7 points are the new word sample, not the engine;
  false acceptance fell with it (4.0 → 2.7 %). Reading credit, the number a child feels, rose: same run, same
  audio (run 49866088647, the 011fdb0 engine as control): English word by word 62.0 → 69.0 %, pages 54.2 →
  66.7 %, fluent 94.0 = 94.0 %.
- **Kazakh word by word**: same run, same audio, 011fdb0 → release: 84.4 → 79.4 % (fluent 87.8 → 94.4 %);
  two diagnostic runs of 48 sentences (`kk-word.yml`): 69.5 → 66.8 % and 59.5 → 70.5 %, so most of the move
  is the noise of 24 synthetic pages. Replayed on the same answers (`SIM_DUMP`), the release cursor credits
  more than the old one (75.8 against 69.5 %), so the cursor rules are not the cause; the lost words were
  decoded alone and came back in Russian or Latin letters («kimga» for «кімге», «акырын», «чын»,
  «сабалак»): a word read right after a phrase longer than 1.1 s got no audio context. Kazakh now always
  gets the previous word's last 0.8 s as context (`ReadingAudio.tuning.contextAfterKazakh`). Scorecard,
  same run (run 49880344568, release as control): Kazakh word by word 79.4 → 83.9 %, pages 62.5 → 66.7 %,
  fluent 94.4 = 94.4 %, stalls 1.63 = 1.63, false credit 0 / 0 / 0. For all languages it was +0.6 (RU) and
  -1.1 (EN) points word by word, so Russian and English keep the 1.1 s limit.

## Streaming recognition instead of re-decoded windows (19 Dec 2026)

Owner: apply a streaming model. Bench first (`streaming-bench.yml`, run 50483816785; `stream-bench.mjs`,
`stream-wer.cjs`, `stream-load.cjs`): same runner per language, same Piper book pages as `cursor-latency.yml`
(run 50477243747), production offline GigaAM ML-v2 as the control. Credit = the decoder's text of each page fed
word by word into the app's `VerifiedReadingCursor` (one pass, no windows: a text-level comparison, the same
procedure for every decoder). Candidates: GigaAM v4 (RU/EN) and GigaAM Multilingual v2 (RU/KK/EN) native
streaming graphs (MIT, int8, exported by `gigaam-streaming-export.yml` run 48953580048, runtime
`speech/gigaam-stream.js` from the `codex/gigaam-streaming` branch, greedy: no hotwords). Other candidates were
not benched because they fail on licence or language before accuracy: sherpa-onnx streaming Zipformer RU
(Apache-2.0, measured earlier as WER 14.3 % against 4.2 %), no commercially licensed streaming Kazakh model
exists (nur-dev/nemo-fast is CC BY-NC), NVIDIA Nemotron streaming 0.6B (OpenMDW) has no Kazakh and targets GPUs.

| Language | decoder | credit fluent / joined | pages fluent / joined | false credit sub / skip | FLEURS WER (KSC) | emission after word end p50 / p95 | core per stream |
| --- | --- | --- | --- | --- | --- | --- | --- |
| KK | offline + hotwords (production) | 84.4 / 82.8 % | 75 / 58 % | 0 / 0 % | 4.57 % (5.04 %) | windows, see cursor-latency | 0.28 |
| KK | ML-v2 stream 160 ms | 77.3 / 52.1 % | 58 / 29 % | 0 / 0 % | 6.23 % (5.19 %) | 343 / 599 ms | 0.56 |
| KK | ML-v2 stream 320 ms | 71.3 / 52.8 % | 54 / 25 % | 0 / 0 % | 6.48 % (4.59 %) | 415 / 723 ms | 0.33 |
| KK | ML-v2 stream 640 ms | 82.0 / 50.4 % | 63 / 17 % | 0 / 0 % | 6.23 % (5.04 %) | 531 / 975 ms | 0.21 |
| RU | offline + hotwords (production) | 97.1 / 78.6 % | 96 / 67 % | 0 / 0 % | 4.84 % | | 0.15 |
| RU | v4 stream 160 / 320 / 640 ms | 83.8 / 88.6 / 89.4 %; joined 52.3 / 56.6 / 57.7 % | | 0 / 0 % | 7.01 / 6.34 / 5.50 % | 249 / 280 / 489 ms (p95 388 / 548 / 808) | 0.14 / 0.09 / 0.06 |
| RU | ML-v2 stream 640 ms | 93.1 / 60.5 % | 92 / 54 % | 0 / 0 % | 5.84 % | 579 / 1019 ms | 0.15 |
| EN | offline + hotwords (production) | 77.2 / 70.5 % | 67 / 42 % | 4.2 / 4.2 % | 4.43 % | | 0.28 |
| EN | v4 stream 320 / 640 ms | 60.6 / 56.3 %; joined 24.2 / 29.3 % | | 0 / 0 % | 7.41 / 6.75 % | 269 / 435 ms (p95 565 / 759) | 0.12 / 0.08 |
| EN | ML-v2 stream 640 ms | 48.2 / 29.1 % | 25 / 13 % | 0 / 0 % | 5.59 % | 548 / 932 ms | 0.21 |

Concurrent readers on the 4-core runner (each a real-time 20 ms stream): v4 320 ms 0.10-0.15 core per reader,
real time held at 8 readers; ML-v2 320/640 ms 0.34/0.22 core per reader alone, 8 readers fell 6.3 / 2.4 s behind
real time (3.8 / 2.5 cores).

**Verdict: no streaming candidate passes the accuracy gate in any language**, so none goes into the server: as
the source of credit every one loses 2-46 points of credit of correctly read words (Kazakh 640 ms: -2.4 fluent,
-32 joined) and 0.7-3 points of WER, and the streaming runtime has no page-text biasing (greedy). The one
place a stream can be used without touching credit is display only (the anchor of the purple focus), which
production already does with the Vosk streams (`speech/reading-stream.js`); the GigaAM v4 320 ms stream would
write a word ~0.28 s after its end in RU/EN instead of the windows' ~0.4-0.5 s, but the `codex/gigaam-streaming`
run 48968234545 showed that with the predictive focus on, the visible focus did not move (RU 47 → 50 ms,
EN -4 → -1 ms p50). What a streaming credit path would need: a streaming model fine-tuned on Kazakh (and children)
with text biasing, e.g. NVIDIA kk-ru FastConformer (CC-BY-4.0) trained cache-aware on KSC2 (weeks of GPU work,
see `reports/Курсор и точность ASR 2026.md`, plan step 6).

## Decoder threads and the hotword cost (19 Dec 2026)

`load-test.yml` (run 50475068945, `decode-profile.cjs`, `hotword-cost.cjs`): two decoder threads cut one idle
decode from 0.46 to 0.34 s but cost 4x the CPU (spinning threads, 1.85 s CPU per answer), and under the VPS
quota (systemd CPUQuota 250 %) they are slower at every load (1 reader 0.52 s, 4 readers 1.59 s against 1.01 s,
16 readers 6.2 s against 4.1 s). One thread per decode stays. The page-word hotwords cost +40 % of a decode
(4 s window 592 against 423 ms), the same for one hotword as for 72: sherpa-onnx 2.0.3 turns the NeMo beam
search's same-frame early stop off whenever a context graph exists. `speech/sherpa/patch-context-early-stop.py`
keeps it with bounds on the context score, behind `BOOKSER_CONTEXT_EARLY_STOP=1` (default off; needs the patched
library built by `sherpa-context-stop.yml`; the stock library ignores the switch).

**Context early stop, same runner (`sherpa-context-stop.yml` run 50477243747).** Answers on the release's own
request stream with the VPS decode model: RU 2929/2930, KK 3153/3155, EN 2844/2851 identical; credit and false
credit identical, cursor guard PASS in RU and EN, FAIL in KK on one skip page (painted marker past the skipped
word 45.8 → 50.0 %). ASR scorecard (run 50482672149): gate PASS, every accuracy number identical, decode p95
−31/−29/−15 % (RU/KK/EN), 16-reader load p95 2.82 → 2.12 s. Measured decode time scaled to the VPS, switch off ||
on side by side, two rounds (off-1/off-2 is the noise band); painted marker p50 / p95, credit, given back:

| Set | off (two rounds) | on (two rounds) |
| --- | --- | --- |
| RU fluent 172 wpm | 363 / 1379, 388 / 1354 ms; 94.7, 96.5 %; 7.9, 9.1 % | 199 / 1102, 180 / 955 ms; 93.2, 96.9 %; 6.5, 8.5 % |
| RU fluent 195 wpm | 383 / 1467, 438 / 1500; 90.9, 89.4 %; 6.5, 7.4 % | 256 / 953, 252 / 1030; 93.5, 89.4 %; 7.2, 6.9 % |
| RU joined | 1577 / 4141, 1611 / 4059; 71.4, 69.8 %; 6.6, 6.0 % | 1358 / 4284, 1249 / 4353; 68.2, 70.3 %; 7.9, 8.3 % |
| KK fluent 137 wpm | 715 / 2124, 723 / 1913; 96.3, 96.2 %; 2.0, 2.7 % | 519 / 2084, 530 / 2133; 95.5, 95.5 %; 4.3, 3.7 % |
| KK fluent 155 wpm | 701 / 3276, 688 / 3343; 88.3, 91.5 %; 3.4, 4.6 % | 487 / 3168, 463 / 3293; 88.4, 88.4 %; 4.3, 4.4 % |
| KK joined | 1565 / 6946, 1568 / 6605; 80.2, 79.1 %; 5.0, 4.6 % | 1167 / 6585, 1098 / 7224; 77.2, 78.6 %; 5.7, 6.9 % |
| EN fluent 214 wpm | 566 / 2310, 564 / 2801; 93.3, 92.7 %; 0.8, 1.5 % | 440 / 2094, 433 / 1816; 94.5, 94.5 %; 1.5, 1.4 % |
| EN fluent 253 wpm | 547 / 2655, 527 / 2655; 92.3, 92.3 %; 1.5, 1.2 % | 439 / 1896, 444 / 2655; 92.3, 92.3 %; 1.9, 1.9 % |
| EN joined | 1015 / 4137, 983 / 4215; 76.9, 78.1 %; 5.1, 5.3 % | 808 / 5761, 813 / 4006; 73.7, 78.8 %; 6.0, 4.8 % |

False credit 0 everywhere, bursts 0, decode CPU per second of reading −8 to −15 %, requests +15 to +30 % (faster
answers, more looks). Not shipped on: the painted lag drops 110-210 ms, but Kazakh gives back more words
(+1.3 to +2.3 points fluent, above the guard's +1) and Kazakh joined credit is 1-3 points lower (noise 1.1), the
fixed-model Kazakh guard fails on one page, and the patched library needs its own install on the VPS. Owner
decision; the switch stays off.

## Word-by-word reading (20 Dec 2026)

Owner (RU, EN): reading word by word the cursor sticks 2-3 s on a word. `fast-reading.mjs` paces `word`
(pauses 0.6-1.5 s), `alone` (2.5-3.5 s) and `slow` (stretched words); `word-by-word.yml` run 50542011659 (EN):
the early stop changes nothing here (3278 of 3279 answers identical, credit identical: joined-word 55.6 %,
joined-alone 50.0 %, joined-slow 59.3 % stock and on, against fluent-fast 97.3 %), so the gap was there before
#140. Cause (`word-diagnose.yml` run 50550004793, server answers): the server writes most lone words right, but
(1) a word heard wrong once («too» for «to», «near» for «Nia») left the cursor one word behind and every following
word was spent as a miss and passed (English had no readOn), (2) once two words behind nothing caught up (each
answer is one later word), (3) a lone Russian «и» / «в» comes back empty and waited for the next word. Also: the
harness never gave the cursor the page language (`setPage(page)`), so English pages ran without their own rules.
Rules `enReadOn`, `passOn`, `wordRun` (RU / EN), `emptyTiny` (RU) in `verifiedReading.ts`; Kazakh unchanged.
Replayed on those answers: EN word by word 42.6 → 68.2 % credited (passed over 36.5 → 17.6 %), RU 45.9 → 53.4 %;
fluent, joined-fast and substitute / skip pages of run 50110839066 identical, false credit 0.
