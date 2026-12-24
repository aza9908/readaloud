import { CtcReading, ReadingPace, timedWords } from "./kazakhReadingPace.js";
import type { HeardTiming } from "./readingFocus";
import type { TimedTranscript } from "./speechService";
import { SyllableTracker } from "./syllableTracker";
import { AttemptPauses, hasWordSound, type ReadingAttempt } from "./readingAttempt";
import { UNKNOWN_WORD } from "./verifiedReading";

const MAX_WINDOW_SECONDS = 7.2;
const FINAL_PAUSE_SECONDS = 0.24;
export const MAX_PENDING_SECONDS = 14;
// Seconds on the microphone clock. Two advances per capture keep the steady
// cadence unchanged. Keep a full 400 ms opener: clipping it can lose “the”.
const QUICK_REPLY = 0.2;
const PROBE_ADVANCE = 0.04;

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
  /** One optional short look. Never reuse audio from a previous word for this. */
  opening: boolean;
  /** One probe is sent as soon as the child pauses, so a word read alone is credited quickly. */
  pauseProbed?: boolean;
  /** Last ordinary partial was answered quickly enough for an earlier follow-up. */
  canAdvance?: boolean;
  /** End (seconds) of the newest window whose answer was used. */
  answered?: number;
  /** The closing look is on its way; it is taken again only if that request fails (`release`). */
  finalTaken?: boolean;
  cut?: number;
  reading: CtcReading;
  retry: boolean;
  pauses?: AttemptPauses;
}

interface Snapshot {
  utterance: Utterance;
  samples: Float32Array;
  end: number;
  final: boolean;
  /** Voiced samples captured through this request, independent of any later trim. */
  voiced: number;
  /** End of the most recent speech in this frozen audio buffer. */
  voiceEnd: number;
  /** Display only, independent of the normal verification windows. */
  opening: boolean;
  /** Maximum lifetime of a short look, limited by the next full window. */
  openingBudgetMs?: number;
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
  // Supplement the full-band meter with a second energy estimate in
  // the speech band. Laptop fan/charger rumble can otherwise keep the
  // threshold above the child's voice. Never filter the ASR recording.
  private hp1 = 0;
  private hp2 = 0;
  private lp = 0;
  private readonly alpha: number;
  private readonly beta: number;
  private bandFloor = 0.00012;
  private voiceUntil = -Infinity;
  /** A coach prompt would close the microphone and invalidate pending audio. */
  get canPrompt() {
    return !this.pending.length && !this.current && this.clock >= this.voiceUntil;
  }
  private readonly bandLevels: number[] = [];

  private levels: number[] = [];
  private levelTick = 0;
  private lead: Float32Array[] = [];
  private pending: Utterance[] = [];
  private current?: Utterance;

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
    firstProbe: 0.4,   // opening look, if there is room before the first regular probe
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
    contextAfter: 1.1, // seconds of voice at most in the previous utterance for its last 0.8 s to be prepended as context
    // Kazakh: always (a word read after a longer phrase was decoded alone and came back in Russian or
    // Latin letters, «kimga», «акырын», «чын»; scorecard same run: word-by-word credit 79.4 → 83.9 %,
    // pages 62.5 → 66.7 %, false credit 0; Russian and English did not gain, English word by word lost 1.1).
    contextAfterKazakh: 99,
    trailKeep: 11,     // 20 ms frames of trailing quiet kept in a look (the rest is not sent)
    pauseFinish: 1,    // 1: a pause probe whose every tail word agrees closes the phrase at once
    lostTail: 1,       // 1: words heard after a lost boundary still move the focus (display only); 0 = the release rule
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

  // A reset must not grant a fresh burst. A missing warm-up is never fast.
  private warmLink = false;
  private earlyProbes = 0;

  noteWarmup(seconds: number) {
    this.warmLink = seconds <= 0.15;
  }

  /** How many looks may be on their way now: overlapping looks only while the server answers quickly. */
  get looksAllowed() {
    return this.roundTrip <= ReadingAudio.tuning.overlapBelow ? ReadingAudio.tuning.parallel : 1;
  }

