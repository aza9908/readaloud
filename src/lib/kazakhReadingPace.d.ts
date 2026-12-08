import type { TimedTranscript } from "./speechService";

interface TimedWord { text: string; start: number; end: number }

export class ReadingPace {
  get waitForPause(): number;
  get probeInterval(): number;
  observe(words: TimedWord[], segmentStart: number, final?: boolean): void;
}

export class CtcReading {
  constructor(pace: ReadingPace, options?: { leftContext?: number; rightContext?: number; minWindow?: number; contextUntil?: number });
  closed: TimedWord[];
  /** Seconds at the start of the utterance that hold the previous word, sent only as context. */
  contextUntil: number;
  read(result: TimedTranscript, offset: number, end: number, segmentStart: number, final: boolean): {
    text?: string;
    lostBoundary?: boolean;
    verified?: TimedWord[];
    cut?: number;
    tail?: string[];
  };
}
