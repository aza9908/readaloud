import { bookserOrigin } from "./appAddress";
import { sessionKey } from "./appSession";
import { auth } from "./firebase";
import { LOCAL_DATA } from "./localData";
import { isNativeApp } from "./platform";
import { toPcm16 } from "./recordWave";
import type { Language } from "./types";

const PRE_ROLL_MS = 120;
const MAX_LAG_MS = 600; // Late hints are less useful than the verified reader.
const BYTES_PER_MS = 32; // mono PCM16 at 16 kHz

function endpoint() {
  const local = !isNativeApp && /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) &&
    (location.protocol === "http:" || location.protocol === "https:");
  const url = new URL("/api/speech/stream", local ? location.origin : bookserOrigin);
  url.protocol = url.protocol === "http:" ? "ws:" : "wss:";
  return url.href;
}

/** Optional live hints only. Each instance owns a one-shot socket, with no reconnect or replay. */
export class ReadingStream {
  private socket?: WebSocket;
  private timeout?: number;
  private stopped = false;
  /** Only an authenticated connection that was actually live may be
   * replaced by the capture. Failed logins and timeouts never retry. */
  get disconnected() { return this.stopped && this.ready; }
  private helloSent = false;
  private ready = false;
  private input: Float32Array;
  private filled = 0;
  private pending: ArrayBuffer[] = [];
  private captured = 0;
  private lastPush?: number;
  private skipped = 0;
  private lastSeq = 0;
  private lastFinal = false;
  private readonly blockMs: number;
  private frameMs = 40;
  private half?: ArrayBuffer;
  private readonly timestamps: Float64Array;

  constructor(private language: Language, private rate: number,
    private onResult: (text: string, final: boolean, seconds: number) => void) {
    // Count capture blocks from the first sample, even before the socket
    // opens. A server without short frames receives pairs on that clock.
    this.blockMs = (language === "ru" || language === "kk") && Number.isInteger(rate / 50) ? 20 : 40;
    this.timestamps = new Float64Array(MAX_LAG_MS / this.blockMs + 1);
    this.input = new Float32Array(Math.round(rate * this.blockMs / 1000));
  }

  start(): void {
    if (this.socket || this.stopped || !this.input.length) return;
    try {
      const socket = this.socket = new WebSocket(endpoint());
      this.timeout = window.setTimeout(() => this.stop(), 3000);
      socket.onclose = socket.onerror = () => this.stop();
      socket.onopen = async () => {
        if (this.stopped) return;
        try {
          const token = LOCAL_DATA ? await sessionKey() : await auth.currentUser?.getIdToken();
          if (this.stopped) return;
          if (!token && (!LOCAL_DATA || isNativeApp)) return this.stop();
          socket.send(JSON.stringify({ language: this.language,
            ...(this.blockMs === 20 && { frameMs: 20 }), ...(token ? { token } : {}) }));
          this.helloSent = true;
        } catch { this.stop(); }
      };
      socket.onmessage = ({ data }) => {
        if (this.stopped) return;
        try {
          if (typeof data !== "string" || data.length > 8192) return this.stop();
          const message = JSON.parse(data);
          if (!this.ready) {
            if (!this.helloSent || message?.ready !== true) return this.stop();
            const first = this.captured - this.pending.length + 1;
            if (this.pending.length && this.expired(first)) return this.stop();
            window.clearTimeout(this.timeout);
            if (message.frameMs === 20 && this.blockMs === 20) this.frameMs = 20;
            this.ready = true;
            this.skipped = this.captured - this.pending.length;
            for (const frame of this.pending) this.send(frame);
            this.pending = [];
            return;
          }
          const { text, final, seq } = message;
          if (typeof text !== "string" || typeof final !== "boolean" || !Number.isSafeInteger(seq) ||
              seq < 1 || seq < this.lastSeq || (seq === this.lastSeq && (!final || this.lastFinal))) return;
          const frame = this.skipped + seq * (this.frameMs / this.blockMs);
          if (frame > this.captured || this.expired(frame)) return;
          // Silence heartbeats do not repeat evidence. A withdrawn partial
          // explicitly clears the remaining unpainted steps.
          if (!final && !text.trim() && message.retracted !== true) return;
          this.lastSeq = seq;
          this.lastFinal = final;
          this.onResult(text.trim(), final, frame * this.blockMs / 1000);
        } catch { this.stop(); }
      };
    } catch { this.stop(); }
  }

  private expired(frame: number) {
    return (this.captured - frame) * this.blockMs > MAX_LAG_MS ||
      performance.now() - this.timestamps[frame % this.timestamps.length] > MAX_LAG_MS;
  }

  push(samples: Float32Array): void {
    if (!this.socket || this.stopped) return;
    const now = performance.now();
    if (this.lastPush !== undefined && now - this.lastPush > MAX_LAG_MS) return this.stop();
    this.lastPush = now;
    // Worklet callbacks are normally 8 ms. Don't replay a suspended tab's backlog.
    if (this.ready && samples.length > this.input.length * (PRE_ROLL_MS / this.blockMs)) return this.stop();
    for (let i = 0; i < samples.length && !this.stopped;) {
      const n = Math.min(this.input.length - this.filled, samples.length - i);
      this.input.set(samples.subarray(i, i + n), this.filled);
      i += n;
      this.filled += n;
      if (this.filled < this.input.length) continue;
      this.filled = 0;
      const pcm = toPcm16(this.input, this.rate);
      if (pcm.byteLength !== this.blockMs * BYTES_PER_MS) return this.stop();
      const bytes = new ArrayBuffer(pcm.byteLength);
      const view = new DataView(bytes);
      for (let j = 0; j < pcm.length; j++) view.setInt16(j * 2, pcm[j], true);
      this.timestamps[++this.captured % this.timestamps.length] = now;
      if (this.ready) this.send(bytes);
      else {
        this.pending.push(bytes);
        if (this.pending.length * this.blockMs > PRE_ROLL_MS) this.pending.shift();
      }
    }
  }

  private send(frame: ArrayBuffer) {
    if (this.stopped) return;
    if (this.frameMs !== this.blockMs) {
      if (!this.half) { this.half = frame; return; }
      const pair = new Uint8Array(this.frameMs * BYTES_PER_MS);
      pair.set(new Uint8Array(this.half));
      pair.set(new Uint8Array(frame), this.half.byteLength);
      this.half = undefined;
      frame = pair.buffer;
    }
    const socket = this.socket;
    if (!socket || socket.readyState !== WebSocket.OPEN || socket.bufferedAmount >= PRE_ROLL_MS * BYTES_PER_MS) {
      return this.stop();
    }
    try { socket.send(frame); } catch { this.stop(); }
  }

  stop(): void {
    if (this.stopped) return;
    this.stopped = true;
    window.clearTimeout(this.timeout);
    this.input.fill(0);
    this.half = undefined;
    this.pending = [];
    const socket = this.socket;
    this.socket = undefined;
    if (!socket) return;
    socket.onclose = socket.onerror = socket.onopen = socket.onmessage = null;
    try { socket.close(); } catch { /* Optional stream is already gone. */ }
  }
}