  /**
   * Syllable nuclei and pauses of the voice, for the predictive focus (never for credit). Its clock
   * is this engine's clock: answer timings (HeardTiming) are on the same time line.
   */
  readonly tracker: SyllableTracker;

  private shortRetry(item: Utterance) {
    // The first result can arrive after the next word has already started.
    if (item.voiced > this.rate * 1.5 || item.reading.closed.length) return false;
    return item.retry ||= !!this.retrying?.();
  }

  constructor(private rate: number, private retrying?: () => boolean, private adaptive = false, private language?: string) {
    this.tracker = new SyllableTracker(rate);
    this.alpha = 1 - Math.exp(-2 * Math.PI * 200 / rate);
    this.beta = 1 - Math.exp(-2 * Math.PI * 2800 / rate);

    this.frameSize = Math.round(rate * 0.02);
    this.frame = new Float32Array(this.frameSize);
  }

  reset() {
    // The tracker has already consumed the unfinished frame. Keep answer times on its clock.
    this.clock += this.filled;
    this.filled = 0;
    this.lead = [];
    this.pending = [];
    this.current = undefined;
    this.previousWord = undefined;
    this.voiceUntil = -Infinity;
    this.hp1 = this.hp2 = this.lp = 0;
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
    const after = this.language === "kk" ? ReadingAudio.tuning.contextAfterKazakh : ReadingAudio.tuning.contextAfter;
    this.previousWord = item.voiced >= this.rate * 0.15 && item.voiced <= this.rate * after
      ? { frames: item.frames.slice(Math.max(0, voicedFrames - keep), Math.max(0, voicedFrames)), until: this.clock } : undefined;
  }

  private closeWindow(item: Utterance, forced: boolean) {
    this.current = undefined;
    item.closed = true;
    item.forced = forced;
    this.keepContext(item);
    if (item.voiced < this.rate * 0.095) this.pending.pop();
  }

