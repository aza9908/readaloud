import { PhraseAgreement } from "./phraseAgreement";
import { RussianFlow } from "./russianFlow";
import { CursorAuditor } from "./cursorAuditor";
import { StreamFocus } from "./streamFocus";
import { normalizeWord } from "./alignment";
import { PredictiveFocus } from "./predictiveFocus";
import type { Nucleus } from "./syllableTracker";
import type { Language } from "./types";
import { UNKNOWN_WORD, type VerifiedReadingCursor } from "./verifiedReading";

/** Audio times of a partial answer (seconds on the ReadingAudio / SyllableTracker clock). */
export interface HeardTiming {
  /** End of the last verified word of the phrase (or of the phrase, for a final result). */
  base?: number;
  /** Start and end of each heard word after the verified ones, in order. */
  starts?: number[];
  ends?: number[];
  /** Initial tail words repeated on overlapping audio. Zero means no agreement yet. */
  stableTail?: number;
  /** Measured turnaround for this window, omitted if its boundary was lost. */
  responseSeconds?: number;
  /** First short look. Can only display a matching prefix, never block or count for credit. */
  opening?: boolean;
  /** The phrase's verified words were refused by the cursor (a word heard wrong at the cursor). */
  refused?: boolean;
}

/**
 * ReadingFocus keeps two separate indices. The internal forecast may revise
 * on each sound, while motionTarget is the only input to the visible marker.
 * Neither path awards credit. The verified cursor handles that separately.
 *
 * The server can correct a forecast without rewinding a painted word.
 * Fluent audio can anticipate a boundary. During a pause, or when reading
 * word by word, only a matching transcript can finish the current word.
 */
export class ReadingFocus {
  /**
   * Numbers so an evaluation can switch them (SIM_TUNE / LAT_TUNE):
   *  - focusStrict 1: the focus matches heard words exactly as credit does (VerifiedReadingCursor.ahead:
   *    ё, numbers, joined Kazakh words, English spellings, false starts). 0: the release rule
   *    (normalizeWord), which folds Kazakh letters: «кол» moved the focus past «қол», credit then
   *    refused it and the focus jumped back.
   *  - focusPrefix N > 0: an unfinished last word of N+ letters that begins the page word (and is at
   *    least half of it) moves the focus on as well; 0 = off. 4 measured (speech/evaluation/README.md,
   *    same runner): Kazakh focus p50 -44/-63 ms, Russian -24/-13 ms, English unchanged; no more
   *    rollbacks on substituted or skipped words. 3 was a little faster on Kazakh, with more rollbacks.
   * The predictive layer has its own numbers (PredictiveFocus.tuning, `enabled` among them).
   */
  static tuning = {
    focusStrict: 1, focusPrefix: 4,
    interimLead: 2,       // maximum initial lead without timestamps (browser and offline ASR)
    contextSeconds: 0.16, // four frames to the right of an exact token
    spanSeconds: 0.16,    // or the token itself spans at least four 40 ms frames
    checkVoice: 1,        // support short tokens independently from a vowel peak
    hold: 1,              // tolerate one disputed step until another answer
    // runCatchUp N > 0: N page words heard exactly in a row in any partial answer (a refused tail too),
    // found once within `runWindow` words of the cursor, move the focus to the end of that run even
    // though the cursor still waits on an earlier word (heard wrong, not heard, a disputed revision).
    // Display only: it never credits, and the focus keeps that place until the cursor reaches it.
    // 0 = off (the release rule). See speech/evaluation/tail-causes.mjs.
    paintHeard: 0,
    runCatchUp: 3,
    runLetters: 8,        // letters in the run at least (three short function words are no evidence)
    runWindow: 8,         // the run starts at most this many words past the cursor
    runPast: 1,           // the run starts at least this many words past the cursor (1: the cursor word itself was not heard)
    runTwice: 0,          // 1: the run must be heard again in a second answer (measured: loses most of the gain)
    runAfterExact: 0,     // 1: the run must start after the words matched exactly from the cursor
    runAgree: 0.12,       // seconds: the same run in two answers ends its words at the same times
    runPair: 10,          // > 0: two page words of at least this many letters, followed by another token, also count
  };
  // A split vowel can look like the next word to both the English trees
  // and the Kazakh syllable counter. Only a matching transcript can release
  // a step in these languages. This is independent of the optional timing model.
  private requireText = false;
  private phraseStart = 0;
  private retrying = false;
  private retryStart = 0;
  private firstToken = "";
  private repeatedAt = -Infinity;
  // Text-only fallback during a pause and for untimed recognizers.
  private fragmentEnd = -Infinity;
  private untimedInterim = false;
  private rejoin = 0;
  private aligned = 0;
  private recent?: { cursor: number; tokens: string[]; ends: number[] };
  private target = 0;
  private heardThrough = 0;
  private aheadOf = 0;
  private previousExact = 0;
  private supported = 0;
  private disputed = -1;
  /** The end of the last run of exact page words heard (runCatchUp); display only. */
  private caught = 0;
  private lastRuns: { start: number; end: number; ends: Map<number, number> }[] = [];
  // Keep the historical rule independent of the optional acoustic overlay.
  // In particular, a forecast must not turn one mismatch into two.
  private shown = 0;
  private visible = 0;
  readonly predict = new PredictiveFocus();
  readonly auditor = new CursorAuditor();
  private readonly stream = new StreamFocus();
  private agreement = new PhraseAgreement([]);
  private flow?: RussianFlow;
  /** Words the focus had passed that the verified cursor then had not: wrong optimistic highlights. */
  rolledBack = 0;
  /** Words the focus moved past before they were verified. */
  moved = 0;
  /** Times the shown focus went back (a snap back to the word the server heard). */
  snaps = 0;

