import { CtcReading, ReadingPace } from "./kazakhReadingPace.js";
import type { TimedTranscript } from "./speechService";
import { UNKNOWN_WORD } from "./verifiedReading";

const MAX_WINDOW_SECONDS = 7.2;
const MAX_PENDING_SECONDS = 14;

interface Utterance {
  start: number;
  frames: Float32Array[];
  length: number;
  offset: number;
  voiced: number;
  quiet: number;
  closed: boolean;
  forced: boolean;
  nextProbe: number;
  /** One probe is sent as soon as the child pauses, so a word read alone is credited quickly. */
  pauseProbed?: boolean;
  cut?: number;
  reading: CtcReading;
}

interface Snapshot {
  utterance: Utterance;
  samples: Float32Array;
  end: number;
  final: boolean;
  /** utterance.offset when the snapshot was taken (samples at the capture rate). */
  offset: number;
  /** Taken at a pause: if nothing was said since, the whole phrase can be finished right away. */
  pause?: { length: number; quiet: number };
  /**
   * Seconds of context the window starts with: the previous word prepended to a word read alone,
   * or (after credited words were trimmed) the credited audio kept on the left. 0 = the window
   * starts with the first word heard.
   */
  lead: number;
}

/** Collect audio continuously and hand the decoder overlapping, ordered snapshots. */
export class ReadingAudio {
  private readonly pace = new ReadingPace();
  private readonly frameSize: number;
  private frame: Float32Array;
  private filled = 0;
  private clock = 0;
  private roomNoise = 0.00012;
  private levels: number[] = [];
  private levelTick = 0;
  private lead: Float32Array[] = [];
  private pending: Utterance[] = [];
  private current?: Utterance;

  /** Timing of live reading, in seconds. Defaults are the measured production values. */
  static tuning = {
    firstProbe: 0.55,  // first look at a new phrase
    minProbe: 0.35,    // fastest repeat of partial looks
    pauseProbe: 0.24,  // quiet before the one probe taken at a pause
    minVoiced: 0.28,   // speech needed before a partial look
    minWindow: 4.8,    // audio kept before credited words may be trimmed from the window
    paceShare: 0.6,    // share of the reader's word interval between partial looks
  };

  constructor(private rate: number) {
    this.frameSize = Math.round(rate * 0.02);
    this.frame = new Float32Array(this.frameSize);
  }

  reset() {
    this.filled = 0;
    this.lead = [];
    this.pending = [];
    this.current = undefined;
    this.previousWord = undefined;
  }

  push(samples: Float32Array) {
    for (let offset = 0; offset < samples.length;) {
      const count = Math.min(this.frameSize - this.filled, samples.length - offset);
      this.frame.set(samples.subarray(offset, offset + count), this.filled);
      offset += count;
      this.filled += count;
      if (this.filled < this.frameSize) continue;
      this.append(this.frame);
      this.filled = 0;
      this.frame = new Float32Array(this.frameSize);
    }
    const first = this.pending[0];
    return !first || this.clock - first.start - first.offset <= this.rate * MAX_PENDING_SECONDS;
  }

  /** The end of the last word read, kept briefly so the next word is decoded with context. */
  private previousWord?: { frames: Float32Array[]; until: number };

  /** Keep the last 0.8 s of speech (without the trailing pause) as context for the next word. */
  private keepContext(item: Utterance) {
    const voicedFrames = item.frames.length - Math.ceil(item.quiet / this.frameSize);
    const keep = Math.round(0.8 * this.rate / this.frameSize);
    // Only after a single word (a child reading word by word): after a whole phrase the next
    // words already have their own context, and extra audio only invites a different decode.
    this.previousWord = item.voiced >= this.rate * 0.15 && item.voiced <= this.rate * 1.1
      ? { frames: item.frames.slice(Math.max(0, voicedFrames - keep), Math.max(0, voicedFrames)), until: this.clock } : undefined;
  }

  private append(frame: Float32Array) {
    let energy = 0;
    let mean = 0;
    for (const sample of frame) { energy += sample * sample; mean += sample; }
    const rms = Math.sqrt(Math.max(0, energy / frame.length - (mean / frame.length) ** 2));
    this.levels.push(rms);
    if (this.levels.length > 150) this.levels.shift();
    if (++this.levelTick % 12 === 0) {
      const levels = [...this.levels].sort((a, b) => a - b);
      this.roomNoise = levels[Math.floor(levels.length * 0.1)];
    }
    const speech = rms > Math.max(0.00018, Math.min(0.012, this.roomNoise * 2.5));
    this.onLevel?.(rms, speech);
    this.clock += frame.length;
    if (!this.current) {
      if (!speech) {
        this.lead.push(frame);
        if (this.lead.length > 12) this.lead.shift();
        return;
      }
      // A word read on its own is recognised far worse than with the word before it, so a child
      // reading word by word gets the previous word prepended as context (never credited again).
      const recent = this.previousWord && this.clock - this.previousWord.until < this.rate * 3 ? this.previousWord.frames : [];
      const context = recent.length ? [...recent, ...Array.from({ length: 8 }, () => new Float32Array(this.frameSize))] : [];
      const frames = [...context, ...this.lead];
      const contextLength = context.length * this.frameSize;
      const leadLength = this.lead.length * this.frameSize;
      this.current = {
        start: this.clock - frame.length - leadLength - contextLength, frames,
        offset: 0, length: contextLength + leadLength, voiced: 0, quiet: 0, closed: false, forced: false,
        nextProbe: Math.max(ReadingAudio.tuning.firstProbe, this.pace.probeInterval + 0.25) + contextLength / this.rate,
        reading: new CtcReading(this.pace, { leftContext: 1.05, rightContext: 0.4, minWindow: ReadingAudio.tuning.minWindow, contextUntil: contextLength / this.rate }),
      };
      this.pending.push(this.current);
      this.lead = [];
    }
    const item = this.current;
    item.frames.push(frame);
    item.length += frame.length;
    if (speech) { this.heardVoice = true; item.voiced += frame.length; item.quiet = 0; item.pauseProbed = false; }
    else item.quiet += frame.length;
    const quietEnd = item.quiet >= this.rate * this.pace.waitForPause;
    if (quietEnd || item.length >= this.rate * MAX_WINDOW_SECONDS) {
      this.current = undefined;
      item.closed = true;
      item.forced = !quietEnd;
      this.keepContext(item);
      if (item.voiced < this.rate * 0.095) this.pending.pop();
    }
  }

