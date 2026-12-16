import workletUrl from "./readerMicrophone.worklet.js?worker&url";
import { expectedWords } from "./expectedWords";
import { ReadingStream } from "./readingStream";
import { ReadingAudio } from "./readingAudio";
import { pcm16Base64, prepareWaveRecorder, toPcm16 } from "./recordWave";
import { transcribeReading } from "./speechService";
import { useForRecording } from "./audioSession";
import type { ReadingAttempt } from "./readingAttempt";
import type { HeardTiming } from "./readingFocus";
import type { Nucleus } from "./syllableTracker";
import type { Language } from "./types";

interface ReadingEvents {
  stalled?: () => boolean;
  ready: () => void;
  /** Unverified streaming words never enter transcript(). */
  hint?: (text: string, final: boolean, time: number) => void;
  resetHint?: () => void;
  retrying?: () => boolean;
  transcript: (text: string, final: boolean, stablePartial?: boolean, attempt?: ReadingAttempt) => boolean | void;
  failed: (message: string, fallback?: boolean) => void;
  /** Words just heard, not yet verified: shown instantly, never credited (with their audio times). */
  tentative?: (words: string[], settle?: boolean, timing?: HeardTiming) => void;
  /** Acoustic features on the same 10 ms clock as the nuclei, only for optional live focus. */
  frame?: (db: number, zcr: number, share: number, time: number) => void;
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

interface ReadingSession {
  id: string;
  /** The last window sent to the server (it keeps the last few of a session, by number). */
  sent?: { utterance: object; offset: number; length: number; id: number };
  looks: number;
  active: number;
  retries: number;
}

function freshSession(): ReadingSession {
  const id = Array.from(crypto.getRandomValues(new Uint8Array(12)), b => b.toString(16).padStart(2, "0")).join("");
  return { id, looks: 0, active: 0, retries: 0 };
}

interface Capture {
  session: ReadingSession;
  context: AudioContext;
  audio: ReadingAudio;
  events: ReadingEvents;
  hints?: ReadingStream;
  hintRecoveryUsed?: boolean;
  quietFrames?: number;
  voicedAfterDrop?: number;
  stream?: MediaStream;
  source?: MediaStreamAudioSourceNode;
  node?: AudioWorkletNode | ScriptProcessorNode;
  inputTimer?: number;
  /** Includes the warm-up and any old look still decoding during a page change. */
  requests: Set<AbortController>;
  retryAt: number;
  inputPaused?: boolean;
}

async function loadInputWorklet(context: AudioContext) {
  if (!context.audioWorklet || typeof AudioWorkletNode === "undefined") return false;
  try {
    await context.audioWorklet.addModule(workletUrl);
    return true;
  } catch { return false; }
}

/** A single microphone capture feeds the server until the child pauses. */
export class ServerReading {
  private capture?: Capture;
  constructor(private readonly language: Language) {}

  get canPrompt() {
    const run = this.capture;
    return !run || (!run.inputPaused && !run.session.active && run.audio.canPrompt);
  }

  private beginHints(run: Capture, joiningSpeech = false) {
    const { events } = run;
    if (!events.hint || run.inputPaused || !run.stream) return;
    run.quietFrames = run.voicedAfterDrop = 0;
    events.resetHint?.();
    const start = run.audio.tracker.clock;
    const hints = new ReadingStream(this.language, run.context.sampleRate, (text, final, time) => {
      if (this.capture !== run || run.hints !== hints || run.inputPaused) return;
      if (joiningSpeech) {
        // A fresh decoder can start on a clipped syllable. Until its first
        // endpoint require a pair, even after a revision. Empty updates
        // revoke any pending prediction without manufacturing a new word.
        const head = text.trim().toLowerCase().split(/\s+/u, 4);
        if (head.length < 2 || head[0] === head[1] || head.includes("[unk]") || head.join("").length < 6) text = "";
        if (final) joiningSpeech = false;
      }
      events.hint?.(text, final, start + time);
    });
    run.hints = hints;
    hints.start();
  }

  resetReading() {
    if (!this.capture) return false;
    // A new page/seek gets its own PCM chain and decoder slot. Keep Retry-After
    // on the capture so resetting cannot bypass a server's backpressure.
    this.capture.session = freshSession();
    this.capture.hintRecoveryUsed = false;
    this.capture.audio.reset();
    this.capture.hints?.stop();
    this.capture.hints = undefined;
    this.beginHints(this.capture);
    return true;
  }

