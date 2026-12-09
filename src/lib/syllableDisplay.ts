/**
 * syllableDisplay.ts — long words shown in syllables for the youngest readers (philologist review,
 * 2026-12-09: «длинные слова разделить на слоги»).
 *
 * A word token of the page («Колобок,», «жили-были», «бүркітші») is cut into pieces whose
 * concatenation is EXACTLY the token, so the reading surface can wrap each syllable in its own
 * span inside the one word element. The word element, its index and its text stay what the
 * karaoke cursor and the recogniser use; only its children change.
 *
 * Syllables come from the teaching splitter (pronunciation.ts): the Russian school rule, the
 * Kazakh and English splitters of phonetics.ts. Leading punctuation joins the first syllable,
 * trailing punctuation the last, a hyphen stays at the end of the syllable before it.
 *
 * Pure, covered by test/syllableDisplay.test.mjs.
 */
import { teachingSyllables } from "./pronunciation";
import type { AgeBand } from "./readingLevel";
import type { Language } from "./types";

/** Bands that see syllables: the reader is still learning to decode long words. */
export const SYLLABLE_BANDS: readonly AgeBand[] = ["4-5", "6-7"];
/** A word is long enough to split from this many syllables. */
export const MIN_SYLLABLES = 3;

/** The syllables of one hyphen-free part, or the part whole when the splitter cannot map it back. */
function partSyllables(part: string, language: Language): string[] {
  const split = teachingSyllables(part, language);
  return split.length && split.join("") === part ? split : [part];
}

/**
 * The token cut into syllable pieces (joined they give the token back), or null when the word has
 * fewer than MIN_SYLLABLES syllables or is not a word.
 */
export function syllablePieces(token: string, language: Language): string[] | null {
  const match = /^([^\p{L}]*)(.*?)([^\p{L}]*)$/u.exec(token);
  if (!match) return null;
  const [, lead, core, tail] = match;
  if (!core || /[^\p{L}\p{M}'’‐‑-]/u.test(core)) return null;
  const pieces: string[] = [];
  let count = 0;
  for (const part of core.split(/([-‐‑])/u)) {
    if (!part) continue;
    if (/^[-‐‑]$/u.test(part)) {
      if (!pieces.length) return null;
      pieces[pieces.length - 1] += part;
      continue;
    }
    const syllables = partSyllables(part, language);
    count += syllables.length;
    pieces.push(...syllables);
  }
  if (count < MIN_SYLLABLES || pieces.length < 2) return null;
  pieces[0] = lead + pieces[0];
  pieces[pieces.length - 1] += tail;
  return pieces.join("") === token ? pieces : null;
}

/** Whether a book of this band is shown with syllables (when the parent has not turned them off). */
export function showsSyllables(band: AgeBand | undefined): boolean {
  return !!band && SYLLABLE_BANDS.includes(band);
}
