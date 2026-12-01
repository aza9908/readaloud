import type { KaldiRecognizer, Model } from "vosk-browser";
import workletUrl from "./readerMicrophone.worklet.js?worker&url";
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

export const languageDownloadMB = (lang: string) => models[speechLanguage(lang)].megabytes;

interface Callbacks {
  stage: (stage: "model" | "microphone") => void;
  listening: () => void;
  transcript: (text: string, final: boolean) => void;
  failed: (message: string, reason?: "permission" | "microphone" | "model") => void;
}

interface Capture {
  controller: AbortController;
  context: AudioContext;
  stream?: MediaStream;
  source?: MediaStreamAudioSourceNode;
  microphone?: AudioWorkletNode | ScriptProcessorNode;
  recognizer?: KaldiRecognizer;
  pending: number;
  flushed?: () => void;
  drained?: () => void;
}

function aborted() { return new DOMException("Reading stopped", "AbortError"); }

// vosk-browser 0.0.8's public terminate() deletes a Kaldi model inside its worker.
// During download that model does not exist yet, so cancel the worker itself.
function loadingWorker(model: Model): Worker {
  return (model as unknown as { worker: Worker }).worker;
}

// The upstream convenience promise only handles successful worker messages.
async function loadModel(language: Language, signal: AbortSignal): Promise<Model> {
  const { Model } = await import("vosk-browser");
  if (signal.aborted) throw aborted();
  const spec = models[language];
  const url = new URL("/assets/speech/" + spec.model + "-" + spec.sha256.slice(0, 12) + ".vosk", location.origin);
  const model = new Model(url.href, -1);
  const worker = loadingWorker(model);
  return new Promise((resolve, reject) => {
    function finish(error?: Error) {
      clearTimeout(timeout);
      signal.removeEventListener("abort", cancel);
      model.removeEventListener("load", loaded);
      model.removeEventListener("error", failed);
      worker.removeEventListener("error", failed);
      if (error) { worker.terminate(); reject(error); } else resolve(model);
    }
    const cancel = () => finish(aborted());
    const failed = () => finish(new Error("Не удалось загрузить язык. Проверь соединение и запусти чтение на устройстве ещё раз."));
    const loaded = () => model.ready ? finish() : failed();
    const timeout = window.setTimeout(failed, 150000);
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
  private capture?: Capture;

  constructor(private language: Language) {}

  async start(events: Callbacks) {
    this.stop();
    const Context = audioContextClass();
    if (!Context) { events.failed("В этом браузере недоступен микрофон для чтения на устройстве."); return; }
    let context: AudioContext;
    try { context = new Context(); } catch { events.failed("Не удалось открыть звук. Попробуй снова."); return; }
    const run: Capture = { context, controller: new AbortController(), pending: 0 };
    this.capture = run;
    const current = () => this.capture === run && !run.controller.signal.aborted;
    // Safari requires this call during a tap, before downloading the language.
    const resumed = context.resume().catch(() => {});
    let failure: "permission" | "microphone" | "model" = "model";
    try {
      if (!this.model) {
        events.stage("model");
        const model = await loadModel(this.language, run.controller.signal);
        if (!current()) { model.terminate(); return; }
        this.model = model;
      }
      if (!current()) return;
      failure = "microphone";
      events.stage("microphone");
      if (context.state !== "running") {
        let timer: number | undefined;
        await Promise.race([resumed, new Promise<void>(resolve => { timer = window.setTimeout(resolve, 1200); })]);
        clearTimeout(timer);
        if (!current()) return;
        if ((context.state as AudioContextState) !== "running") throw new Error("Язык готов. Нажми «Читать на устройстве», чтобы включить микрофон.");
      }
      let stream: MediaStream;
      try { stream = await navigator.mediaDevices.getUserMedia({audio: {channelCount: 1}, video: false}); }
      catch (error) {
        if (["NotAllowedError", "SecurityError"].includes((error as Error)?.name)) failure = "permission";
        throw new Error(micMessage(error));
      }
      if (!current()) { stream.getTracks().forEach(track => track.stop()); return; }
      run.stream = stream;
      const recognizer = new this.model.KaldiRecognizer(context.sampleRate);
      run.recognizer = recognizer;
      const delivered = () => { if (--run.pending === 0) run.drained?.(); };
      recognizer.on("partialresult", message => {
        if (current() && message.event === "partialresult" && message.result.partial) events.transcript(message.result.partial, false);
        delivered();
      });
      recognizer.on("result", message => {
        if (current() && message.event === "result") events.transcript(message.result.text, true);
        delivered();
      });
      recognizer.on("error", () => { if (current()) events.failed("Чтение на устройстве прервалось. Запусти его ещё раз."); });
      stream.getAudioTracks().forEach(track => {
        track.onended = () => { if (current()) events.failed("Микрофон отключился. Подключи его и продолжи чтение."); };
      });
      const source = context.createMediaStreamSource(stream);
      run.source = source;
      if (context.audioWorklet && typeof AudioWorkletNode !== "undefined") {
        await context.audioWorklet.addModule(workletUrl);
        if (!current()) return;
        const node = new AudioWorkletNode(context, "bookser-reading-input", { channelCount: 1, channelCountMode: "explicit" });
        run.microphone = node;
        node.port.onmessage = ({ data }: MessageEvent<Float32Array | "finished">) => {
          if (data === "finished") { run.flushed?.(); return; }
          if (current()) { run.pending++; recognizer.acceptWaveformFloat(data, context.sampleRate); }
        };
        node.onprocessorerror = () => { if (current()) events.failed("Микрофон остановился. Нажми, чтобы продолжить чтение."); };
      } else {
        const node = context.createScriptProcessor(4096, 1, 1);
        run.microphone = node;
        node.onaudioprocess = event => { if (current()) { run.pending++; recognizer.acceptWaveform(event.inputBuffer); } };
      }
      // Both processors emit silence. Connecting the output keeps iOS rendering input without playing the child's voice.
      source.connect(run.microphone);
      run.microphone.connect(context.destination);
      events.listening();
    } catch (error) {
      if (current()) events.failed(error instanceof Error ? error.message : "Не удалось запустить чтение на устройстве.", failure);
    }
  }

  /** Release the microphone immediately, then collect the words already in the audio and recognition queues. */
  async finish() {
    const run = this.capture;
    if (!run?.recognizer) { this.stop(); return; }
    run.stream?.getTracks().forEach(track => { track.onended = null; track.stop(); });
    run.source?.disconnect();
    const node = run.microphone;
    if (node && "port" in node) {
      await new Promise<void>(resolve => {
        const timeout = window.setTimeout(resolve, 250);
        run.flushed = () => { clearTimeout(timeout); resolve(); };
        node.port.postMessage("finish");
      });
    } else if (node) node.onaudioprocess = null;
    if (this.capture !== run) return;
    await new Promise<void>(resolve => {
      const timeout = window.setTimeout(resolve, 2500);
      run.drained = () => { clearTimeout(timeout); resolve(); };
      run.pending++;
      run.recognizer!.retrieveFinalResult();
    });
    if (this.capture === run) this.stop();
  }

  stop() {
    const run = this.capture;
    this.capture = undefined;
    if (!run) return;
    run.flushed?.();
    run.drained?.();
    run.controller.abort();
    run.stream?.getTracks().forEach(track => { track.onended = null; track.stop(); });
    run.source?.disconnect();
    if (run.microphone && "port" in run.microphone) { run.microphone.port.close(); run.microphone.onprocessorerror = null; }
    if (run.microphone && "onaudioprocess" in run.microphone) run.microphone.onaudioprocess = null;
    run.microphone?.disconnect();
    run.recognizer?.remove();
    void run.context.close().catch(() => {});
  }

  dispose() {
    this.stop();
    this.model?.terminate();
    this.model = undefined;
  }
}