  constructor(private readonly cursor: VerifiedReadingCursor) {}

  get focus() {
    return Math.max(this.regular, this.predict.timing?.index ?? 0, this.caughtUp);
  }

  /** Pace only steps beyond the words actually heard. In a late burst
   * the marker can catch up, then has to earn its first acoustic step. */
  stepInterval(index: number) {
    const clock = this.predict.timing;
    if (!clock || !this.flow || this.cursor.awaitingRetry) return 60;
    const now = this.predict.now;
    const heard = Math.max(this.cursor.cursor, this.supported, this.heardThrough, this.stream.target(now), this.flow.target(now));
    return index < heard ? 60 : clock.projectionInterval(index);
  }

  /** The last decision is cached. Polling the marker cannot spend a peak. */
  get motionTarget() {
    const hinted = this.disputed < 0 && !this.predict.paused ? this.stream.target(this.predict.now) : 0;
    // A fresh repetition may finish the visible step in the second
    // pause. Both recognizers and a new voice segment must agree.
    if (this.repeatedAt > this.retryStart && this.cursor.cursor === this.phraseStart &&
        this.predict.timing?.retryEnded(this.retryStart, this.repeatedAt, this.predict.now, !this.retrying)) {
      return this.cursor.cursor + 1;
    }
    // During a retry, syllables of the difficult word must not be spent
    // on later words. Exact speech can still move the marker immediately.
    if (this.cursor.awaitingRetry) {
      const at = Math.max(this.cursor.cursor, this.caughtUp);
      if (this.disputed >= 0 || this.predict.paused) return at;
      return Math.max(at, Math.min(at + 1, Math.max(this.supported, hinted)));
    }
    const now = this.predict.now;
    const live = Math.max(hinted, this.flow?.target(now) ?? 0);
    // paintHeard 1 (measured, off): also paint words the server wrote exactly but that are not yet
    // timed or stable (aheadOf); faster, a little more often ahead of the voice.
    const heard = ReadingFocus.tuning.paintHeard && this.disputed < 0 ? this.aheadOf : 0;
    return Math.max(this.cursor.cursor, this.target, this.aligned, this.agreement.target(now),
      Math.min(live, this.agreement.limit(now)), this.caughtUp, heard);
  }

  resetStream() {
    this.agreement.reset();
    this.flow?.reset(this.cursor.cursor);
    this.stream.reset(this.cursor.cursor);
  }

  /** Independent display evidence. Never call heard/confirm, reset the
   * primary phrase, or give a projection a new acoustic anchor here. */
  streamHint(text: string, final: boolean, seconds: number) {
    if (!this.auditor.allowHint(seconds, this.predict.now, this.predict.voicedNear(seconds - .65, seconds, 0))) {
      this.agreement.reset();
      this.stream.cancel();
      this.flow?.cancel();
      return;
    }
    if (final || this.cursor.awaitingRetry || !this.predict.voicedNear(seconds - .55, seconds, 0)) this.agreement.reset();
    else this.agreement.hint(text, seconds);
    if (seconds >= this.repeatedAt) this.repeatedAt = this.cursor.sameRetry(text, this.firstToken) ? seconds : -Infinity;
    if (this.flow && this.predict.timing) {
      const voiced = !this.cursor.awaitingRetry && this.predict.timing.flowing(this.predict.now) &&
        this.predict.voicedNear(seconds - 0.48, seconds, 0);
      this.flow.observe(text, final, seconds, this.cursor.cursor, this.supported, voiced);
    }
    this.stream.observe(this.cursor, text, final, seconds, this.predict.voicedNear(seconds - 0.65, seconds, 0),
      this.disputed < 0 && !this.predict.paused ? this.supported : this.cursor.cursor);
  }

