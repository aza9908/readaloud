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
   *  - maxAhead: words past the server's focus the prediction may reach.
   *  - maxLead: seconds after the anchor time within which nuclei count.
   *  - guard: seconds after the anchor time before nuclei count (the decoder's timestamps of a word's
   *    last letter fall a little before its vowel fades).
   *  - snapOnAnchor: 1 = a new anchor recomputes the prediction (it may move back); 0 = forward only
   *    until a block or a final result.
   */
  static tuning = { enabled: 1, maxAhead: 2, maxLead: 1.6, guard: 0.06, snapOnAnchor: 1 };

  private syllables: number[] = [];
  private words: string[] = [];
  private language: Language = "ru";
  private anchor: Anchor = { index: 0, time: 0 };
  private nuclei: number[] = [];
  private blocked = -1;
  private predicted = 0;
  /** Latest tracker time seen (nucleus, voice event or answer timing). */
  now = 0;

  /** The page (words as the cursor holds them) and its language. */
  setPage(words: readonly string[], language: Language, index = 0) {
    if (words !== this.words || language !== this.language) {
      this.words = words as string[];
      this.language = language;
      this.syllables = words.map(word => expectedSyllables(word, language));
    }
    this.reset(index);
  }

  /** Seek, page start, Shyraq speaking: the prediction starts again at this word from now on. */
  reset(index: number, time = this.now) {
    this.anchor = { index, time };
    this.blocked = -1;
    this.predicted = index;
  }

  /** A new capture: its audio clock starts at zero again. */
  restart(index = this.anchor.index) {
    this.now = 0;
    this.nuclei = [];
    this.reset(index, 0);
  }

  get index() { return this.predicted; }
  syllablesOf(index: number) { return this.syllables[index] ?? 0; }

  /** The server's focus reached `index`; the words before it were said by `time`. */
  anchorAt(index: number, time: number) {
    this.now = Math.max(this.now, time);
    this.anchor = { index, time };
    if (this.blocked >= 0 && index > this.blocked) this.blocked = -1;
    return this.update(!!PredictiveFocus.tuning.snapOnAnchor);
  }

  /** The server heard something else at this word: the prediction may not pass it. */
  block(index: number) {
    this.blocked = index;
    return this.update(true);
  }

  /** A final result: the verified cursor is the truth; nothing pending. */
  settle(index: number, time: number) {
    this.now = Math.max(this.now, time);
    this.anchor = { index, time };
    this.blocked = -1;
    this.predicted = index;
    return index;
  }

  nucleus(nucleus: Nucleus) {
    this.now = Math.max(this.now, nucleus.at);
    this.nuclei.push(nucleus.peak);
    // Keep the last few seconds only.
    while (this.nuclei.length && this.nuclei[0] < nucleus.peak - 6) this.nuclei.shift();
    return this.update(false);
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
    for (const peak of this.nuclei) if (peak > time + tuning.guard && peak <= time + tuning.maxLead) heard++;
    let at = this.next(index);
    while (at < limit && heard >= this.syllables[at]) {
      heard -= this.syllables[at];
      at = this.next(at + 1);
    }
    at = Math.max(index, Math.min(at, limit));
    this.predicted = mayGoBack || this.blocked >= 0 ? at : Math.max(this.predicted, at);
    if (this.blocked >= 0) this.predicted = Math.min(this.predicted, Math.max(index, this.blocked));
    return this.predicted;
  }
}
