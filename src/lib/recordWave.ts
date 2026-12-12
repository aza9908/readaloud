import type { RecordedSegment } from "./recordSegment";

const RATE = 16000;
const contextClass = () => window.AudioContext ||
  (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;

export function canRecordWave() {
  return typeof window !== "undefined" && Boolean(contextClass() && navigator.mediaDevices?.getUserMedia);
}

// Safari may require resume to be called in the same gesture that opens the microphone.
export function prepareWaveRecorder(): AudioContext | undefined {
  const Context = contextClass();
  if (!Context) return;
  try {
    const context = new Context();
    void context.resume().catch(() => {});
    return context;
  } catch { return; }
}

export async function recordWave(context: AudioContext, stream: MediaStream, seconds: number, stop: AbortSignal): Promise<RecordedSegment | null> {
  if (stop.aborted) return null;
  if (context.state !== "running") {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([context.resume(), new Promise(resolve => { timer = setTimeout(resolve, 750); })]);
    } finally { clearTimeout(timer); }
  }
  if (stop.aborted || context.state !== "running") return null;

  const input = context.createMediaStreamSource(stream);
  const node = context.createScriptProcessor(2048, 1, 1);
  const buffer = new Float32Array(Math.floor(context.sampleRate * seconds));
  const length = await new Promise<number>(resolve => {
    let used = 0;
    const finish = () => {
      clearTimeout(timer);
      stop.removeEventListener("abort", finish);
      node.onaudioprocess = null;
      input.disconnect();
      node.disconnect();
      resolve(used);
    };
    const timer = setTimeout(finish, seconds * 1000);
    stop.addEventListener("abort", finish, { once: true });
    if (stop.aborted) { finish(); return; }
    node.onaudioprocess = ({ inputBuffer }) => {
      const samples = inputBuffer.getChannelData(0).subarray(0, buffer.length - used);
      buffer.set(samples, used);
      used += samples.length;
      if (used === buffer.length) finish();
    };
    try { input.connect(node); node.connect(context.destination); }
    catch { finish(); }
  });
  if (length < context.sampleRate / 4) return null;
  return encodeWave(buffer.subarray(0, length), context.sampleRate);
}

// A mono WAV works across the browsers' different recording codec support.
export function encodeWave(buffer: Float32Array, sampleRate: number): RecordedSegment {
  const durationSec = buffer.length / sampleRate;
  const lengthAtRate = Math.floor(durationSec * RATE);
  const bytes = new Uint8Array(44 + lengthAtRate * 2);
  const wav = new DataView(bytes.buffer);
  wav.setUint32(0, 0x52494646); // RIFF
  wav.setUint32(4, bytes.length - 8, true);
  wav.setUint32(8, 0x57415645); // WAVE
  wav.setUint32(12, 0x666d7420); // fmt
  wav.setUint32(16, 16, true);
  wav.setUint16(20, 1, true);
  wav.setUint16(22, 1, true);
  wav.setUint32(24, RATE, true);
  wav.setUint32(28, RATE * 2, true);
  wav.setUint16(32, 2, true);
  wav.setUint16(34, 16, true);
  wav.setUint32(36, 0x64617461); // data
  wav.setUint32(40, lengthAtRate * 2, true);
  const ratio = sampleRate / RATE;
  for (let i = 0; i < lengthAtRate; i++) {
    const first = Math.floor(i * ratio);
    const end = Math.min(buffer.length, Math.max(first + 1, Math.floor((i + 1) * ratio)));
    let sum = 0;
    for (let j = first; j < end; j++) sum += buffer[j];
    const sample = Math.max(-1, Math.min(1, sum / (end - first)));
    wav.setInt16(44 + i * 2, Math.round(sample * (sample < 0 ? 32768 : 32767)), true);
  }
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return { base64: btoa(binary), mimeType: "audio/wav", durationSec };
}

/** 16 kHz PCM16 samples of a window (same averaging resampler as encodeWave). */
export function toPcm16(buffer: Float32Array, sampleRate: number): Int16Array {
  const length = Math.floor(buffer.length / sampleRate * RATE);
  const out = new Int16Array(length);
  const ratio = sampleRate / RATE;
  for (let i = 0; i < length; i++) {
    const first = Math.floor(i * ratio);
    const end = Math.min(buffer.length, Math.max(first + 1, Math.floor((i + 1) * ratio)));
    let sum = 0;
    for (let j = first; j < end; j++) sum += buffer[j];
    const sample = Math.max(-1, Math.min(1, sum / (end - first)));
    out[i] = Math.round(sample * (sample < 0 ? 32768 : 32767));
  }
  return out;
}

/**
 * 16 kHz PCM16 of capture-rate samples that start `offset` samples into a phrase, continuing a stream that
 * already holds `sent` 16 kHz samples of it: the averaging resampler of toPcm16, indexed from the phrase
 * start, so chunks join without a seam at any capture rate.
 */
export function streamPcm(samples: Float32Array, offset: number, sent: number, rate: number): { pcm: Int16Array; consumed: number } {
  const ratio = rate / 16000;
  const end = offset + samples.length;
  const out: number[] = [];
  for (let i = sent; ; i++) {
    const first = Math.floor(i * ratio);
    const last = Math.max(first + 1, Math.floor((i + 1) * ratio));
    if (last > end || first < offset) break;
    let sum = 0;
    for (let j = first; j < last; j++) sum += samples[j - offset];
    const sample = Math.max(-1, Math.min(1, sum / (last - first)));
    out.push(Math.round(sample * (sample < 0 ? 32768 : 32767)));
  }
  // Capture samples used, from the phrase start: the next chunk starts exactly there.
  return { pcm: Int16Array.from(out), consumed: Math.max(offset, Math.floor((sent + out.length) * ratio)) };
}

export function pcm16Base64(samples: Int16Array): string {
  const bytes = new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}