  private nextTarget() {
    const at = this.cursor.cursor;
    const clock = this.predict.timing;
    const supported = Math.max(at, this.supported);
    // No tempo is established at the beginning of a phrase. Several
    // syllables may all be one attempt at the very same word.
    if (!this.requireText && at === this.phraseStart &&
        Math.max(supported, this.heardThrough, this.stream.target(this.predict.now), this.rejoin) <= at) return at;
    if (!clock) {
      if (this.untimedInterim) return this.heardThrough;
      return this.requireText || this.disputed >= 0 || this.predict.paused ? Math.min(this.regular, supported) : this.regular;
    }
    if (this.disputed >= 0 || this.predict.paused) {
      const limit = this.disputed >= 0 ? Math.min(supported, this.disputed) : supported;
      const joined = clock.waitingForVoice(this.predict.now, this.rejoin) ? at : this.rejoin;
      return Math.max(at, joined, limit);
    }
    const now = this.predict.now;
    if (this.fragmentEnd > -Infinity && !clock.afterFragment(this.fragmentEnd, now)) return supported;
    // Use only the current anchored prediction. The old high-water mark
    // ("shown") may contain a suffix that has since been retracted.
    const goal = this.requireText ? supported : Math.max(supported, this.predict.index, clock.index);
    const evidence = Math.max(supported, this.heardThrough, this.stream.target(now));
    // One acoustic step at most. The next step must have new lexical
    // support, not another syllable of the same difficult word.
    const ceiling = Math.min(evidence + 1, Math.max(evidence, this.stream.limit(now)));
    return clock.proposal(Math.min(goal, ceiling), Math.max(at, this.heardThrough), supported, now);
  }

  frame(db: number, zcr: number, share: number, time: number) {
    this.auditor.frame(db, zcr < .28 ? share : 0, time, this.cursor.cursor, zcr);
    this.predict.timing?.frame(db, zcr, share, time);
  }

  private get regular() {
    const cursor = this.cursor.cursor;
    const tuning = PredictiveFocus.tuning;
    const limit = Math.max(cursor, this.supported) + tuning.maxAhead;
    const prediction = tuning.enabled ? Math.min(this.predict.index, limit) : cursor;
    return Math.max(this.aheadOf, cursor, prediction);
  }

  /** The run catch-up position while the cursor is still behind it (0 once the cursor got there). */
  private get caughtUp() {
    return this.caught > this.cursor.cursor ? Math.min(this.caught, this.cursor.length) : 0;
  }

  /**
   * runCatchUp: runs of N+ page words heard exactly, in order, past a word the server did not write
   * (the run starts after the exact match from the cursor, at most runWindow words past the cursor).
   * A run may leave out one page word of one or two letters («и», «в», "a") that the decoder dropped,
   * and must occur only once near the cursor (a repeated phrase is no evidence of where the reader is).
   * Returns per run its first page word, the focus it allows (the run's last word stays current when
   * it is the answer's last token: it may be unfinished) and the audio end of each of its words.
   */
  private runs(spoken: string[], timing: HeardTiming) {
    const tuning = ReadingFocus.tuning, need = tuning.runCatchUp, pair = tuning.runPair;
    const found: { start: number; end: number; ends: Map<number, number> }[] = [];
    if (!need || spoken.length < (pair ? 3 : need)) return found;
    const key = (word: string) => word.normalize("NFC").toLowerCase().replace(/ё/gu, "е").replace(/[^\p{L}\p{N}]/gu, "");
    const cursor = this.cursor.cursor, length = this.cursor.length;
    const exact = this.cursor.ahead(spoken);
    const from = Math.max(0, cursor - 12), to = Math.min(length, cursor + tuning.runWindow + 12);
    const page: string[] = [];
    for (let i = from; i < to; i++) page.push(key(this.cursor.wordAt(i)));
    const said = spoken.map(word => word === UNKNOWN_WORD ? "" : key(word));
    const gram = (i: number, n: number) => page.slice(i, i + n).join(" ");
    for (let j = 0; j + 2 <= said.length; j++) {
      for (let i = 0; i < page.length; i++) {
        const start = from + i;
        if (start > cursor + tuning.runWindow || start < Math.max(tuning.runAfterExact ? exact : 0, cursor + tuning.runPast) ||
            !said[j] || said[j] !== page[i]) continue;
        let p = i, s = j, matched = 0, letters = 0, gap = false;
        const ends = new Map<number, number>();
        while (s < said.length && p < page.length) {
          if (said[s] && said[s] === page[p]) {
            matched++; letters += [...page[p]].length;
            if (timing.ends?.[s] !== undefined) ends.set(from + p, timing.ends[s]);
            s++; p++; continue;
          }
          if (!gap && matched && [...page[p]].length <= 2 && page[p + 1] && said[s] === page[p + 1]) { gap = true; p++; continue; }
          break;
        }
        const end = from + p;
        // Inside the exact match from the cursor, the regular rules hold one step at a time: a run
        // there needs one word more.
        const within = start < exact ? 1 : 0;
        const enough = matched >= need + within ? letters >= tuning.runLetters :
          !within && !!pair && matched === 2 && !gap && s < said.length && letters >= pair;
        if (!enough || end <= cursor) continue;
        // Unique near the cursor: the same page words nowhere else in the searched span.
        const n = Math.min(3, matched);
        if (page.some((_, k) => k !== i && gram(k, n) === gram(i, n))) continue;
        found.push({ start, end: s === said.length ? end - 1 : end, ends });
      }
    }
    return found;
  }

