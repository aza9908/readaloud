const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const sameWord = (a, b) => a?.text === b.text && Math.abs(a.start - b.start) < 0.38;
const boundaryTolerance = 0.22;

export class ReadingPace {
  secondsPerWord = 0.48;
  measuredThrough = -Infinity;

  // Close an utterance sooner for slow, word-by-word readers: a final decode credits the last word
  // reliably, so a shorter wait is what keeps the cursor from sitting on a word already read.
  get waitForPause() { return clamp(0.2 + this.secondsPerWord * 0.6, 0.4, 0.72); }
  get probeInterval() { return clamp(0.24 + this.secondsPerWord * 0.72, 0.44, 0.82); }

  observe(words, segmentStart, final = false) {
    const intervals = [];
    for (let i = Math.max(1, words.length - 6); i < words.length; i++) {
      const current = words[i], previous = words[i-1];
      const observedAt = segmentStart + current.start;
      const spacing = current.start - previous.start;
      if (observedAt > this.measuredThrough + 0.10 && spacing >= 0.12 && spacing <= 1.65) {
        intervals.push(spacing);
      }
    }
    const last = words.at(-1);
    if (intervals.length) {
      intervals.sort((a,b) => a-b);
      const middle = intervals[Math.floor(intervals.length / 2)];
      this.secondsPerWord = 0.45 * this.secondsPerWord + 0.55 * middle;
    } else if (final && words.length === 1 && segmentStart + last.start > this.measuredThrough + 0.10) {
      // A reader can pause after every word. Even then the duration provides a pace observation.
      const duration = last.end - last.start;
      if (duration < 0.23 || duration > 1.65) return;
      this.secondsPerWord = 0.75 * this.secondsPerWord + 0.25 * (duration + 0.14);
    } else return;
    this.measuredThrough = segmentStart + last.start;
  }
}

export function timedWords({tokens, timestamps}, offset) {
  if (!tokens?.length || tokens.length !== timestamps?.length) return [];
  const words = [];
  let text = "", start = 0, end = 0;
  for (let i = 0; i < tokens.length; i++) {
    if (!tokens[i].trim()) {
      if (text) words.push({text,start,end});
      text = "";
      continue;
    }
    const time = timestamps[i] + offset;
    if (!Number.isFinite(time)) return [];
    if (!text) start = time;
    text += tokens[i]; end = time + 0.04;
  }
  if (text) words.push({text,start,end});
  return words;
}

/** Keep confirmed words fixed while measuring the new speech in each window. */
export class CtcReading {
  constructor(pace, { leftContext = 0.47, rightContext = 0.27, minWindow = 2.6, contextUntil = 0 } = {}) {
    this.pace = pace;
    // Audio before this time (seconds) is the previous word, sent only as context for the model.
    this.contextUntil = contextUntil;
    this.leftContext = leftContext;
    this.rightContext = rightContext;
    this.minWindow = minWindow;
  }
  previous = [];
  closed = [];

  continuation(words, offset) {
    const last = this.closed.at(-1);
    if (!last) return words;
    const before = this.closed.at(-2);
    let boundary = -1;
    let nearest = boundaryTolerance;
    for (let i = 0; i < words.length; i++) {
      const word = words[i];
      const distance = Math.max(Math.abs(word.start - last.start), Math.abs(word.end - last.end));
      const previousMatches = before && i > 0 && sameWord(words[i - 1], before);
      // A fresh inference can revise a word in the already credited audio.
      // Accept that boundary only with both a tighter time match and adjacent evidence.
      if (word.text !== last.text && (!previousMatches || distance >= 0.12)) continue;
      const score = distance + (word.text === last.text ? 0 : 0.09);
      if (score >= nearest || (i > 0 && before && !previousMatches && distance >= 0.12)) continue;
      boundary = i;
      nearest = score;
    }
    if (boundary < 0 && offset > 0) {
      // Very short windows can move the timestamps near their left edge.
      // Reuse an exact pair heard in the previous overlapping window only if
      // the second word is still at its earlier time on the same audio.
      const following = this.previous[this.closed.length];
      if (following) boundary = words.findIndex((word, i) => i < 2 && word.text === last.text &&
        Math.abs(word.start - last.start) < 0.75 && sameWord(words[i + 1], following) &&
        Math.abs(words[i + 1].end - following.end) < 0.36);
    }
    if (boundary < 0) return null;
    // The same word can occur twice on a page. Only resume after the occurrence
    // at the confirmed timestamp, and never reuse overlapping token audio.
    const next = words.slice(boundary + 1);
    return next[0] && next[0].start < last.end - 0.05 ? null : next;
  }

