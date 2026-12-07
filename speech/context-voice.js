// A fixed spoken word to put before a window when the session has no recent speech of its own
// (speech/context.js). Synthesised once with the server's Piper voice and kept in memory; any
// failure leaves it unavailable and the window is decoded without it.
const { spawn } = require("node:child_process");
const path = require("node:path");
const { existsSync, readFileSync } = require("node:fs");

const releaseVoices = path.join(__dirname, "guide-voices");
const voices = () => process.env.BOOKSER_GUIDE_VOICES || (existsSync(releaseVoices) ? releaseVoices : "/opt/bookser-speech/guide-voices");
// The word only has to be a word: it is removed from the answer. One Russian voice serves every
// language (the decoder is multilingual and the word is never shown).
const WORD = process.env.BOOKSER_CONTEXT_WORD || "вот";
const MAX_SECONDS = 0.7;

function toSixteen(raw, rate) {
  const length = Math.floor(raw.length * 16000 / rate);
  const out = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    const x = i * rate / 16000, k = Math.floor(x), f = x - k;
    out[i] = (raw[k] ?? 0) * (1 - f) + (raw[k + 1] ?? 0) * f;
  }
  return out;
}

function trim(samples) {
  let first = 0, last = samples.length - 1;
  while (first < last && Math.abs(samples[first]) < 0.01) first++;
  while (last > first && Math.abs(samples[last]) < 0.01) last--;
  const speech = samples.slice(Math.max(0, first - 160), Math.min(samples.length, last + 160));
  return speech.length > 16000 * MAX_SECONDS ? speech.slice(speech.length - Math.round(16000 * MAX_SECONDS)) : speech;
}

function synthesize(model = process.env.BOOKSER_CONTEXT_VOICE || path.join(voices(), "ru", "voice.onnx")) {
  return new Promise((resolve) => {
    let config;
    try { config = JSON.parse(readFileSync(model + ".json", "utf8")); } catch (error) { failure = "config: " + error.code; resolve(undefined); return; }
    const rate = config.audio?.sample_rate;
    const piper = spawn(process.env.BOOKSER_GUIDE_PIPER || process.env.PIPER || path.join(voices(), "piper", "piper"),
      ["--model", model, "--output_raw", "--length_scale", "1.0"], { stdio: ["pipe", "pipe", "pipe"], env: { ...process.env, OMP_NUM_THREADS: "1" } });
    const chunks = [];
    let errors = "";
    piper.stderr.on("data", chunk => { errors = (errors + chunk).slice(-400); });
    const timer = setTimeout(() => piper.kill("SIGKILL"), 15000);
    piper.once("error", error => { clearTimeout(timer); failure = "spawn: " + error.code; resolve(undefined); });
    piper.stdin.on("error", () => {});
    piper.stdout.on("data", chunk => chunks.push(chunk));
    piper.once("close", code => {
      clearTimeout(timer);
      const pcm = Buffer.concat(chunks);
      if (code !== 0 || !rate || pcm.length < 2000) { failure = `piper exit ${code}, ${pcm.length} bytes, rate ${rate}: ${errors}`; return resolve(undefined); }
      const raw = new Float32Array(pcm.length >> 1);
      for (let i = 0; i < raw.length; i++) raw[i] = pcm.readInt16LE(i * 2) / 32768;
      const speech = trim(toSixteen(raw, rate));
      resolve(speech.length >= 16000 * 0.15 ? speech : undefined);
    });
    piper.stdin.end(WORD + "\n");
  });
}

// Why the last synthesis failed (for the evaluation scripts; the server never logs it).
let failure;
let pending, ready;
/** The context word if it is ready; starts synthesising it on the first call. */
function contextWord() {
  if (!pending) pending = synthesize().then(samples => { ready = samples; return samples; }, () => undefined);
  return ready;
}
/** Resolves once the context word is ready (or known to be unavailable). */
function warmContextWord() { contextWord(); return pending; }

module.exports = { contextWord, warmContextWord, synthesize, lastFailure: () => failure };
