import type { TimedTranscript } from "./speechService";

interface TimedWord { text: string; start: number; end: number }

export class ReadingPace {
  /** Measured seconds between the starts of two words. */
  secondsPerWord: number;
  get waitForPause(): number;
  get probeInterval(): number;
  observe(words: TimedWord[], segmentStart: number, final?: boolean): void;
}

export class CtcReading {
  constructor(pace: ReadingPace, options?: { leftContext?: number; rightContext?: number; minWindow?: number; contextUntil?: number });
  closed: TimedWord[];
  /** Audio before this time (seconds from the utterance start) is the previous word, sent as context only. */
  contextUntil: number;
  read(result: TimedTranscript, offset: number, end: number, segmentStart: number, final: boolean): {
    text?: string;
    lostBoundary?: boolean;
    verified?: TimedWord[];
    cut?: number;
    tail?: string[];
    /** [start, end] of each tail word, seconds from the utterance start. */
    tailTimes?: [number, number][];
  };
}
