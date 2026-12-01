const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const sameWord = (a, b) => a?.text === b.text && Math.abs(a.start - b.start) < 0.38;

export class ReadingPace {
  secondsPerWord = 0.48;
  measuredThrough = -Infinity;

  get waitForPause() { return clamp(0.46 + this.secondsPerWord, 0.70, 1.50); }
  get probeInterval() { return clamp(2.5 * this.secondsPerWord, 0.85, 1.85); }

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

function timedWords({tokens, timestamps}, offset) {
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

/** A fresh right context must confirm a word before it can move the live cursor. */
export class CtcReading {
  constructor(pace) { this.pace = pace; }
  previous = [];
  closed = [];
  prefix = [];

  read(result, offset, end, segmentStart, final) {
    let words = timedWords(result, offset);
    if (this.prefix.length) {
      const last = this.prefix.at(-1), penultimate = this.prefix.at(-2);
      const matched = words.findIndex((word,i) => i > 0 && sameWord(word,last) && sameWord(words[i-1],penultimate));
      if (matched === -1) return {text:this.closed.map(word => word.text).join(" ")};
      words = [...this.prefix, ...words.slice(matched+1)];
    }
    this.pace.observe(words, segmentStart, final);
    if (final) return {text:words.length ? words.map(word => word.text).join(" ") : result.text.trim()};

    // The last word can be unfinished, even when the decoder prints a complete-looking spelling.
    const guard = clamp(this.pace.secondsPerWord * 0.48, 0.24, 0.42);
    let stable = 0;
    while (stable < Math.min(words.length - 1, this.previous.length - 1) &&
      words[stable].end <= end - guard && sameWord(this.previous[stable], words[stable])) stable++;
    this.previous = words;
    if (stable <= this.closed.length) return {};

    this.closed = words.slice(0,stable);
    const text = this.closed.map(word => word.text).join(" ");
    const cut = this.closed.at(-2)?.start - 0.30;
    if (end - offset >= 7.5 && cut > offset + 2) {
      // Keep two time-aligned spoken words at each window boundary. A repeated phrase
      // cannot be taken for the old audio simply because its text matches.
      this.prefix = this.closed;
      return {text, cut};
    }
    return {text};
  }
}
