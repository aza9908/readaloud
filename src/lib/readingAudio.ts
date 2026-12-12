import { CtcReading, ReadingPace } from "./kazakhReadingPace.js";
import type { HeardTiming } from "./readingFocus";
import type { TimedTranscript } from "./speechService";
import { SyllableTracker } from "./syllableTracker";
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
  /** End (seconds) of the newest window whose answer was used. */
  answered?: number;
  /** The closing look is on its way; it is taken again only if that request fails (`release`). */
  finalTaken?: boolean;
  cut?: number;
  reading: CtcReading;
  /** Number of the phrase in this capture (names its server stream). */
  id: number;
  /** Samples of the phrase (from its start, capture rate) already sent to the server's stream. */
  streamed?: number;
  /** The stream lost this phrase (audio trimmed before it was sent, or the server restarted): no more stream looks. */
  streamLost?: boolean;
  /** Audio end (seconds from the phrase start) of the newest answer, stream or window, that anchored the focus. */
  heardUntil?: number;
  /** The server's next chunk is complete at this many samples of the phrase (capture rate). */
  streamNext?: number;
}

/** New audio of the phrase being read, for the server's streaming model (`/api/speech/stream`). */
export interface StreamSnapshot {
  utterance: Utterance;
  /** The phrase's number (a new number restarts the stream on the server). */
  id: number;
  /** Where these samples start in the phrase (capture rate). */
  offset: number;
  samples: Float32Array;
}

/** A streaming answer: words heard so far in the phrase, [text, start, end] in seconds from its start. */
export interface StreamAnswer {
  words: [string, number, number][]; received?: number;
  /** Seconds of the phrase the encoder has consumed. */
  heard?: number;
  /** 16 kHz samples of the phrase the server's next chunk needs. */
  next?: number;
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
  private utterances = 0;

  /**
   * Seconds of new audio per stream look, 0 = no stream. Set from the reading answer (`stream`): the server
   * runs native GigaAM streaming for this language (BOOKSER_STREAMING). Its words move the focus and anchor
   * the predictive layer; credit still comes only from the window answers.
   */
  streamChunk = 0;

  /**
   * Timing of live reading, in seconds. Measured with speech/evaluation/cursor-latency.mjs (fast
   * readers, RU/KK/EN; speech/evaluation/README.md "Cursor latency"):
   *  - firstProbe / minVoiced: the first look at a phrase no longer waits half a second of audio.
   *  - minProbe / paceShare / decodeShare: a fast reader's words are looked at about every 0.25-0.35 s,
   *    and the next look leaves as soon as the last answer is back (not 15 % later).
   *  - quietHold = pauseProbe: looks go on through the short gaps between a fast reader's words; a
   *    gap shorter than pauseProbe used to hold the word before it back until the pause probe.
   * Not changed, because each one lowered the credit of correctly read words: a shorter pauseProbe
   * (it closes the phrase, and the next word is then decoded without the words before it), shorter
   * windows (minWindow, leftContext) and overlapping looks (parallel > 1).
   */
  static tuning = {
    firstProbe: 0.3,   // first look at a new phrase
    minProbe: 0.25,    // fastest repeat of partial looks
    pauseProbe: 0.24,  // quiet before the one probe taken at a pause (it may close the phrase)
    quietHold: 0.24,   // quiet after which partial looks stop until the pause probe
    minVoiced: 0.2,    // speech needed before a partial look
    minWindow: 4.8,    // audio kept before credited words may be trimmed from the window
    leftContext: 1.05, // audio kept before the last credited word once the window is trimmed
    paceShare: 0.45,   // share of the reader's word interval between partial looks
    decodeShare: 1,    // share of the last answer's round trip between partial looks
    parallel: 1,       // looks of one reader the server may decode at the same time
    overlapBelow: 0.6, // ...but only while answers come back within this many seconds (a busy server gets one at a time)
    fastPaceBelow: 0.45, // seconds per word: a slower reader (word by word) keeps `slowTiming`
    // Native streaming (acceptStream). streamShift: seconds taken off the stream's word times (a streaming
    // transducer writes a word a little after it ends; the predictive layer anchors on these times).
    // streamBlock 0: a stream word that does not match the page anchors the prediction but does not block it.
    streamShift: 0,
    streamBlock: 1,
  };

  /**
   * Look cadence for a reader slower than `fastPaceBelow` seconds a word (the release values): a
   * child reading word by word gets the word credited by the pause probe, and a partial look sent
   * in the pause would hold that probe back by a round trip.
   */
  static slowTiming = { quietHold: 0.16, minProbe: 0.35, paceShare: 0.6, decodeShare: 1.15 };

  /** The cadence settings for this reader's pace. */
  private timing() {
    const tuning = ReadingAudio.tuning;
    return this.pace.secondsPerWord < tuning.fastPaceBelow ? tuning : { ...tuning, ...ReadingAudio.slowTiming };
  }

  /** Round trip of the last answered look, in seconds. */
  private roundTrip = 0;

