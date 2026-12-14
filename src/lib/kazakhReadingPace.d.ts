import type { TimedTranscript } from "./speechService";

interface TimedWord { text: string; start: number; end: number }

export function timedWords(result: TimedTranscript, offset: number): TimedWord[];

export class ReadingPace {
  /** Measured seconds between the starts of two words. */
  secondsPerWord: number;
  get waitForPause(): number;
  get probeInterval(): number;
  observe(words: TimedWord[], segmentStart: number, final?: boolean): void;
}

export class CtcReading {
  constructor(pace: ReadingPace, options?: { leftContext?: number; rightContext?: number; minWindow?: number; contextUntil?: number });
  readonly contextUntil: number;
  closed: TimedWord[];
  read(result: TimedTranscript, offset: number, end: number, segmentStart: number, final: boolean, forced?: boolean, slowKazakh?: boolean): {
    text?: string;
    lostBoundary?: boolean;
    verified?: TimedWord[];
    cut?: number;
    tail?: string[];
    /** Number of initial tail words repeated on the same audio, excluding already closed words. */
    stableTail?: number;
    /** [start, end] of each tail word, seconds from the utterance start. */
    tailTimes?: [number, number][];
  };
}
