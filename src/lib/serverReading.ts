import workletUrl from "./readerMicrophone.worklet.js?worker&url";
import { expectedWords } from "./expectedWords";
import { ReadingStream } from "./readingStream";
import { MAX_PENDING_SECONDS, ReadingAudio } from "./readingAudio";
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
  preferLocalHints?: boolean;
  localHints?: (language: Language, rate: number, hint: NonNullable<ReadingEvents["hint"]>, unavailable: () => void) => LocalHints | undefined;
  resetHint?: () => void;
  connection?: (state: "offline" | "slow" | null) => void;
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
  retryTimer?: number;
  progressTimer?: number;
}

function freshSession(): ReadingSession {
  const id = Array.from(crypto.getRandomValues(new Uint8Array(12)), b => b.toString(16).padStart(2, "0")).join("");
  return { id, looks: 0, active: 0, retries: 0 };
}

interface LocalHints {
  push(samples: Float32Array, time: number): void;
  stop(): void;
}

interface Capture {
  session: ReadingSession;
  context: AudioContext;
  audio: ReadingAudio;
  events: ReadingEvents;
  hints?: ReadingStream;
  local?: LocalHints;
  localFailed?: boolean;
  hintRecoveryUsed?: boolean;
  quietFrames?: number;
  voicedAfterDrop?: number;
  stream?: MediaStream;
  source?: MediaStreamAudioSourceNode;
  node?: AudioWorkletNode | ScriptProcessorNode;
  inputTimer?: number;
  monitorTimer?: number;
  muted?: boolean;
  route: number;
  /** Includes the warm-up and any old look still decoding during a page change. */
  requests: Set<AbortController>;
  retryAt: number;
  limited?: boolean;
  offline?: boolean;
  offlineTimer?: number;
  unwatch?: () => void;
  inputPaused?: boolean;
}

// The request includes async session lookup and response parsing. An abort
// must free its slot even if the network stack never settles the promise.
async function untilAborted<T>(request: Promise<T>, signal: AbortSignal) {
  let cancel: () => void;
  const aborted = new Promise<never>((_, reject) => {
    cancel = () => reject(signal.reason ?? new Error("Request cancelled"));
    signal.addEventListener("abort", cancel);
    if (signal.aborted) cancel();
  });
  try { return await Promise.race([request, aborted]); }
  finally { signal.removeEventListener("abort", cancel!); }
}

async function loadInputWorklet(context: AudioContext) {
  if (!context.audioWorklet || typeof AudioWorkletNode === "undefined") return false;
  let timer: number | undefined;
  try {
    return await Promise.race([
      context.audioWorklet.addModule(workletUrl).then(() => true),
      new Promise<false>(resolve => { timer = window.setTimeout(() => resolve(false), 2200); }),
    ]);
  } catch { return false; }
  finally { window.clearTimeout(timer); }
}

/** A single microphone capture feeds the server until the child pauses. */
export class ServerReading {
  private capture?: Capture;
  constructor(private readonly language: Language) {}

  get canPrompt() {
    const run = this.capture;
    return !run || (!run.offline && !run.inputPaused && !run.muted && !run.session.active && run.audio.canPrompt);
  }

  private fail(run: Capture, message: string, fallback?: boolean) {
    if (this.capture !== run) return;
    // Retire the microphone and requests before the UI can start another capture.
    this.stop();
    run.events.failed(message, fallback);
  }

  // Optional live hints send a second, continuous PCM stream. Give the
  // verified requests the entire uplink for the rest of a slow capture.
  private limitUpload(run: Capture) {
    if (run.limited) return;
    run.limited = true;
    // Don't reset a working on-device transcript when the first HTTP
    // timeout confirms a slow network. Only the upload cadence changes.
    if (run.local) return;
    run.hints?.stop();
    run.hints = undefined;
    run.events.resetHint?.();
    this.startLocal(run);
  }