  /** How many looks may be on their way now: overlapping looks only while the server answers quickly. */
  get looksAllowed() {
    return this.roundTrip <= ReadingAudio.tuning.overlapBelow ? ReadingAudio.tuning.parallel : 1;
  }

  /**
   * Syllable nuclei and pauses of the voice, for the predictive focus (never for credit). Its clock
   * is this engine's clock: answer timings (HeardTiming) are on the same time line.
   */
  readonly tracker: SyllableTracker;

  constructor(private rate: number) {
    this.tracker = new SyllableTracker(rate);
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
    // The tracker sees each block as it arrives (not per 20 ms frame): a nucleus is never held back.
    this.tracker.push(samples);
    this.onBlock?.(this.tracker.clock);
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
        id: ++this.utterances,
        reading: new CtcReading(this.pace, { leftContext: ReadingAudio.tuning.leftContext, rightContext: 0.4, minWindow: ReadingAudio.tuning.minWindow, contextUntil: contextLength / this.rate }),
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

  /**
   * Words heard but not yet verified, for instant on-screen feedback (no credit), with their audio
   * times on the tracker clock (the predictive focus anchors on them).
   */
  onTentative?: (words: string[], settle?: boolean, timing?: HeardTiming) => void;
  /** After each microphone block, with the tracker clock (seconds): delayed predictive passes. */
  onBlock?: (time: number) => void;
  /** Microphone level per 20 ms frame, for the on-screen meter. */
  onLevel?: (rms: number, speech: boolean) => void;
  /** True once any frame has been loud enough to be speech. */
  heardVoice = false;

  /** Seconds of audio between two partial looks at the phrase being read. */
  private probeGap() {
    const timing = this.timing();
    return Math.max(timing.minProbe, this.pace.probeInterval * timing.paceShare);
  }

  snapshot(): Snapshot | undefined {
    const utterance = this.pending[0];
    if (!utterance || (utterance.closed && utterance.finalTaken)) return;
    const end = (utterance.offset + utterance.length) / this.rate;
    const pauseProbe = !utterance.closed && !utterance.pauseProbed && utterance.quiet >= this.rate * ReadingAudio.tuning.pauseProbe &&
      utterance.voiced >= this.rate * 0.2;
    if (!utterance.closed && !pauseProbe && (end < utterance.nextProbe || utterance.quiet >= this.rate * this.timing().quietHold ||
        utterance.voiced < this.rate * ReadingAudio.tuning.minVoiced)) return;
    if (pauseProbe) utterance.pauseProbed = true;
    if (utterance.closed) utterance.finalTaken = true;
    // The next partial look is scheduled when this one is taken, so looks can overlap (`parallel`).
    if (!utterance.closed) utterance.nextProbe = end + this.probeGap();
    const samples = new Float32Array(utterance.length);
    let offset = 0;
    for (const frame of utterance.frames) {
      samples.set(frame, offset);
      offset += frame.length;
    }
    return { utterance, samples, end, final: utterance.closed, offset: utterance.offset,
      pause: pauseProbe ? { length: utterance.length, quiet: utterance.quiet } : undefined };
  }

  /**
   * The phrase's audio not yet sent to the server's stream, as soon as the server can encode its next chunk
   * (the answer's `next`; the first look of a phrase goes at once). Sent earlier it would wait on the server,
   * later it would wait here: off the chunk grid a word waited half a chunk more (measured). One stream look
   * at a time per reader (the caller waits for the answer). Not while the closing look is on its way: the
   * final window answer settles the phrase anyway.
   */
  streamSnapshot(): StreamSnapshot | undefined {
    const item = this.pending[0];
    if (!this.streamChunk || !item || item.streamLost || item.finalTaken) return;
    const sent = item.streamed ?? 0;
    const total = item.offset + item.length;
    if (sent < item.offset) { item.streamLost = true; return; }
    if (total - sent < this.rate * 0.05 || total < (item.streamNext ?? 0)) return;
    const samples = new Float32Array(total - sent);
    let at = item.offset, out = 0;
    for (const frame of item.frames) {
      const from = Math.max(0, sent - at);
      if (from < frame.length) { samples.set(frame.subarray(from), out); out += frame.length - from; }
      at += frame.length;
    }
    item.streamed = total;
    return { utterance: item, id: item.id, offset: sent, samples };
  }

  /** The caller used the snapshot's samples only up to `end` (from the phrase start): the next look starts there. */
  streamTaken(snapshot: StreamSnapshot, end: number) {
    if (snapshot.utterance.streamed === snapshot.offset + snapshot.samples.length) snapshot.utterance.streamed = Math.min(end, snapshot.utterance.streamed);
  }

  /**
   * A stream look failed (network, a busy or restarted server) or cannot start (the phrase's beginning was
   * trimmed before it was sent): the server may hold part of it, so this phrase streams no more. The next
   * phrase starts a new stream; the window looks are not affected.
   */
  streamFailed(snapshot: StreamSnapshot) {
    snapshot.utterance.streamLost = true;
  }

  /**
   * A stream answer: the words after the phrase's verified ones move the focus and anchor the prediction,
   * by the same path as a window answer's tail (onTentative). Their times anchor the prediction only when
   * no window answer has heard further into the phrase; the words may move the focus either way (it only
   * goes forward). Ignored for a phrase that is no longer the one being read.
   */
  acceptStream(snapshot: StreamSnapshot, answer: StreamAnswer) {
    const item = snapshot.utterance;
    if (this.pending[0] !== item || !Array.isArray(answer?.words)) return;
    if (Number.isFinite(answer.next)) item.streamNext = Math.ceil(answer.next! * this.rate / 16000);
    const heard = answer.heard ?? (snapshot.offset + snapshot.samples.length) / this.rate;
    const newest = heard > (item.heardUntil ?? -1);
    if (newest) item.heardUntil = heard;
    const last = item.reading.closed[item.reading.closed.length - 1];
    // Words after the last verified one (by their middle: the two decoders place a boundary a frame or two
    // apart), never the previous word sent as context.
    const from = Math.max(last ? last.end - 0.02 : -Infinity, (item.reading.contextUntil ?? 0) - 0.02);
    const tail = answer.words.filter(([text, start, end]) => typeof text === "string" && text && (start + end) / 2 >= from);
    const start = item.start / this.rate;
    const shift = ReadingAudio.tuning.streamShift;
    this.onTentative?.(tail.map(([text]) => text), false, !newest ? undefined : {
      base: last ? start + last.end : undefined,
      starts: tail.map(([, from]) => start + Math.max(0, from - shift)),
      ends: tail.map(([, , to]) => start + Math.max(0, to - shift)),
      ...(!ReadingAudio.tuning.streamBlock && { noBlock: true }),
    });
  }

  /** The look was not answered (network, busy server): its audio may be taken again. */
  release(snapshot: Snapshot) {
    if (snapshot.final) snapshot.utterance.finalTaken = false;
  }

  accept(snapshot: Snapshot, result: TimedTranscript, seconds: number,
    deliver: (text: string, final: boolean) => boolean | void) {
    const { utterance: item, end, final } = snapshot;
    this.roundTrip = seconds;
    if (typeof result.stream === "number" && result.stream >= 0) this.streamChunk = result.stream;
    if (this.pending[0] !== item) return;
    // Looks can overlap: an answer older than one already used would move the phrase backwards.
    if (!final && end <= (item.answered ?? -1)) return;
    item.answered = Math.max(item.answered ?? 0, end);
    // The window's timestamps count from where it started when it was sent, before any later trim.
    const update = item.reading.read(result, snapshot.offset / this.rate, end, item.start / this.rate, final && !item.forced);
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
      this.onTentative?.([], true, { base: item.start / this.rate + end });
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
        this.onTentative?.([], true, { base: item.start / this.rate + end });
        return;
      }
    }

