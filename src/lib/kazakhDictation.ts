import workerUrl from "./kazakhDictation.worker.js?worker&url";
import spec from "./kazakhDictationModel.json";

export const dictationDownloadMB = spec.megabytes;

/** Keep the model warm for retries in one book. Each capture has its own message sequence. */
export class KazakhDictation {
  private worker = new Worker(workerUrl);
  private sequence = 0;
  private text?: (value: string, final: boolean) => void;
  private failure?: () => void;
  private complete?: (ok: boolean) => void;
  private loaded?: (ok: boolean) => void;
  private timer?: number;
  ready = false;

  constructor() {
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
        if (data.type === "text") this.text?.(data.text, data.final);
        else if (data.type === "finished") this.complete?.(true);
      }
    };
  }

  load() {
    return new Promise<boolean>(resolve => {
      this.loaded = ok => { clearTimeout(this.timer); this.loaded = undefined; this.ready = ok; resolve(ok); };
      this.timer = window.setTimeout(() => this.loaded?.(false), 300000);
      const base = new URL("/assets/speech/" + spec.directory + "/", location.origin).href;
      this.worker.postMessage({type: "load", base});
    });
  }

  start(rate: number, text: (value: string, final: boolean) => void, failure: () => void) {
    this.text = text; this.failure = failure;
    this.worker.postMessage({type: "start", rate, id: ++this.sequence});
  }
  push(data: Float32Array) {
    const frame = data.slice();
    this.worker.postMessage({type: "audio", id:this.sequence, frame}, [frame.buffer]);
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
