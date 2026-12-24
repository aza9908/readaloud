import { LocalReadingHints, installedModel } from "./localReadingHints";
import { BookLanguage, bundledModel, packPath } from "./bundledSpeech";
import { assetOrigin, isIOSApp, isNativeApp } from "./platform";
import type { KaldiRecognizer, Model } from "vosk-browser";
import workletUrl from "./readerMicrophone.worklet.js?worker&url";
import { MIN_WORD_CONFIDENCE, UNKNOWN_WORD } from "./verifiedReading";
import { NeuralSpeech, dictationDownloadMB, russianDownloadMB } from "./neuralSpeech";
import models from "./deviceSpeechModels.json";
import type { Language } from "./types";

type ContextConstructor = typeof AudioContext;
const audioContextClass = (): ContextConstructor | undefined =>
  window.AudioContext || (window as Window & { webkitAudioContext?: ContextConstructor }).webkitAudioContext;

export function deviceSpeechAvailable(): boolean {
  return Boolean(audioContextClass() && typeof navigator.mediaDevices?.getUserMedia === "function" && typeof Worker !== "undefined" && typeof WebAssembly !== "undefined");
}

export function speechLanguage(tag: string): Language {
  const language = tag.toLowerCase().split("-")[0];
  return language === "kk" || language === "en" ? language : "ru";
}

export { dictationDownloadMB };

export const languageDownloadMB = (lang: string) => isIOSApp ? 0 : models[speechLanguage(lang)].megabytes;

interface Callbacks {
  stage: (stage: "model" | "microphone") => void;
  size?: (megabytes: number) => void;
  listening: () => void;
  voice?: () => void;
  transcript: (text: string, final: boolean) => void;
  reading?: (cumulativeWords: string, final: boolean) => boolean | void;
  failed: (message: string, reason?: "permission" | "microphone" | "model" | "activation") => void;
}

interface Capture {
  inputPaused?: boolean;
  controller: AbortController;
  context: AudioContext;
  stream?: MediaStream;
  source?: MediaStreamAudioSourceNode;
  microphone?: AudioWorkletNode | ScriptProcessorNode;
  recognizer?: KaldiRecognizer;
  neural?: NeuralSpeech;
  pending: number;
  flushed?: () => void;
  drained?: () => void;
  lastReply?: number;
  inputTimer?: number;
  resetReading?: () => void;
}

function aborted() { return new DOMException("Reading stopped", "AbortError"); }

// vosk-browser 0.0.8's public terminate() deletes a Kaldi model inside its worker.
// During download that model does not exist yet, so cancel the worker itself.
function loadingWorker(model: Model): Worker {
  return (model as unknown as { worker: Worker }).worker;
}

const modelURL = (language: Language) => new URL(packPath(language), assetOrigin).href;
export const hasBundledSpeech = isIOSApp;
let compactLoaded = false;

export function cachedReadingHints(language: Language, rate: number, hint: (text: string, final: boolean, time: number) => void) {
  // On the web only an already loaded decoder and an installed model qualify.
  if (isIOSApp || (!isNativeApp && !compactLoaded) || !deviceSpeechAvailable()) return;
  return new LocalReadingHints(rate, async signal => {
    if (!await installedModel(modelURL(language)) || signal.aborted) return;
    return loadModel(language, signal, true);
  }, hint);
}

function loadModel(language: Language, signal: AbortSignal, cacheOnly = false): Promise<Model> {
  if (isIOSApp) return bundledModel(language, signal, openModel);
  return openModel((cacheOnly ? "bookser-cache:" : "") + modelURL(language), signal, cacheOnly);
}

