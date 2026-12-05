/**
 * Swear words never leave the speech server as text (profanity.mjs, shared with the app).
 *
 *  - A clip (warm-up word, a question to Shyraq, a retelling) loses the word entirely.
 *  - A live-reading window keeps its timing: the word's pieces become one "[unk]" token at the
 *    word's first timestamp, which the reading cursor already treats as "not understood". Words
 *    of the page itself (the `expect` list) are kept, since a book may use them innocently.
 *
 * Nothing is logged about what was removed.
 */
const { dropProfanity, foldWord, isProfane } = require("./profanity.mjs");

const UNKNOWN = "[unk]";

/** A clip transcript with every swearing word removed. */
function cleanPhrase(text) {
  return dropProfanity(String(text ?? "")).replace(/\[unk\]/gu, " ").replace(/\s+/gu, " ").trim();
}

/**
 * A timed reading transcript ({ text, tokens, timestamps }) with swearing words replaced by
 * "[unk]". Tokens that start with whitespace (or are only whitespace) begin a new word.
 */
function cleanReading(answer, expect = []) {
  if (!answer || typeof answer.text !== "string" || !Array.isArray(answer.tokens)) return answer;
  const allowed = new Set(expect.map(foldWord).filter(Boolean));
  const keep = word => !isProfane(word) || allowed.has(foldWord(word));
  if (answer.text.split(/\s+/u).every(word => !word || word === UNKNOWN || keep(word))) return answer;
  const text = dropProfanity(answer.text, allowed).replace(/\s+/gu, " ").trim();
  const timestamps = Array.isArray(answer.timestamps) ? answer.timestamps : [];
  // Group the tokens into words, then rebuild them.
  const words = [];
  answer.tokens.forEach((token, i) => {
    const piece = String(token);
    if (/^\s+$/u.test(piece)) { words.push({ separator: true, tokens: [piece], times: [timestamps[i]] }); return; }
    const last = words[words.length - 1];
    if (!last || last.separator || /^\s/u.test(piece) || piece === UNKNOWN) words.push({ tokens: [piece], times: [timestamps[i]] });
    else { last.tokens.push(piece); last.times.push(timestamps[i]); }
  });
  const tokens = [];
  const times = [];
  for (const word of words) {
    const spelled = word.tokens.join("").trim();
    if (!word.separator && spelled && spelled !== UNKNOWN && !keep(spelled)) {
      tokens.push(/^\s/u.test(word.tokens[0]) ? " " + UNKNOWN : UNKNOWN);
      times.push(word.times[0]);
    } else {
      tokens.push(...word.tokens);
      times.push(...word.times);
    }
  }
  return { ...answer, text, tokens, timestamps: times };
}

module.exports = { cleanPhrase, cleanReading };
