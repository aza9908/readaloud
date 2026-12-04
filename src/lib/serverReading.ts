import workletUrl from "./readerMicrophone.worklet.js?worker&url";
import { ReadingAudio } from "./readingAudio";
import { pcm16Base64, prepareWaveRecorder, toPcm16 } from "./recordWave";
import { transcribeReading } from "./speechService";
import { useForRecording } from "./audioSession";
import type { Language } from "./types";

interface ReadingEvents {
  ready: () => void;
  transcript: (text: string, final: boolean) => boolean | void;
  failed: (message: string, fallback?: boolean) => void;
  /** Words just heard, not yet verified: shown instantly, never credited. */
  tentative?: (words: string[], settle?: boolean) => void;
  /** The microphone has picked up a voice at least once. */
  voice?: () => void;
  /** Live microphone level (0..1), for the on-screen meter. */
  level?: (level: number) => void;
  /** The page words around the cursor right now (the previous one and the next few), sent with each request. */
  expected?: () => string[];
}

interface Capture {
  /** What the server holds for this capture: the last window it decoded. */
  sent?: { utterance: object; offset: number; pcm: Int16Array };
  session: string;
  context: AudioContext;
  audio: ReadingAudio;
  stream?: MediaStream;
  source?: MediaStreamAudioSourceNode;
  node?: AudioWorkletNode | ScriptProcessorNode;
  inputTimer?: number;
  request?: AbortController;
  retryAt: number;
  retries: number;
  inputPaused?: boolean;
}

/** How many page words are sent as the decoder's context: the word before the cursor and the next eleven. */
export const EXPECTED_WORDS = 12;

/** Plain lowercase words for the server's hotwords; punctuation-only tokens and duplicates are dropped. */
export function expectedWords(words: string[]) {
  const seen: string[] = [];
  for (const raw of words) {
    const word = raw.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, "");
    if (word && !seen.includes(word)) seen.push(word);
    if (seen.length >= EXPECTED_WORDS) break;
  }
  return seen;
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
    const run: Capture = { context, audio: new ReadingAudio(context.sampleRate), retryAt: 0, retries: 0,
      session: Array.from(crypto.getRandomValues(new Uint8Array(12)), b => b.toString(16).padStart(2, "0")).join("") };
    run.audio.onTentative = (words, settle) => { if (this.capture === run) events.tentative?.(words, settle); };
    run.audio.onLevel = rms => events.level?.(Math.min(1, Math.sqrt(rms) * 6));
    let voiceReported = false;
    this.capture = run;
    const current = () => this.capture === run;
    const fail = (message: string) => { if (current()) events.failed(message); };
    try {
      useForRecording(true);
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
      };
      const useProcessor = () => {
        if (!current()) return;
        this.disconnect(run);
        try {
          const node = run.node = context.createScriptProcessor(2048, 1, 1);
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
    if (run.request || started < run.retryAt) return;
    const snapshot = run.audio.snapshot();
    if (!snapshot) return;
    const controller = run.request = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 9000);
    try {
      const pcm = toPcm16(snapshot.samples, run.context.sampleRate);
      const ask = (full: boolean) => {
        const sent = run.sent;
        // Same phrase as last time: the window only lost credited audio at the front and grew at the end.
        const dropped = sent && sent.utterance === snapshot.utterance
          ? Math.round((snapshot.offset - sent.offset) * 16000 / run.context.sampleRate) : -1;
        const keep = !full && sent && dropped >= 0 ? Math.min(sent.pcm.length - dropped, pcm.length) : 0;
        const usable = keep > 0 && dropped >= 0;
        const expect = expectedWords(events.expected?.() ?? []);
        return transcribeReading(this.language, {
          session: run.session, prevLength: usable ? sent!.pcm.length : 0, keep: usable ? keep : 0,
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
      run.sent = { utterance: snapshot.utterance, offset: snapshot.offset, pcm };
      if (this.capture !== run) return;
      run.retries = 0;
      run.audio.accept(snapshot, result, (performance.now() - started) / 1000, events.transcript);
    } catch (error) {
      if (this.capture !== run) return;
      const code = (error as { code?: string } | null)?.code;
      if ((code === "busy" || code === "unavailable") && run.retries < 3) {
        run.retryAt = performance.now() + 350 * 2 ** run.retries++;
      } else {
        events.failed(code === "unauthenticated" ? "Обнови страницу, чтобы продолжить чтение." :
          code === "resource-exhausted" ? "Время распознавания на этот месяц закончилось." :
          "Распознавание прервалось. Проверь связь и продолжи с выделенного слова.",
        code !== "unauthenticated" && code !== "resource-exhausted" && code !== "busy");
      }
    } finally {
      window.clearTimeout(timer);
      run.request = undefined;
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
    run.request?.abort();
    run.audio.reset();
    run.stream?.getTracks().forEach(track => { track.onended = null; track.stop(); });
    useForRecording(false);
    this.disconnect(run);
    void run.context.close().catch(() => {});
  }
}
