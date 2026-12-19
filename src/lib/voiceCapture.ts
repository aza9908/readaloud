/**
 * voiceCapture.ts — one open microphone for a spoken exchange with Shyraq: a warm-up word or a
 * whole voice conversation.
 *
 * It hears one turn at a time and ends the turn on its own when the child stops speaking
 * (utteranceEnd.ts). Outside a turn nothing is recorded or analysed, so Shyraq never hears
 * himself while he talks. Web Audio is used instead of MediaRecorder because the samples are
 * needed while the child speaks; the result is the plain 16 kHz WAV the speech server reads
 * without starting a decoder.
 *
 * iPhone: begin() must run inside the tap. Safari starts an audio context only from a user
 * gesture, and the page's audio session has to allow recording before the microphone opens.
 */
import { useForRecording } from "./audioSession";
import type { RecordedSegment } from "./recordSegment";
import { encodeWave, prepareWaveRecorder } from "./recordWave";
import { UtteranceEnd, type UtteranceLimits } from "./utteranceEnd";

export interface HeardTurn {
  /** The recording, cut to the speech with a little quiet around it; null when too short to send. */
  segment: RecordedSegment | null;
  /** ended: the child spoke and stopped. silent: nobody spoke. full: time ran out. stopped: closed by the caller. */
  end: "ended" | "silent" | "full" | "stopped";
  /** The microphone delivered no sound at all: a technical fault, not a quiet child. */
  noInput?: boolean;
}

/** denied: the family refused the microphone. microphone: none available. audio: the browser would not start sound. */
export class VoiceCaptureError extends Error {
  constructor(readonly reason: "denied" | "microphone" | "audio") { super(reason); }
}

/** Optional local observer for the talking avatar. Uses the existing microphone block. */
export type VoiceObserver = (block: Float32Array, rate: number, rms: number) => void;

interface Turn {
  observe?: VoiceObserver;
  end: UtteranceEnd;
  chunks: Float32Array[];
  length: number;
  resolve: (turn: HeardTurn) => void;
  onLevel?: (level: number, speaking: boolean) => void;
  stop?: AbortSignal;
  abort: () => void;
  timers: number[];
}

/** Quiet kept before and after the speech: the first sound of a word is soft. */
const MARGIN_SECONDS = 0.4;

export class VoiceCapture {
  private stream?: MediaStream;
  private source?: MediaStreamAudioSourceNode;
  private node?: ScriptProcessorNode;
  private turn?: Turn;
  private closed = false;
  private inputReady = false;
  private ready?: Promise<void>;
  private wake?: () => void;

  private constructor(private readonly context: AudioContext) {}

