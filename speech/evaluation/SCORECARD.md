# ASR scorecard

One fixed set of numbers for the production speech configuration of each reading language (RU, KK,
EN). Every proposed change to the model, the decoder or the text-aware layer (hotwords, contexts,
the levers of PR #79) is scored with the same numbers and judged by `scorecard-gate.mjs` against
the production configuration.

- Workflow: `.github/workflows/asr-scorecard.yml` (manual, weekly on Mondays 02:17 UTC, or a push to
  `eval/asr-scorecard`). Six jobs at most: `words` and `reading` for each language.
- Orchestrator: `scorecard.mjs`. It only runs the existing scripts and gathers their output:
  `tts-reading.mjs`, `word-cases.mjs`, `word-score.mjs`, `engine-sim.mjs`, `reading-prepare.py`,
  `reading-decode.cjs`, `fleurs.py`, `load-test.cjs`, plus `scorecard-words.cjs`, which decodes the
  word benchmark and the latency windows through the production entry point
  `speech/model.js recognizeReading` (so any server switch in the environment is what gets scored).
- Results: `scorecard/latest.json`, `scorecard/latest.md`, `scorecard/history/DATE.json`,
  `scorecard/history.md`; the stored reference is `scorecard/baseline.json`.
- Gate: `node speech/evaluation/scorecard-gate.mjs CANDIDATE.json [BASELINE.json]` prints PASS or
  FAIL with every check, exit code 0 or 1. Thresholds live in `scorecard-lib.mjs THRESHOLDS`.

## Privacy

No child's voice is collected, stored or uploaded, and nothing is taken from production. The
scorecard decodes only:

- synthetic speech made by Piper on the runner (`rhasspy/piper-voices`: ru ruslan and irina, kk
  ISSAI KazakhTTS2 F3 and M1, en lessac), and its pitch, tempo and noise augmentations;
- public corpora whose licence allows benchmark use (below), downloaded to the runner for the run
  and deleted with it, never cached or uploaded.

No ElevenLabs generation is made. Artifacts and committed files hold numbers only, never audio or
transcripts. Production signal: the speech server has no reading-quality counters; the only
anonymous aggregates are the Shyraq talk telemetry (`server/talkTelemetry.mjs`: outcome counts and
durations per language, journal lines only) and the per-family seconds ledger (`speech/usage.js`,
hashed family id). Neither says whether a word was credited correctly, so the scorecard does not use
them, and no new collection was added.

## Data and licences

| Data | Used for | Licence | Status |
| --- | --- | --- | --- |
| Piper synthetic speech of Bookser's own book text (`seed/books.full.json`) | metrics 1–3, 5, 6 | Piper MIT; voices per their model cards (ISSAI KazakhTTS2 CC BY 4.0, ruslan/irina/lessac openly licensed); book texts public domain or CC (see `/credits`) | used |
| FLEURS test split (google/fleurs, revision `70bb2e84`), 32 female + 32 male recordings per language, fixed hash pick | metric 4 | CC BY 4.0 | used, ru/kk/en |
| ISSAI Kazakh Speech Corpus (KSC, OpenSLR SLR102), test split from the Hugging Face mirror `Shirali/ISSAI_KSC_335RS_v_1_1` (revision recorded in the log), 64 utterances, fixed hash pick | metric 4, kk | CC BY 4.0 (OpenSLR page and ISSAI; allows commercial and research use with attribution: Khassanov et al., 2021, "A Crowdsourced Open-Source Kazakh Speech Corpus and Initial Speech Recognition Baseline") | used, kk |
| Mozilla Common Voice | – | CC0, but since October 2025 downloads go only through Mozilla Data Collective with an account and its terms of service | not wired: would need an owner-approved account key as a secret |

KSC is crowdsourced read speech and may overlap with GigaAM's training data; treat its WER as a
tracking number, not an absolute claim.

## Metrics

Each metric is reported per language with its denominator (`n`) and its delta against the baseline:
points for rates, a relative change for times.

### 1. Word acceptance (true accept rate)

A correctly read word is credited at the cursor: the cursor's exact match, as `verifiedReading.ts`
judges it (`word-score.mjs credited`).

- `accept.alone`: the word benchmark (`word-cases.mjs`, 120 book words; every second case by a
  fixed hash of its id, all noise cases, decoded in four one-thread processes) said alone after a pause,
  two voices per language (one for EN), natural and with a child-like pitch (+4, sometimes +6
  semitones), plus the single words of the model comparison. The headline "accept".
- `accept.afterWord`: the same word after the previous page word (what the app sends while a child
  reads word by word, `readingAudio keepContext`). "ctx" in the summary line.
- `accept.readingWord` / `accept.readingFluent`: connected reading in the engine simulator
  (`engine-sim.mjs`: `ReadingAudio` windows → production decode → `VerifiedReadingCursor`), share of
  page words credited (not merely passed) on 24 book sentences, read with a pause after every word
  (0.35–1.1 s) and fluently. The simulated clock charges a fixed decode time of 0.10 s + 0.11 s per
  second of window (about the VPS with hotwords, 0.32 s for 2 s) instead of the runner's measured
  time, so a replay is repeatable (with measured times two runs of the same code differed by up to
  7 points of credit); decode speed is scored by metric 5.

### 2. False acceptance (the safety metric)

A wrong sound credited as the word the cursor waits on. Reported by type:

| Key | What was said instead of the cursor word |
| --- | --- |
| `fa.all` | any negative of the word benchmark said alone (near + other + truncated + noise): the headline "FA" |
| `fa.near` | a word one letter away (substitution, deletion, addition; real book pairs and hand pairs such as «кот»/«кит», «ұн»/«үн») |
| `fa.nearAfterWord` | the same near word said after the previous page word, where the hotword bias acts |
| `fa.random` | a different book word of similar length |
| `fa.trunc` | only the first syllable, or the word cut off halfway |
| `fa.noise` | silence, hiss, hum, taps, rumble |
| `fa.skip` | connected reading: one page word left out; it is credited anyway |
| `fa.substitute` | connected reading: one page word replaced by another book word; the page word is credited |
| `fa.silence` | a page of room noise only: any word credited |

### 3. Pages, stalls and drift (a perfect reader)

From the engine simulator, per pacing:

- `pages.word`, `pages.fluent`: share of pages whose cursor reaches the end (a word the cursor gives up
  on after two misses counts as passed, as in the app). `pages.cleanWord`: every word credited.
  `pages.afterSkip`: the page still finishes when the reader left one word out.
- `stalls.*`: stall episodes per page. A stall is a word on which the cursor sat more than 1.5 s
  after the reader had finished it and the cursor had arrived there; a page that never finishes adds
  one stall for the word the cursor is stuck on.
- `drift.word`, `drift.fluent`: mean number of words the cursor is behind the reader (words the
  reader has finished minus words the cursor has passed, sampled every 64 ms while speech plays).
  `drift.ahead`: the most words the cursor ever ran ahead of the reader (should stay 0).
- `lag.word`: median seconds from the end of a word to its credit (word by word).

- Latency to highlight (`highlight.*`): seconds from the end of a word in the audio to the
  server's credit of it (median and p90, word by word and fluent), and to the purple focus that a
  partial result already moves (`highlight.focus*`). It is measured on the simulator's clock: the
  app's own windows and probes, a 0.12 s round trip and the VPS decode model above. Client-side
  rendering is not included (measured separately by the client work). The gate refuses a change
  that makes the credit p90 more than 0.15 s slower.

### 4. Free transcription (base model)

WER and CER of `recognizeReading` without page words (the plain decoder, no hotwords) on FLEURS
(ru, kk, en) and KSC (kk), scored by `fleurs.py` (NFKC, casefold, letters and digits). This tracks
the acoustic model separately from the text-aware layer: a hotword or cursor change leaves it
unchanged, a model or decoder change moves it.

### 5. Latency

- `latency.p50` / `latency.p95`: decode time of a 2 s window of book speech with the page words, one
  thread (as production), 24 windows × 3 passes, on the GitHub runner (about 2.5 × slower than the
  VPS). Compare within one run: runner speed varies between runs by ±10–20 %.
- `load.p95` (shared): answer time p95 of `load-test.cjs` with 16 simultaneous readers sending
  Kazakh reading requests with page words (`LOAD_TEXT=1`), 4 decodes × 1 thread, 25 s.

### 6. Robustness slices

`accept` and `FA` of the word benchmark under:

- child-like pitch (`slice.child`, +4/+6 semitones with formants, from `word-cases.mjs`) against the
  natural voice (`slice.adult`);
- tempo ×1.25 and ×0.8, pitch kept (`fast`, `slow`, ffmpeg atempo);
- pink noise at 20 and 10 dB SNR against the active speech level (`snr20`, `snr10`, seeded per case);
- the hardest words (`slice.hard`, `sliceFa.hard`): kk words with two or more Kazakh-specific
  letters (ә ғ қ ң ө ұ ү һ і), ru homographs (`RU_HOMOGRAPHS`) and words of 4+ syllables, en words of
  3+ syllables.

## The gate

A candidate PASSES only when every check holds and something got better. Each candidate is measured
with a control (the production configuration) in the same jobs on the same audio, and judged
against that control: decoding is deterministic, so a paired delta has no sampling noise from the
audio, only from which cases flip.

| Check | Threshold | Why |
| --- | --- | --- |
| `fa.all`, each language | at most +1.0 point | owner's rule: false acceptance is the safety metric of a reading tutor (a credited wrong word teaches the wrong word and pays coins) |
| every FA type and FA slice | at most +2.0 points or 2 cases, whichever is larger | a change can keep the total and still concentrate harm in one type (PR #79: near words +12 points); the case allowance keeps a 24-page type from failing on one flip |
| `accept.alone`, `accept.afterWord` | may drop at most 0.5 point | about 3–4 of 700 words: one direction must not be bought with the other |
| `accept.readingWord`, `accept.readingFluent` | may drop at most 1.0 point or 2 words | ~200 page words per pacing |
| every robustness slice | may drop at most 3 points or 3 cases | slices are smaller; a child-voice or noise regression must still be caught |
| `pages.*` | may lose at most one page (of 24) | one stuck page is what a child notices |
| `stalls.*` | at most +0.25 per page | |
| `latency.p95` per language, `load.p95` | at most +20 % | owner's rule; the scorecard also re-measures the control after the candidate, so runner drift is visible |
| `highlight.creditWordP90`, `highlight.creditFluentP90` | at most +0.15 s | the cursor already lags fast readers; a change must not add to it |
| `wer.fleurs`, `wer.ksc` | at most +1.0 point | the base model must not get worse |
| gain | mean `accept.alone` change ≥ +0.5 point, or mean `accept.readingWord` ≥ +1.0 point, or p95 ≤ 90 % of the control in every language | "acceptance should grow"; a pure speed-up with equal accuracy also passes |

A metric measured on one side only (a corpus that could not be downloaded) is listed as skipped and
never fails the gate. Against the stored baseline (weekly runs), the notes say when the synthetic
audio differs from the baseline's: Piper is not bit-identical between runs, so the workflow caches
its output by the hash of the scripts and the books; a new book changes the audio and the numbers.

## Running it

- Production only: run the workflow without inputs. The summary lists one line per language, e.g.
  `kk accept 70.0% (+0.0) | ctx 81.7% (+0.0) | FA 6.7% (+0.0) | ...`, and the full tables.
- A server switch: `candidate_env` = `BOOKSER_HOTWORD_SCORE=4.5` (any `BOOKSER_*`).
- The verdict is a result, not a job error: the run stays green on FAIL, writes PASS/FAIL and a
  table of the failed checks to the run summary, adds a "Gate PASS/FAIL" notice and sets the
  `verdict` output of the summarize job. Tick `fail_on_gate` for a hard gate that turns red on
  FAIL. The run goes red only on real errors: a crashed script, a measurement job that did not
  finish, missing measurements or no stored baseline.
- A branch: `candidate_ref` = `codex/asr-second-opinion` and `candidate_env` =
  `BOOKSER_FIRST_WORD_CONTEXT=session`. The candidate's speech server and client engine run with this
  branch's evaluation scripts, which pass the request fields of PR #79 (`at`, `lead`, the session's
  last word) when the code has them. The control is then the same branch with its switches off, so
  the gate judges the switch alone.
- Locally (needs Piper, voices and ffmpeg, see the workflow):
  `node --import tsx speech/evaluation/scorecard.mjs run kk words /tmp/parts/control`, then
  `node --import tsx speech/evaluation/scorecard.mjs collect /tmp/parts/control /tmp/out`.
- A new baseline: run the workflow on production, download the `asr-scorecard` artifact, copy
  `latest.json` to `scorecard/baseline.json` and commit it with `latest.*` and `history/`.

The weekly schedule runs from the workflow file on the default branch, so it starts once this file
is merged there.
