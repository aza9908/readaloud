import { normalizeWord } from "./alignment";
import { UNKNOWN_WORD, type VerifiedReadingCursor } from "./verifiedReading";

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
   */
  static tuning = { focusStrict: 1, focusPrefix: 4 };
  private aheadOf = 0;
  /** Words the focus had passed that the verified cursor then had not: wrong optimistic highlights. */
  rolledBack = 0;
  /** Words the focus moved past before they were verified. */
  moved = 0;

  constructor(private readonly cursor: VerifiedReadingCursor) {}

  get focus() { return Math.max(this.aheadOf, this.cursor.cursor); }

  reset() { this.aheadOf = this.cursor.cursor; }

  /** Words just heard after the verified ones (`settle`: the phrase is final). Returns the focus index. */
  heard(spoken: string[], settle = false) {
    const cursor = this.cursor;
    if (settle) {
      if (this.aheadOf > cursor.cursor) this.rolledBack += this.aheadOf - cursor.cursor;
      this.aheadOf = cursor.cursor;
      return cursor.cursor;
    }
    const tuning = ReadingFocus.tuning;
    const found = tuning.focusStrict ? cursor.ahead(spoken, tuning.focusPrefix) : legacyAhead(cursor, spoken);
    const index = Math.max(found, Math.min(this.aheadOf, cursor.length));
    const from = Math.max(this.aheadOf, cursor.cursor);
    if (index > from) this.moved += index - from;
    this.aheadOf = index;
    return index;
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
