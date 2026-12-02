import kazakhWorkerUrl from "./kazakhDictation.worker.js?worker&url";
import russianWorkerUrl from "./russianReading.worker.js?worker&url";
import kazakh from "./kazakhDictationModel.json";
import russian from "./russianReadingModel.json";
import { assetOrigin } from "./platform";

const models = {ru:russian, kk:kazakh};
const assetBase = (directory: string) => new URL("/assets/speech/" + directory + "/", assetOrigin).href;
type Transcript = (value: string, final: boolean) => boolean | void;

export const dictationDownloadMB = kazakh.megabytes;
export const russianDownloadMB = russian.megabytes;

/** Keep the model warm for retries in one book. Each capture has its own message sequence. */
export class NeuralSpeech {
  private worker: Worker;
  private sequence = 0;
  private text?: Transcript;
  private failure?: () => void;
  private complete?: (ok: boolean) => void;
  private loaded?: (ok: boolean) => void;
  private timer?: number;
  ready = false;

  constructor(private language: keyof typeof models) {
    this.worker = new Worker(language === "ru" ? russianWorkerUrl : kazakhWorkerUrl);
    const fail = () => {
      this.ready = false;
      if (this.loaded) this.loaded(false);
      else { this.complete?.(false); this.failure?.(); }
    };
    this.worker.onerror = fail;
    this.worker.onmessage = ({data}) => {
      if (data.type === "ready") this.loaded?.(true);
      else if (data.type === "failed" && (this.loaded || data.id === this.sequence)) fail();
      else if (data.id === this.sequence) {
        if (data.type === "text") {
          const accepted = this.text?.(data.text, data.final);
          if (data.proposal !== undefined) this.worker.postMessage({type:"verify", id:data.id, proposal:data.proposal, accepted:accepted === true});
        }
        else if (data.type === "finished") this.complete?.(true);
      }
    };
  }

  load() {
    return new Promise<boolean>(resolve => {
      this.loaded = ok => { clearTimeout(this.timer); this.loaded = undefined; this.ready = ok; resolve(ok); };
      this.timer = window.setTimeout(() => this.loaded?.(false), 300000);
      this.worker.postMessage({type: "load", base:assetBase(models[this.language].directory), runtime:assetBase(kazakh.directory)});
    });
  }

  start(rate: number, reading: boolean, text: Transcript, failure: () => void) {
    this.text = text; this.failure = failure;
    this.worker.postMessage({type: "start", rate, reading, id: ++this.sequence});
  }
  push(data: Float32Array) {
    const frame = data.slice();
    const captureAt = performance.timeOrigin + performance.now();
    this.worker.postMessage({type: "audio", id:this.sequence, frame, captureAt}, [frame.buffer]);
  }

  finish() {
    return new Promise<boolean>(resolve => {
      this.complete = ok => { clearTimeout(this.timer); this.complete = undefined; resolve(ok); };
      this.timer = window.setTimeout(() => this.complete?.(false), 45000);
      this.worker.postMessage({type: "finish",id:this.sequence});
    });
  }

  stop() {
    this.worker.postMessage({type:"cancel", id:this.sequence++});
    this.text = this.failure = undefined;
    this.complete?.(false);
  }

  dispose() {
    this.worker.terminate();
    this.loaded?.(false); this.complete?.(false); clearTimeout(this.timer);
    this.text = this.failure = undefined; this.ready = false;
  }
}
