import workletUrl from "./readerMicrophone.worklet.js?worker&url";
import { expectedWords } from "./expectedWords";
import { ReadingAudio, type StreamSnapshot } from "./readingAudio";
import { pcm16Base64, prepareWaveRecorder, toPcm16 } from "./recordWave";
import { streamReading, transcribeReading } from "./speechService";
import { useForRecording } from "./audioSession";
import type { HeardTiming } from "./readingFocus";
import type { Nucleus } from "./syllableTracker";
import type { Language } from "./types";

interface ReadingEvents {
  ready: () => void;
  transcript: (text: string, final: boolean) => boolean | void;
  failed: (message: string, fallback?: boolean) => void;
  /** Words just heard, not yet verified: shown instantly, never credited (with their audio times). */
  tentative?: (words: string[], settle?: boolean, timing?: HeardTiming) => void;
  /** A syllable nucleus of the reader's voice, heard on the device: moves the predictive focus only. */
  nucleus?: (nucleus: Nucleus) => void;
  /** Audio time after each microphone block (seconds on the tracker clock). */
  tick?: (time: number) => void;
  /** The microphone has picked up a voice at least once. */
  voice?: () => void;
  /** Live microphone level (0..1), for the on-screen meter. */
  level?: (level: number) => void;
  /** The page words around the cursor right now (the previous one and the next few), sent with each request. */
  expected?: () => string[];
}

interface Capture {
  /** The last window sent to the server (it keeps the last few of a session, by number). */
  sent?: { utterance: object; offset: number; pcm: Int16Array; id: number };
  /** Windows sent in this capture. */
  looks: number;
  session: string;
  context: AudioContext;
  audio: ReadingAudio;
  stream?: MediaStream;
  source?: MediaStreamAudioSourceNode;
  node?: AudioWorkletNode | ScriptProcessorNode;
  inputTimer?: number;
  /** Looks on their way to the server (at most ReadingAudio.tuning.parallel). */
  requests: Set<AbortController>;
  retryAt: number;
  retries: number;
  inputPaused?: boolean;
  /** The stream look on its way (one at a time), and 16 kHz samples of each phrase sent to the stream. */
  streaming?: AbortController;
  streamSent: Map<number, number>;
}

/**
 * 16 kHz PCM16 of capture-rate samples that start `offset` samples into a phrase, continuing a stream that
 * already holds `sent` 16 kHz samples of it: the averaging resampler of toPcm16, indexed from the phrase
 * start, so chunks join without a seam at any capture rate.
 */
export function streamPcm(samples: Float32Array, offset: number, sent: number, rate: number): { pcm: Int16Array; consumed: number } {
  const ratio = rate / 16000;
  const end = offset + samples.length;
  const out: number[] = [];
  for (let i = sent; ; i++) {
    const first = Math.floor(i * ratio);
    const last = Math.max(first + 1, Math.floor((i + 1) * ratio));
    if (last > end || first < offset) break;
    let sum = 0;
    for (let j = first; j < last; j++) sum += samples[j - offset];
    const sample = Math.max(-1, Math.min(1, sum / (last - first)));
    out.push(Math.round(sample * (sample < 0 ? 32768 : 32767)));
  }
  // Capture samples used, from the phrase start: the next chunk starts exactly there.
  return { pcm: Int16Array.from(out), consumed: Math.max(offset, Math.floor((sent + out.length) * ratio)) };
}

/** A single microphone capture feeds the server until the child pauses. */
export class ServerReading {
  private capture?: Capture;
  constructor(private readonly language: Language) {}

  resetReading() {
    this.capture?.audio.reset();
    return !!this.capture;
  }

  pauseInput(paused: boolean) {
    if (!this.capture) return;
    this.capture.inputPaused = paused;
    this.capture.audio.reset();
  }