  /**
   * A run counts once a second answer has it again from the same page word, its common words ending
   * at the same audio times (within runAgree s; a refused tail has no times and needs only the
   * repeat). One answer alone is often revised.
   */
  private catchUp(spoken: string[], timing: HeardTiming) {
    const runs = this.runs(spoken, timing);
    for (const run of runs) {
      const before = this.lastRuns.find(old => old.start === run.start);
      if (!before && ReadingFocus.tuning.runTwice) continue;
      let agree = true;
      for (const [index, end] of run.ends) {
        const old = before?.ends.get(index);
        if (old !== undefined && Math.abs(old - end) > ReadingFocus.tuning.runAgree) agree = false;
      }
      if (agree && run.end > this.cursor.cursor) this.caught = Math.max(this.caught, run.end);
    }
    this.lastRuns = runs;
  }

  /** A new page (the cursor already holds it) in this language. */
  setPage(words: readonly string[], language: Language) {
    this.agreement = new PhraseAgreement(words);
    this.flow = language === "ru" ? new RussianFlow(words) : undefined;
    this.requireText = language === "kk" || language === "en";
    this.predict.setPage(words, language, this.cursor.cursor);
    this.reset();
  }

  reset() {
    this.auditor.reset(this.cursor.cursor);
    this.resetStream();
    this.phraseStart = this.cursor.cursor;
    this.retrying = this.cursor.awaitingRetry;
    this.retryStart = this.predict.now;
    this.firstToken = "";
    this.repeatedAt = -Infinity;
    this.target = this.heardThrough = this.cursor.cursor;
    this.rejoin = this.aligned = 0;
    this.recent = undefined;
    this.untimedInterim = false;
    this.fragmentEnd = -Infinity;
    this.disputed = -1;
    this.previousExact = this.supported = this.aheadOf = this.cursor.cursor;
    this.predict.reset(this.cursor.cursor);
    this.visible = this.shown = this.cursor.cursor;
    this.caught = this.cursor.cursor;
    this.lastRuns = [];
  }

  /** A new microphone capture (its audio clock starts at zero). */
  restart() {
    this.predict.restart(this.cursor.cursor);
    this.reset();
  }

  /** The visible focus after a change; counts moves and snaps. */
  private show() {
    this.shown = this.regular;
    this.predict.timing?.shown(this.visible, this.shown, this.predict.now);
    const next = Math.max(this.shown, this.predict.timing?.index ?? 0, this.caughtUp);
    const from = Math.max(this.visible, this.cursor.cursor);
    if (next > from) this.moved += next - from;
    else if (next < this.visible) {
      if (this.visible > this.cursor.cursor) this.rolledBack += this.visible - Math.max(next, this.cursor.cursor);
      this.snaps++;
    }
    this.visible = next;
    this.target = this.nextTarget();
    return next;
  }

  /** Words just heard after the verified ones (`settle`: the phrase is final). Returns the focus index. */
  heard(spoken: string[], settle = false, timing?: HeardTiming) {
    // Server answers only (they always come with timing, or a refusal); browser interims have none.
    if (!settle && timing && !timing.opening) this.catchUp(spoken, timing);
    this.update(spoken, settle, timing);
    const clock = this.predict.timing;
    this.rejoin = 0;
    const count = !settle && timing?.starts && timing.ends && !timing.opening && !timing.refused
      ? this.supportedTokens(spoken.length, timing) : 0;
    if (settle || timing?.refused || this.cursor.awaitingRetry) this.agreement.reset();
    else if (timing?.ends && !timing.opening) {
      this.agreement.primary(spoken.slice(0, count), this.cursor.cursor, timing.ends[count-1] ?? -Infinity);
    }
    if (this.flow && clock) {
      const voiced = count >= 2 && !this.cursor.awaitingRetry && clock.flowing(this.predict.now) &&
        this.predict.voicedNear(this.predict.now - 0.52, this.predict.now, 0);
      this.flow.align(voiced ? spoken.slice(0, count) : [], this.predict.now, this.cursor.cursor, this.supported);
    }
    this.aligned = count >= 3 && timing?.starts && timing.ends && !this.cursor.awaitingRetry
      ? this.alignedPassage(spoken.slice(0,count), timing.starts, timing.ends) : 0;
    if (count && timing?.starts && timing.ends && timing.responseSeconds !== undefined &&
        Number.isFinite(timing.responseSeconds) && timing.responseSeconds >= .55 &&
        !this.cursor.awaitingRetry && this.disputed < 0 && !this.predict.paused) {
      this.aligned = Math.max(this.aligned, this.delayedPrefix(spoken, count, timing.starts, timing.ends, timing.base));
    }
    if (count && timing?.ends) {
      if (clock && (this.disputed >= 0 || this.predict.paused) && clock.continuous(this.predict.now)) {
        this.rejoin = this.repeatRun(spoken, timing.ends);
      }
      this.recent = { cursor: this.cursor.cursor, tokens: spoken, ends: timing.ends };
    } else this.recent = undefined;
    if (clock) {
      if (!timing) clock.reset(this.cursor.cursor, this.predict.now, true);
      else if (this.disputed >= 0 || this.predict.paused) clock.cancel();
    }
    return this.show();
  }

