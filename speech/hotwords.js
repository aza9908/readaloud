// Text-aware decoding: the page words the child is about to read become sherpa-onnx hotwords
// (contextual biasing of modified_beam_search). The model's BPE tokenizer is not shipped with
// the ONNX export, only tokens.txt, so a word is spelled from the pieces that exist in the
// vocabulary: every segmentation the model could emit is added as its own phrase (the context
// graph is a trie, extra branches are cheap), with the per-token bonus scaled so that every
// word earns the same total bonus however many pieces it has. Without that a five-piece word
// would be boosted five times as much as a one-piece word.
const { readFileSync } = require("node:fs");

const WORD_START = "▁";
// At most this many words are biased per request (the client sends the words around the cursor).
const MAX_EXPECTED = 12;
const MAX_WORD = 32;
// Segmentations per word: the model's own is usually among the first few shortest ones.
const MAX_SEGMENTATIONS = 6;

/**
 * The same word folding the cursor applies: lowercase, letters only, ё → е (the raw head has no ё).
 * An apostrophe inside a word stays as "'" (English don't, it's); see HotwordSpeller.spellings.
 */
function normalizeExpected(word) {
  return String(word ?? "").normalize("NFKC").toLowerCase().replace(/ё/gu, "е").replace(/[’‘ʼ]/gu, "'")
    .replace(/[^\p{L}\p{M}\p{N}']/gu, "").replace(/'{2,}/gu, "'").replace(/^'+|'+$/gu, "");
}

/**
 * Validates the `expect` field of a reading request: up to 12 plain words, anything else is dropped.
 * A hyphenated word becomes its parts ("jack-in-the-box"), as the cursor reads it.
 */
function expectedWords(value) {
  if (!Array.isArray(value)) return [];
  const words = [];
  for (const item of value.slice(0, MAX_EXPECTED)) {
    if (typeof item !== "string") continue;
    for (const part of item.split(/[-‐‑–—/]+/u)) {
      const word = normalizeExpected(part);
      if (word && [...word].length <= MAX_WORD && !words.includes(word) && words.length < MAX_EXPECTED) words.push(word);
    }
  }
  return words;
}

class HotwordSpeller {
  constructor(tokens) {
    this.pieces = new Set(tokens.filter(token => !/^<.*>$/u.test(token)));
    this.longest = Math.max(1, ...[...this.pieces].map(piece => [...piece].length));
    this.cache = new Map();
  }

  static fromTokensFile(file) {
    const tokens = readFileSync(file, "utf8").split("\n").filter(Boolean)
      .map(line => { const at = line.lastIndexOf(" "); return at > 0 ? line.slice(0, at) : line; });
    return new HotwordSpeller(tokens);
  }

  /** All ways to spell `word` from vocabulary pieces, fewest pieces first (capped). */
  segmentations(word) {
    const cached = this.cache.get(word);
    if (cached) return cached;
    const text = [...(WORD_START + word)];
    const n = text.length;
    // paths[i] = the shortest segmentations of text[0..i), grown breadth first by piece count.
    let frontier = new Map([[0, [[]]]]);
    const complete = [];
    for (let pieces = 1; pieces <= n && complete.length < MAX_SEGMENTATIONS; pieces++) {
      const next = new Map();
      for (const [at, paths] of frontier) {
        for (let end = Math.min(n, at + this.longest); end > at; end--) {
          const piece = text.slice(at, end).join("");
          if (!this.pieces.has(piece)) continue;
          for (const path of paths) {
            const grown = [...path, piece];
            if (end === n) { if (complete.length < MAX_SEGMENTATIONS) complete.push(grown); }
            else {
              const list = next.get(end) ?? [];
              if (list.length < MAX_SEGMENTATIONS) { list.push(grown); next.set(end, list); }
            }
          }
        }
      }
      frontier = next;
      if (!frontier.size) break;
    }
    this.cache.set(word, complete);
    return complete;
  }

  /**
   * The per-stream hotwords string for sherpa-onnx: phrases separated by "/", each a space-separated
   * list of tokens followed by its boosting score. `wordScore` is the total bonus a fully matched
   * word receives; it is divided over the pieces of each spelling.
   */
  /**
   * Spellings of a page word. An English word with an apostrophe is spelled with it (if the
   * vocabulary has the piece) and without it: the model may write "don't" or "dont".
   */
  spellings(word) {
    if (!word.includes("'")) return this.segmentations(word);
    const seen = new Set();
    return [...this.segmentations(word), ...this.segmentations(word.replace(/'/gu, ""))]
      .filter(pieces => { const key = pieces.join(" "); return !seen.has(key) && seen.add(key); });
  }

  phrases(words, wordScore, distractors) {
    const lines = [];
    for (const word of words) {
      for (const pieces of this.spellings(word)) {
        const perToken = wordScore / pieces.length;
        lines.push(pieces.join(" ") + " :" + perToken.toFixed(3));
      }
    }
    // Miscue options (arXiv 2306.03444): likely misreadings of the first words get a smaller bonus,
    // so a near word that was really said has a biased path of its own instead of being pulled
    // onto the page word. One spelling each (the fewest pieces) keeps the graph small.
    if (distractors?.score > 0) {
      const seen = new Set(words);
      for (const word of words.slice(0, distractors.words)) {
        let added = 0;
        for (const rival of distractors.rivals(word)) {
          if (added >= distractors.perWord) break;
          if (seen.has(rival)) continue;
          seen.add(rival);
          const pieces = this.segmentations(rival)[0];
          if (!pieces) continue;
          lines.push(pieces.join(" ") + " :" + (distractors.score / pieces.length).toFixed(3));
          added++;
        }
      }
    }
    return lines.join("/");
  }
}

module.exports = { HotwordSpeller, expectedWords, normalizeExpected, MAX_EXPECTED };
