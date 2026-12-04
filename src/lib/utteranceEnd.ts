/**
 * utteranceEnd.ts — hears when a child has finished speaking, so the microphone can close on
 * its own: no second tap and no waiting out a fixed number of seconds.
 *
 * Pure and tested: it is fed microphone samples and answers with a state. A frame counts as
 * voice by the same rule as live reading (readingAudio.ts): louder than the quiet of the room.
 * In a noisy room that rule alone never hears the end, so once the child has spoken, anything
 * far below their own voice counts as quiet too.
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
/** The first frames carry the click of the microphone opening; they only teach the room's level. */
const SETTLE_FRAMES = 12;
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
  private roomNoise = 0;
  private recent: boolean[] = [];
  private previous = [0, 0];
  private peak = 0;
  private loudRun = 0;
  private quiet = 0;

  constructor(rate: number, private readonly limits: UtteranceLimits) {
    this.frameSize = Math.max(1, Math.round(rate * FRAME_SECONDS));
    this.frame = new Float32Array(this.frameSize);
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
    this.levels.push(rms);
    if (this.levels.length > 150) this.levels.shift();
    if (this.frames <= SETTLE_FRAMES || this.frames % 6 === 0) {
      const sorted = [...this.levels].sort((a, b) => a - b);
      this.roomNoise = sorted[Math.floor(sorted.length * 0.1)];
    }
    if (this.frames > SETTLE_FRAMES) {
      const voice = rms > Math.max(0.00018, Math.min(0.012, this.roomNoise * 2.5));
      if (this.state === "waiting") this.listenForStart(voice, rms);
      else this.listenForEnd(voice, rms);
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
    this.speechStart = Math.max(0, this.seconds - this.recent.length * FRAME_SECONDS);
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
