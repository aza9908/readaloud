import { foldWord, isProfane } from "../../server/profanity.mjs";
import { contractionCovers, englishWidth, isPluralSlip } from "./englishWords";

// The cursor and parent metrics commit only the uninterrupted, exact prefix of a final utterance.
// ASR vocabularies often drop the dots over ё ("пошёл" comes back as "пошел", and server models
// usually have no ё at all), so a book word with ё never matched and the cursor froze on it.
// ё and е are folded on both sides, except where the dots change the word: все/всё, осел/осёл...
const distinctDots = new Set(["всё", "осёл", "нёбо", "падёж", "совершённый", "совершённо"]);
const foldDots = (part: string) => distinctDots.has(part) ? part : part.replace(/ё/gu, "е");

// Recognizers write numbers as digits ("3 поросенка") while books spell them out, and the
// reverse. A digit is credited only against a spelled form of the same number; two different
// words never become interchangeable through this table.
const numberForms = new Map<string, Set<string>>();
const spell = (digits: string, ...forms: string[]) => {
  const set = numberForms.get(digits) ?? new Set<string>();
  for (const form of forms) set.add(form);
  numberForms.set(digits, set);
};
const softRu = (word: string) => [word, word.slice(0, -1) + "и"];
spell("0", "ноль", "нуль", "нөл", "zero");
spell("1", "один", "одна", "одно", "одну", "одного", "одной", "одному", "одним", "одном", "бір", "one");
spell("2", "два", "две", "двух", "двум", "двумя", "екі", "two");
spell("3", "три", "трех", "трем", "тремя", "үш", "three");
spell("4", "четыре", "четырех", "четырем", "четырьмя", "төрт", "four");
spell("5", ...softRu("пять"), "five");
spell("6", ...softRu("шесть"), "алты", "six");
spell("7", ...softRu("семь"), "жеті", "seven");
spell("8", "восемь", "восьми", "сегіз", "eight");
spell("9", ...softRu("девять"), "тоғыз", "nine");
spell("10", ...softRu("десять"), "ten");
const teens = ["одиннадцать", "двенадцать", "тринадцать", "четырнадцать", "пятнадцать",
  "шестнадцать", "семнадцать", "восемнадцать", "девятнадцать", "двадцать", "тридцать"];
teens.forEach((word, i) => spell(String(i < 10 ? 11 + i : 30), ...softRu(word)));
["eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen", "twenty"]
  .forEach((word, i) => spell(String(11 + i), word));
spell("20", "жиырма"); spell("30", "отыз", "thirty");
spell("40", "сорок", "сорока", "қырық", "forty"); spell("50", "пятьдесят", "пятидесяти", "елу", "fifty");
spell("60", "шестьдесят", "алпыс", "sixty"); spell("70", "семьдесят", "жетпіс", "seventy");
spell("80", "восемьдесят", "сексен", "eighty"); spell("90", "девяносто", "тоқсан", "ninety");
spell("100", "сто", "ста", "жүз", "hundred"); spell("1000", "тысяча", "тысячу", "тысячи", "мың", "thousand");
const sameNumber = (a: string, b: string) => numberForms.get(a)?.has(b) || numberForms.get(b)?.has(a) || false;