  private append(frame: Float32Array) {
    let energy = 0;
    let mean = 0;
    let band = 0;
    let { hp1, hp2, lp, alpha, beta } = this;
    for (let i = 0; i < frame.length; i++) {
      const sample = frame[i];
      energy += sample * sample; mean += sample;
      hp1 += alpha * (sample - hp1);
      const hi = sample - hp1;
      hp2 += alpha * (hi - hp2);
      lp += beta * (hi - hp2 - lp);
      band += lp * lp;
    }
    this.hp1 = hp1; this.hp2 = hp2; this.lp = lp;
    const bandRms = Math.sqrt(band / frame.length);
    this.bandLevels.push(bandRms);
    if (this.bandLevels.length > 150) this.bandLevels.shift();
    const rms = Math.sqrt(Math.max(0, energy / frame.length - (mean / frame.length) ** 2));
    this.levels.push(rms);
    if (this.levels.length > 150) this.levels.shift();
    if (++this.levelTick % 12 === 0) {
      const levels = [...this.levels].sort((a, b) => a - b);
      this.roomNoise = levels[Math.floor(levels.length * 0.1)];
      const bandLevels = [...this.bandLevels].sort((a, b) => a - b);
      this.bandFloor = bandLevels[Math.floor(bandLevels.length * 0.1)];
    }
    // Before the first noise estimate, low-frequency hum alone used
    // to be submitted as an isolated attempt on every mic restart.
    const rumble = this.adaptive && this.levelTick < 12 && bandRms < .12 * rms;
    const speech = (!rumble && rms > Math.max(0.00018, Math.min(0.012, this.roomNoise * 2.5))) ||
      (this.levelTick >= 12 && rms > .0001 && bandRms > Math.max(0.00014, this.bandFloor * 2.05));
    if (speech) this.voiceUntil = this.clock + this.rate * .85;
    this.onLevel?.(rms, speech);
    // A short gap at the limit was not a pause after all. Start the
    // next window with this very frame, keeping the cut-word guard.
    if (speech && this.current && this.current.length >= this.rate * MAX_WINDOW_SECONDS) {
      this.closeWindow(this.current, true);
    }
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
        opening: !contextLength, retry: false, pauses: this.retrying ? new AttemptPauses() : undefined,
        nextProbe: Math.max(ReadingAudio.tuning.firstProbe, this.pace.probeInterval + 0.25) + contextLength / this.rate,
        reading: new CtcReading(this.pace, { leftContext: ReadingAudio.tuning.leftContext, rightContext: 0.4, minWindow: ReadingAudio.tuning.minWindow, contextUntil: contextLength / this.rate }),
      };
      this.pending.push(this.current);
      this.lead = [];
    }
    const item = this.current;
    item.pauses?.frame(item.length / this.rate, rms, speech);
    item.frames.push(frame);
    item.length += frame.length;
    if (speech) { this.heardVoice = true; item.voiced += frame.length; item.quiet = 0; item.pauseProbed = false; }
    else item.quiet += frame.length;
    // After one miss, avoid queuing a second decode of the same short
    // retry behind the pause probe. A longer phrase keeps normal timing.
    const retry = this.shortRetry(item);
    // On a slow connection the pause probe can still be in flight
    // when the next sentence starts. Prefer a genuine sentence break
    // over the 7.2 s cutoff, which must discard an unfinished token.
    // Leave isolated words and short breaths on the normal detector.
    const sentenceBreak = this.adaptive && this.roundTrip >= 0.55 &&
      item.voiced >= this.rate * 2 && item.length >= this.rate * 2.8;
    const quietEnd = item.quiet >= this.rate * (retry || sentenceBreak ? 0.34 : this.pace.waitForPause);
    const atLimit = item.length >= this.rate * MAX_WINDOW_SECONDS;
    const paused = item.quiet >= this.rate * FINAL_PAUSE_SECONDS;
    // If the cut lands in silence, finish measuring the existing pause
    // before discarding a possibly complete last word. At most 220 ms
    // of additional silence at 20 ms per frame, below the server's 7.5 s.
    if (quietEnd || (atLimit && (!this.adaptive || !item.quiet || paused))) {
      this.closeWindow(item, !quietEnd && !paused);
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

  snapshot(allowOpening = true): Snapshot | undefined {
    const utterance = this.pending[0];
    if (!utterance || (utterance.closed && utterance.finalTaken)) return;
    // No fresh speech while measuring the last pause. Reserve the next
    // request for the final rather than queue it behind a partial.
    if (!utterance.closed && utterance.length >= this.rate * MAX_WINDOW_SECONDS) return;
    const end = (utterance.offset + utterance.length) / this.rate;
    const retry = this.shortRetry(utterance);
    const pauseProbe = !retry && !utterance.closed && !utterance.pauseProbed && utterance.quiet >= this.rate * ReadingAudio.tuning.pauseProbe &&
      utterance.voiced >= this.rate * 0.2;
    // The initial pace estimate schedules the first full window around 840 ms.
    // Use the gap once if speech continues and a short request should fit. Skip
    // late starts, slow links, pauses and readers without live focus feedback.
    const fastLink = this.warmLink && this.roundTrip <= QUICK_REPLY;
    const opening = allowOpening && utterance.opening && !!this.onTentative && !utterance.closed && !utterance.quiet &&
      end >= ReadingAudio.tuning.firstProbe && end + Math.max(0.3, this.roundTrip) <= utterance.nextProbe;
    // Only advance a regular follow-up while the child is still speaking.
    // Never shorten the first verification, a pause or the slow-link backoff.
    const advance = fastLink && utterance.canAdvance && !utterance.quiet && !utterance.closed &&
      this.earlyProbes < 2 && end < utterance.nextProbe && end + PROBE_ADVANCE >= utterance.nextProbe;
    if (retry && !utterance.closed && utterance.quiet >= this.rate * 0.12) return;
    if (!utterance.closed && !pauseProbe && ((!opening && !advance && end < utterance.nextProbe) || utterance.quiet >= this.rate * this.timing().quietHold ||
        utterance.voiced < this.rate * ReadingAudio.tuning.minVoiced)) return;
    if (advance) this.earlyProbes++;
    utterance.canAdvance = false;
    utterance.opening = false;
    if (pauseProbe) utterance.pauseProbed = true;
    if (utterance.closed) utterance.finalTaken = true;
    // The next partial look is scheduled when this one is taken, so looks can overlap (`parallel`).
    if (!opening && !utterance.closed) utterance.nextProbe = end + this.probeGap();
    // GigaAM pushes the last token into a long trailing pause. Keep
    // 220 ms of release for quiet endings. Do this for every look so a
    // later delta still extends exactly the same PCM prefix. The detector,
    // retry clock and next utterance keep the original microphone time.
    const excess = Math.max(0, utterance.quiet - ReadingAudio.tuning.trailKeep * this.frameSize);
    const samples = new Float32Array(utterance.length - excess);
    let offset = 0;
    for (const frame of utterance.frames) {
      if (offset === samples.length) break;
      samples.set(frame, offset);
      offset += frame.length;
    }
    const openingBudgetMs = opening ? Math.min(400, Math.floor((utterance.nextProbe - end) * 1000) - 20) : undefined;
    return { utterance, samples, end, voiceEnd: (utterance.length - utterance.quiet) / this.rate, voiced: utterance.voiced, opening, openingBudgetMs, final: utterance.closed, offset: utterance.offset,
      pause: pauseProbe ? { length: utterance.length, quiet: utterance.quiet } : undefined };
  }

  /** The look was not answered (network, busy server): its audio may be taken again. */
  release(snapshot: Snapshot) {
    this.warmLink = false;
    if (snapshot.final) snapshot.utterance.finalTaken = false;
  }

  accept(snapshot: Snapshot, result: TimedTranscript, seconds: number,
    deliver: (text: string, final: boolean, stablePartial?: boolean, attempt?: ReadingAttempt) => boolean | void) {
    const { utterance: item, end, final } = snapshot;
    if (this.pending[0] !== item) return;
    // Looks can overlap: an answer older than one already used would move the phrase backwards.
    if (!final && end <= (item.answered ?? -1)) return;
    // A delayed result still belongs to its captured speech, never to
    // microphone activity at response time. Drop entire new words whose
    // first token falls well into the trailing silence, preserving endings.
    if (snapshot.samples.length / this.rate - snapshot.voiceEnd > .16) {
      const words = timedWords(result, 0);
      const past = words.findIndex(w => w.start > snapshot.voiceEnd + .12);
      if (past >= 0) {
        const cut = result.timestamps.findIndex(t => t >= words[past].start);
        if (cut >= 0) result = { ...result, text: words.slice(0, past).map(w => w.text).join(" "),
          tokens: result.tokens.slice(0, cut), timestamps: result.timestamps.slice(0, cut) };
      }
    }
    this.roundTrip = seconds;
    item.answered = Math.max(item.answered ?? 0, end);
    if (snapshot.opening) {
      // A short decode often cuts through a word. Do not feed it to CtcReading:
      // it must not affect the pace, the stable prefix used for credit, or a cut.
      if (item.closed) return;
      const words = timedWords(result, 0);
      // The 400 ms look can already contain a stem. Recheck it
      // sooner on a warm, idle connection, never commit that stem. Keep
      // the normal silence detector, retry rules and slow-link cadence.
      if (this.adaptive && words.length && this.warmLink && !item.quiet && seconds <= QUICK_REPLY &&
          result.queueMs !== undefined && result.queueMs >= 0 && result.queueMs < 5) {
        item.nextProbe = Math.min(item.nextProbe, end + 0.24);
      }
      if (words.length) this.onTentative?.(words.map(w => w.text), false, {
        opening: true, starts: words.map(w => w.start + item.start / this.rate),
        ends: words.map(w => w.end + item.start / this.rate),
      });
      return;
    }
    // The window's timestamps count from where it started when it was sent, before any later trim.
    const update = item.reading.read(result, snapshot.offset / this.rate, end, item.start / this.rate,
      final, final && item.forced, this.adaptive && seconds >= 0.55);
    if (final) {
      this.pending.shift();
      let text = update.text;
      if (text === undefined) text = item.reading.closed.map(word => word.text).join(" ");
      // The child clearly said something but nothing was recognised: count it as an attempt, so
      // the reader can show the word and, after that, follow the child instead of freezing.
      if (!text.trim() && item.voiced >= this.rate * 0.3) text = UNKNOWN_WORD;
      if (update.lostBoundary && item.offset > 0) text += " " + UNKNOWN_WORD;
      let attempt: ReadingAttempt | undefined;
      if (this.retrying && !item.forced && !item.offset && !update.lostBoundary) {
        const context = item.reading.contextUntil;
        if (!text.trim() || text === UNKNOWN_WORD) {
          // Exclude any preceding word inserted by keepContext. A real
          // attempt can be shorter than the old 300 ms unknown-word gate.
          const fresh = snapshot.samples.subarray(Math.round(context * this.rate));
          if (item.voiced >= this.rate * 0.16 && hasWordSound(fresh, this.rate)) {
            text = UNKNOWN_WORD;
            attempt = { voicedUnknown: true };
          }
        } else if (item.pauses) {
          const timed = timedWords(result, 0);
          const words = timed.filter(word => word.start >= context - 0.02);
          const restarts = item.pauses.offsets(words, text);
          if (restarts.length) attempt = { restarts };
          // On a slow link a fully agreed final may arrive before any
          // verified partial. Count only this utterance, never its context.
          if (result.stablePrefix === timed.length && words.length >= 4 &&
              !item.reading.closed.length && words.map(w => w.text).join(" ") === text) {
            attempt = { ...attempt, agreedWords: words.length };
          }
        }
      }
      deliver(text, true, false, attempt);
      this.onTentative?.([], true, { base: item.start / this.rate + end });
      return;
    }

    // A first guess in a pause is still a partial, even if it fits the page.
    // Only finish early when every tail token agrees across the same audio.
    const { pause } = snapshot;
    if (ReadingAudio.tuning.pauseFinish && pause && !item.closed && item.quiet - pause.quiet === item.length - pause.length &&
        update.tail?.length && update.stableTail === update.tail.length) {
      const said = [...(update.verified ?? item.reading.closed).map(word => word.text), ...update.tail].join(" ");
      if (deliver(said, false, true) && this.pending[0] === item) {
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
    item.canAdvance = !pause && seconds <= QUICK_REPLY;
    // A whole new word may already have arrived. Reclaim the extra 15%
    // hold only on short initial windows with ongoing speech and a free
    // decoder. Later changes to cadence can perturb the overlap at trims.
    const wordSamples = this.rate * Math.max(0.24, this.pace.secondsPerWord);
    const ready = !pause && !item.quiet && item.voiced - snapshot.voiced >= wordSamples &&
      !snapshot.offset && end <= 2.4 && seconds <= 0.6 &&
      result.queueMs !== undefined && result.queueMs >= 0 && result.queueMs < 5;
    const spacing = seconds * (ready ? 1 : this.timing().decodeShare);
    item.nextProbe = Math.max(item.nextProbe, end + Math.max(this.probeGap(), spacing));
    // Verified words go to the cursor first, then the words heard after them light up.
    const accepted = !!update.verified && !!update.text && !!deliver(update.text, false, update.stableTail !== undefined) && this.pending[0] === item;
    if (this.pending[0] !== item) return;
    const start = item.start / this.rate;
    const verifiedWords = accepted ? update.verified! : item.reading.closed;
    const lastVerified = verifiedWords[verifiedWords.length - 1];
    // Verified words the cursor refused: the tail does not follow the cursor, no timing.
    if (update.lostBoundary && !ReadingAudio.tuning.lostTail) { update.tail = undefined; update.tailTimes = undefined; }
    const timed = update.tailTimes && (accepted || !update.verified);
    // Verified words refused by the cursor (a word heard wrong): the predictive focus may not pass it.
    this.onTentative?.(update.tail ?? [], false, update.verified && !accepted ? { refused: true } : timed ? {
      base: lastVerified ? start + lastVerified.end : undefined,
      starts: update.tailTimes!.map(([from]) => start + from),
      ends: update.tailTimes!.map(([, to]) => start + to),
      stableTail: update.stableTail,
      responseSeconds: update.lostBoundary ? undefined : seconds,
    } : undefined);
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
