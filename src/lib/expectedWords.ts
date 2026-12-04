// The page context sent with every live-reading window: a text-aware server biases its decoder
// towards these words. Pure (no browser APIs), shared by the app and the engine simulator.

/** How many page words are sent as the decoder's context: the word before the cursor and the next eleven. */
export const EXPECTED_WORDS = 12;

/** Plain lowercase words for the server's hotwords; punctuation-only tokens and duplicates are dropped. */
export function expectedWords(words: string[]) {
  const seen: string[] = [];
  for (const raw of words) {
    const word = raw.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, "");
    if (word && !seen.includes(word)) seen.push(word);
    if (seen.length >= EXPECTED_WORDS) break;
  }
  return seen;
}