  /** Words heard but not yet verified, for instant on-screen feedback (no credit). */
  onTentative?: (words: string[], settle?: boolean) => void;
  /** Microphone level per 20 ms frame, for the on-screen meter. */
  onLevel?: (rms: number, speech: boolean) => void;
  /** True once any frame has been loud enough to be speech. */
  heardVoice = false;

  snapshot(): Snapshot | undefined {
    const utterance = this.pending[0];
    if (!utterance) return;
    const end = (utterance.offset + utterance.length) / this.rate;
    const pauseProbe = !utterance.closed && !utterance.pauseProbed && utterance.quiet >= this.rate * ReadingAudio.tuning.pauseProbe &&
      utterance.voiced >= this.rate * 0.2;
    if (!utterance.closed && !pauseProbe && (end < utterance.nextProbe || utterance.quiet >= this.rate * 0.16 ||
        utterance.voiced < this.rate * ReadingAudio.tuning.minVoiced)) return;
    if (pauseProbe) utterance.pauseProbed = true;
    const samples = new Float32Array(utterance.length);
    let offset = 0;
    for (const frame of utterance.frames) {
      samples.set(frame, offset);
      offset += frame.length;
    }
    const lead = utterance.offset > 0 ? 1 : Math.round(utterance.reading.contextUntil * 100) / 100;
    return { utterance, samples, end, final: utterance.closed, offset: utterance.offset,
      pause: pauseProbe ? { length: utterance.length, quiet: utterance.quiet } : undefined, lead };
  }

  accept(snapshot: Snapshot, result: TimedTranscript, seconds: number,
    deliver: (text: string, final: boolean) => boolean | void) {
    const { utterance: item, end, final } = snapshot;
    if (this.pending[0] !== item) return;
    const update = item.reading.read(result, item.offset / this.rate, end, item.start / this.rate, final && !item.forced);
    if (final) {
      this.pending.shift();
      let text = update.text;
      if (update.lostBoundary && item.offset === 0 && !item.forced) text = result.text;
      if (text === undefined) text = item.reading.closed.map(word => word.text).join(" ");
      // The child clearly said something but nothing was recognised: count it as an attempt, so
      // the reader can show the word and, after that, follow the child instead of freezing.
      if (!text.trim() && item.voiced >= this.rate * 0.3) text = UNKNOWN_WORD;
      if (update.lostBoundary && item.offset > 0) text += " " + UNKNOWN_WORD;
      deliver(text, true);
      this.onTentative?.([], true);
      return;
    }

    // Finish at the pause: the child is still quiet and every word heard, the last one included,
    // matches the page exactly. No need to wait out the full pause before moving the cursor.
    const { pause } = snapshot;
    if (pause && !item.closed && item.quiet - pause.quiet === item.length - pause.length && update.tail?.length) {
      const said = [...(update.verified ?? item.reading.closed).map(word => word.text), ...update.tail].join(" ");
      if (deliver(said, false) && this.pending[0] === item) {
        deliver(said, true);
        this.pending.shift();
        if (this.current === item) this.current = undefined;
        this.keepContext(item);
        this.onTentative?.([], true);
        return;
      }
    }

    // Probe again soon: a fresh partial is what moves the highlight while the child reads.
    item.nextProbe = end + Math.max(ReadingAudio.tuning.minProbe, this.pace.probeInterval * ReadingAudio.tuning.paceShare, seconds * 1.15);
    // Verified words go to the cursor first, then the words heard after them light up.
    const accepted = !!update.verified && !!update.text && !!deliver(update.text, false) && this.pending[0] === item;
    this.onTentative?.(update.tail ?? []);
    if (!accepted) return;
    item.reading.closed = update.verified!;
    if (item.closed || update.cut === undefined) return;
    const drop = Math.max(0, Math.floor((update.cut * this.rate - item.offset) / this.frameSize));
    item.frames.splice(0, drop);
    const removed = drop * this.frameSize;
    item.length -= removed;
    item.offset += removed;
  }
}
