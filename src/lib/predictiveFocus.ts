/**
 * The predictive layer of the purple focus: moves it word by word with the reader's voice, before
 * the speech server has written the words. It never credits anything: credit, coins, misses and
 * passes stay with VerifiedReadingCursor on the server's verified words.
 *
 * How (the page text is known, so only "how far" is unknown):
 *  - each page word has an expected number of syllables (`expectedSyllables`: Russian and Kazakh
 *    count vowels, as the syllable splitters of pronunciation.ts do; English counts vowel groups);
 *  - the server's answers give an ANCHOR: the focus index it reached and the audio time by which the
 *    words before it were said (the end time of the last word it heard, from the decoder's
 *    timestamps);
 *  - the syllable nuclei the device hears after the anchor time (SyllableTracker) are spent on the
 *    expected syllables of the words from the anchor on; a word whose last syllable has been heard is
 *    passed. A nucleus is confirmed as its vowel fades, so the last one of a word lands near the
 *    word's end: the focus moves within ~50-100 ms of the voice instead of 0.4-0.5 s;
 *  - bounded: at most `maxAhead` words past the server's focus and only on nuclei within `maxLead` s
 *    of the anchor; nothing moves in a pause (no nuclei); a word the server heard WRONG (a
 *    substitution, or a skip seen as the next page word missing) blocks the prediction at that word,
 *    and the focus snaps back to it.
 *
 * Prior art: a reading tutor that projects the highlight forward from the last confirmed word by the
 * reader's pace, at most two words, paused by a VAD (TalTech, NLP4CALL 2026: median word-transition
 * delay 264 → 87 ms). Here the projection is driven by the syllables actually heard, not by time.
 *
 * Pure, shared by the app (ReadingFocus in useSpeechReader) and the latency harness.
 */
import { WordBoundary, type HighlightMode, type TimingModel } from "./wordBoundary";
import { teachingSyllables } from "./pronunciation";
import type { Nucleus } from "./syllableTracker";
import type { Language } from "./types";

const VOWELS_EN = /[aeiouy]+/gu;

