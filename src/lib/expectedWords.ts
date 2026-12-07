// The page context sent with every live-reading window: a text-aware server biases its decoder
// towards these words. Pure (no browser APIs), shared by the app and the engine simulator.

/** How many page words are sent as the decoder's context: the word before the cursor and the next eleven. */
export const EXPECTED_WORDS = 12;

const plain = (raw: string) => raw.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, "");

/** Plain lowercase words for the server's hotwords; punctuation-only tokens and duplicates are dropped. */
export function expectedWords(words: string[]) {
  const seen: string[] = [];
  for (const raw of words) {
    const word = plain(raw);
    if (word && !seen.includes(word)) seen.push(word);
    if (seen.length >= EXPECTED_WORDS) break;
  }
  return seen;
}

/**
 * The page words for the server and where the word the cursor waits on is among them (`words[at]`
 * before folding; -1 when it is not there). The server uses the index for its second opinion on
 * a near miss of that word.
 */
export function expectedContext(words: string[], at: number) {
  const expect = expectedWords(words);
  const cursor = at >= 0 && at < words.length ? plain(words[at] ?? "") : "";
  return { expect, at: cursor ? expect.indexOf(cursor) : -1 };
}