  private startLocal(run: Capture) {
    const { events } = run;
    if (run.local || run.localFailed || run.offline || run.inputPaused || run.muted || !events.hint || !events.localHints) return;
    try {
      const local = events.localHints(this.language, run.context.sampleRate, (text, final, time) => {
        if (this.capture === run && local && run.local === local && !run.inputPaused && !run.offline && !run.muted && !events.retrying?.()) {
          events.hint?.(text, final, time);
        }
      }, () => {
        if (this.capture !== run || !local || run.local !== local) return;
        run.localFailed = true;
        run.local = undefined;
        events.resetHint?.();
        // Fall back to the original preview stream only if the link can
        // sustain it. The primary requests have never been interrupted.
        if (run.stream && !run.limited) this.beginHints(run, run.audio.tracker.clock > .12);
      });
      run.local = local;
    } catch { /* The main stream remains authoritative without a cached decoder. */ }
  }

  private watchConnection(run: Capture) {
    const connection = (navigator as Navigator & {
      connection?: { saveData?: boolean; effectiveType?: string };
    }).connection;
    run.limited = connection?.saveData || ["slow-2g", "2g", "3g"].includes(connection?.effectiveType ?? "");
    const offline = () => {
      if (this.capture !== run || run.offline) return;
      run.offline = true;
      run.local?.stop();
      run.local = undefined;
      if (run.limited) run.events.resetHint?.();
      run.route++;
      this.limitUpload(run);
      run.events.connection?.("offline");
      run.session.sent = undefined;
      for (const request of run.requests) request.abort();
      // Preserve only the pending phrase in memory through a brief handoff.
      // Do not record offline or leave the microphone running indefinitely.
      run.offlineTimer = window.setTimeout(() => {
        if (this.capture !== run || !run.offline) return;
        this.fail(run, "Распознавание прервалось. Проверь связь и продолжи с выделенного слова.");
      }, 6000);
    };
    const online = () => {
      if (this.capture !== run || !run.offline) return;
      run.offline = false;
      this.startLocal(run);
      window.clearTimeout(run.offlineTimer);
      run.events.connection?.(null);
      this.sendReady(run, run.events);
    };
    window.addEventListener?.("offline", offline);
    window.addEventListener?.("online", online);
    run.unwatch = () => {
      window.removeEventListener?.("offline", offline);
      window.removeEventListener?.("online", online);
      window.clearTimeout(run.offlineTimer);
    };
    if (navigator.onLine === false) offline();
  }