// The upstream convenience promise only handles successful worker messages.
async function openModel(source: string, signal: AbortSignal, cacheOnly = false): Promise<Model> {
  const { Model } = await import("vosk-browser");
  if (signal.aborted) throw aborted();
  const model = new Model(source, -1);
  const worker = loadingWorker(model);
  return new Promise((resolve, reject) => {
    function finish(error?: Error) {
      clearTimeout(timeout);
      signal.removeEventListener("abort", cancel);
      model.removeEventListener("load", loaded);
      model.removeEventListener("error", failed);
      worker.removeEventListener("error", failed);
      if (error) { worker.terminate(); reject(error); } else { compactLoaded = true; resolve(model); }
    }
    const cancel = () => finish(aborted());
    const failed = () => finish(new Error(isIOSApp ? "Не удалось запустить чтение на устройстве." : "Не удалось загрузить язык. Проверь соединение и запусти чтение на устройстве ещё раз."));
    const loaded = () => model.ready ? finish() : failed();
    const timeout = window.setTimeout(failed, isIOSApp ? 12000 : cacheOnly ? 6500 : 150000);
    signal.addEventListener("abort", cancel, { once: true });
    model.addEventListener("load", loaded);
    model.addEventListener("error", failed);
    worker.addEventListener("error", failed);
  });
}

function micMessage(error: unknown) {
  const name = (error as Error)?.name;
  if (name === "NotAllowedError" || name === "SecurityError") return "Разреши доступ к микрофону для Bookser в настройках браузера и запусти чтение снова.";
  if (name === "NotFoundError" || name === "NotReadableError") return "Микрофон недоступен. Проверь подключение и заверши звонок, если он идёт.";
  return "Не удалось включить микрофон. Проверь его в настройках браузера и попробуй ещё раз.";
}

/** One model per open book. Pausing immediately releases every microphone track. */
export class DeviceSpeech {
  private model?: Model;
  private neural?: NeuralSpeech;
  private capture?: Capture;
  private prepared?: AudioContext;

  private bundle?: BookLanguage;

  constructor(private language: Language) {
    if (isIOSApp) this.bundle = new BookLanguage(language, loadModel);
  }

  warmLanguage() {
    // Purely local preparation. Never starts an audio context or microphone.
    void this.bundle?.get().catch(() => {});
  }

  bundledHints(rate: number, hint: (text: string, final: boolean, time: number) => void,
    unavailable: () => void) {
    const bundle = this.bundle;
    if (!bundle) return;
    return new LocalReadingHints(rate, () => bundle.get(), hint, { unavailable });
  }

  /** Unlock local audio during the original microphone tap, in case the browser service goes silent later. */
  prepare() {
    const Context = audioContextClass();
    if (!Context || this.prepared || this.capture) return;
    try {
      this.prepared = new Context();
      void this.prepared.resume().catch(() => {});
    } catch { /* A later, explicit microphone tap can try again. */ }
  }

  resetReading() {
    if (!this.capture?.resetReading) return false;
    this.capture.resetReading();
    return true;
  }

  pauseInput(paused: boolean) {
    if (!this.capture) return;
    this.capture.inputPaused = paused;
    if (!paused) this.resetReading();
  }