  // An already spoken prefix may arrive after the child's voice changed
  // or paused. The live tempo guard is for guessing future boundaries, not
  // for replaying this recording. Use literal matches with their own vowel.
  // Never adjust the verifier, prediction anchors or the end of the page.
  private delayedPrefix(tokens: string[], count: number, starts: number[], ends: number[], base = 0) {
    const at = this.cursor.cursor, now = this.predict.now;
    const key = (s: string) => s.normalize("NFC").toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
    const limit = Math.min(count, this.supported - at, this.cursor.length - 1 - at);
    let steps = 0;
    for (let i = 0; i < limit; i++) {
      const word = key(tokens[i]), start = starts[i], end = ends[i];
      const previous = i ? ends[i - 1] : base;
      // The decoder can timestamp a one-letter word as a single
      // 40 ms frame at its release. Its vowel must still be AFTER the
      // preceding word and BEFORE the next one. Never extend to the right.
      const short = word.length === 1 && Math.abs(end - start - .04) < .001 &&
        i + 1 < tokens.length && starts[i + 1] >= end && (i > 0 || base > 0);
      const from = short ? Math.max(previous + .04, end - .32) : start;
      if (!word || tokens[i] === UNKNOWN_WORD || word !== key(this.cursor.wordAt(at + i)) ||
          (i && word === key(tokens[i - 1])) || !(start >= previous && end - from >= .12) ||
          now - end < .4 || now - end > 5 || !this.predict.voicedInside(from, end)) break;
      // A final-looking word can be a clipped stem. Only cross it with
      // subsequent speech, not merely because the request took a long time.
      if (!this.predict.voicedInside(end + .10, end + .75)) break;
      steps++;
    }
    return at + steps;
  }

  // A late HTTP answer can arrive in a pause, after the live clock
  // correctly stopped predicting. Match only words in that recording,
  // with separate voiced regions and room for the last word to finish.
  private alignedPassage(tokens: string[], starts: number[], ends: number[]) {
    const cursor = this.cursor.cursor;
    const n = tokens.length;
    const end = ends[n-1];
    if (end - starts[0] < .48 || end > this.predict.now || end < this.predict.now - 4 ||
        !this.predict.voicedNear(starts[0], starts[1], 0) ||
        !this.predict.voicedNear(Math.max(starts[n-2], starts[1]+.16), end, 0)) return 0;
    const key = (s: string) => s.normalize("NFC").toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
    const page = (i: number) => key(this.cursor.wordAt(cursor+i));
    const words = tokens.map(key);
    if (new Set(words).size < 3 || words.some(w => !w) || words.join("").length < 12) return 0;
    const prior = this.recent?.cursor === cursor ? this.recent : undefined;
    const agreed = (i: number) => prior && words[i] === prior.tokens[i] && Math.abs(ends[i]-prior.ends[i]) < .24;
    // «тұлпар мен» may be decoded as a single instrumental. Require
    // two growing looks and literal neighbours. No credit for the join.
    if (this.cursor.isKazakh && /^(мен|пен|бен)$/u.test(page(1)) && page(0).length >= 3 &&
        words[0] === page(0)+page(1) && words[1] === page(2) && words[2] === page(3) &&
        words[1] !== words[2] && words[1].length + words[2].length >= 7 &&
        prior && end > prior.ends[prior.ends.length-1] && [0,1,2].every(agreed)) return Math.min(cursor+4, this.cursor.length-1);
    if (n < 4 || words.some((word,i) => word !== page(i))) return 0;
    // A previously rejected prefix cannot reopen on a single guess.
    if (this.disputed >= 0 && !(prior && end > prior.ends[prior.ends.length-1] &&
        words.some((_,i) => i >= 2 && agreed(i-2) && agreed(i-1) && agreed(i)))) return 0;
    return Math.min(cursor+n-1, this.cursor.length-1);
  }

