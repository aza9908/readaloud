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
  const parts: string[] = [];
  let start = 0;
  for (let k = 0; k < at.length - 1; k++) {
    const left = at[k], right = at[k + 1];
    const between = right - left - 1;
    let cut = between <= 1 ? left + 1 : right - 1;
    // Russian school rule: syllables stay open, so a consonant group moves to the next syllable
    // (по-слы-шал-ся), unless it starts with a sonorant (кор-зин-ка, боль-шой).
    if (language === "ru" && between >= 2) cut = /[рлмнй]/iu.test(letters[left + 1]) ? left + 2 : left + 1;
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
  const struggled = new Map(Object.entries(hardWords).map(([w, n]) => [plainWord(w), n]));
  let position = 0;
  for (const page of pages) {
    let sentenceStart = true;
    for (const raw of page.split(/\s+/).filter(Boolean)) {
      position++;
      const word = bare(raw);
      const key = plainWord(word);
      const startsSentence = sentenceStart || /^[«"—–-]/u.test(raw);
      sentenceStart = /[.!?…]["»)]?$/u.test(raw);
      if (!key || seen.has(key)) continue;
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

/** Did the child say this word? Exact, like reading credit: a near miss is a reason to try again. */
export function saidWord(transcript: string, word: string): boolean {
  const target = plainWord(word);
  return transcript.split(/\s+/).some(token => plainWord(token) === target);
}
