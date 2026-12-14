/**
 * syllableDisplay.ts — long words shown split into syllables for the youngest readers.
 *
 * Philologist review, 2026-12-09: «длинные слова разделить на слоги». Owner, 2026-12-11: for a
 * child of 6–7 a long word (three syllables or more, or seven letters or more) is shown with a
 * hyphen between its syllables: «при-бе-жа-ла», «қа-лам-гер», "but-ter-fly".
 *
 * DISPLAY ONLY. A word token of the page («Колобок,», «жили-были», «бүркітші») is cut into pieces
 * whose concatenation is EXACTLY the token. The reading surface wraps each piece in a span inside
 * the one word element, and the hyphen between pieces is drawn by CSS (`.syl-sep::before`), so the
 * element's text, its data-word-index and the word the reading engine and the aligner match stay
 * what they were. The cursor highlight lights the whole word element, hyphens included.
 *
 * Syllables per language:
 * - Russian: the school rule of pronunciation.ts (open syllables, «я-бло-ко», «ма-лень-кий»).
 * - Kazakh: the vowel-based splitter of phonetics.ts with Kazakh consonant clusters («қа-лам-гер»).
 * - English: the TeX en-US hyphenation patterns (Liang's patterns as shipped by the `hyphen`
 *   package, ISC; the patterns are free to copy and redistribute). They are loaded on demand with
 *   `prepareSyllables("en")`, so a Russian or Kazakh reader never downloads them.
 * Leading punctuation joins the first syllable, trailing punctuation the last, a hyphen inside the
 * word stays at the end of the syllable before it. SyllableDisplay gives that printed hyphen
 * extra space via CSS, so neither a second hyphen nor any whitespace enters the word.
 *
 * Pure apart from the lazily loaded English patterns; covered by test/readingAids.test.mjs.
 */
import { teachingSyllables } from "./pronunciation";
import type { Language } from "./types";

/** A word is long enough to split from this many syllables… */
export const MIN_SYLLABLES = 3;
/** …or from this many letters. */
export const MIN_LETTERS = 7;

type Breaker = (word: string) => string[];
let englishBreaker: Breaker | null = null;
let englishLoading: Promise<void> | null = null;
const SOFT = "­";

/**
 * Loads what the language needs before syllables can be shown (only English needs anything).
 * Resolves true when syllables are ready, false when the English patterns failed to load.
 */
export async function prepareSyllables(language: Language): Promise<boolean> {
  if (language !== "en" || englishBreaker) return true;
  englishLoading ??= import("hyphen/en-us").then(module => {
    const hyphenate = (module as { hyphenateSync?: (text: string, options?: object) => string }).hyphenateSync
      ?? (module as { default: { hyphenateSync: (text: string, options?: object) => string } }).default.hyphenateSync;
    englishBreaker = word => hyphenate(word, { hyphenChar: SOFT, minWordLength: 4 }).split(SOFT);
  });
  try { await englishLoading; return true; } catch { englishLoading = null; return false; }
}

export function syllablesReady(language: Language): boolean {
  return language !== "en" || !!englishBreaker;
}

/** The syllables of one hyphen-free part, or null when they cannot be mapped back onto it. */
function partSyllables(part: string, language: Language): { pieces: string[]; count: number } | null {
  const spoken = teachingSyllables(part, language);
  const count = Math.max(1, spoken.length);
  let pieces: string[];
  if (language === "en") {
    if (!englishBreaker) return null;
    pieces = englishBreaker(part).filter(Boolean);
  } else {
    pieces = spoken;
  }
  return pieces.length && pieces.join("") === part ? { pieces, count } : { pieces: [part], count };
}

/**
 * The token cut into syllable pieces (joined they give the token back), or null when the word is
 * short (fewer than MIN_SYLLABLES syllables and fewer than MIN_LETTERS letters), not a word, or
 * cannot be split.
 */
export function syllablePieces(token: string, language: Language): string[] | null {
  const match = /^([^\p{L}]*)(.*?)([^\p{L}]*)$/u.exec(token);
  if (!match) return null;
  const [, lead, core, tail] = match;
  if (!core || /[^\p{L}\p{M}'’‐‑-]/u.test(core)) return null;
  const pieces: string[] = [];
  let count = 0;
  let letters = 0;
  for (const part of core.split(/([-‐‑])/u)) {
    if (!part) continue;
    if (/^[-‐‑]$/u.test(part)) {
      if (!pieces.length) return null;
      pieces[pieces.length - 1] += part;
      continue;
    }
    const split = partSyllables(part, language);
    if (!split) return null;
    count += split.count;
    letters += [...part.replace(/[^\p{L}]/gu, "")].length;
    pieces.push(...split.pieces);
  }
  if ((count < MIN_SYLLABLES && letters < MIN_LETTERS) || pieces.length < 2) return null;
  pieces[0] = lead + pieces[0];
  pieces[pieces.length - 1] += tail;
  return pieces.join("") === token ? pieces : null;
}

/** Whether a hyphen is drawn before this piece: not before the first, not after a real hyphen. */
export function separatorBefore(pieces: readonly string[], index: number): boolean {
  return index > 0 && !/[-‐‑]$/u.test(pieces[index - 1]);
}

/** Plain-text spelling with the generated syllable breaks. Visual margins on real hyphens are CSS only. */
export function shownWithHyphens(token: string, language: Language): string {
  const pieces = syllablePieces(token, language);
  if (!pieces) return token;
  return pieces.map((piece, i) => (separatorBefore(pieces, i) ? "-" : "") + piece).join("");
}