  async start(events: ReadingEvents) {
    this.stop();
    const context = prepareWaveRecorder();
    if (!context) { events.failed("Не удалось включить микрофон. Попробуй ещё раз."); return; }
    const run: Capture = { context, audio: new ReadingAudio(context.sampleRate), requests: new Set(), looks: 0, retryAt: 0, retries: 0, streamSent: new Map(),
      session: Array.from(crypto.getRandomValues(new Uint8Array(12)), b => b.toString(16).padStart(2, "0")).join("") };
    run.audio.onTentative = (words, settle, timing) => { if (this.capture === run) events.tentative?.(words, settle, timing); };
    run.audio.tracker.onNucleus = nucleus => { if (this.capture === run && !run.inputPaused) events.nucleus?.(nucleus); };
    run.audio.onBlock = time => { if (this.capture === run && !run.inputPaused) events.tick?.(time); };
    run.audio.onLevel = rms => events.level?.(Math.min(1, Math.sqrt(rms) * 6));
    let voiceReported = false;
    this.capture = run;
    // Open the connection (TLS, sign-in check, CORS preflight) while the microphone starts, so the
    // first look at the child's first word does not pay for it. An empty window is never decoded.
    const warm = new AbortController();
    const warmTimer = window.setTimeout(() => warm.abort(), 9000);
    const expect = expectedWords(events.expected?.() ?? [], this.language);
    void transcribeReading(this.language, { session: run.session, prevLength: 0, keep: 0, pcm: "", ...(expect.length ? { expect } : {}) },
      warm.signal).catch(() => {}).finally(() => window.clearTimeout(warmTimer));
    const current = () => this.capture === run;
    const fail = (message: string) => { if (current()) events.failed(message); };
    try {
      useForRecording(true, "reading");
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 }, video: false });
      if (!current()) { stream.getTracks().forEach(track => track.stop()); return; }
      run.stream = stream;
      for (const track of stream.getAudioTracks()) {
        track.onended = () => fail("Микрофон отключился. Подключи его и продолжи чтение.");
      }
      if (context.state !== "running") {
        let timer: number | undefined;
        try {
          await Promise.race([context.resume(), new Promise<void>(resolve => { timer = window.setTimeout(resolve, 1800); })]);
        } finally { window.clearTimeout(timer); }
      }
      if (!current()) return;
      if (context.state !== "running") {
        fail("Микрофон готов. Нажми «Продолжить чтение», чтобы включить звук.");
        return;
      }

      const source = run.source = context.createMediaStreamSource(stream);
      const receive = (samples: Float32Array) => {
        if (!current()) return;
        window.clearTimeout(run.inputTimer);
        if (run.inputPaused) return;
        if (!run.audio.push(samples)) {
          fail("Связь замедлилась. Продолжи с выделенного слова.");
          return;
        }
        if (!voiceReported && run.audio.heardVoice) { voiceReported = true; events.voice?.(); }
        void this.send(run, events);
        void this.sendStream(run);
      };
      const useProcessor = () => {
        if (!current()) return;
        this.disconnect(run);
        try {
          const node = run.node = context.createScriptProcessor(1024, 1, 1);
          node.onaudioprocess = event => receive(event.inputBuffer.getChannelData(0));
          source.connect(node);
          node.connect(context.destination);
          run.inputTimer = window.setTimeout(() => {
            fail("Микрофон включён, но звук не поступает. Проверь выбранный вход.");
          }, 3200);
        } catch {
          fail("Не удалось получить звук с микрофона. Попробуй ещё раз.");
        }
      };
      if (context.audioWorklet && typeof AudioWorkletNode !== "undefined") {
        try {
          await context.audioWorklet.addModule(workletUrl);
          if (!current()) return;
          const node = run.node = new AudioWorkletNode(context, "bookser-reading-input", { channelCount: 1, channelCountMode: "explicit" });
          node.port.onmessage = ({ data }: MessageEvent<Float32Array>) => receive(data);
          node.onprocessorerror = useProcessor;
          source.connect(node);
          node.connect(context.destination);
          run.inputTimer = window.setTimeout(useProcessor, 2200);
        } catch { useProcessor(); }
      } else useProcessor();
      if (current()) events.ready();
    } catch (error) {
      const denied = ["NotAllowedError", "SecurityError"].includes((error as Error)?.name);
      fail(denied ? "Разреши доступ к микрофону для Bookser в настройках браузера." :
        "Микрофон недоступен. Проверь подключение и продолжи чтение.");
    }
  }

  private async send(run: Capture, events: ReadingEvents) {
    const started = performance.now();
    if (run.requests.size >= run.audio.looksAllowed || started < run.retryAt) return;
    const snapshot = run.audio.snapshot();
    if (!snapshot) return;
    const controller = new AbortController();
    run.requests.add(controller);
    const timer = window.setTimeout(() => controller.abort(), 9000);
    const pcm = toPcm16(snapshot.samples, run.context.sampleRate);
    try {
      const expect = expectedWords(events.expected?.() ?? [], this.language);
      const ask = (full: boolean) => {
        const sent = run.sent;
        // Same phrase as the last window sent: it only lost credited audio at the front and grew at the end.
        const dropped = sent && sent.utterance === snapshot.utterance
          ? Math.round((snapshot.offset - sent.offset) * 16000 / run.context.sampleRate) : -1;
        const keep = !full && sent && dropped >= 0 ? Math.min(sent.pcm.length - dropped, pcm.length) : 0;
        const usable = keep > 0 && dropped >= 0;
        // Recorded before the answer: the next look may leave while this one is decoded, and the
        // server joins it to this window (it keeps the last few windows of a session).
        const id = ++run.looks;
        run.sent = { utterance: snapshot.utterance, offset: snapshot.offset, pcm, id };
        return transcribeReading(this.language, {
          session: run.session, id, ...(usable ? { prevId: sent!.id } : {}), prevLength: usable ? sent!.pcm.length : 0, keep: usable ? keep : 0,
          pcm: pcm16Base64(usable ? pcm.subarray(keep) : pcm), ...(expect.length ? { expect } : {}),
        }, controller.signal);
      };
      let result;
      try { result = await ask(false); }
      catch (error) {
        // The server no longer holds the previous window (restart, another tab): send it whole.
        if ((error as { code?: string } | null)?.code !== "resend") throw error;
        result = await ask(true);
      }
      if (this.capture !== run) return;
      run.retries = 0;
      run.audio.accept(snapshot, result, (performance.now() - started) / 1000, events.transcript);
    } catch (error) {
      if (this.capture !== run) return;
      run.audio.release(snapshot);
      // The server may not hold this window: the next look goes whole.
      if (run.sent?.pcm === pcm) run.sent = undefined;
      const { code, retryAfterMs } = (error ?? {}) as { code?: string; retryAfterMs?: number };
      if ((code === "busy" || code === "unavailable") && run.retries < 3) {
        // Backpressure: wait as long as the server asks (with jitter, so a class does not return at once);
        // after three refusals the hook reconnects once, then reads on the device.
        const wait = Math.max(350 * 2 ** run.retries++, retryAfterMs ?? 0);
        run.retryAt = performance.now() + wait * (retryAfterMs ? 0.8 + Math.random() * 0.4 : 1);
      } else {
        events.failed(code === "unauthenticated" ? "Обнови страницу, чтобы продолжить чтение." :
          code === "resource-exhausted" ? "Время распознавания на этот месяц закончилось." :
          "Распознавание прервалось. Проверь связь и продолжи с выделенного слова.",
        code !== "unauthenticated" && code !== "resource-exhausted" && code !== "busy");
      }
    } finally {
      window.clearTimeout(timer);
      run.requests.delete(controller);
    }
  }

  /**
   * The phrase's new audio to the server's streaming model, a chunk at a time, one look at a time. Its words
   * move the focus at once; a failed look only stops the stream for this phrase (the window looks go on).
   */
  private async sendStream(run: Capture) {
    if (run.streaming || !run.audio.streamChunk) return;
    let snapshot: StreamSnapshot | undefined;
    // A phrase whose start was not sent (trimmed) cannot join a stream at sample 0: skip until the next one.
    while ((snapshot = run.audio.streamSnapshot()) && snapshot.offset > 0 && !run.streamSent.has(snapshot.id)) run.audio.streamFailed(snapshot);
    if (!snapshot) return;
    const controller = run.streaming = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 5000);
    const sent = run.streamSent.get(snapshot.id) ?? 0;
    const { pcm, consumed } = streamPcm(snapshot.samples, snapshot.offset, sent, run.context.sampleRate);
    run.audio.streamTaken(snapshot, consumed);
    try {
      const answer = await streamReading(this.language, { session: run.session, utterance: snapshot.id, offset: sent, pcm: pcm16Base64(pcm) }, controller.signal);
      if (this.capture !== run) return;
      for (const id of run.streamSent.keys()) if (id < snapshot.id) run.streamSent.delete(id);
      run.streamSent.set(snapshot.id, sent + pcm.length);
      run.audio.acceptStream(snapshot, answer);
    } catch {
      if (this.capture !== run) return;
      run.audio.streamFailed(snapshot);
    } finally {
      window.clearTimeout(timer);
      if (run.streaming === controller) run.streaming = undefined;
    }
  }

  private disconnect(run: Capture) {
    window.clearTimeout(run.inputTimer);
    run.source?.disconnect();
    const node = run.node;
    if (!node) return;
    if ("port" in node) { node.onprocessorerror = null; node.port.close(); }
    else node.onaudioprocess = null;
    node.disconnect();
    run.node = undefined;
  }

  stop() {
    const run = this.capture;
    this.capture = undefined;
    if (!run) return;
    for (const request of run.requests) request.abort();
    run.streaming?.abort();
    run.audio.reset();
    run.stream?.getTracks().forEach(track => { track.onended = null; track.stop(); });
    useForRecording(false, "reading");
    this.disconnect(run);
    void run.context.close().catch(() => {});
  }
}
