// The page context sent with every live-reading window: a text-aware server biases its decoder
// towards these words. Pure (no browser APIs), shared by the app and the engine simulator.
import { spokenEnglish } from "./englishWords";
import type { Language } from "./types";

/** How many page words are sent as the decoder's context: the word before the cursor and the next eleven. */
export const EXPECTED_WORDS = 12;

/**
 * Plain lowercase words for the server's hotwords; punctuation-only tokens and duplicates are dropped.
 * A hyphenated word goes as its parts (the cursor reads «жили-были», "jack-in-the-box" part by
 * part), an apostrophe inside a word stays (don't, it's). English digits go as the words that are
 * said ("2" → two): the recogniser writes numbers out, and digits have no hotword spelling.
 */
export function expectedWords(words: string[], language?: Language) {
  const seen: string[] = [];
  for (const raw of words) {
    for (const part of String(raw).split(/[-‐‑–—/]+/u)) {
      const word = part.normalize("NFKC").toLowerCase().replace(/[’‘ʼ]/gu, "'")
        .replace(/[^\p{L}\p{M}\p{N}']/gu, "").replace(/'{2,}/gu, "'").replace(/^'+|'+$/gu, "");
      for (const said of language === "en" ? spokenEnglish(word) : [word]) {
        if (said && !seen.includes(said)) seen.push(said);
        if (seen.length >= EXPECTED_WORDS) return seen;
      }
    }
  }
  return seen;
}

/**
 * The page words for the server and where the word the cursor waits on is among them (its first
 * part; -1 when it is not there). `at` indexes `words` before folding. The server uses the index
 * for its second opinion on a near miss of that word.
 */
export function expectedContext(words: string[], at: number, language?: Language) {
  const expect = expectedWords(words, language);
  const cursor = at >= 0 && at < words.length ? expectedWords([words[at] ?? ""], language)[0] : undefined;
  return { expect, at: cursor ? expect.indexOf(cursor) : -1 };
}
