/**
 * utteranceEnd.ts — hears when a child has finished speaking, so the microphone can close on
 * its own: no second tap and no waiting out a fixed number of seconds.
 *
 * Pure and tested: it is fed microphone samples and answers with a state.
 *
 * The room's noise floor is learnt from the first ~300 ms (FLOOR_FRAMES) and keeps adapting
 * while nobody speaks: it drops at once when the room gets quieter and creeps up slowly in a
 * room that gets louder. A turn starts when the voice is at least START_OVER_FLOOR times the
 * floor (and above MIN_START), so a TV or a fan never starts a turn and a soft voice in a quiet
 * room still does. In a noisy room loudness alone never hears the end, so once the child has
 * spoken, anything far below their own voice counts as quiet too.
 *
 * A child who starts talking the instant the microphone opens teaches it a "floor" that is
 * really their voice; the turn then starts at their first pause, and speechStart is moved back
 * to the beginning so the first words are not cut off.
 */
export interface UtteranceLimits {
  /** Seconds to wait for a first word before giving up. */
  waitForSpeech: number;
  /** Seconds of quiet after speech that end the turn. */
  endSilence: number;
  /** Longest turn, in seconds. */
  maxSeconds: number;
}

/**
 * waiting: nothing said yet. speaking: the child is talking (or pausing briefly).
 * ended: they spoke and went quiet. silent: nobody spoke in time. full: the longest turn ran out.
 */
export type UtteranceState = "waiting" | "speaking" | "ended" | "silent" | "full";

const FRAME_SECONDS = 0.02;
/** The first ~300 ms only teach the room's level (and carry the click of the microphone opening). */
const FLOOR_FRAMES = 15;
/** Frames at the very start skipped when learning the floor: the click of the microphone. */
const CLICK_FRAMES = 2;
/** A turn starts at this many times the noise floor, and never below MIN_START (RMS). */
export const START_OVER_FLOOR = 3;
export const MIN_START = 0.0006;
/** Once speaking, a frame is still voice above this many times the floor. */
const VOICE_OVER_FLOOR = 2;
/** Voice needed inside the last 0.3 s before a turn counts as started: a tap or a cough is not speech. */
const START_FRAMES = 5;
const START_WINDOW = 15;
/** Quiet relative to the speaker's own loudest recent sound. */
const QUIET_BELOW_PEAK = 0.15;

export class UtteranceEnd {
  state: UtteranceState = "waiting";
  /** Seconds heard so far. */
  seconds = 0;
  /** Where speech starts and where the last sound ends, in seconds from the first sample. */
  speechStart = 0;
  speechEnd = 0;
  /** Loudness of the latest frame (RMS, 0..1). */
  level = 0;

  private readonly frameSize: number;
  private frame: Float32Array;
  private filled = 0;
  private frames = 0;
  private levels: number[] = [];
  /** The room's noise floor (RMS), learnt from the first frames and adapted while nobody speaks. */
  floor = 0;
  private firstFloor = 0;
  private recent: boolean[] = [];
  private previous = [0, 0];
  private peak = 0;
  private loudRun = 0;
  private quiet = 0;

  constructor(rate: number, private readonly limits: UtteranceLimits) {
    this.frameSize = Math.max(1, Math.round(rate * FRAME_SECONDS));
    this.frame = new Float32Array(this.frameSize);
  }

  /** Loudness (RMS) a frame needs to count towards the start of a turn. */
  get startThreshold() {
    return Math.max(MIN_START, this.floor * START_OVER_FLOOR);
  }

  /** Do not let a playful sound interrupt even the first few frames of a word. */
  get waitingQuietly() {
    if (this.state !== "waiting" || this.recent.includes(true)) return false;
    // A tap before the first block is safe. During calibration the most recent
    // level alone cannot tell us whether the preceding frames contained speech.
    if (this.frames < FLOOR_FRAMES) return this.level <= MIN_START && !this.levels.some(v => v > MIN_START);
    return this.level <= this.startThreshold && !this.previous.some(v => v > this.startThreshold);
  }

  /** True once the turn is over; further samples are ignored. */
  get over() {
    return this.state === "ended" || this.state === "silent" || this.state === "full";
  }

  push(samples: Float32Array): UtteranceState {
    for (let offset = 0; offset < samples.length && !this.over;) {
      const count = Math.min(this.frameSize - this.filled, samples.length - offset);
      this.frame.set(samples.subarray(offset, offset + count), this.filled);
      offset += count;
      this.filled += count;
      if (this.filled < this.frameSize) break;
      this.filled = 0;
      this.step(this.frame);
    }
    return this.state;
  }

  private step(frame: Float32Array) {
    let energy = 0;
    let mean = 0;
    for (const sample of frame) { energy += sample * sample; mean += sample; }
    const rms = Math.sqrt(Math.max(0, energy / frame.length - (mean / frame.length) ** 2));
    this.level = rms;
    this.frames++;
    this.seconds = this.frames * FRAME_SECONDS;
    if (this.frames <= FLOOR_FRAMES) {
      if (this.frames > CLICK_FRAMES) this.levels.push(rms);
      if (this.frames === FLOOR_FRAMES) {
        const sorted = [...this.levels].sort((a, b) => a - b);
        this.floor = this.firstFloor = sorted[Math.floor(sorted.length * 0.3)] ?? 0;
        this.levels = [];
      }
    } else if (this.state === "waiting") {
      const start = rms > this.startThreshold;
      // Learn the room while nobody speaks: quieter at once, louder only slowly.
      if (rms < this.floor) this.floor = Math.max(rms, this.floor * 0.7);
      else if (!start) this.floor += (rms - this.floor) * 0.02;
      this.listenForStart(start, rms);
    } else {
      this.listenForEnd(rms > Math.max(MIN_START, this.floor * VOICE_OVER_FLOOR), rms);
    }
    this.previous = [this.previous[1], rms];
    if (this.over) return;
    if (this.state === "waiting" && this.seconds >= this.limits.waitForSpeech) this.state = "silent";
    else if (this.seconds >= this.limits.maxSeconds) this.state = this.state === "speaking" ? "full" : "silent";
  }

  private listenForStart(voice: boolean, rms: number) {
    this.recent.push(voice);
    if (this.recent.length > START_WINDOW) this.recent.shift();
    if (this.recent.filter(Boolean).length < START_FRAMES) return;
    this.state = "speaking";
    // The first floor was far above today's: the child was already talking when the microphone opened.
    const talkingFromStart = this.firstFloor > Math.max(MIN_START, this.floor) * 4;
    this.speechStart = talkingFromStart ? 0 : Math.max(0, this.seconds - this.recent.length * FRAME_SECONDS);
    this.speechEnd = this.seconds;
    this.peak = Math.max(rms, ...this.previous);
  }

  private listenForEnd(voice: boolean, rms: number) {
    // The loudest sound that lasted three frames, so a click does not make the voice look quiet.
    // It fades very slowly: a faster fade let steady room noise count as voice again mid-pause.
    this.peak = Math.max(this.peak * 0.999, Math.min(rms, ...this.previous));
    const loud = voice && rms >= this.peak * QUIET_BELOW_PEAK;
    this.loudRun = loud ? this.loudRun + 1 : 0;
    // Two loud frames in a row are speech again; a single click during the pause is not.
    if (this.loudRun >= 2) { this.quiet = 0; this.speechEnd = this.seconds; }
    else this.quiet += FRAME_SECONDS;
    if (this.quiet >= this.limits.endSilence) this.state = "ended";
  }
}
