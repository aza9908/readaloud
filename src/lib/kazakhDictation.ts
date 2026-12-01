import workerUrl from "./kazakhDictation.worker.js?worker&url";
import spec from "./kazakhDictationModel.json";

export const dictationDownloadMB = spec.megabytes;

/** A worker belongs to one recording. Its messages cannot reach the next attempt. */
export class KazakhDictation {
  private worker = new Worker(workerUrl);
  private complete?: (ok: boolean) => void;
  private loaded?: (ok: boolean) => void;
  private timer?: number;

  constructor(text: (value: string, final: boolean) => void, failure: () => void) {
    const fail = () => {
      if (this.loaded) this.loaded(false);
      else { this.complete?.(false); failure(); }
    };
    this.worker.onerror = fail;
    this.worker.onmessage = ({data}) => {
      if (data.type === "text") text(data.text, data.final);
      else if (data.type === "ready") this.loaded?.(true);
      else if (data.type === "finished") this.complete?.(true);
      else if (data.type === "failed") fail();
    };
  }

  load() {
    return new Promise<boolean>(resolve => {
      this.loaded = ok => { clearTimeout(this.timer); this.loaded = undefined; resolve(ok); };
      this.timer = window.setTimeout(() => this.loaded?.(false), 300000);
      const base = new URL("/assets/speech/" + spec.directory + "/", location.origin).href;
      this.worker.postMessage({type: "load", base});
    });
  }

  start(rate: number) { this.worker.postMessage({type: "start", rate}); }
  push(data: Float32Array) {
    const frame = data.slice();
    this.worker.postMessage({type: "audio", frame}, [frame.buffer]);
  }

  finish() {
    return new Promise<boolean>(resolve => {
      this.complete = ok => { clearTimeout(this.timer); this.complete = undefined; resolve(ok); };
      this.timer = window.setTimeout(() => this.complete?.(false), 45000);
      this.worker.postMessage({type: "finish"});
    });
  }

  dispose() { this.worker.terminate(); this.loaded?.(false); this.complete?.(false); clearTimeout(this.timer); }
}
