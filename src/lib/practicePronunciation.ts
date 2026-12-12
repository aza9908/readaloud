import { narrationStressOf, narrationText, stressKey } from "./narrationStress";
import { spokenWord, stressOf, syllablePlan, type Stress } from "./pronunciation";
import { practiceVowel } from "./ruPracticeStress";
import type { Language } from "./types";

type Overrides = ReadonlyMap<string, number>;
const russianWord = /^[а-яё]+(?:[-‐‑][а-яё]+)*$/iu;

/** Use the same reading for the red vowel, normal/slow audio and syllable replay. */
function practiceStress(word: string, language: Language, overrides?: Overrides): Stress {
  const original = stressOf(word, language);
  if (language !== "ru" || !russianWord.test(word)) return original;
  const parts = word.split("-");
  if (parts.length === 1 && (word.match(/[аеёиоуыэюя]/giu)?.length ?? 0) <= 1) {
    return { letters: original.letters, source: "single" };
  }
  // The dictionary knows compound names like «мышка-норушка» even when the parts
  // on their own have no entry. Book-specific readings take precedence.
  if (parts.length > 1 && original.source === "dictionary" &&
    !parts.some(part => overrides?.has(stressKey(part)))) return original;

  const letters: number[] = [];
  let offset = 0;
  for (const part of parts) {
    const lower = part.toLowerCase();
    const yo = lower.indexOf("ё");
    const book = narrationStressOf(part, overrides);
    // A particle such as -то or -нибудь has no independent stress.
    const letter = yo >= 0 ? yo : book >= 0 ? book : practiceVowel(lower);
    if (letter !== undefined) letters.push(offset + letter);
    offset += part.length + 1;
  }
  if (!letters.length) return parts.length === 1 ? original : { letters: [], source: "default" };
  return { letters, source: "dictionary" };
}

export function practicePronunciation(word: string, language: Language, overrides?: Overrides) {
  const text = language !== "en" ? word.replace(/[‐‑]/gu, "-") : word;
  const stress = practiceStress(text, language, overrides);
  const spoken = spokenWord(text, language, stress);
  const plan = syllablePlan(text, language, stress);
  // The server joins the parts into a single recording before separating syllables.
  // Preserve a real hyphen in the audio input, without adding it to the syllable tiles.
  let at = 0;
  const voiceSyllables = plan.map(part => {
    at += part.text.length;
    if (language !== "en" && text[at] === "-") {
      at++;
      return part.spoken + "-";
    }
    return part.spoken;
  });
  // A very long or irregular custom word can still be heard whole.
  const canSplit = language === "en" || (voiceSyllables.length <= 12 &&
    voiceSyllables.every(part => /^[\p{L}\p{M}'’-]{1,16}$/u.test(part)) &&
    voiceSyllables.join("") === spoken.toLowerCase());
  return { stress, spoken, plan, voiceSyllables: canSplit ? voiceSyllables : [] };
}

/** Tapping a practice word on the page should sound like its card. Keep other tokens intact. */
export function tappedPronunciation(text: string, language: Language, overrides?: Overrides): string {
  if (language === "kk") return text.replace(/[‐‑]/gu, "-");
  return language === "ru" && russianWord.test(text)
    ? practicePronunciation(text, language, overrides).spoken
    : narrationText(text, language, overrides);
}
