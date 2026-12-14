/**
 * trickyWords.ts — the pronunciation glossary: which words of a book are hard to read aloud,
 * and how to split them into syllables for a child.
 *
 * Like Bookbot's warm-up, the child meets the hardest words before the story starts: hears
 * each one, sees it in syllables and says it once. Words the child already struggled on
 * (profile.hardWords, filled by the aligner) come first, because those are proven hard for
 * this child, not just long.
 *
 * Pure and deterministic: the same book always gives the same list.
 */
import { normalizeWord } from "./alignment";
import { isProfane } from "../../server/profanity.mjs";
import type { Language } from "./types";

const VOWELS: Record<Language, string> = {
  ru: "аеёиоуыэюя",
  kk: "аәеёиоөуұүыіэюя",
  en: "aeiouy",
};
const KAZAKH_LETTERS = /[әғқңөұүһі]/gu;
// Syllables per word differ by language (ru ~2.0, kk ~2.25, en ~1.6), so "long" is relative.
const BASELINE: Record<Language, number> = { ru: 2, kk: 2.25, en: 1.6 };

/** Letters only, lower case; the form used to compare words. */
export function plainWord(raw: string): string {
  return raw.normalize("NFKC").toLowerCase().replace(/ё/gu, "е").replace(/[^\p{L}]+/gu, "");
}

/** The word as written on the page without surrounding punctuation ("«Репка»," → "Репка"). */
function bare(raw: string): string {
  return raw.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, "");
}

// Indices of vowels followed by a consonant that finishes a teaching
// syllable. Match stems so the same division survives a change of case.
function russianPracticeBreaks(word: string): number[] | undefined {
  if (/^медве[дж]/iu.test(word)) return [1]; // мед-ведь, мед-ве-жо-нок
  if (/^тесн/iu.test(word)) return [1]; // тес-на-я
  if (/^претесн/iu.test(word)) return [4]; // пре-тес-на-я
  if (/^лисичк/iu.test(word)) return [3]; // ли-сич-ка
  if (/^сестричк/iu.test(word)) return [1, 5]; // сес-трич-ка
}

/**
 * Split a word into syllables for display: "корзинка" → ["кор", "зин", "ка"].
 * One vowel per syllable; between two vowels a single consonant opens the next syllable
 * (ко-ро-ва). In Kazakh and English a consonant group splits before its last consonant
 * (бүр-кіт); Russian follows the school rule below. й, ь, ъ stay with
 * the syllable before. Good enough for teaching, not a dictionary hyphenator.
 */
export function syllables(word: string, language: Language): string[] {
  const letters = [...word];
  const vowels = VOWELS[language];
  const isVowel = (ch: string) => vowels.includes(ch.toLowerCase());
  const at = letters.map((ch, i) => isVowel(ch) ? i : -1).filter(i => i >= 0);
  if (at.length < 2) return [word];
  // Reading-card boundaries for clusters that are hard to sound out
  // in isolation. Keep the original letters, case and vowel offsets.
  const breaks = language === "ru" ? russianPracticeBreaks(word) : undefined;
  const parts: string[] = [];
  let start = 0;
  for (let k = 0; k < at.length - 1; k++) {
    const left = at[k], right = at[k + 1];
    const between = right - left - 1;
    let cut = between <= 1 ? left + 1 : right - 1;
    // Russian school rule: syllables stay open, so a consonant group moves to the next syllable
    // (по-слы-шал-ся), unless it starts with a sonorant (кор-зин-ка, боль-шой).
    if (language === "ru" && between >= 2) cut = /[рлмнй]/iu.test(letters[left + 1]) ? left + 2 : left + 1;
    if (between >= 2 && breaks?.includes(left)) cut = left + 2;
    // Keep й, ь, ъ with the previous syllable.
    while (cut < right && /[йьъ]/iu.test(letters[cut])) cut++;
    parts.push(letters.slice(start, cut).join(""));
    start = cut;
  }
  parts.push(letters.slice(start).join(""));
  return parts.filter(Boolean);
}

function longestConsonantRun(word: string, language: Language): number {
  let best = 0, run = 0;
  for (const ch of word) {
    if (/\p{L}/u.test(ch) && !VOWELS[language].includes(ch)) best = Math.max(best, ++run);
    else run = 0;
  }
  return best;
}

export interface TrickyWord {
  /** As written in the book, without punctuation. */
  word: string;
  /** Comparison form. */
  key: string;
  syllables: string[];
  /** The child already stumbled on it in an earlier reading. */
  practised: boolean;
}