// Some Kazakh recognizers join a name or split a compound without changing its sounds.
const kazakhWordBreaks = new Map([
  ["ертөстік", ["ер", "төстік"]],
  ["ержеткенде", ["ер", "жеткенде"]],
]);
const lexicalParts = (word: string) => (word.normalize("NFKC").toLowerCase().replace(/[’‘]/gu, "'")
  .match(/[\p{L}\p{M}\p{N}]+(?:'[\p{L}\p{M}\p{N}]+)*/gu) ?? [])
  .flatMap(part => kazakhWordBreaks.get(part) ?? [foldDots(part)]);

export const UNKNOWN_WORD = "[unk]";
/**
 * A swear word the recogniser wrote is treated as not understood: it is never credited and never
 * shown back to the child ("Слышу «…»"). A word that is on the page itself is kept.
 */
const screenProfanity = (word: string, page: Set<string>) => isProfane(word) && !page.has(foldWord(word)) ? UNKNOWN_WORD : word;
// Hesitations and one- or two-letter fragments a recognizer inserts between real words.
const fillers = new Set(["э", "ээ", "эм", "мм", "ну", "а", "ой", "ah", "uh", "um", "erm"]);
const isStray = (token: string) => token !== UNKNOWN_WORD && (fillers.has(token) || [...token].length <= 2);
export const MIN_WORD_CONFIDENCE = 0.82;

export class VerifiedReadingCursor {
  private words: string[] = [];
  private parts: string[][] = [];
  /** Folded page words, so a book's own word is never mistaken for swearing. */
  private pageWords = new Set<string>();
  private index = 0;
  private verifiedSince = 0;
  private pending = false;
  private discardPending = false;
  private misses = 0;
  private phrase?: { start: number; matched: number };

  get cursor() { return this.index; }
  get isPageComplete() { return this.index >= this.words.length; }
  wordAt(index: number) { return this.words[index] ?? ""; }

  private nextWord(index: number) {
    while (index < this.parts.length && !this.parts[index].length) index++;
    return index;
  }

  setPage(words: string[], start = 0) {
    this.words = words;
    this.parts = words.map(lexicalParts);
    this.pageWords = new Set(words.flatMap(word => [foldWord(word), ...word.split(/[-‐‑]/u).map(foldWord)]).filter(Boolean));
    this.seek(start);
  }

  seek(index: number) {
    this.dropPendingSpeech();
    this.index = this.nextWord(Math.min(this.words.length, Math.max(0, index)));
    this.verifiedSince = this.index;
    this.misses = 0;
  }

  dropPendingSpeech() { if (this.pending) this.discardPending = true; }
  beginRecognition() { this.pending = false; this.discardPending = false; this.phrase = undefined; }

  private wordWidth(index: number, heard: string[], offset: number) {
    const parts = this.parts[index];
    if (!parts?.length) return 0;
    if (parts.join("") === heard[offset]) return 1;
    if (parts.length === 1 && heard[offset] && sameNumber(parts[0], heard[offset])) return 1;
    if (parts.every((part,i) => part === heard[offset+i])) return parts.length;
    // English: the same word in the recogniser's spelling (dont, do not, two, color).
    return englishWidth(parts, heard, offset);
  }

  // Children often repeat the start of a line after a correction. Consume only a suffix
  // they have already read. The first unconfirmed word must still be spoken.
  private repeatedPrefix(heard: string[], at: number) {
    if (this.wordWidth(at, heard, 0)) return 0;
    for (let from = Math.max(this.verifiedSince, at - 8); from < at; from++) {
      let i = this.nextWord(from), offset = 0;
      while (i < at) {
        const width = this.wordWidth(i, heard, offset);
        if (!width) break;
        offset += width;
        i = this.nextWord(i+1);
      }
      if (i === at && offset) return offset;
    }
    return 0;
  }

  /**
   * Read Along behaviour: when the word the cursor waits on has already failed once (misheard
   * or mumbled) and the child has clearly read on, find where the child is (up to 6 words ahead)
   * and follow, instead of freezing the page. Skipped words are never credited.
   * Evidence must be strong: a page word heard exactly that is followed by the next page word
   * also heard exactly, or a long word (5+ letters) that does not occur in the skipped stretch.
   * One- and two-letter words («и», «в», «по», «на») may be passed even on the first attempt,
   * because said on their own the recogniser often hears nothing at all.
   */
  private resync(heard: string[], offset: number, next: number) {
    if (next !== this.index) return undefined;
    // Russian and Kazakh only: there the recogniser drops short words said alone.
    const tiny = (index: number) => { const word = this.parts[index]?.join("") ?? ""; return word.length <= 2 && /\p{Script=Cyrillic}/u.test(word); };
    const failed = this.misses >= 1;
    if (!failed && !tiny(next)) return undefined;
    let target = next;
    for (let step = 0; step < 6; step++) {
      // Without a failed attempt only tiny words may be passed over.
      if (!failed && !tiny(target)) return undefined;
      target = this.nextWord(target + 1);
      if (target >= this.parts.length) return undefined;
      for (const substitute of failed ? [0, 1] : [0]) {
        const at = offset + substitute;
        const width = this.wordWidth(target, heard, at);
        if (!width) continue;
        const following = this.nextWord(target + 1);
        const confirmed = following < this.parts.length && this.wordWidth(following, heard, at + width) > 0;
        const word = this.parts[target].join("");
        let unique = word.length >= 5;
        for (let i = next; unique && i < target; i++) if (this.parts[i].join("") === word) unique = false;
        if (confirmed || unique) {
          const skipped: number[] = [];
          for (let i = next; i < target; i = this.nextWord(i + 1)) skipped.push(i);
          return { offset: at, word: target, skipped };
        }
      }
    }
    return undefined;
  }

  private compare(text: string, at = this.index) {
    const heard = text.trim().split(/\s+/u).flatMap(word => word === UNKNOWN_WORD ? [word] : lexicalParts(word))
      .map(word => word === UNKNOWN_WORD ? word : screenProfanity(word, this.pageWords));
    const skipped: number[] = [];
    let next = at, matched = 0, offset = this.repeatedPrefix(heard, at);
    while (offset < heard.length && next < this.parts.length) {
      let width = this.wordWidth(next, heard, offset);
      // A stray short sound between words ("с", "в", "э", "ну") is not a reading error the child
      // made on the page: skip that one token when the very next heard word IS the page word.
      // Nothing is credited that was not heard exactly.
      if (!width && isStray(heard[offset]) && offset + 1 < heard.length) {
        const after = this.wordWidth(next, heard, offset + 1);
        if (after && !this.wordWidth(next, [heard[offset]], 0)) { offset++; width = after; }
      }
      // English: one heard contraction for two page words ("don't" read for "do not").
      if (!width) {
        const following = this.nextWord(next + 1);
        if (contractionCovers(heard[offset], [this.parts[next], this.parts[following] ?? []])) {
          offset++;
          matched += 2;
          next = this.nextWord(following + 1);
          continue;
        }
      }
      // The second attempt at a long English word: a plural ending added or dropped ("rocket" for
      // "rockets") is how the recogniser hears it, not a new mistake, so it is credited this time.
      if (!width && next === this.index && this.misses >= 1 && this.parts[next].length === 1 &&
          isPluralSlip(this.parts[next][0], heard[offset])) width = 1;
      if (!width) {
        const jump = this.resync(heard, offset, next);
        if (!jump) break;
        skipped.push(...jump.skipped);
        next = jump.word;
        offset = jump.offset;
        continue;
      }
      offset += width;
      matched++;
      next = this.nextWord(next+1);
    }
    const mismatch = offset < heard.length && next < this.parts.length ? heard[offset] : "";
    return { next, matched, mismatch, skipped };
  }

  preview(text: string) {
    this.pending ||= !!text.trim();
    return this.discardPending ? this.index : this.compare(text).next;
  }

  /** Streaming decoders send the cumulative closed words of one utterance, followed by its endpoint. */
  confirm(text: string, final = true) {
    const before = this.index;
    const phrase = this.phrase ?? {start: before, matched: 0};
    const result = this.discardPending ? {next: before, matched: phrase.matched, mismatch: "", skipped: [] as number[]} : this.compare(text, phrase.start);
    const accepted = !this.discardPending && !result.mismatch && result.next >= before;
    const advanced = Math.max(0, result.next - before);
    const matched = advanced ? result.matched - phrase.matched : 0;
    this.index += advanced;
    if (matched) this.misses = 0;
    let mismatch = final && result.next >= this.index ? result.mismatch : "";
    const struggled: number[] = [];
    const passed: number[] = [];
    if (mismatch && mismatch !== UNKNOWN_WORD && ++this.misses >= 2) {
      // Read Along behaviour: a word that failed twice is left behind so the page keeps moving.
      // It is remembered as a struggle and shown as skipped, never credited.
      struggled.push(this.index);
      passed.push(this.index);
      this.index = this.nextWord(this.index + 1);
      this.verifiedSince = this.index;
      this.misses = 0;
      mismatch = "";
    }
    if (final) this.beginRecognition();
    else {
      this.pending ||= !!text.trim();
      this.phrase = {start: phrase.start, matched: phrase.matched + matched};
    }
    const total = this.index - before;
    const skipped = total ? [...result.skipped.filter(index => index >= before && index < this.index), ...passed] : [];
    return {advanced: total, matched, mismatch, struggled, accepted, skipped};
  }
}
