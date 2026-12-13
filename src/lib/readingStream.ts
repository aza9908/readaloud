import { bookserOrigin } from "./appAddress";
import { sessionKey } from "./appSession";
import { auth } from "./firebase";
import { LOCAL_DATA } from "./localData";
import { isNativeApp } from "./platform";
import { toPcm16 } from "./recordWave";
import type { Language } from "./types";

const FRAME_MS = 40;
const FRAME_BYTES = 640 * 2;
const PRE_ROLL = 3;
const MAX_LAG = 15; // 600 ms. Late hints are less useful than the verified reader.

function endpoint() {
  const local = !isNativeApp && /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) &&
    (location.protocol === "http:" || location.protocol === "https:");
  const url = new URL("/api/speech/stream", local ? location.origin : bookserOrigin);
  url.protocol = url.protocol === "http:" ? "ws:" : "wss:";
  return url.href;
}

/** Optional live hints only. Each page/capture owns a one-shot socket, with no reconnect or replay. */
export class ReadingStream {
  private socket?: WebSocket;
  private timeout?: number;
  private stopped = false;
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
  private timestamps = new Float64Array(MAX_LAG + 1);

  constructor(private language: Language, private rate: number,
    private onResult: (text: string, final: boolean, seconds: number) => void) {
    this.input = new Float32Array(Math.round(rate * FRAME_MS / 1000));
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
          socket.send(JSON.stringify({ language: this.language, ...(token ? { token } : {}) }));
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
            this.ready = true;
            this.skipped = this.captured - this.pending.length;
            for (const frame of this.pending) this.send(frame);
            this.pending = [];
            return;
          }
          const { text, final, seq } = message;
          if (typeof text !== "string" || typeof final !== "boolean" || !Number.isSafeInteger(seq) ||
              seq < 1 || seq < this.lastSeq || (seq === this.lastSeq && (!final || this.lastFinal))) return;
          const frame = this.skipped + seq;
          if (frame > this.captured || this.expired(frame)) return;
          // Silence heartbeats do not repeat evidence. A withdrawn partial
          // explicitly clears the remaining unpainted steps.
          if (!final && !text.trim() && message.retracted !== true) return;
          this.lastSeq = seq;
          this.lastFinal = final;
          this.onResult(text.trim(), final, frame * FRAME_MS / 1000);
        } catch { this.stop(); }
      };
    } catch { this.stop(); }
  }

  private expired(frame: number) {
    return this.captured - frame > MAX_LAG ||
      performance.now() - this.timestamps[frame % this.timestamps.length] > MAX_LAG * FRAME_MS;
  }

  push(samples: Float32Array): void {
    if (!this.socket || this.stopped) return;
    const now = performance.now();
    if (this.lastPush !== undefined && now - this.lastPush > MAX_LAG * FRAME_MS) return this.stop();
    this.lastPush = now;
    // Worklet callbacks are normally 8 ms. Don't replay a suspended tab's backlog.
    if (this.ready && samples.length > this.input.length * PRE_ROLL) return this.stop();
    for (let i = 0; i < samples.length && !this.stopped;) {
      const n = Math.min(this.input.length - this.filled, samples.length - i);
      this.input.set(samples.subarray(i, i + n), this.filled);
      i += n;
      this.filled += n;
      if (this.filled < this.input.length) continue;
      this.filled = 0;
      const pcm = toPcm16(this.input, this.rate);
      if (pcm.length * 2 !== FRAME_BYTES) return this.stop();
      const bytes = new ArrayBuffer(FRAME_BYTES);
      const view = new DataView(bytes);
      for (let j = 0; j < pcm.length; j++) view.setInt16(j * 2, pcm[j], true);
      this.timestamps[++this.captured % this.timestamps.length] = now;
      if (this.ready) this.send(bytes);
      else {
        this.pending.push(bytes);
        if (this.pending.length > PRE_ROLL) this.pending.shift();
      }
    }
  }

  private send(frame: ArrayBuffer) {
    const socket = this.socket;
    if (!socket || socket.readyState !== WebSocket.OPEN || socket.bufferedAmount >= PRE_ROLL * FRAME_BYTES) {
      return this.stop();
    }
    try { socket.send(frame); } catch { this.stop(); }
  }

  stop(): void {
    if (this.stopped) return;
    this.stopped = true;
    window.clearTimeout(this.timeout);
    this.input.fill(0);
    this.pending = [];
    const socket = this.socket;
    this.socket = undefined;
    if (!socket) return;
    socket.onclose = socket.onerror = socket.onopen = socket.onmessage = null;
    try { socket.close(); } catch { /* Optional stream is already gone. */ }
  }
}