  /** Recover only the visible position when the decoder keeps revising
   * one word. Require three full, time-aligned page words after it on two
   * different looks. No search ahead, credit, or new prediction anchor. */
  private repeatRun(words: string[], ends: number[]) {
    const previous = this.recent;
    const start = this.cursor.cursor;
    if (!previous || previous.cursor !== start ||
        ends[ends.length - 1] <= previous.ends[previous.ends.length - 1]) return 0;
    const clean = (w: string) => w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
    let run = 0, letters = 0, best = 0, missed = false;
    for (let i = 0; i < Math.min(words.length, previous.tokens.length, this.cursor.length - start); i++) {
      const target = clean(this.cursor.wordAt(start + i));
      if (target && target === clean(words[i]) && target === clean(previous.tokens[i]) &&
          Math.abs(ends[i] - previous.ends[i]) <= 0.12 && ends[i] < this.predict.now - 0.1) {
        if (!missed) continue;
        run++;
        letters += target.length;
        if (run >= 3 && letters >= 8) best = start + i + 1;
      } else {
        // Russian proper names can change after their first sound in
        // consecutive decodes. The three following words must still be
        // literal, adjacent and aligned in time on both passes.
        const stem = target.slice(0, this.requireText ? 3 : 1);
        if (missed || target.length < (this.requireText ? 4 : 2) || words[i] === UNKNOWN_WORD || previous.tokens[i] === UNKNOWN_WORD ||
            !clean(words[i]).startsWith(stem) || !clean(previous.tokens[i]).startsWith(stem)) break;
        missed = true;
      }
    }
    return best;
  }