  private beginHints(run: Capture, joiningSpeech = false) {
    const { events } = run;
    if (run.limited || events.preferLocalHints) {
      this.startLocal(run);
      if (run.local || run.limited) return;
    }
    if (!events.hint || run.inputPaused || run.muted || !run.stream) return;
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
    window.clearTimeout(this.capture.session.retryTimer);
    window.clearTimeout(this.capture.session.progressTimer);
    this.capture.session = freshSession();
    for (const request of this.capture.requests) request.abort();
    if (!this.capture.offline) this.capture.events.connection?.(null);
    this.capture.hintRecoveryUsed = false;
    this.capture.audio.reset();
    this.capture.local?.stop();
    if (this.capture.local) this.capture.events.resetHint?.();
    this.capture.local = undefined;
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

  private warmup(run: Capture) {
    // Open TLS and check sign-in while the microphone starts. An empty
    // window is never decoded and must not compete with speech for long.
    const started = performance.now();
    const warm = new AbortController();
    run.requests.add(warm);
    const timer = window.setTimeout(() => warm.abort(), 2500);
    const expect = expectedWords(run.events.expected?.() ?? [], this.language);
    void untilAborted(transcribeReading(this.language, {
      session: run.session.id, prevLength: 0, keep: 0, pcm: "", ...(expect.length ? { expect } : {}),
    }, warm.signal), warm.signal).then(() => {
      if (this.capture === run && !run.limited) run.audio.noteWarmup((performance.now() - started) / 1000);
    }).catch(() => {}).finally(() => {
      window.clearTimeout(timer);
      run.requests.delete(warm);
      this.sendReady(run, run.events);
    });
  }

  async start(events: ReadingEvents) {
    this.stop();
    const context = prepareWaveRecorder();
    if (!context) { events.failed("Не удалось включить микрофон. Попробуй ещё раз."); return; }
    const run: Capture = { context, events, audio: new ReadingAudio(context.sampleRate, this.language !== "en" ? events.retrying : undefined, true, this.language),
      requests: new Set(), retryAt: 0, route: 0, session: freshSession() };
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
    this.watchConnection(run);
    if (!run.offline) this.warmup(run);
    if (run.limited || events.preferLocalHints) this.startLocal(run);
    const current = () => this.capture === run;
    const fail = (message: string) => this.fail(run, message);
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
        const mute = () => {
          if (!current() || run.muted) return;
          run.muted = true;
          this.resetReading();
        };
        track.onmute = mute;
        track.onunmute = () => {
          if (!current() || !run.muted) return;
          run.muted = false;
          this.beginHints(run);
        };
        if (track.muted) mute();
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
      // A suspended WebKit audio graph may go silent *after* its first
      // block without firing onended. Silence still supplies audio blocks.
      let heartbeat = false;
      const checkInput = () => {
        if (!current()) return;
        if (!run.inputPaused && !run.offline && !heartbeat) {
          fail("Микрофон включён, но звук не поступает. Проверь выбранный вход.");
          return;
        }
        heartbeat = false;
        run.monitorTimer = window.setTimeout(checkInput, 3200);
      };
      const receive = (samples: Float32Array) => {
        if (!current()) return;
        if (run.inputTimer !== undefined) {
          window.clearTimeout(run.inputTimer);
          run.inputTimer = undefined;
          run.monitorTimer = window.setTimeout(checkInput, 3200);
        }
        if (run.muted) return;
        heartbeat = true;
        if (run.inputPaused || run.offline) return;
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
        run.local?.push(samples, run.audio.tracker.clock);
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
    if (this.capture !== run || run.inputPaused || run.muted || run.offline || run.session.retryTimer !== undefined ||
        run.requests.size >= 2 || run.session.active >= (run.limited ? 1 : run.audio.looksAllowed) || performance.now() < run.retryAt) return;
    const snapshot = run.audio.snapshot(!run.limited);
    if (snapshot) void this.send(run, events, snapshot);
  }

  private async send(run: Capture, events: ReadingEvents, snapshot: NonNullable<ReturnType<ReadingAudio["snapshot"]>>) {
    const started = performance.now();
    const { session, route } = run;
    const current = () => this.capture === run && run.session === session;
    session.active++;
    // The audio-clock limit alone does not cover repeated brief outages,
    // a suspended input stream, or an excessive Retry-After.
    if (!snapshot.opening && session.progressTimer === undefined) {
      session.progressTimer = window.setTimeout(() => {
        if (current()) this.fail(run, "Связь замедлилась. Продолжи с выделенного слова.");
      }, MAX_PENDING_SECONDS * 1000);
    }
    const controller = new AbortController();
    run.requests.add(controller);
    // WebKit may not report link type or a Wi-Fi to cellular handoff.
    // Measure the actual request and leave more time for a large upload.
    const slowTimer = snapshot.opening ? undefined : window.setTimeout(() => {
      if (!current() || run.offline) return;
      this.limitUpload(run);
      events.connection?.("slow");
    }, 1200);
    const deadline = 3500 + Math.min(4500, 650 * snapshot.samples.length / run.context.sampleRate);
    const timer = window.setTimeout(() => controller.abort(), snapshot.openingBudgetMs ?? deadline);
    let sentId: number | undefined;
    let nextReady = false;
    let awaitingResponse = false;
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
        awaitingResponse = true;
        return untilAborted(transcribeReading(this.language, {
          session: session.id, id, ...(keep ? { prevId: sent!.id } : {}), prevLength: keep ? sent!.length : 0, keep,
          pcm: pcm16Base64(pcm), ...(expect.length ? { expect } : {}),
        }, controller.signal), controller.signal);
      };
      let result;
      try { result = await ask(false); }
      catch (error) {
        if (!current()) return;
        // The server no longer holds the previous window (restart, another tab): send it whole.
        if (controller.signal.aborted || (error as { code?: string } | null)?.code !== "resend") throw error;
        result = await ask(true);
      }
      if (!current()) return;
      if (controller.signal.aborted) throw new Error("Request cancelled");
      awaitingResponse = false;
      session.retries = 0;
      window.clearTimeout(session.progressTimer);
      session.progressTimer = undefined;
      events.connection?.(null);
      run.audio.accept(snapshot, result, (performance.now() - started) / 1000, events.transcript);
      nextReady = true;
    } catch (error) {
      if (!current()) return;
      run.audio.release(snapshot);
      // The server may not hold this window: the next look goes whole.
      if (session.sent?.id === sentId) session.sent = undefined;
      const { code, name, retryAfterMs } = (error ?? {}) as { code?: string; name?: string; retryAfterMs?: number };
      // Both radio events can fire before a queued rejection settles. A
      // transport abort frees the slot on the new route, but a real service
      // refusal (auth, quota, Retry-After) still applies across that change.
      const refused = typeof code === "string" && code !== "resend";
      if (!refused && route !== run.route) { nextReady = true; return; }
      const interrupted = awaitingResponse && !refused && (controller.signal.aborted ||
        name === "TypeError" || name === "NetworkError" || name === "AbortError");
      if (interrupted && snapshot.opening) {
        this.limitUpload(run);
        nextReady = true;
        return;
      }
      if ((interrupted || code === "busy" || code === "unavailable") && session.retries < 3) {
        // Keep the same microphone and pending utterance. A fresh full
        // window repairs an interrupted delta chain without replaying credit.
        this.limitUpload(run);
        if (!run.offline) events.connection?.("slow");
        const wait = Math.max(interrupted ? [180, 700, 2000][session.retries] : 350 * 2 ** session.retries, retryAfterMs ?? 0);
        session.retries++;
        const delay = wait * (retryAfterMs ? 1 + Math.random() * 0.2 : 1);
        if (!interrupted) run.retryAt = performance.now() + delay;
        session.retryTimer = window.setTimeout(() => {
          session.retryTimer = undefined;
          if (current()) this.sendReady(run, events);
        }, Math.ceil(delay));
      } else {
        this.fail(run, code === "unauthenticated" ? "Обнови страницу, чтобы продолжить чтение." :
          code === "resource-exhausted" ? "Время распознавания на этот месяц закончилось." :
          "Распознавание прервалось. Проверь связь и продолжи с выделенного слова.",
        !interrupted && !retryAfterMs && code !== "unauthenticated" && code !== "resource-exhausted" && code !== "busy");
      }
    } finally {
      window.clearTimeout(timer);
      window.clearTimeout(slowTimer);
      session.active--;
      run.requests.delete(controller);
      // The next window may already be ready. Free this slot before checking
      // so a successful reply need not wait for the next microphone callback.
      if (nextReady || !current()) this.sendReady(run, events);
    }
  }

  private disconnect(run: Capture) {
    window.clearTimeout(run.inputTimer);
    window.clearTimeout(run.monitorTimer);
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
    run.unwatch?.();
    window.clearTimeout(run.session.retryTimer);
    window.clearTimeout(run.session.progressTimer);
    run.hints?.stop();
    run.local?.stop();
    for (const request of run.requests) request.abort();
    run.audio.reset();
    run.stream?.getTracks().forEach(track => {
      track.onended = track.onmute = track.onunmute = null;
      track.stop();
    });
    useForRecording(false, "reading");
    this.disconnect(run);
    void run.context.close().catch(() => {});
  }
}
