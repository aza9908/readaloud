// Second opinion for the word the cursor waits on. When the reading decoder heard something close
// to the expected word but not the word itself («воку» for «волку», «балых» for «балық»), the audio
// of that word is checked against the expected word with an independent CTC model: the expected
// word forced onto the frames (with free "anything" stretches around it) against the model's own
// best path over the same frames. A small loss per letter means the expected word fits the audio
// about as well as anything the model would say freely; then the heard word is rewritten to the
// expected one, so the client credits it as an exact match. Everything else stays as heard.
//
// This file holds the pure parts: which words are eligible, the alignment scores and the decision.
// speech/ctc-model.js runs the model.

/** Letters of a word as the cursor folds it: lowercase, ё → е, letters and digits only. */
const fold = word => String(word ?? "").normalize("NFKC").toLowerCase().replace(/ё/gu, "е").replace(/[^\p{L}\p{M}\p{N}']/gu, "");

function editDistance(a, b) {
  const x = [...a], y = [...b];
  let row = Array.from({ length: y.length + 1 }, (_, j) => j);
  for (let i = 1; i <= x.length; i++) {
    const next = [i];
    for (let j = 1; j <= y.length; j++) next.push(Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1)));
    row = next;
  }
  return row[y.length];
}

/**
 * Is `heard` a near miss of `expected`, worth a second opinion?
 *  - words of 4+ letters one or two edits away (at most half the word), or
 *  - the same first letter and a similar length (within a quarter, at least one letter), at most
 *    60 % of the letters different.
 * Equal words, empty words and anything further away are not eligible.
 */
function eligible(heard, expected) {
  const a = fold(heard), b = fold(expected);
  if (!a || !b || a === b) return false;
  const la = [...a].length, lb = [...b].length;
  const distance = editDistance(a, b);
  if (lb >= 4 && distance <= 2 && distance <= Math.floor(lb / 2)) return true;
  return [...a][0] === [...b][0] && Math.abs(la - lb) <= Math.max(1, Math.round(lb * 0.25)) && distance <= Math.ceil(lb * 0.6);
}

/**
 * Which heard word, if any, is the disputed one: the expected word at the cursor is `expect[at]`,
 * the page word before it `expect[at - 1]`. Exactly one heard word may be eligible, none may
 * already be the expected word, and it must stand at the cursor's place: first in the window,
 * or right after the previous page word.
 */
function disputedWord(words, expect, at) {
  if (!Number.isInteger(at) || at < 0 || at >= (expect?.length ?? 0)) return -1;
  const target = fold(expect[at]);
  const previous = at > 0 ? fold(expect[at - 1]) : undefined;
  const heard = words.map(word => fold(word.text));
  if (!target || heard.includes(target)) return -1;
  const candidates = heard.map((word, i) => eligible(word, target) && (i === 0 || heard[i - 1] === previous) ? i : -1).filter(i => i >= 0);
  return candidates.length === 1 ? candidates[0] : -1;
}

/** Audio span (seconds) to check for word `index` of the timed words: a little before its first piece to the next word. */
function wordSpan(words, index, duration) {
  const word = words[index];
  const next = words[index + 1];
  const from = Math.max(0, word.start - 0.3);
  const to = Math.min(duration, next ? next.start - 0.02 : duration);
  return to - from >= 0.2 ? { from, to } : undefined;
}

const NEG = -1e30;

/**
 * CTC scores of `ids` (token ids of the expected word) on frames of log-probabilities.
 *   free    the best free path: the sum over frames of the best token (blank included)
 *   forced  the best path that contains the word once, with any tokens before and after it
 * Returns { free, forced, frames } or undefined when the word cannot fit the frames.
 * `logProbs` is a flat Float32Array of frames × vocabulary.
 */