  pauseInput(paused: boolean) {
    if (!this.capture || !!this.capture.inputPaused === paused) return;
    this.capture.inputPaused = paused;
    if (paused) this.resetReading();
    else this.beginHints(this.capture);
  }

  async start(events: ReadingEvents) {
    this.stop();
    const context = prepareWaveRecorder();
    if (!context) { events.failed("Не удалось включить микрофон. Попробуй ещё раз."); return; }
    const run: Capture = { context, events, audio: new ReadingAudio(context.sampleRate, this.language !== "en" ? events.retrying : undefined, true, this.language),
      requests: new Set(), retryAt: 0, session: freshSession() };
    run.audio.onTentative = (words, settle, timing) => { if (this.capture === run) events.tentative?.(words, settle, timing); };
    if (events.frame) run.audio.tracker.onHop = (db, zcr, share, time) => {
      if (this.capture === run && !run.inputPaused) events.frame?.(db, Math.min(1, zcr * context.sampleRate / 16000), share, time);
    };
    run.audio.tracker.onNucleus = nucleus => { if (this.capture === run && !run.inputPaused) events.nucleus?.(nucleus); };
    run.audio.onBlock = time => { if (this.capture === run && !run.inputPaused) events.tick?.(time); };
    run.audio.onLevel = (rms, speech) => {
      events.level?.(Math.min(1, Math.sqrt(rms) * 6));
      if (!run.hintRecoveryUsed && run.hints?.disconnected) {
        run.quietFrames = speech ? 0 : (run.quietFrames ?? 0) + 1;
        if (speech) run.voicedAfterDrop = (run.voicedAfterDrop ?? 0) + 1;
      }
    };
    let voiceReported = false;
    this.capture = run;
    // Open the connection (TLS, sign-in check, CORS preflight) while the microphone starts, so the
    // first look at the child's first word does not pay for it. An empty window is never decoded.
    const warmStarted = performance.now();
    const warm = new AbortController();
    run.requests.add(warm);
    const warmTimer = window.setTimeout(() => warm.abort(), 9000);
    const expect = expectedWords(events.expected?.() ?? [], this.language);
    void transcribeReading(this.language, { session: run.session.id, prevLength: 0, keep: 0, pcm: "", ...(expect.length ? { expect } : {}) },
      warm.signal).then(() => {
        if (this.capture === run) run.audio.noteWarmup((performance.now() - warmStarted) / 1000);
      }).catch(() => {}).finally(() => { window.clearTimeout(warmTimer); run.requests.delete(warm); });
    const current = () => this.capture === run;
    const fail = (message: string) => { if (current()) events.failed(message); };
    try {
      useForRecording(true, "reading");
      const permission = navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 }, video: false });
      // Start loading the processor while permission/device startup is pending.
      const worklet = loadInputWorklet(context);
      const stream = await permission;
      if (!current()) { stream.getTracks().forEach(track => track.stop()); return; }
      run.stream = stream;
      // A long permission prompt must not consume the socket idle timeout.
      this.beginHints(run);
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
        if (run.inputTimer !== undefined) {
          window.clearTimeout(run.inputTimer);
          run.inputTimer = undefined;
        }
        if (run.inputPaused) return;
        if (!run.audio.push(samples)) {
          fail("Связь замедлилась. Продолжи с выделенного слова.");
          return;
        }
        // Recover once, preferably in a pause. A fluent reader may not
        // pause for several seconds, so allow a guarded rejoin after
        // 600 ms of new speech, never during a word retry or backoff.
        if (run.hints?.disconnected && !run.hintRecoveryUsed && performance.now() >= run.retryAt) {
          const paused = (run.quietFrames ?? 0) >= (events.stalled?.() ? 9 : 12);
          if (paused || ((run.voicedAfterDrop ?? 0) >= 30 && !events.retrying?.())) {
            run.hintRecoveryUsed = true;
            this.beginHints(run, !paused);
          }
        } else run.hints?.push(samples);
        if (!voiceReported && run.audio.heardVoice) { voiceReported = true; events.voice?.(); }
        this.sendReady(run, events);
      };
      const useProcessor = () => {
        if (!current()) return;
        this.disconnect(run);
        try {
          // ScriptProcessor requires a power of two. Keep the fallback close to 10 ms.
          const size = context.sampleRate >= 80000 ? 1024 : context.sampleRate >= 32000 ? 512 : 256;
          const node = run.node = context.createScriptProcessor(size, 1, 1);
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
      const canUseWorklet = await worklet;
      if (!current()) return;
      if (canUseWorklet) {
        try {
          const node = run.node = new AudioWorkletNode(context, "bookser-reading-input", {
            channelCount: 1, channelCountMode: "explicit", processorOptions: { liveReading: true, alignHops: true },
          });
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

  private sendReady(run: Capture, events: ReadingEvents) {
    // The server allows two looks per family. A stale request can drain while
    // the new page starts, but rapid seeks must never queue a third decode.
    if (run.requests.size >= 2 || run.session.active >= run.audio.looksAllowed || performance.now() < run.retryAt) return;
    const snapshot = run.audio.snapshot();
    if (snapshot) void this.send(run, events, snapshot);
  }

  private async send(run: Capture, events: ReadingEvents, snapshot: NonNullable<ReturnType<ReadingAudio["snapshot"]>>) {
    const started = performance.now();
    const { session } = run;
    const current = () => this.capture === run && run.session === session;
    session.active++;
    const controller = new AbortController();
    run.requests.add(controller);
    // The optional look must yield its slot before the normal decode, even if
    // the connection hangs. Leave the usual timeout in place for real attempts.
    const timer = window.setTimeout(() => controller.abort(), snapshot.openingBudgetMs ?? 9000);
    let sentId: number | undefined;
    let accepted = false;
    try {
      const expect = expectedWords(events.expected?.() ?? [], this.language);
      const ask = (full: boolean) => {
        const sent = session.sent;
        // Same phrase as the last window sent: it only lost credited audio at the front and grew at the end.
        const dropped = sent && sent.utterance === snapshot.utterance
          ? Math.round((snapshot.offset - sent.offset) * 16000 / run.context.sampleRate) : -1;
        const length = Math.floor(snapshot.samples.length / run.context.sampleRate * 16000);
        const keep = !full && sent && dropped >= 0 ? Math.max(0, Math.min(sent.length - dropped, length)) : 0;
        const pcm = toPcm16(snapshot.samples, run.context.sampleRate, keep);
        // Recorded before the answer: the next look may leave while this one is decoded, and the
        // server joins it to this window (it keeps the last few windows of a session).
        const id = ++session.looks;
        sentId = id;
        session.sent = { utterance: snapshot.utterance, offset: snapshot.offset, length, id };
        return transcribeReading(this.language, {
          session: session.id, id, ...(keep ? { prevId: sent!.id } : {}), prevLength: keep ? sent!.length : 0, keep,
          pcm: pcm16Base64(pcm), ...(expect.length ? { expect } : {}),
        }, controller.signal);
      };
      let result;
      try { result = await ask(false); }
      catch (error) {
        if (!current()) return;
        // The server no longer holds the previous window (restart, another tab): send it whole.
        if ((error as { code?: string } | null)?.code !== "resend") throw error;
        result = await ask(true);
      }
      if (!current()) return;
      session.retries = 0;
      run.audio.accept(snapshot, result, (performance.now() - started) / 1000, events.transcript);
      accepted = true;
    } catch (error) {
      if (!current()) return;
      run.audio.release(snapshot);
      // The server may not hold this window: the next look goes whole.
      if (session.sent?.id === sentId) session.sent = undefined;
      if (snapshot.opening && controller.signal.aborted) return;
      const { code, retryAfterMs } = (error ?? {}) as { code?: string; retryAfterMs?: number };
      if ((code === "busy" || code === "unavailable") && session.retries < 3) {
        // Backpressure: wait as long as the server asks (with jitter, so a class does not return at once);
        // after three refusals the hook reconnects once, then reads on the device.
        const wait = Math.max(350 * 2 ** session.retries++, retryAfterMs ?? 0);
        run.retryAt = performance.now() + wait * (retryAfterMs ? 1 + Math.random() * 0.2 : 1);
      } else {
        events.failed(code === "unauthenticated" ? "Обнови страницу, чтобы продолжить чтение." :
          code === "resource-exhausted" ? "Время распознавания на этот месяц закончилось." :
          "Распознавание прервалось. Проверь связь и продолжи с выделенного слова.",
        code !== "unauthenticated" && code !== "resource-exhausted" && code !== "busy");
      }
    } finally {
      window.clearTimeout(timer);
      session.active--;
      run.requests.delete(controller);
      // The next window may already be ready. Free this slot before checking
      // so a successful reply need not wait for the next microphone callback.
      if (accepted && current() && !run.inputPaused) this.sendReady(run, events);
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
    run.hints?.stop();
    for (const request of run.requests) request.abort();
    run.audio.reset();
    run.stream?.getTracks().forEach(track => { track.onended = null; track.stop(); });
    useForRecording(false, "reading");
    this.disconnect(run);
    void run.context.close().catch(() => {});
  }
}