  async start(events: Callbacks, compact = false) {
    const reading = !!events.reading;
    const prepared = this.prepared;
    this.prepared = undefined;
    this.stop();
    const Context = audioContextClass();
    if (!Context) { events.failed("В этом браузере недоступен микрофон для чтения на устройстве."); return; }
    let context: AudioContext;
    try { context = prepared && prepared.state !== "closed" ? prepared : new Context(); }
    catch { events.failed("Не удалось открыть звук. Попробуй снова."); return; }
    const run: Capture = { context, controller: new AbortController(), pending: 0 };
    this.capture = run;
    const current = () => this.capture === run && !run.controller.signal.aborted;
    // Safari requires this call during a tap, before downloading the language.
    void context.resume().catch(() => {});
    let failure: "permission" | "microphone" | "model" | "activation" = "model";
    try {
      const neuralLanguage = !this.bundle && !compact && this.language !== "en" ? this.language : null;
      if (neuralLanguage) {
        events.size?.(neuralLanguage === "ru" ? russianDownloadMB : dictationDownloadMB);
        this.model?.terminate(); this.model = undefined;
        try {
          if (this.neural && !this.neural.ready) { this.neural.dispose(); this.neural = undefined; }
          run.neural = this.neural ??= new NeuralSpeech(neuralLanguage);
          if (!run.neural.ready) {
            events.stage("model");
            if (!await run.neural.load()) throw new Error("Model unavailable");
          }
        } catch {
          if (!current()) return;
          this.neural?.dispose(); this.neural = run.neural = undefined;
        }
      } else {
        this.neural?.dispose(); this.neural = undefined;
      }
      if (!run.neural && !this.model) {
        events.size?.(languageDownloadMB(this.language));
        events.stage("model");
        const model = this.bundle ? await this.bundle.get().catch(() => {
          throw new Error("Не удалось запустить чтение на устройстве.");
        }) : await loadModel(this.language, run.controller.signal);
        if (!current()) { if (!this.bundle) model.terminate(); return; }
        this.model = model;
      }
      if (!current()) return;
      failure = "microphone";
      events.stage("microphone");
      let stream: MediaStream;
      try { stream = await navigator.mediaDevices.getUserMedia({audio: {channelCount: 1}, video: false}); }
      catch (error) {
        if (["NotAllowedError", "SecurityError"].includes((error as Error)?.name)) failure = "permission";
        throw new Error(micMessage(error));
      }
      if (!current()) { stream.getTracks().forEach(track => track.stop()); return; }
      run.stream = stream;
      // On iOS the microphone permission can be what unlocks a suspended AudioContext.
      if (context.state !== "running") {
        let timer: number | undefined;
        await Promise.race([context.resume().catch(() => {}), new Promise<void>(resolve => { timer = window.setTimeout(resolve, 1800); })]);
        clearTimeout(timer);
        if (!current()) return;
        if ((context.state as AudioContextState) !== "running") {
          failure = "activation";
          throw new Error("Язык готов. Нажми кнопку микрофона ещё раз.");
        }
      }
      const model = this.model;
      function createDecoder() {
        const previous = run.recognizer;
        const recognizer = new model!.KaldiRecognizer(context.sampleRate);
        if (reading) recognizer.setWords(true);
        run.recognizer = recognizer;
        run.pending = 0;
        previous?.remove();
        const live = () => current() && run.recognizer === recognizer;
        const delivered = () => { run.lastReply = performance.now(); if (--run.pending === 0) run.drained?.(); };
        recognizer.on("partialresult", message => {
          if (!live() || message.event !== "partialresult") return;
          if (message.result.partial) events.transcript(message.result.partial, false);
          delivered();
        });
        recognizer.on("result", message => {
          if (!live() || message.event !== "result") return;
          const result = message.result;
          const text = !reading || !result.text ? result.text : result.result?.length
            ? result.result.map(word => word.conf >= MIN_WORD_CONFIDENCE ? word.word : UNKNOWN_WORD).join(" ") : UNKNOWN_WORD;
          events.transcript(text, true);
          delivered();
        });
        recognizer.on("error", () => {
          if (live()) events.failed("Чтение на устройстве прервалось. Запусти его ещё раз.");
        });
      }
      const neural = run.neural;
      function startNeuralStream() {
        neural?.start(context.sampleRate, reading, events.reading ?? events.transcript, () => {
          if (current()) events.failed("Распознавание прервалось. Попробуй ещё раз.", "model");
        });
      }
      if (neural) startNeuralStream(); else createDecoder();
      // The new page or a manual skip starts a new acoustic stream.
      if (reading) run.resetReading = neural ? startNeuralStream : createDecoder;
      stream.getAudioTracks().forEach(track => {
        track.onended = () => { if (current()) events.failed("Микрофон отключился. Подключи его и продолжи чтение."); };
      });
      const source = context.createMediaStreamSource(stream);
      run.source = source;
      let lastVoice = 0;
      const send = (data: Float32Array) => {
        if (!current()) return;
        clearTimeout(run.inputTimer);
        if (run.inputPaused) return;
        if (events.voice && Date.now() - lastVoice >= 700) {
          let energy = 0;
          for (let i = 0; i < data.length; i += 8) energy += data[i] * data[i];
          if (energy * 8 > data.length * 0.00004) { lastVoice = Date.now(); events.voice(); }
        }
        if (run.neural) { run.neural.push(data); return; }
        run.pending++;
        run.recognizer!.acceptWaveformFloat(data, context.sampleRate);
      };
      const useProcessor = () => {
        if (!current()) return;
        if (run.microphone) {
          source.disconnect();
          if ("port" in run.microphone) { run.microphone.port.close(); run.microphone.onprocessorerror = null; }
          run.microphone.disconnect();
        }
        const node = context.createScriptProcessor(2048, 1, 1);
        run.microphone = node;
        node.onaudioprocess = e => send(e.inputBuffer.getChannelData(0));
        source.connect(node); node.connect(context.destination);
        run.inputTimer = window.setTimeout(() => {
          if (current()) events.failed("Микрофон открыт, но звук с него не поступает. Проверь выбранный вход и повтори попытку.", "microphone");
        }, 3500);
      };
      if (context.audioWorklet && typeof AudioWorkletNode !== "undefined") {
        try {
          await context.audioWorklet.addModule(workletUrl);
          if (!current()) return;
          const node = new AudioWorkletNode(context, "bookser-reading-input", { channelCount: 1, channelCountMode: "explicit" });
          run.microphone = node;
          node.port.onmessage = ({ data }: MessageEvent<Float32Array | "finished">) => {
            if (data === "finished") run.flushed?.(); else send(data);
          };
          node.onprocessorerror = useProcessor;
          source.connect(node); node.connect(context.destination);
          run.inputTimer = window.setTimeout(useProcessor, 3000);
        } catch { useProcessor(); }
      } else useProcessor();
      events.listening();
    } catch (error) {
      if (current()) events.failed(error instanceof Error ? error.message : "Не удалось запустить чтение на устройстве.", failure);
    }
  }