  private update(spoken: string[], settle: boolean, timing?: HeardTiming) {
    const cursor = this.cursor;
    this.heardThrough = cursor.cursor;
    this.fragmentEnd = -Infinity;
    this.untimedInterim = !timing && !settle;
    if (settle) {
      this.phraseStart = cursor.cursor;
      if (this.retrying || cursor.awaitingRetry) {
        this.stream.retryBoundary(cursor.cursor);
        this.flow?.cancel(cursor.cursor);
      }
      this.retrying = cursor.awaitingRetry;
      this.retryStart = timing?.base ?? this.predict.now;
      this.firstToken = "";
      this.repeatedAt = -Infinity;
      this.disputed = -1;
      this.previousExact = this.supported = this.aheadOf = cursor.cursor;
      this.predict.settle(cursor.cursor, timing?.base ?? this.predict.now);
      return;
    }
    if (!this.requireText && timing?.starts && this.phraseStart === cursor.cursor) {
      this.firstToken = spoken[0] ?? "";
    }
    if (timing?.refused) {
      this.stream.cancel();
      this.flow?.cancel();
      this.disputed = cursor.cursor;
      // This tail belongs AFTER a rejected phrase. Even an exact match here may be a
      // different occurrence of a repeated word. Discard the old optimistic anchor too.
      this.previousExact = this.supported = this.aheadOf = cursor.cursor;
      this.predict.block(cursor.cursor);
      return;
    }
    if (timing?.opening) {
      if (this.disputed < 0 && timing.starts && timing.ends) {
        const supported = this.supportedTokens(spoken.length, timing);
        // Two isolated single-frame tokens can be an accidental split.
        // Only let the second one through with a longer span on at least one.
        const count = supported > 1 && timing.ends[0] - timing.starts[0] <= 0.041 &&
          timing.ends[1] - timing.starts[1] <= 0.041 ? 1 : Math.min(supported, 2);
        const match = cursor.ahead(spoken.slice(0, count));
        this.aheadOf = Math.max(this.shown, Math.min(match, cursor.cursor + count));
        // An opener can end in a fragment. Release only its first exact
        // word if it has a separate vowel and the next token has started.
        if (this.requireText && spoken.length > 1 && count && cursor.ahead(spoken.slice(0, 1)) === cursor.cursor + 1 &&
            timing.starts[1] >= timing.ends[0] && timing.ends[0] - timing.starts[0] >= 0.12 &&
            this.predict.voicedNear(timing.starts[0], timing.ends[0], 0)) {
          this.supported = cursor.cursor + 1;
        }
        if (spoken.length === 1 && match === cursor.cursor + 1) {
          this.supported = match;
          this.predict.anchorAt(match, timing.ends[0]);
        }
      }
      return;
    }
    const tuning = ReadingFocus.tuning;
    let found = tuning.focusStrict ? cursor.ahead(spoken, tuning.focusPrefix) : legacyAhead(cursor, spoken);
    // Local agreement in page coordinates for browser interims and older servers. On the
    // server path count only the exact mapped prefix (a page word can span several tokens).
    const exact = cursor.ahead(spoken);
    const n = timing?.stableTail;
    const common = n === undefined ? this.previousExact :
      Number.isInteger(n) && n > 0 && n <= spoken.length ? cursor.ahead(spoken.slice(0, n)) : cursor.cursor;
    const repeated = Math.max(cursor.cursor, Math.min(exact, common));
    let count = timing && exact > cursor.cursor ? this.supportedTokens(spoken.length, timing) : 0;
    // A fresh CTC window can split the last word in two. Do not let the
    // final token borrow the preceding vowel, including when the preceding
    // token has just been committed and is now outside this tail. Repeated
    // exact words remain eligible even when a weak vowel was missed.
    if (this.requireText && exact > repeated && count > 0 && count === spoken.length &&
        timing?.starts && timing.ends && (count > 1 || timing.base !== undefined)) {
      const last = count - 1;
      const from = Math.max(timing.starts[last], timing.base ?? 0);
      // CTC can place the onset a frame after the vowel. Only use the gap
      // inside this word, never an earlier word's peak across a boundary.
      const previous = last ? timing.ends[last - 1] : timing.base!;
      const margin = Math.min(0.08, Math.max(0, from - previous - 0.04));
      if (!this.predict.voicedNear(from, timing.ends[last], margin)) count--;
    }
    this.supported = repeated;
    if (timing && exact > repeated) {
      const timed = count === spoken.length ? exact : count ? cursor.ahead(spoken.slice(0, count)) : cursor.cursor;
      this.supported = Math.max(repeated, Math.min(exact, timed));
    }
    if (timing && found > exact) this.fragmentEnd = timing.ends?.[spoken.length - 1] ?? Infinity;
    // If speech stalls, a repeated or well-timed exact match can still
    // finish the current word. Reject fuzzy spellings and disputed tails.
    if (this.disputed < 0 && !this.predict.paused) {
      if (!timing) {
        // Browser recognition has no token timestamps or committed prefix.
        // Only display the part that survived a second interim.
        this.heardThrough = repeated;
      } else if (exact > cursor.cursor && timing.starts && timing.ends &&
          timing.starts[0] >= 0 && count > 0) {
        const clock = this.predict.timing;
        const agreed = repeated > cursor.cursor;
        const pair = exact >= cursor.cursor + 2 && spoken.length > 1 &&
          timing.starts[1] >= timing.ends[0] && timing.ends[1] - timing.ends[0] >= tuning.contextSeconds;
        const complete = clock?.fast && timing.ends[0] - timing.starts[0] >= tuning.spanSeconds &&
          timing.ends[0] <= this.predict.now && (clock.index === cursor.cursor + 1 ||
            this.predict.now - timing.ends[0] >= tuning.contextSeconds);
        // A timed burst by itself cannot queue several unverified steps.
        if (agreed || (clock?.hasSpeechVariation(this.predict.now) && (pair || complete))) {
          this.heardThrough = cursor.cursor + 1;
        }
      }
    }
    this.previousExact = exact;
    // A single revised answer may flicker between two spellings. Once contradicted, only
    // reopen the word on a verified advance or a repeated exact match.
    if (repeated > this.disputed) this.disputed = -1;
    // A rejected decode can invalidate the server's stable prefix even when its
    // next look restores the page word and the one after it. Let that pair
    // restore one step only. Keep the block until confirmation or agreement.
    if (this.disputed === cursor.cursor && this.supported >= cursor.cursor + 2 &&
        timing?.starts && timing.ends && timing.ends[1] - timing.starts[0] >= tuning.contextSeconds) {
      const key = (word: string) => word.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
      const first = key(spoken[0] ?? ""), next = key(spoken[1] ?? "");
      if (first.length >= 4 && first === key(cursor.wordAt(cursor.cursor)) &&
          next && next === key(cursor.wordAt(cursor.cursor + 1))) {
        this.aheadOf = Math.max(this.shown, cursor.cursor + 1);
        return;
      }
    }
    if (this.disputed >= 0) found = Math.min(this.disputed, found);
    // Untimed engines have no acoustic hint. A first look can cover two words, then
    // only one new word beyond the common prefix of consecutive interims.
    const limit = timing ? this.supported + PredictiveFocus.tuning.maxAhead :
      Math.max(cursor.cursor + tuning.interimLead, this.supported + 1);
    this.aheadOf = Math.max(this.shown, Math.min(found, limit));
    if (timing) this.anchor(spoken, found, timing);
    return;
  }

