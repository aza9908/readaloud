import type { KaldiRecognizer, Model } from "vosk-browser";

// Vosk can spell a long word while its last syllables are still being
// pronounced. Hold the newest token until another token follows or it
// survives five more 60 ms audio windows. A rewrite withdraws it immediately.
export class StableHint {
  private candidate = "";
  private emitted = "";
  private since = 0;

  accept(text: string, final: boolean, time: number) {
    if (final) {
      this.emitted = this.candidate = "";
      return text;
    }
    if (text !== this.candidate) {
      this.candidate = text;
      this.since = time;
    }
    const safe = time - this.since >= .30 - 1e-6 ? text : text.split(/\s+/u).slice(0, -1).join(" ");
    if (this.emitted === safe) return;
    this.emitted = safe;
    return safe;
  }
}

/**
 * Optional, display-only partner for an existing microphone. The verified
 * reader always gets the original samples first. This path never opens the
 * microphone, transmits PCM, confirms a word, or blocks the main reader.
 */
export class LocalReadingHints {
  private model?: Model;
  private decoder?: KaldiRecognizer;
  private controller = new AbortController();
  private packet: Float32Array;
  private filled = 0;
  private readonly sent: { time: number; wall: number }[] = [];
  private stable = new StableHint();
  private prefix?: Float32Array;
  private prefixTime = 0;
  private buffered = 0;
  private joinedLate = false;
  private started = false;

  constructor(private rate: number, load: (signal: AbortSignal) => Promise<Model | undefined>,
    private hint: (text: string, final: boolean, time: number) => void,
    private borrowed?: { unavailable: () => void }) {
    this.packet = new Float32Array(Math.max(1, Math.round(rate * .06)));
    void load(this.controller.signal).then(model => {
      if (!model) { this.fail(); return; }
      if (this.controller.signal.aborted) { if (!this.borrowed) model.terminate(); return; }
      this.model = model;
      const decoder = this.decoder = new model.KaldiRecognizer(rate);
      decoder.on("error", () => this.fail());
      decoder.on("partialresult", message => {
        if (message.event === "partialresult") this.receive(message.result.partial, false);
      });
      decoder.on("result", message => {
        if (message.event === "result") this.receive(message.result.text, true);
      });
      // A single short block keeps the start of a word through local
      // initialization. Never run a queue of old guesses on the screen.
      if (this.prefix && this.buffered) {
        this.sent.push({time: this.prefixTime, wall: performance.now()});
        decoder.acceptWaveformFloat(this.prefix.subarray(0, this.buffered), rate);
        this.clearPrefix();
      }
    }).catch(() => this.fail());
  }

  private receive(text: string, final: boolean) {
    if (!this.decoder) return;
    const sample = this.sent.shift();
    if (!sample || performance.now() - sample.wall > 430) { this.fail(); return; }
    const safe = this.stable.accept(text.trim(), final, sample.time);
    if (safe === undefined) return;
    text = safe;
    if (this.joinedLate) {
      // Joining mid-word can produce a short accidental match.
      const head = text.split(/\s+/u, 2);
      if (head.length < 2 || head[0] === head[1] || head.join("").length < 6) text = "";
      if (final) this.joinedLate = false;
    }
    this.hint(text, final, sample.time);
  }

  private clearPrefix() {
    this.prefix?.fill(0);
    this.prefix = undefined;
    this.buffered = 0;
  }

  push(samples: Float32Array, time: number) {
    if (this.controller.signal.aborted) return;
    if (!this.started) {
      this.started = true;
      // A slow HTTP result can switch the channel on in mid-sentence.
      this.joinedLate = time - samples.length / this.rate > .12;
    }
    const decoder = this.decoder;
    if (!decoder) {
      if (this.joinedLate) return;
      this.prefix ??= new Float32Array(Math.floor(this.rate * 1.5));
      if (this.buffered + samples.length > this.prefix.length) {
        this.clearPrefix();
        this.joinedLate = true;
        return;
      }
      this.prefix.set(samples, this.buffered);
      this.buffered += samples.length;
      this.prefixTime = time;
      return;
    }
    for (let i = 0; i < samples.length;) {
      const n = Math.min(samples.length - i, this.packet.length - this.filled);
      this.packet.set(samples.subarray(i, i + n), this.filled);
      this.filled += n;
      i += n;
      if (this.filled < this.packet.length) break;
      this.filled = 0;
      // Never replay a worker backlog. Drop this optional path instead.
      if (this.sent.length >= 7) { this.fail(); return; }
      this.sent.push({ time: time - (samples.length - i) / this.rate, wall: performance.now() });
      try { decoder.acceptWaveformFloat(this.packet, this.rate); }
      catch { this.fail(); return; }
    }
  }

  private fail() {
    if (this.controller.signal.aborted) return;
    this.stop();
    this.borrowed?.unavailable();
  }

  stop() {
    this.controller.abort();
    const decoder = this.decoder;
    this.decoder = undefined;
    this.sent.length = this.filled = 0;
    this.packet.fill(0);
    this.clearPrefix();
    this.stable = new StableHint();
    const model = this.model;
    this.model = undefined;
    try { if (this.borrowed) decoder?.remove(); else model?.terminate(); } catch { /* An already closed worker must not interrupt capture. */ }
  }
}

/** Check only the versioned installation marker, never create a store or read speech. */
export async function installedModel(url: string): Promise<boolean> {
  if (typeof indexedDB === "undefined" || !indexedDB.databases ||
      !(await indexedDB.databases()).some(db => db.name === "/vosk")) return false;
  const marker = "/vosk/" + url.replace(/\W/g, "_") + "/extracted.ok";
  return new Promise(resolve => {
    const open = indexedDB.open("/vosk");
    open.onupgradeneeded = () => open.transaction?.abort();
    open.onerror = open.onblocked = () => resolve(false);
    open.onsuccess = () => {
      const db = open.result;
      try {
        const request = db.transaction("FILE_DATA", "readonly").objectStore("FILE_DATA").getKey(marker);
        request.onsuccess = () => resolve(request.result === marker);
        request.onerror = () => resolve(false);
      } catch { resolve(false); }
      finally { db.close(); }
    };
  });
}