/** Syllables a reader says for this page token; 0 for punctuation only («—», «…») and «в», «к», «с». */
export function expectedSyllables(word: string, language: Language): number {
  const letters = word.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{N}'-]/gu, "");
  if (!/[\p{L}\p{N}]/u.test(letters)) return 0;
  if (/^\p{N}+$/u.test(letters)) return Math.max(1, Math.min(4, letters.length)); // a number: a rough guess
  if (language === "en") {
    let count = 0;
    for (const part of letters.split(/[-']/u)) {
      if (!part) continue;
      let groups = part.match(VOWELS_EN)?.length ?? 0;
      // Silent final e ("make", "lake"), but not "-le" after a consonant ("little", "apple").
      if (groups > 1 && /[^aeiouy]e$/u.test(part) && !/[^aeiouy]le$/u.test(part)) groups--;
      // "-ed" after anything but t/d is not a syllable ("jumped", "played").
      if (groups > 1 && /[^aeiouytd]ed$/u.test(part)) groups--;
      count += Math.max(1, groups);
    }
    return Math.max(1, count);
  }
  // A Russian preposition without a vowel («в», «к», «с») has no nucleus of its own: it is said with
  // the next word, so the prediction passes it together with the word before.
  if (!/[аеёиоуыэюяәіөұүaeiouy]/u.test(letters)) return 0;
  return Math.max(1, teachingSyllables(word, language).length);
}

/** Where the server's answer leaves the focus, and the audio time by which the words before it were said. */
export interface Anchor { index: number; time: number }

export class PredictiveFocus {
  /**
   * Numbers so the harness can score variants (LAT_TUNE):
   *  - enabled: 1 = the predictive layer moves the focus, 0 = off (the server focus only).
   *  - maxAhead: steps beyond the anchor, shared with unstable words in ReadingFocus.
   *  - maxLead: seconds after the anchor time within which nuclei count.
   *  - guard: seconds after the anchor time before nuclei count (the decoder's timestamps of a word's
   *    last letter fall a little before its vowel fades).
   *  - snapOnAnchor: 1 = a new anchor recomputes the prediction (it may move back); 0 = forward only
   *    until a block or a final result.
   *  - block: 1 = a word the server heard wrong stops the prediction there and the focus snaps back
   *    to it; 2 = the prediction only stops where it stands (a final result then settles it); 3 = stops
   *    on the first refusal, snaps back when the next answer refuses the same word again; 0 = ignored.
   *  - settleKeeps: 1 = at a final result the syllables heard after the phrase still count from the
   *    verified cursor; 0 = the focus goes back to the cursor.
   *  - passDelay: seconds after a word's last nucleus is confirmed before the word is passed (the
   *    consonants after the vowel); needs `tick` calls (one per microphone block).
   *  - peakDelay: cap the wait from a sustained vowel's peak, but always observe its dip
   *    and wait at least minAfterDip for that path. Zero disables the cap.
   */
  // ReadingFocus shares this lead with unstable partial words. A syllable is evidence of
  // speech, not the identity of the next word. VITE_PREDICTIVE_FOCUS=0 disables projection.
  static tuning = {
    enabled: 1, maxAhead: 1, maxLead: 2.4, guard: 0.15, snapOnAnchor: 0, block: 1,
    passDelay: 0.1, peakDelay: 0.18, minAfterDip: 0.016, settleKeeps: 1,
  };

  timing?: WordBoundary;
  private mode: HighlightMode = "off";
  private ensemble?: TimingModel;

  /** Called before capture, or while paused. KK and untimed readers keep the original rule. */
  setTiming(mode: HighlightMode, model?: TimingModel) {
    this.mode = mode;
    this.ensemble = model;
    this.timing = mode !== "off" && (this.language === "en" || this.language === "ru")
      ? new WordBoundary(this.words, this.language, this.syllables, mode === "fast", model) : undefined;
    this.timing?.reset(this.anchor.index, this.now);
  }

  get paused() { return this.blocked >= 0; }

  private syllables: number[] = [];
  private words: string[] = [];
  private language: Language = "ru";
  private anchor: Anchor = { index: 0, time: 0 };
  private nuclei: { peak: number; at: number }[] = [];
  private blocked = -1;
  private refusedAt = -1;
  private refusals = 0;
  private predicted = 0;
  /** Latest tracker time seen (nucleus, voice event or answer timing). */
  now = 0;

  /** The page (words as the cursor holds them) and its language. */
  setPage(words: readonly string[], language: Language, index = 0) {
    if (words !== this.words || language !== this.language) {
      this.words = words as string[];
      this.language = language;
      this.syllables = words.map(word => expectedSyllables(word, language));
      this.setTiming(this.mode, this.ensemble);
    }
    this.reset(index);
  }

  /** Seek, page start, Shyraq speaking: the prediction starts again at this word from now on. */
  reset(index: number, time = this.now) {
    this.timing?.reset(index, time);
    this.nuclei = [];
    this.anchor = { index, time };
    this.blocked = -1;
    this.refusedAt = -1;
    this.predicted = index;
  }

  /** A new capture: its audio clock starts at zero again. */
  restart(index = this.anchor.index) {
    this.now = 0;
    this.reset(index, 0);
  }

  get index() { return this.predicted; }
  syllablesOf(index: number) { return this.syllables[index] ?? 0; }

  /** A delayed transcript needs its own acoustic evidence in each
   * non-overlapping word interval. No tolerance into the next vowel. */
  voicedInside(start: number, end: number) {
    return this.nuclei.some(({ peak }) => peak >= start && peak < end);
  }

  /** Independent support for a short word whose CTC output spans only one or two frames. */
  voicedNear(start: number, end: number, leftMargin = 0.08) {
    return this.nuclei.some(({ peak }) => peak >= start - leftMargin && peak <= end + 0.08);
  }

  /** The server's focus reached `index`; the words before it were said by `time`. */
  anchorAt(index: number, time: number) {
    this.timing?.anchor(index, time);
    this.now = Math.max(this.now, time);
    this.anchor = { index, time };
    if (this.blocked >= 0 && index > this.blocked) this.blocked = -1;
    if (index > this.refusedAt) this.refusedAt = -1;
    return this.update(!!PredictiveFocus.tuning.snapOnAnchor);
  }

  /** The server heard something else at this word: the prediction may not pass it. */
  block(index: number) {
    const mode = PredictiveFocus.tuning.block;
    if (!mode) return this.predicted;
    // The same word refused by two answers in a row (partial results are often revised once).
    this.refusals = this.refusedAt === index ? this.refusals + 1 : 1;
    this.refusedAt = index;
    const snap = mode === 1 || (mode === 3 && this.refusals >= 2);
    this.blocked = snap ? index : Math.max(index, this.blocked, this.predicted);
    return this.update(true);
  }

  /**
   * A final result: the verified cursor is the truth for the phrase that ended at `time`. Syllables
   * heard after it (the child already reads on) still count from the cursor, so a word read while the
   * phrase was being decoded is not taken back.
   */
  settle(index: number, time: number) {
    this.timing?.settle(index, time, this.now);
    this.now = Math.max(this.now, time);
    this.anchor = { index, time };
    this.blocked = -1;
    this.refusedAt = -1;
    if (!PredictiveFocus.tuning.settleKeeps) { this.predicted = index; return index; }
    return this.update(true);
  }

  nucleus(nucleus: Nucleus) {
    this.now = Math.max(this.now, nucleus.at);
    this.timing?.nucleus(nucleus);
    this.nuclei.push({ peak: nucleus.peak, at: nucleus.at });
    // Keep the last few seconds only.
    while (this.nuclei.length && this.nuclei[0].peak < nucleus.peak - 6) this.nuclei.shift();
    return this.update(false);
  }

  /** Audio time advanced (one call per microphone block): a delayed pass may be due. */
  tick(time: number) {
    this.now = Math.max(this.now, time);
    return PredictiveFocus.tuning.passDelay > 0 ? this.update(false) : this.predicted;
  }

  private next(index: number) {
    while (index < this.syllables.length && !this.syllables[index]) index++;
    return index;
  }

  private update(mayGoBack: boolean) {
    const tuning = PredictiveFocus.tuning;
    if (!tuning.enabled) { this.predicted = this.anchor.index; return this.predicted; }
    const { index, time } = this.anchor;
    let limit = Math.min(this.syllables.length, index + tuning.maxAhead);
    if (this.blocked >= 0) limit = Math.min(limit, this.blocked);
    let heard = 0;
    const due = this.now - tuning.passDelay;
    // At the page start there is no previous word's ending to filter out.
    const guard = index === 0 ? Math.min(tuning.guard, 0.14) : tuning.guard;
    for (const { peak, at } of this.nuclei) {
      if (peak <= time + guard || peak > time + tuning.maxLead) continue;
      // A long vowel can fade well after its peak. Count that elapsed time
      // toward the wait, without ever projecting from an unconfirmed peak.
      const faded = tuning.peakDelay > 0 && this.now - peak >= tuning.peakDelay &&
        this.now - at >= tuning.minAfterDip;
      if (at <= due + 1e-9 || faded) heard++;
    }
    // A leading «в» / «к» / «с» has no vowel. A clock tick alone must not pass it.
    let at = heard ? this.next(index) : index;
    while (heard && at < limit && heard >= this.syllables[at]) {
      heard -= this.syllables[at];
      at = this.next(at + 1);
    }
    at = Math.max(index, Math.min(at, limit));
    this.predicted = mayGoBack || this.blocked >= 0 ? at : Math.max(this.predicted, at);
    // A refusal can invalidate the previous speculative anchor itself.
    this.predicted = Math.min(this.predicted, limit);
    return this.predicted;
  }
}