  /**
   * A fast reader may say several words before the first answer. Use the span of the
   * decoded audio, never the age of the request. A compressed CTC tail is often revised.
   * Move only over exact page words inside the supported prefix (see heard).
   */
  private supportedTokens(length: number, { starts, ends }: HeardTiming) {
    if (!length || !starts || !ends || starts.length !== length || ends.length !== length) return 0;
    for (let i = 0; i < length; i++) {
      if (!Number.isFinite(starts[i]) || !Number.isFinite(ends[i]) || ends[i] < starts[i] ||
          (i && starts[i] < ends[i - 1] - 0.001)) return 0;
    }
    const tuning = ReadingFocus.tuning;
    const last = length - 1;
    // With no separator frame (40 ms, allowing for rounding), the previous vowel
    // must not lend its peak to a clipped final token. Require a peak at or after
    // that token's own start. A separated word can tolerate timing jitter.
    const separate = !last || starts[last] - ends[last - 1] >= 0.035;
    const span = ends[last] - starts[last];
    const singleFrame = Math.abs(span - 0.04) < 0.001 && starts[last] - starts[0] >= tuning.contextSeconds;
    if (span >= tuning.spanSeconds || (tuning.checkVoice && (separate || singleFrame) &&
        this.predict.voicedNear(starts[last], ends[last], separate ? 0.08 : 0))) return length;
    let count = 0;
    while (count < length && ends[count] <= ends[last] - tuning.contextSeconds) count++;
    // A clipped suffix need not hold a complete, separately voiced token.
    while (count < last && ends[count] - starts[count] >= 0.12 && starts[count + 1] - ends[count] >= 0.035 &&
        this.predict.voicedNear(starts[count], ends[count], 0)) count++;
    return count;
  }

  /** Audio time advanced (one call per microphone block). Returns the focus index. */
  tick(time: number) {
    this.predict.tick(time);
    if (this.predict.timing && PredictiveFocus.tuning.enabled && this.disputed < 0 && !this.predict.paused) {
      const recognized = this.stream.fluent(time) ||
        (this.supported > this.cursor.cursor && this.fragmentEnd === -Infinity);
      this.predict.timing.advance(time, this.focus, this.cursor.cursor, recognized);
    }
    return this.show();
  }

  /** A syllable nucleus heard on the device. Returns the focus index. */
  nucleus(nucleus: Nucleus) {
    this.predict.nucleus(nucleus);
    return this.show();
  }

  /**
   * Anchor the prediction on the server's answer: the focus `found` and the time by which the words
   * before it were said. Pause projection on a conflicting fragment. A second contradictory
   * response, a refusal of the verified text or an endpoint can correct a one-word lead.
   */
  private anchor(spoken: string[], found: number, timing: HeardTiming) {
    const cursor = this.cursor;
    const prefix = ReadingFocus.tuning.focusStrict ? ReadingFocus.tuning.focusPrefix : 0;
    const at = (count: number) => count === 0 ? cursor.cursor :
      ReadingFocus.tuning.focusStrict ? cursor.ahead(spoken.slice(0, count), prefix) : legacyAhead(cursor, spoken.slice(0, count));
    let used = spoken.length;
    while (used > 0 && at(used - 1) >= found) used--;
    let index = found, time = used > 0 ? timing.ends?.[used - 1] : timing.base;
    // The last word moved the focus while unfinished (focusPrefix): it is still being said, so the
    // prediction anchors at its start, on that word.
    if (used > 0 && used === spoken.length && prefix && cursor.ahead(spoken.slice(0, used), 0) < found && timing.starts?.[used - 1] !== undefined) {
      index = cursor.ahead(spoken.slice(0, used), 0);
      time = timing.starts[used - 1] - 0.02;
    }
    if (time !== undefined && Number.isFinite(time)) this.predict.anchorAt(index, time);
    if (used === spoken.length || found >= cursor.length) return;
    // Heard after the focus and followed by another word: not the page word. A filler, [unk] or a
    // one- or two-letter fragment is not evidence.
    for (let i = used; i < spoken.length - 1; i++) {
      const token = spoken[i];
      if (token === UNKNOWN_WORD || [...normalizeWord(token)].length <= 2) continue;
      if (this.disputed === found || this.shown > found + ReadingFocus.tuning.hold) {
        this.aheadOf = Math.min(this.aheadOf, found);
      }
      this.disputed = found;
      this.predict.block(found);
      return;
    }
    // A final fragment can still grow into the expected word. Preserve native letters.
    const clean = (word: string) => word.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
    const fragment = clean(spoken[used]);
    if (fragment && !clean(cursor.wordAt(found)).startsWith(fragment)) this.predict.block(found);
  }
}

/** The release rule (before 2026-12-11): normalizeWord equality, word by word, from the cursor. */
function legacyAhead(cursor: VerifiedReadingCursor, spoken: string[]) {
  let index = cursor.cursor;
  for (const token of spoken) {
    const said = normalizeWord(token);
    if (!said || token === UNKNOWN_WORD) continue;
    // Punctuation-only page tokens («—») are passed over, they are never spoken.
    while (index < cursor.length && !normalizeWord(cursor.wordAt(index))) index++;
    const target = normalizeWord(cursor.wordAt(index));
    if (!target || said !== target) break;
    index++;
  }
  return index;
}
