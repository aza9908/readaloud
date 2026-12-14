import { SyllableTracker } from "./syllableTracker";

/** Only the primary decoder can supply this, once at a natural phrase end.
 * Token indices refer to the transcript after removing prepended context. */
export interface ReadingAttempt {
  voicedUnknown?: boolean;
  restarts?: number[];
  /** All fresh words agreed twice at the same timestamps on a natural final. */
  agreedWords?: number;
}

interface SpeechBreak {
  start: number;
  end: number;
  voicedBefore: number;
}

/** Extra check for an *empty* decode. Energy alone would accept a click,
 * fan, steady hum or background hiss. Require a vowel peak, some voiced
 * duration, and changes in both intensity and frequency. Never use this
 * detector to recognize a word or award credit. */
export function hasWordSound(samples: Float32Array, rate: number) {
  const tracker = new SyllableTracker(rate);
  let peak = false, voiced = 0, valley = Infinity, rise = 0;
  let low = Infinity, high = -Infinity, minZcr = 1, maxZcr = 0;
  tracker.onNucleus = () => { peak = true; };
  tracker.onHop = (db, zcr, share) => {
    const crossings = zcr * rate / 16000;
    if (db < -58 || share < 0.2 || crossings > 0.24) return;
    voiced++;
    // A bell or notification can produce a vowel-like peak, followed
    // solely by decay. Ignore the attack in the first two voice hops.
    if (voiced > 2) {
      rise = Math.max(rise, db - valley);
      valley = Math.min(valley, db);
    }
    low = Math.min(low, db);
    high = Math.max(high, db);
    minZcr = Math.min(minZcr, crossings);
    maxZcr = Math.max(maxZcr, crossings);
  };
  tracker.push(samples);
  return peak && voiced >= 12 && (voiced < 24 || rise >= .5) && high - low >= 6 && maxZcr - minZcr >= 0.018;
}

/** Track pauses relative to the speaker's level. A recording can have
 * a low background floor that keeps the main VAD open across both tries.
 * This independent envelope never cuts or removes microphone samples. */
export class AttemptPauses {
  private peak = 0;
  private voiced = 0;
  private quiet = 0;
  private breaks: SpeechBreak[] = [];

  frame(start: number, level: number, speech: boolean) {
    // The input VAD supplies one frame every 20 ms. Let the peak decay
    // slowly, so the second attempt can be quieter than the first.
    this.peak = Math.max(level, this.peak * 0.98);
    if (!speech || level < this.peak * 0.035) {
      this.quiet++;
      return;
    }
    if (this.quiet >= 9 && this.voiced >= 6) {
      this.breaks.push({ start: start - this.quiet * 0.02, end: start, voicedBefore: this.voiced });
    }
    this.voiced++;
    this.quiet = 0;
  }

  /** Require the same tokenization and two distinct CTC word onsets.
   * Delayed character emissions can fall slightly inside the pause. */
  offsets(words: { text: string; start: number; end: number }[], text: string) {
    if (!this.breaks.length || words.length < 2) return [];
    const tokens = text.trim().split(/\s+/u);
    if (words.length !== tokens.length || words.some((w, i) => w.text !== tokens[i])) return [];
    const offsets: number[] = [];
    for (let i = 1; i < words.length; i++) {
      const a = words[i - 1], b = words[i];
      if (!(b.start - a.start >= 0.24 && a.end <= b.start && b.end >= b.start)) continue;
      if (this.breaks.some(gap => this.voiced - gap.voicedBefore >= 6 &&
          a.start < gap.start && a.end <= gap.start + 0.12 &&
          b.start >= gap.end - 0.08 && b.start <= gap.end + 0.4)) offsets.push(i);
    }
    return offsets;
  }
}