function ctcScores(logProbs, frames, vocabulary, blank, ids) {
  const L = ids.length;
  if (!L || frames < L) return undefined;
  const row = t => logProbs.subarray(t * vocabulary, (t + 1) * vocabulary);
  let free = 0;
  const best = new Float64Array(frames);
  for (let t = 0; t < frames; t++) {
    const r = row(t);
    let m = -Infinity;
    for (let v = 0; v < vocabulary; v++) if (r[v] > m) m = r[v];
    best[t] = m; free += m;
  }
  // States: 0 = before the word (anything), 1..2L+1 = CTC states of the word (odd = blank,
  // even = letter), 2L+2 = after the word (anything).
  const S = 2 * L + 3, end = S - 1;
  let score = new Float64Array(S).fill(NEG);
  let next = new Float64Array(S);
  const token = s => (s % 2 === 0 ? ids[s / 2 - 1] : blank);
  // t = 0: the word may start at once.
  const r0 = row(0);
  score[0] = best[0];
  score[1] = r0[blank];
  score[2] = r0[ids[0]];
  for (let t = 1; t < frames; t++) {
    const r = row(t);
    next.fill(NEG);
    next[0] = score[0] + best[t];
    for (let s = 1; s <= 2 * L + 1; s++) {
      let incoming = score[s];
      if (s === 1 || s === 2) incoming = Math.max(incoming, score[0]);
      if (s > 1) incoming = Math.max(incoming, score[s - 1]);
      // Skip the blank between two different letters.
      if (s % 2 === 0 && s > 2 && ids[s / 2 - 1] !== ids[s / 2 - 2]) incoming = Math.max(incoming, score[s - 2]);
      if (incoming > NEG / 2) next[s] = incoming + r[token(s)];
    }
    next[end] = Math.max(score[end], score[2 * L], score[2 * L + 1]) + best[t];
    [score, next] = [next, score];
  }
  const forced = Math.max(score[end], score[2 * L], score[2 * L + 1]);
  if (forced < NEG / 2) return undefined;
  return { free, forced, frames };
}

/**
 * The verification decision. `target` and `heard` are ctcScores of the expected word and of the
 * word the reading decoder heard, on the same frames. Accept when the expected word costs at most
 * `perLetter` nats per letter over the free path, and fits no worse than the heard word by more
 * than `margin` nats.
 */
function decide(target, heard, letters, { perLetter, margin }) {
  if (!target || !letters) return { verified: false, loss: undefined };
  const loss = (target.free - target.forced) / letters;
  const lead = heard ? target.forced - heard.forced : Infinity;
  return { verified: loss <= perLetter && lead >= -margin, loss: +loss.toFixed(3), lead: Number.isFinite(lead) ? +lead.toFixed(2) : null };
}

/**
 * BOOKSER_SECOND_OPINION: off unless set. "on" uses the defaults; "PER_LETTER[:MARGIN]" sets the
 * thresholds. Off by default because on the benchmark no threshold kept the extra false
 * acceptance under 2 points (speech/evaluation/README.md). Returns undefined when off.
 */
function verifySetting(value = process.env.BOOKSER_SECOND_OPINION, defaults = { perLetter: 0.06, margin: 0 }) {
  const text = String(value ?? "").trim();
  if (!text || text === "0" || text === "off") return undefined;
  const match = /^(\d+(?:\.\d+)?)(?::(\d+(?:\.\d+)?))?$/u.exec(text);
  return match ? { perLetter: Number(match[1]), margin: Number(match[2] ?? defaults.margin) } : { ...defaults };
}

/** The answer with word `index` respelled as `expected` (same timestamps, one token per letter group kept). */
function rewriteWord(result, words, index, expected) {
  const word = words[index];
  const tokens = [...result.tokens];
  const timestamps = [...result.timestamps];
  const lead = /^\s/u.test(tokens[word.first]) ? " " : "";
  tokens.splice(word.first, word.last - word.first + 1, lead + expected);
  timestamps.splice(word.first, word.last - word.first + 1, result.timestamps[word.first]);
  return { ...result, tokens, timestamps, text: tokens.join("").replace(/\s+/gu, " ").trim() };
}

module.exports = { fold, editDistance, eligible, disputedWord, wordSpan, ctcScores, decide, verifySetting, rewriteWord };