  read(result, offset, end, segmentStart, final, forced = false, slowDecode = false) {
    const timed = timedWords(result, offset);
    const heard = timed.filter(word => word.start >= this.contextUntil - 0.02);
    // Never replay prepended context as a fresh attempt, even on an empty or revised final.
    const fallback = () => this.contextUntil ? heard.map(word => word.text).join(" ") : result.text.trim();
    const next = this.continuation(heard, offset);
    // A full window can end in mid-word with no following decode of this
    // audio. Treat it as an endpoint but exclude the trailing token and
    // anything still inside the pronunciation guard. Never replay a trim.
    if (final && forced) {
      if (!next && offset) return {lostBoundary:true};
      const guard = clamp(this.pace.secondsPerWord * 0.45, 0.18, 0.34);
      const complete = (next ?? heard).slice(0, -1).filter(word => word.end <= end - guard);
      const words = next ? [...this.closed, ...complete] : complete;
      this.pace.observe(words, segmentStart, true);
      return {text: words.map(word => word.text).join(" ")};
    }
    if (!next) {
      if (final) return !offset ? {lostBoundary:true, text:fallback()} : {lostBoundary:true};
      // The last verified word was not found again in this window (a short word re-decoded at
      // another time or merged). Nothing can be verified, but the words heard after its time still
      // move the purple focus (display only): without them the focus froze until the phrase's final.
      const last = this.closed.at(-1);
      const after = last ? heard.filter(word => word.start >= last.end - 0.02) : [];
      return after.length ? {lostBoundary:true, tail:after.map(word => word.text), tailTimes:after.map(word => [word.start, word.end])} : {lostBoundary:true};
    }
    const words = [...this.closed, ...next];
    this.pace.observe(words, segmentStart, final);
    if (final) return {text:words.length ? words.map(word => word.text).join(" ") : fallback()};

    // The last word can be unfinished, even when the decoder prints a complete-looking spelling.
    const guard = clamp(this.pace.secondsPerWord * 0.45, 0.18, 0.34);
    // Server agreement is in raw-window coordinates. Left context and the
    // already closed prefix must not be applied a second time to the tail.
    const count = result.stablePrefix;
    const agreed = count === undefined ? undefined :
      Number.isInteger(count) && count >= 0 && count <= timed.length
        ? clamp(count - (timed.length - next.length), 0, next.length) : 0;
    const limit = agreed === undefined ? words.length : this.closed.length + agreed;
    let stable = this.closed.length;
    while (stable < Math.min(words.length - 1, limit)) {
      const word = words[stable], next = words[stable + 1];
      const repeated = sameWord(this.previous[stable], word);
      const rightContext = next.start >= word.end - 0.04 && next.end - word.end >= Math.max(this.rightContext, guard);
      if (word.end > end - guard || (!repeated && !rightContext)) break;
      stable++;
    }
    this.previous = words;
    // Words heard after the verified ones: shown at once as "heard", never credited from here.
    const unverified = words.slice(stable);
    const tail = unverified.map(word => word.text);
    // Times of the heard words (seconds from the utterance start), for the predictive focus.
    const tailTimes = unverified.map(word => [word.start, word.end]);
    // The tail is a suffix of this raw window. Context, overlap and already verified words
    // consume their own part of stablePrefix. A malformed count provides no evidence.
    const partial = {tail, tailTimes};
    if (agreed !== undefined) partial.stableTail = limit - stable;
    if (stable <= this.closed.length) return partial;

    const verified = words.slice(0,stable);
    const text = verified.map(word => word.text).join(" ");
    const boundary = verified.at(-1).start - this.leftContext;
    // Slow decodes can run into the forced mid-word cut before
    // the next result. Drop only agreed speech, retaining the same left
    // context, pronunciation guard and word-time overlap as a normal cut.
    const minimum = slowDecode && agreed > 0 && stable >= 3 ? Math.min(2.8, this.minWindow) : this.minWindow;
    const cut = end - offset >= minimum && boundary > offset + 0.55 ? boundary : undefined;
    return {text, verified, cut, ...partial};
  }
}
