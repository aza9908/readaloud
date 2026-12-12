import { normalizeWord, withinDistanceOne } from "./alignment";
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
  /** First short look. Can only display a matching prefix, never block or count for credit. */
  opening?: boolean;
  /** The phrase's verified words were refused by the cursor (a word heard wrong at the cursor). */
  refused?: boolean;
}

/**
 * The purple focus: where the child sees the reader standing. It moves on as soon as a partial
 * result hears a word (like Google Read Along), before the word is verified; credit and coins wait
 * for verification. Pure, so the app (useSpeechReader showHeard) and the evaluation harnesses
 * (speech/evaluation/cursor-latency.mjs, engine-sim.mjs) move it by the same rule.
 *
 * A single interim hypothesis may be rewritten. Let a repeated exact prefix carry the focus
 * further, but share one speculative allowance between the remaining text and the audio.
 * A shortened interim alone does not rewind the reader. A refusal or final can correct it.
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
  static tuning = {
    focusStrict: 1, focusPrefix: 4,
    interimLead: 2,       // maximum initial lead without timestamps (browser and offline ASR)
    contextSeconds: 0.16, // four frames to the right of an exact token
    spanSeconds: 0.16,    // or the token itself spans at least four 40 ms frames
    checkVoice: 1,        // support short tokens independently from a vowel peak
    hold: 1,              // tolerate one disputed step until another answer
  };
  private continuation = 0;
  private agreed = 0;
  private interimLimit = Infinity;
  private aheadOf = 0;
  private previousExact = 0;
  private supported = 0;
  private disputed = -1;
  // Keep the historical rule independent of the optional acoustic overlay.
  // In particular, a forecast must not turn one mismatch into two.
  private shown = 0;
  private visible = 0;
  readonly predict = new PredictiveFocus();
  /** Words the focus had passed that the verified cursor then had not: wrong optimistic highlights. */
  rolledBack = 0;
  /** Words the focus moved past before they were verified. */
  moved = 0;
  /** Times the shown focus went back (a snap back to the word the server heard). */
  snaps = 0;

  constructor(private readonly cursor: VerifiedReadingCursor) {}

  get focus() {
    return Math.max(this.regular, this.predict.timing?.index ?? 0);
  }

  /** A conflict cancels any unpainted guesses. The display will hold its
   * current word until the reader catches up or explicitly chooses a word. */
  get motionTarget() {
    const clock = this.predict.timing;
    const target = Math.min(this.focus, this.interimLimit);
    if (clock && !clock.hasSpeechVariation(this.predict.now)) {
      return Math.min(target, Math.max(this.cursor.cursor, this.agreed));
    }
    const supported = Math.max(this.cursor.cursor, this.supported);
    if (this.disputed >= 0 || this.predict.paused) {
      return Math.max(this.continuation, Math.min(target, supported));
    }
    return clock?.waitingForVoice(this.predict.now, target) ? Math.min(target, supported) : target;
  }

  frame(db: number, zcr: number, share: number, time: number) {
    this.predict.timing?.frame(db, zcr, share, time);
  }

  private get regular() {
    const cursor = this.cursor.cursor;
    const tuning = PredictiveFocus.tuning;
    const limit = Math.max(cursor, this.supported) + tuning.maxAhead;
    const prediction = tuning.enabled ? Math.min(this.predict.index, limit) : cursor;
    return Math.max(this.aheadOf, cursor, prediction);
  }

  /** A new page (the cursor already holds it) in this language. */
  setPage(words: readonly string[], language: Language) {
    this.predict.setPage(words, language, this.cursor.cursor);
    this.reset();
  }

  reset() {
    this.interimLimit = Infinity;
    this.agreed = this.cursor.cursor;
    this.continuation = 0;
    this.disputed = -1;
    this.previousExact = this.supported = this.aheadOf = this.cursor.cursor;
    this.predict.reset(this.cursor.cursor);
    this.visible = this.shown = this.cursor.cursor;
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
    const next = Math.max(this.shown, this.predict.timing?.index ?? 0);
    const from = Math.max(this.visible, this.cursor.cursor);
    if (next > from) this.moved += next - from;
    else if (next < this.visible) {
      if (this.visible > this.cursor.cursor) this.rolledBack += this.visible - Math.max(next, this.cursor.cursor);
      this.snaps++;
    }
    this.visible = next;
    return next;
  }

  /** Words just heard after the verified ones (`settle`: the phrase is final). Returns the focus index. */
  heard(spoken: string[], settle = false, timing?: HeardTiming) {
    this.update(spoken, settle, timing);
    const clock = this.predict.timing;
    this.continuation = clock && !settle && timing && (this.disputed >= 0 || this.predict.paused)
      ? this.timedContinuation(spoken, timing) : 0;
    if (clock) {
      if (!timing) clock.reset(this.cursor.cursor, this.predict.now);
      else if (this.disputed >= 0 || this.predict.paused) clock.cancel();
    }
    return this.show();
  }

  private update(spoken: string[], settle: boolean, timing?: HeardTiming) {
    const cursor = this.cursor;
    this.interimLimit = Infinity;
    this.agreed = cursor.cursor;
    if (settle) {
      this.disputed = -1;
      this.previousExact = this.supported = this.aheadOf = cursor.cursor;
      this.predict.settle(cursor.cursor, timing?.base ?? this.predict.now);
      return;
    }
    if (timing?.refused) {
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
    const common = n === undefined ? this.previousExact : n > 0 ? cursor.ahead(spoken.slice(0, n)) : cursor.cursor;
    const repeated = Math.max(cursor.cursor, Math.min(exact, common));
    this.agreed = repeated;
    // A browser may append several invented words to a correct interim and
    // retract them on the next callback. Hold that burst for local agreement.
    if (!timing) {
      this.interimLimit = exact > repeated + 1 ? Math.max(cursor.cursor + 1, repeated) : exact;
    }
    this.supported = repeated;
    if (timing && exact > repeated) {
      const count = this.supportedTokens(spoken.length, timing);
      const timed = count === spoken.length ? exact : count ? cursor.ahead(spoken.slice(0, count)) : cursor.cursor;
      this.supported = Math.max(repeated, Math.min(exact, timed));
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
    return count;
  }

  /**
   * A decoder can keep revising one difficult word long after the child has
   * continued. Recover the display only after two timed, exact words in their
   * original positions. No search ahead, new prediction anchor or credit.
   */
  private timedContinuation(spoken: string[], timing: HeardTiming) {
    const { starts, ends } = timing;
    if (!starts || !ends || timing.refused || timing.opening || spoken.length < 3) return 0;
    const start = this.cursor.cursor;
    const count = Math.min(this.supportedTokens(spoken.length, timing), this.cursor.length - start, 10);
    if (count < 3 || starts[0] < 0) return 0;
    const key = (word: string) => word.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
    let mismatch = -1, letters = 0;
    for (let j = 0; j < count; j++) {
      const target = key(this.cursor.wordAt(start + j)), heard = key(spoken[j]);
      if (!target || !heard || spoken[j] === UNKNOWN_WORD || ends[j] <= starts[j]) return 0;
      if (target === heard) {
        if (mismatch >= 0) letters += target.length;
        continue;
      }
      if (mismatch >= 0 || target.length < 4 || heard.length < 3) return 0;
      const fragment = target.length >= 6 && target.startsWith(heard) && heard.length * 2 >= target.length;
      if (!fragment && !withinDistanceOne(target, heard)) return 0;
      mismatch = j;
    }
    if (mismatch < 0 || count - mismatch < 3 || letters < 5 ||
        ends[count - 1] - starts[mismatch] < 0.13 * (count - mismatch)) return 0;
    return start + count;
  }

  /** Audio time advanced (one call per microphone block). Returns the focus index. */
  tick(time: number) {
    this.predict.tick(time);
    if (this.predict.timing && PredictiveFocus.tuning.enabled && this.disputed < 0 && !this.predict.paused) {
      this.predict.timing.advance(time, this.focus, this.cursor.cursor);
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
