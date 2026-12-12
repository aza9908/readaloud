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
  /** The phrase's verified words were refused by the cursor (a word heard wrong at the cursor). */
  refused?: boolean;
  /** A word heard that is not the page word anchors the prediction but does not block it (stream answers, ReadingAudio.tuning.streamBlock 0). */
  noBlock?: boolean;
}

/**
 * The purple focus: where the child sees the reader standing. It moves on as soon as a partial
 * result hears a word (like Google Read Along), before the word is verified; credit and coins wait
 * for verification. Pure, so the app (useSpeechReader showHeard) and the evaluation harnesses
 * (speech/evaluation/cursor-latency.mjs, engine-sim.mjs) move it by the same rule.
 *
 * Within a phrase the focus only moves forward: partial results of a long Kazakh word can differ
 * from one look to the next, and a focus jumping back and forth looked broken. It settles on the
 * verified cursor when the phrase is final; a focus left ahead of the cursor then is a rollback
 * (a wrong optimistic highlight), counted for the harnesses.
 *
 * With the server engine a second, predictive layer (PredictiveFocus) moves the focus on the
 * syllables the device hears, ahead of the server's words, within a bounded window; the server's
 * answers anchor it, block it on a word heard wrong, and settle it on a final result.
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
  static tuning = { focusStrict: 1, focusPrefix: 4 };
  private aheadOf = 0;
  private shown = 0;
  readonly predict = new PredictiveFocus();
  /** Words the focus had passed that the verified cursor then had not: wrong optimistic highlights. */
  rolledBack = 0;
  /** Words the focus moved past before they were verified. */
  moved = 0;
  /** Times the shown focus went back (a snap back to the word the server heard). */
  snaps = 0;

  constructor(private readonly cursor: VerifiedReadingCursor) {}

  /** The focus shown: the server's focus or the prediction, whichever is further. */
  get focus() { return Math.max(this.aheadOf, this.cursor.cursor, this.predicted()); }

  private predicted() { return PredictiveFocus.tuning.enabled ? this.predict.index : 0; }

  /** A new page (the cursor already holds it) in this language. */
  setPage(words: readonly string[], language: Language) {
    this.predict.setPage(words, language, this.cursor.cursor);
    this.reset();
  }

  reset() {
    this.aheadOf = this.cursor.cursor;
    this.predict.reset(this.cursor.cursor);
    this.shown = this.cursor.cursor;
  }

  /** A new microphone capture (its audio clock starts at zero). */
  restart() {
    this.predict.restart(this.cursor.cursor);
    this.reset();
  }

  /** The visible focus after a change; counts moves and snaps. */
  private show() {
    const next = this.focus;
    const from = Math.max(this.shown, this.cursor.cursor);
    if (next > from) this.moved += next - from;
    else if (next < this.shown) {
      if (this.shown > this.cursor.cursor) this.rolledBack += this.shown - Math.max(next, this.cursor.cursor);
      this.snaps++;
    }
    this.shown = next;
    return next;
  }

  /** Words just heard after the verified ones (`settle`: the phrase is final). Returns the focus index. */
  heard(spoken: string[], settle = false, timing?: HeardTiming) {
    const cursor = this.cursor;
    if (settle) {
      this.aheadOf = cursor.cursor;
      this.predict.settle(cursor.cursor, timing?.base ?? this.predict.now);
      return this.show();
    }
    const tuning = ReadingFocus.tuning;
    const found = tuning.focusStrict ? cursor.ahead(spoken, tuning.focusPrefix) : legacyAhead(cursor, spoken);
    const index = Math.max(found, Math.min(this.aheadOf, cursor.length));
    this.aheadOf = index;
    if (timing?.refused) this.predict.block(cursor.cursor);
    else if (timing) this.anchor(spoken, found, timing);
    return this.show();
  }

  /** Audio time advanced (one call per microphone block). Returns the focus index. */
  tick(time: number) {
    this.predict.tick(time);
    return this.show();
  }

  /** A syllable nucleus heard on the device. Returns the focus index. */
  nucleus(nucleus: Nucleus) {
    this.predict.nucleus(nucleus);
    return this.show();
  }

  /**
   * Anchor the prediction on the server's answer: the focus `found` and the time by which the words
   * before it were said. A heard word that did not move the focus, followed by another one, is a word
   * read wrong (or a skip): the prediction is blocked there and snaps back.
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
    if (time === undefined || !Number.isFinite(time)) return;
    this.predict.anchorAt(index, time);
    if (timing.noBlock) return;
    // Heard after the focus and followed by another word: not the page word. A filler, [unk] or a
    // one- or two-letter fragment is not evidence.
    for (let i = used; i < spoken.length - 1; i++) {
      const token = spoken[i];
      if (token === UNKNOWN_WORD || [...normalizeWord(token)].length <= 2) continue;
      this.predict.block(found);
      break;
    }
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