  /** Call inside the tap that starts the exchange. Null when this browser has no Web Audio. */
  static begin(): VoiceCapture | null {
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) return null;
    useForRecording(true, "voice-capture");
    const context = prepareWaveRecorder();
    if (!context) { useForRecording(false, "voice-capture"); return null; }
    return new VoiceCapture(context);
  }

  /** Ask for the microphone and connect it. Throws VoiceCaptureError; the capture is closed then. */
  async open(): Promise<void> {
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 }, video: false });
    } catch (error) {
      this.close();
      throw new VoiceCaptureError(["NotAllowedError", "SecurityError"].includes((error as Error)?.name) ? "denied" : "microphone");
    }
    if (this.closed) { stream.getTracks().forEach(track => track.stop()); return; }
    this.stream = stream;
    const context = this.context;
    if (context.state !== "running") {
      let timer: number | undefined;
      try {
        await Promise.race([context.resume(), new Promise<void>(resolve => { timer = window.setTimeout(resolve, 1500); })]);
      } catch { /* Checked below. */ } finally { window.clearTimeout(timer); }
    }
    if (this.closed) return;
    if (context.state !== "running") { this.close(); throw new VoiceCaptureError("audio"); }
    try {
      const source = this.source = context.createMediaStreamSource(stream);
      const node = this.node = context.createScriptProcessor(2048, 1, 1);
      node.onaudioprocess = event => this.receive(event.inputBuffer.getChannelData(0));
      source.connect(node);
      node.connect(context.destination);
    } catch {
      this.close();
      throw new VoiceCaptureError("audio");
    }
    // Unplugged, or taken by a phone call: the turn in progress ends as a fault instead of hanging.
    for (const track of stream.getAudioTracks()) track.onended = () => this.finish("silent", true);
  }

  /** Permission can arrive before the phone finishes switching audio routes.
   * Wait for one real callback, even in silence. Do not start a listening turn. */
  waitForInput(): Promise<void> {
    if (this.closed || this.inputReady || !this.node) return Promise.resolve();
    return this.ready ??= new Promise<void>(resolve => {
      const done = () => { window.clearTimeout(timer); this.wake = undefined; resolve(); };
      const timer = window.setTimeout(done, 550);
      this.wake = done;
    });
  }

  /** A completed turn can already be on its way to transcription. */
  get waitingQuietly() {
    return this.turn?.end.waitingQuietly === true;
  }

  get isOpen() {
    return !this.closed && !!this.node;
  }

  /**
   * Hear one turn. Resolves when the child stops speaking, stays silent, runs out of time, or
   * `stop` is aborted (the recording so far is still returned, as for a "done" tap).
   * `onLevel` gets the live loudness 0..1 for a meter: set a style with it, never React state.
   */
  listen(limits: UtteranceLimits, stop?: AbortSignal, onLevel?: (level: number, speaking: boolean) => void, observe?: VoiceObserver): Promise<HeardTurn> {
    this.finish("stopped");
    if (!this.isOpen || stop?.aborted) return Promise.resolve({ segment: null, end: "stopped" });
    return new Promise(resolve => {
      const turn: Turn = {
        end: new UtteranceEnd(this.context.sampleRate, limits), chunks: [], length: 0, resolve, onLevel, observe, stop,
        abort: () => this.finish("stopped"), timers: [],
      };
      stop?.addEventListener("abort", turn.abort, { once: true });
      // No sound from the microphone at all: say so quickly. And never wait past the longest turn.
      turn.timers.push(window.setTimeout(() => { if (this.turn === turn && !turn.length) this.finish("silent", true); }, 2500));
      turn.timers.push(window.setTimeout(() => { if (this.turn === turn) this.finish(turn.end.state === "speaking" ? "full" : "silent", !turn.length); },
        (Math.max(limits.maxSeconds, limits.waitForSpeech) + 1.5) * 1000));
      this.turn = turn;
    });
  }

  private receive(input: Float32Array) {
    if (!this.inputReady) { this.inputReady = true; this.wake?.(); }
    const turn = this.turn;
    if (!turn) return;
    // The browser reuses its buffer for the next block.
    const samples = input.slice();
    turn.chunks.push(samples);
    turn.length += samples.length;
    const state = turn.end.push(samples);
    turn.onLevel?.(Math.min(1, Math.sqrt(turn.end.level) * 6), state === "speaking");
    if (state === "speaking") turn.observe?.(samples, this.context.sampleRate, turn.end.level);
    if (state === "ended" || state === "silent" || state === "full") this.finish(state);
  }

  private finish(end: HeardTurn["end"], noInput = false) {
    const turn = this.turn;
    if (!turn) return;
    this.turn = undefined;
    turn.timers.forEach(timer => window.clearTimeout(timer));
    turn.stop?.removeEventListener("abort", turn.abort);
    turn.onLevel?.(0, false);
    turn.resolve({ segment: noInput ? null : this.cut(turn, end), end, ...(noInput && { noInput }) });
  }

  private cut(turn: Turn, end: HeardTurn["end"]): RecordedSegment | null {
    const rate = this.context.sampleRate;
    if (turn.length < rate / 4) return null;
    const all = new Float32Array(turn.length);
    let at = 0;
    for (const chunk of turn.chunks) { all.set(chunk, at); at += chunk.length; }
    const spoke = turn.end.state !== "waiting" && turn.end.state !== "silent";
    // Without detected speech the whole recording is kept: the recogniser, not this meter, has the last word.
    const from = spoke ? Math.max(0, Math.floor((turn.end.speechStart - MARGIN_SECONDS) * rate)) : 0;
    const to = spoke && end !== "stopped" ? Math.min(all.length, Math.ceil((turn.end.speechEnd + MARGIN_SECONDS) * rate)) : all.length;
    return to - from < rate / 4 ? null : encodeWave(all.subarray(from, to), rate);
  }

  /** Release the microphone. Safe to call twice. */
  close() {
    if (this.closed) return;
    this.closed = true;
    this.wake?.();
    this.finish("stopped");
    if (this.node) { this.node.onaudioprocess = null; this.node.disconnect(); }
    this.source?.disconnect();
    this.stream?.getTracks().forEach(track => { track.onended = null; track.stop(); });
    useForRecording(false, "voice-capture");
    void this.context.close().catch(() => {});
  }
}
