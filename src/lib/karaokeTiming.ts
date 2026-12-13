/**
 * karaokeTiming.ts — when each word starts in a sentence Shyraq is speaking, so the page can
 * light up word by word in time with his voice.
 *
 * The synthesiser gives audio, not timings, so the timeline is built from the audio itself:
 * leading and trailing silence are trimmed by energy, the voiced span is shared out by
 * syllables, and punctuation adds the pause the voice really makes there. Pure and tested.
 */
const VOWELS = /[аеёиоуыэюяәіөұүaeiouy]/giu;

/** Relative spoken length of a word: syllables, at least one. */
export function wordWeight(word: string): number {
  const letters = word.replace(/[^\p{L}\p{N}]/gu, "");
  if (!letters) return 0;
  if (/^\p{N}+$/u.test(letters)) return Math.max(2, letters.length * 1.5);
  return Math.max(1, (letters.match(VOWELS)?.length ?? 0) || Math.ceil(letters.length / 3));
}

/** Extra pause after a word, in syllable units, from its punctuation. */
export function pauseAfter(word: string): number {
  if (/[.!?…]["»”)]*$/u.test(word)) return 1.6;
  if (/[,;:—–-]["»”)]*$/u.test(word)) return .8;
  return 0;
}

/** Where speech starts and ends in the samples, in seconds (20 ms frames, relative threshold). */
export function voicedSpan(samples: Float32Array, rate: number): [number, number] {
  const frame = Math.max(1, Math.round(rate * .02));
  const levels: number[] = [];
  for (let i = 0; i + frame <= samples.length; i += frame) {
    let energy = 0;
    for (let k = i; k < i + frame; k++) energy += samples[k] * samples[k];
    levels.push(Math.sqrt(energy / frame));
  }
  if (!levels.length) return [0, samples.length / rate];
  const peak = Math.max(...levels);
  const threshold = Math.max(.004, peak * .06);
  const first = levels.findIndex(level => level > threshold);
  let last = levels.length - 1;
  while (last > 0 && levels[last] <= threshold) last--;
  if (first < 0) return [0, samples.length / rate];
  return [first * frame / rate, (last + 1) * frame / rate];
}

/** Start time (seconds) of every word of `text` within audio whose speech spans [start, end]. */
export function wordStarts(text: string, start: number, end: number): number[] {
  const words = text.split(/\s+/).filter(Boolean);
  const weights = words.map(wordWeight);
  const pauses = words.map((word, i) => i < words.length - 1 ? pauseAfter(word) : 0);
  const total = weights.reduce((a, b) => a + b, 0) + pauses.reduce((a, b) => a + b, 0);
  const unit = total > 0 ? (end - start) / total : 0;
  const starts: number[] = [];
  let at = start;
  words.forEach((_, i) => { starts.push(at); at += (weights[i] + pauses[i]) * unit; });
  return starts;
}

/** Index of the word being spoken at `time`, or -1 before the first word. */
export function wordAt(starts: number[], time: number): number {
  let low = 0, high = starts.length - 1, found = -1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (starts[mid] <= time) { found = mid; low = mid + 1; } else high = mid - 1;
  }
  return found;
}

/** A delayed animation frame can cover "to a" or "и я". For a greeting,
 * catch up one painted word at a time without showing anything early. */
export function nextCaptionWord(starts: number[], time: number, shown: number) {
  return Math.max(shown, Math.min(shown + 1, wordAt(starts, time)));
}

/**
 * Word start times from per-character timings recorded with the clip, when the recording has
 * as many words as the text on screen; otherwise undefined (fall back to the audio).
 */
export function alignedWordStarts(text: string, glyphs: readonly (readonly [string, number, number])[] | undefined): number[] | undefined {
  if (!glyphs?.length) return undefined;
  const starts: number[] = [];
  let inWord = false;
  glyphs.forEach(([character, start]) => {
    const space = /\s/u.test(character);
    if (!space && !inWord) starts.push(start);
    inWord = !space;
  });
  // A respelled name ("Шырак" for "Шырақ") changes letters, never the number of words.
  return starts.length === text.split(/\s+/).filter(Boolean).length ? starts : undefined;
}
