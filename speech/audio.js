const { spawn } = require("node:child_process");
const { HttpsError } = require("firebase-functions/v2/https");

const SAMPLE_RATE = 16000;
const MAX_SECONDS = 30;
const MAX_BYTES = 2 * 1024 * 1024;
const demuxers = new Map([
  ["audio/webm", "matroska"], ["audio/mp4", "mov"], ["audio/ogg", "ogg"],
  ["audio/wav", "wav"], ["audio/x-wav", "wav"],
]);
const invalidAudio = () => new HttpsError("invalid-argument", "Send a short, valid audio recording.");

function readAudio(data) {
  const mime = typeof data.mimeType === "string" ? data.mimeType.split(";")[0].trim().toLowerCase() : "";
  const format = demuxers.get(mime);
  const encoded = data.audioBase64;
  if (!format || typeof encoded !== "string" || !encoded.length || encoded.length > 4 * Math.ceil(MAX_BYTES / 3)) {
    throw invalidAudio();
  }
  const bytes = Buffer.from(encoded, "base64");
  if (!bytes.length || bytes.length > MAX_BYTES || bytes.toString("base64") !== encoded) throw invalidAudio();
  return { bytes, format };
}

/**
 * The reading client sends plain 16 kHz mono 16-bit WAV several times a second. Read it directly
 * instead of starting ffmpeg for every request; anything else still goes through ffmpeg.
 */
function plainWave(bytes, maxSeconds) {
  if (bytes.length < 44 || bytes.toString("ascii", 0, 4) !== "RIFF" || bytes.toString("ascii", 8, 12) !== "WAVE") return undefined;
  let at = 12, fmt, data;
  while (at + 8 <= bytes.length) {
    const id = bytes.toString("ascii", at, at + 4), size = bytes.readUInt32LE(at + 4);
    if (id === "fmt ") fmt = at + 8;
    if (id === "data") { data = { start: at + 8, size: Math.min(size, bytes.length - at - 8) }; break; }
    at += 8 + size + (size & 1);
  }
  if (!fmt || !data) return undefined;
  if (bytes.readUInt16LE(fmt) !== 1 || bytes.readUInt16LE(fmt + 2) !== 1 ||
      bytes.readUInt32LE(fmt + 4) !== SAMPLE_RATE || bytes.readUInt16LE(fmt + 14) !== 16) return undefined;
  const count = Math.floor(data.size / 2);
  if (!count || count > maxSeconds * SAMPLE_RATE) return undefined;
  const samples = new Float32Array(count);
  for (let i = 0; i < count; i++) samples[i] = bytes.readInt16LE(data.start + i * 2) / 32768;
  return samples;
}

function decodeAudio({ bytes, format }, maxSeconds = MAX_SECONDS) {
  if (format === "wav") {
    const samples = plainWave(bytes, maxSeconds);
    if (samples) return Promise.resolve(samples);
  }
  return new Promise((resolve, reject) => {
    const proc = spawn(process.env.BOOKSER_FFMPEG || "ffmpeg", [
      "-nostdin", "-v", "error", "-protocol_whitelist", "pipe", "-threads", "1",
      "-f", format, "-i", "pipe:0", "-map", "0:a:0", "-t", String(maxSeconds + 0.1),
      "-ac", "1", "-ar", String(SAMPLE_RATE), "-f", "s16le", "pipe:1",
    ], { stdio: ["pipe", "pipe", "ignore"] });
    const chunks = [];
    let size = 0;
    const timer = setTimeout(() => { proc.kill("SIGKILL"); reject(invalidAudio()); }, 8000);
    proc.once("error", () => {
      clearTimeout(timer);
      reject(new HttpsError("unavailable", "Audio decoding is unavailable."));
    });
    proc.stdin.on("error", () => {}); // The decoder can close stdin early on invalid input.
    proc.stdout.on("data", (chunk) => {
      size += chunk.length;
      if (size > maxSeconds * SAMPLE_RATE * 2) {
        proc.kill("SIGKILL");
        reject(invalidAudio());
      } else {
        chunks.push(chunk);
      }
    });
    proc.once("close", (code) => {
      clearTimeout(timer);
      if (code !== 0 || !size || size % 2) return reject(invalidAudio());
      const pcm = Buffer.concat(chunks);
      const samples = new Float32Array(pcm.length / 2);
      for (let i = 0; i < samples.length; i++) samples[i] = pcm.readInt16LE(i * 2) / 32768;
      resolve(samples);
    });
    proc.stdin.end(bytes);
  });
}

module.exports = { readAudio, decodeAudio, SAMPLE_RATE };