    // Probe again soon: a fresh partial is what moves the highlight while the child reads.
    // A slow answer spaces the looks out, so one reader never queues more work than the server clears.
    item.nextProbe = Math.max(item.nextProbe, end + Math.max(this.probeGap(), seconds * this.timing().decodeShare));
    // Verified words go to the cursor first, then the words heard after them light up.
    const accepted = !!update.verified && !!update.text && !!deliver(update.text, false) && this.pending[0] === item;
    const start = item.start / this.rate;
    const verifiedWords = accepted ? update.verified! : item.reading.closed;
    const lastVerified = verifiedWords[verifiedWords.length - 1];
    // Verified words the cursor refused: the tail does not follow the cursor, no timing.
    const timed = update.tailTimes && (accepted || !update.verified);
    // Verified words refused by the cursor (a word heard wrong): the predictive focus may not pass it.
    // A stream answer that heard further into the phrase anchors the prediction: this older tail may still move
    // the focus forward (the stream can miss a word this window heard), but its times do not anchor.
    const refused = !!update.verified && !accepted;
    const newest = end > (item.heardUntil ?? -1);
    if (newest) item.heardUntil = end;
    this.onTentative?.(update.tail ?? [], false, refused ? { refused: true } : timed && newest ? {
      base: lastVerified ? start + lastVerified.end : undefined,
      starts: update.tailTimes!.map(([from]) => start + from),
      ends: update.tailTimes!.map(([, to]) => start + to),
    } : undefined);
    if (!accepted) return;
    this.trim(item, update);
  }

  /** Verified words close; credited audio before `cut` leaves the window. */
  private trim(item: Utterance, update: { verified?: { text: string; start: number; end: number }[]; cut?: number }) {
    item.reading.closed = update.verified!;
    if (item.closed || update.cut === undefined) return;
    const drop = Math.max(0, Math.floor((update.cut * this.rate - item.offset) / this.frameSize));
    item.frames.splice(0, drop);
    const removed = drop * this.frameSize;
    item.length -= removed;
    item.offset += removed;
  }
}
