import type { Model } from "vosk-browser";
import packs from "./deviceSpeechModels.json";
import type { Language } from "./types";

export function packPath(language: Language) {
  const spec = packs[language];
  return "/assets/speech/" + spec.model + "-" + spec.sha256.slice(0, 12) + ".vosk";
}

// Only the local Capacitor handler can serve an iOS language. Do not use
// location.origin (opaque on iOS) or resolve a custom scheme in a worker.
// The opaque blob URL is short-lived and the archive never touches IDB.
export async function bundledModel(language: Language, signal: AbortSignal,
  open: (source: string, signal: AbortSignal) => Promise<Model>) {
  const url = new URL(packPath(language), window.location.href);
  if (url.protocol !== "capacitor:" || url.host !== "localhost") throw Error("Expected a local app bundle");
  const response = await fetch(url.href, { signal, redirect: "error", credentials: "omit" });
  if (!response.ok || response.redirected || (response.url && response.url !== url.href))
    throw Error("Missing bundled language");
  const archive = await response.blob();
  // A missing resource may return the small SPA index with status 200.
  if (archive.size < 1024 * 1024 || archive.size > 80 * 1024 * 1024 || signal.aborted)
    throw Error("Unavailable bundled language");
  const local = URL.createObjectURL(archive);
  try { return await open("bookser-bundle:" + local, signal); }
  finally { URL.revokeObjectURL(local); }
}

// Each open reader owns one language. Page turns, retries and pauses only
// discard its recognizer. A pending load must never outlive a closed book.
export class BookLanguage {
  private pending?: Promise<Model>;
  private abort?: AbortController;
  private model?: Model;

  constructor(private language: Language, private load: (lang: Language, signal: AbortSignal) => Promise<Model>) {}

  get() {
    if (this.pending) return this.pending;
    const controller = this.abort = new AbortController();
    this.pending = this.load(this.language, controller.signal).then(model => {
      if (controller.signal.aborted) {
        model.terminate();
        throw new DOMException("Reader closed", "AbortError");
      }
      this.model = model;
      return model;
    }).catch(error => {
      if (this.abort === controller) this.pending = undefined;
      throw error;
    });
    return this.pending;
  }

  dispose() {
    this.abort?.abort();
    this.abort = this.pending = undefined;
    const model = this.model;
    this.model = undefined;
    try { model?.terminate(); } catch { /* Worker already ended. */ }
  }
}