  /** Release the microphone immediately, then collect the words already in the audio and recognition queues. */
  async finish(): Promise<boolean> {
    const run = this.capture;
    if (!run || (!run.recognizer && !run.neural)) { this.stop(); return false; }
    clearTimeout(run.inputTimer);
    run.stream?.getTracks().forEach(track => { track.onended = null; track.stop(); });
    run.source?.disconnect();
    const node = run.microphone;
    let flushed = true;
    if (node && "port" in node) {
      await new Promise<void>(resolve => {
        const timeout = window.setTimeout(() => { flushed = false; resolve(); }, 600);
        run.flushed = () => { clearTimeout(timeout); resolve(); };
        node.port.postMessage("finish");
      });
    } else if (node) node.onaudioprocess = null;
    if (this.capture !== run) return false;
    if (run.neural) {
      const drained = await run.neural.finish();
      if (this.capture === run) this.stop();
      return flushed && drained;
    }
    const started = performance.now();
    run.lastReply = started;
    const drained = await new Promise<boolean>(resolve => {
      // Older phones may still be decoding several seconds of audio. Give a progressing worker time to finish.
      const timer = window.setInterval(() => {
        const now = performance.now();
        if (now - (run.lastReply ?? started) > 3500 || now - started > 12000) {
          clearInterval(timer); resolve(false);
        }
      }, 250);
      run.drained = () => { clearInterval(timer); resolve(run.pending === 0); };
      run.pending++;
      run.recognizer!.retrieveFinalResult();
    });
    if (this.capture === run) this.stop();
    return flushed && drained;
  }

  stop() {
    if (this.prepared) {
      void this.prepared.close().catch(() => {});
      this.prepared = undefined;
    }
    const run = this.capture;
    this.capture = undefined;
    if (!run) return;
    clearTimeout(run.inputTimer);
    run.flushed?.();
    run.drained?.();
    run.controller.abort();
    run.stream?.getTracks().forEach(track => { track.onended = null; track.stop(); });
    run.source?.disconnect();
    if (run.microphone && "port" in run.microphone) { run.microphone.port.close(); run.microphone.onprocessorerror = null; }
    if (run.microphone && "onaudioprocess" in run.microphone) run.microphone.onaudioprocess = null;
    run.microphone?.disconnect();
    run.recognizer?.remove();
    if (run.neural?.ready) run.neural.stop();
    else if (run.neural) { run.neural.dispose(); this.neural = undefined; }
    void run.context.close().catch(() => {});
  }

  dispose() {
    this.stop();
    if (this.bundle) this.bundle.dispose();
    else this.model?.terminate();
    this.model = undefined;
    this.neural?.dispose(); this.neural = undefined;
  }
}
