const { createHmac, randomBytes } = require("node:crypto");
const { SAMPLE_RATE } = require("./audio");

// Keep only word timings and process-local fingerprints alongside the existing PCM windows.
const key = randomBytes(32);
const frame = Math.round(0.04 * SAMPLE_RATE);

/** Same word boundaries as CtcReading.timedWords, before the app removes its left context. */
function timedWords({ tokens, timestamps }) {
  if (!tokens?.length || tokens.length !== timestamps?.length) return [];
  const words = [];
  let text = "", start = 0, last = 0;
  function close() {
    if (!text) return;
    const known = /[\p{L}\p{N}]/u.test(text) && !/\[unk\]|<unk>/iu.test(text);
    const hash = known ? createHmac("sha256", key).update(text).digest("hex") : null;
    words.push({ hash, start, end: last + frame, short: text.length <= 3 });
    text = "";
  }
  for (let i = 0; i < tokens.length; i++) {
    const piece = tokens[i];
    if (typeof piece !== "string") return [];
    if (!piece.trim()) { close(); continue; }
    if (!Number.isFinite(timestamps[i])) return [];
    const sample = Math.round(timestamps[i] * SAMPLE_RATE);
    if (sample < last) return [];
    if (!text) start = sample;
    text += piece;
    last = sample;
  }
  close();
  return words;
}

/**
 * Two-look local agreement. Compare only the same retained audio, correcting for left trims.
 * Stop at the first revision, ambiguous repeat or unknown. Never search ahead to resynchronise.
 */
function agreedPrefix(previous, current, keep) {
  if (!previous?.words?.length || !keep || current.samples.length - keep < frame) return 0;
  const dropped = previous.samples.length - keep;
  let i = 0, count = 0;
  while (previous.words[i]?.end <= dropped) i++;
  const same = (old, word) => {
    if (!old?.hash || old.hash !== word?.hash || old.start < dropped ||
        old.end > previous.samples.length || word.end > keep) return false;
    // A short function word can be repeated almost immediately. Allow only one frame of jitter.
    const tolerance = word.short ? frame : 3 * frame;
    return Math.abs(old.start - dropped - word.start) <= tolerance &&
      Math.abs(old.end - dropped - word.end) <= tolerance;
  };
  while (same(previous.words[i], current.words[count])) {
    if (same(previous.words[i + 1], current.words[count]) || same(previous.words[i], current.words[count + 1])) break;
    count++;
    i++;
  }
  return count;
}

/** Return overlap evidence without rewriting tokens. The reader decides which words qualify for credit. */
function readingResult(answer, joined) {
  if (joined?.current.id === undefined) return answer;
  const { current, previous, keep } = joined;
  current.words = timedWords(answer);
  return { ...answer, stablePrefix: agreedPrefix(previous, current, keep) };
}

module.exports = { readingResult };