/** How hard a word is to read aloud, relative to the language. 0 means not worth practising. */
export function difficulty(word: string, language: Language): number {
  const key = plainWord(word);
  const minLength = language === "en" ? 6 : 7;
  const count = syllables(key, language).length;
  if (key.length < minLength && count < 4) return 0;
  return count / BASELINE[language] * 2
    + Math.max(0, key.length - minLength) * .35
    + (key.match(KAZAKH_LETTERS)?.length ?? 0) * .6
    + Math.max(0, longestConsonantRun(key, language) - 2) * 1.2;
}

/**
 * The words to warm up on before reading, hardest first, at most `limit`.
 * Words the child struggled on before (hardWords: word → times) lead the list.
 */
export function pickTrickyWords(pages: string[], language: Language, hardWords: Record<string, number> = {}, limit = 5): TrickyWord[] {
  const seen = new Map<string, { word: string; score: number; first: number; practised: boolean }>();
  const struggled = new Map(Object.entries(hardWords).filter(([w]) => !isProfane(w)).map(([w, n]) => [plainWord(w), n]));
  let position = 0;
  for (const page of pages) {
    let sentenceStart = true;
    for (const raw of page.split(/\s+/).filter(Boolean)) {
      position++;
      const word = bare(raw);
      const key = plainWord(word);
      const startsSentence = sentenceStart || /^[«"—–-]/u.test(raw);
      sentenceStart = /[.!?…]["»)]?$/u.test(raw);
      // Never practise a swear word aloud, even one a book prints.
      if (!key || seen.has(key) || isProfane(word)) continue;
      // A capitalised word inside a sentence is usually a name; names are not reading practice.
      const name = /^\p{Lu}/u.test(word) && !startsSentence;
      const times = struggled.get(key) ?? 0;
      const score = difficulty(word, language) + times * 6;
      if (score <= 0 || (name && !times)) continue;
      seen.set(key, { word, score, first: position, practised: times > 0 });
    }
  }
  return [...seen.entries()]
    .sort(([, a], [, b]) => b.score - a.score || a.first - b.first)
    .slice(0, limit)
    .map(([key, { word, practised }]) => ({ word, key, syllables: syllables(word, language), practised }));
}

/**
 * The warm-up check. It is practice, not coins, so it is more forgiving than reading credit:
 * a recogniser writes a word said alone exactly only about two times in three
 * («старуха» comes back as «старува»), and an exact match kept refusing correct readings.
 */

/** The form compared: ё/е and Kazakh look-alike letters folded (as in alignment.ts), ь/ъ and doubled letters dropped. */
function heardForm(raw: string): string {
  return normalizeWord(raw).replace(/[ьъ]/gu, "").replace(/(.)\1+/gu, "$1");
}

/** Letters that may differ between the word and what was heard: none in a short word, one from five letters, two from nine. */
export function lettersForgiven(length: number): number {
  return length >= 9 ? 2 : length >= 5 ? 1 : 0;
}

/** Edit distance (insert, delete, replace), stopping early once it is above `limit`. */
function lettersApart(a: string, b: string, limit: number): number {
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(previous[j] + 1, row[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (row[j] < best) best = row[j];
    }
    if (best > limit) return limit + 1;
    previous = row;
  }
  return previous[b.length];
}

/** "said": the word was heard. "other": something else was heard. "silent": nothing was heard. */
export type WordHearing = "said" | "other" | "silent";

/**
 * Compare what the recogniser heard with the word on the card.
 *
 * The word counts as said when it is among the heard words: exactly, or starting with the
 * same letter and differing by the few letters lettersForgiven allows, also when the
 * recogniser split it into up to three pieces («пре большая», «кое как»). Anything else is
 * "other" and silence is "silent": neither is ever praised as correct.
 */
export function hearWord(transcript: string, word: string): WordHearing {
  const heard = transcript.split(/\s+/u).filter(token => token !== "[unk]").map(heardForm).filter(Boolean).slice(0, 24);
  if (!heard.length) return "silent";
  const target = heardForm(word);
  if (!target) return "other";
  const forgiven = lettersForgiven(target.length);
  for (let first = 0; first < heard.length; first++) {
    let joined = "";
    for (let last = first; last < heard.length && last < first + 3; last++) {
      joined += heard[last];
      if (joined === target) return "said";
      // The first letter is never forgiven: «ложка» for «кошка» is a different word, not a near miss.
      if (forgiven > 0 && joined[0] === target[0] && lettersApart(joined, target, forgiven) <= forgiven) return "said";
    }
    // Two words run together by the recogniser («нупребольшая»).
    if (target.length >= 6 && heard[first].includes(target)) return "said";
  }
  return "other";
}

/** Did the child say this word? See hearWord for the rule. */
export function saidWord(transcript: string, word: string): boolean {
  return hearWord(transcript, word) === "said";
}
