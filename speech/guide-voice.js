const { spawn } = require("node:child_process");
const path = require("node:path");
const { existsSync, readFileSync, mkdirSync, writeFileSync, renameSync } = require("node:fs");
const { createHash } = require("node:crypto");

const releaseVoices = path.join(__dirname, "guide-voices");
const voices = process.env.BOOKSER_GUIDE_VOICES ||
  (existsSync(releaseVoices) ? releaseVoices : "/opt/bookser-speech/guide-voices");

/**
 * How Shyraq sounds. He is a small, bright flame: brisk, ringing and sure of himself, not a
 * slow narrator. Normal speech runs at natural tempo with lively intonation (noise_scale) and
 * rhythm (noise_w) and a slightly raised pitch; "slow" is for teaching a word and stays slow
 * and clear, without the pitch lift.
 */
function voiceStyle(language, slow) {
  if (slow) return { speed: language === "ru" ? "1.25" : language === "kk" ? "1.15" : "1.16", pause: "0.24", noise: "0.5", rhythm: "0.6", pitch: 1 };
  // Female voices, clear and unhurried: lower noise keeps every syllable distinct.
  if (language === "ru") return { speed: "0.98", pause: "0.18", noise: "0.6", rhythm: "0.78", pitch: 1.03 };
  if (language === "kk") return { speed: "1.0", pause: "0.18", noise: "0.6", rhythm: "0.78", pitch: 1.03 };
  return { speed: "0.97", pause: "0.15", noise: "0.667", rhythm: "0.8", pitch: 1.04 };
}

// The Russian voice has no Kazakh letters ("Шырақ" would be read with a gap), so fold them
// to their Russian sounds; Kazakh and English text pass through unchanged.
const KAZAKH_TO_RUSSIAN = { ә: "а", ғ: "г", қ: "к", ң: "н", ө: "о", ұ: "у", ү: "у", һ: "х", і: "и" };
function speakable(language, text) {
  const clean = text.replace(/\s+/gu, " ").trim();
  if (language !== "ru") return clean;
  return clean.replace(/[әғқңөұүһі]/giu, (letter) => {
    const plain = KAZAKH_TO_RUSSIAN[letter.toLowerCase()];
    return letter === letter.toLowerCase() ? plain : plain.toUpperCase();
  });
}

/**
 * Shyraq's one voice. With ELEVENLABS_API_KEY set, every line is spoken by the same ElevenLabs
 * voice as the recorded clips, so book pages and tricky words sound exactly like the intro.
 * Each distinct text is synthesised once and kept on disk; Piper is the fallback.
 */
const ELEVEN_VOICE = process.env.BOOKSER_ELEVEN_VOICE || "Gvt0qzlFKLLx6pLJkZoi"; // Vexa
const ELEVEN_MODEL = process.env.BOOKSER_ELEVEN_MODEL || "eleven_v3";
const voiceCache = process.env.BOOKSER_VOICE_CACHE || "/var/lib/bookser-speech/voice-cache";
// Respellings so the voice says names the way we say them.
const SAY_AS = { ru: [[/Буксер/gu, "Буксэр"], [/Шырақ/gu, "Шырак"]], kk: [], en: [[/Shyraq/gu, "Shuh-rahk"], [/Bookser/gu, "Book-ser"]] };

function cacheKey(language, text, slow) {
  return createHash("sha256").update([ELEVEN_VOICE, ELEVEN_MODEL, language, slow ? "slow" : "normal", text].join("\u0000")).digest("hex");
}

async function elevenVoice(language, text, slow, signal) {
  const key = process.env.ELEVENLABS_API_KEY;
  if (!key) return undefined;
  const clean = text.replace(/\s+/gu, " ").trim();
  if (!clean || clean.length > 1200) return undefined;
  const file = path.join(voiceCache, language, cacheKey(language, clean, slow) + ".mp3");
  try { return readFileSync(file); } catch { /* Not spoken yet. */ }
  const said = SAY_AS[language].reduce((line, [pattern, spoken]) => line.replace(pattern, spoken), clean);
  const timeout = AbortSignal.timeout(15000);
  const response = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${ELEVEN_VOICE}?output_format=mp3_44100_64`, {
    method: "POST",
    headers: { "xi-api-key": key, "content-type": "application/json", accept: "audio/mpeg" },
    body: JSON.stringify({ text: said, model_id: ELEVEN_MODEL, ...(slow ? { voice_settings: { speed: 0.8 } } : {}) }),
    signal: signal && AbortSignal.any ? AbortSignal.any([signal, timeout]) : timeout,
  });
  if (!response.ok) throw new Error("ElevenLabs " + response.status);
  const audio = Buffer.from(await response.arrayBuffer());
  if (audio.length < 400 || audio.length > 1500000) throw new Error("ElevenLabs audio size");
  try {
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file + ".part", audio);
    renameSync(file + ".part", file);
  } catch { /* Cache is a saving, not a requirement. */ }
  return audio;
}

async function synthesizeVoice(language, text, slow, signal) {
  if (!["ru", "kk", "en"].includes(language)) throw new Error("Unknown voice");
  try {
    const audio = await elevenVoice(language, text, slow, signal);
    if (audio) return audio;
  } catch (error) {
    if (signal?.aborted) throw error;
    console.warn("Shyraq voice: ElevenLabs unavailable, using Piper:", error.message);
  }
  return piperVoice(language, text, slow, signal);
}

async function piperVoice(language, text, slow, signal) {
  signal?.throwIfAborted();
  const model = path.join(voices, language, "voice.onnx");
  const config = JSON.parse(readFileSync(model + ".json", "utf8"));
  const rate = config.audio.sample_rate;
  if (![16000, 22050, 24000, 44100].includes(rate)) throw new Error("Unrecognized sample rate");
  const expressive = language === "ru" || language === "kk";
  // Kazakh: the female ISSAI speaker F3, the voice Shyraq has in every language.
  const speaker = language === "kk" ? config.speaker_id_map?.ISSAI_KazakhTTS2_F3 : undefined;
  const style = voiceStyle(language, slow);
  // Pitch up without changing tempo: resample faster, then stretch back. Keeps phonemes intact.
  const lift = style.pitch !== 1
    ? `asetrate=${Math.round(rate * style.pitch)},aresample=${rate},atempo=${(1 / style.pitch).toFixed(4)},` : "";
  const presence = expressive ? "equalizer=f=3000:width_type=o:width=1.2:g=3," +
    "highshelf=f=6500:g=2," +
    "acompressor=threshold=0.12:ratio=2.2:attack=8:release=80:makeup=1.8," : "";
  const filter = lift + "aresample=24000,highpass=f=80," + presence + "alimiter=limit=0.89:level=false:latency=true";
  const voice = spawn(process.env.BOOKSER_GUIDE_PIPER || path.join(voices, "piper", "piper"), [
    "--model", model, "--length_scale", style.speed, "--sentence_silence", style.pause,
    ...(Number.isInteger(speaker) ? ["--speaker", String(speaker)] : []),
    "--noise_scale", style.noise, "--noise_w", style.rhythm, "--output_raw",
  ], { stdio: ["pipe", "pipe", "ignore"], env: { ...process.env, OMP_NUM_THREADS: "1" } });
  const encode = spawn(process.env.BOOKSER_FFMPEG || "ffmpeg", [
    "-nostdin", "-hide_banner", "-v", "error", "-threads", "1",
    "-f", "s16le", "-ar", String(rate), "-ac", "1", "-i", "pipe:0",
    "-af", filter,
    "-c:a", "libmp3lame", "-b:a", expressive ? "64k" : "48k", "-f", "mp3", "pipe:1",
  ], { stdio: ["pipe", "pipe", "ignore"] });
  return new Promise((resolve, reject) => {
    const chunks = [];
    let bytes = 0, voiceCode, encodeCode, settled = false;
    const done = () => {
      clearTimeout(timeout);
      signal?.removeEventListener("abort", unavailable);
    };
    const unavailable = () => {
      if (settled) return;
      settled = true;
      done();
      voice.kill("SIGKILL");
      encode.kill("SIGKILL");
      reject(new Error("Guide audio unavailable"));
    };
    const finish = () => {
      if (settled || voiceCode === undefined || encodeCode === undefined) return;
      if (voiceCode !== 0 || encodeCode !== 0 || bytes < 120) { unavailable(); return; }
      settled = true;
      done();
      resolve(Buffer.concat(chunks));
    };
    const timeout = setTimeout(unavailable, 16000);
    signal?.addEventListener("abort", unavailable, { once: true });
    voice.once("error", unavailable);
    encode.once("error", unavailable);
    voice.stdin.on("error", unavailable);
    encode.stdin.on("error", unavailable);
    voice.stdout.pipe(encode.stdin);
    voice.once("close", code => {
      voiceCode = code;
      if (code !== 0) unavailable();
      else finish();
    });
    encode.stdout.on("data", buffer => {
      bytes += buffer.length;
      if (bytes > 1500000) unavailable();
      else chunks.push(buffer);
    });
    encode.once("close", code => {
      encodeCode = code;
      if (code !== 0) unavailable();
      else finish();
    });
    voice.stdin.end(speakable(language, text) + "\n");
  });
}

module.exports = { synthesizeVoice, voiceStyle, speakable, cacheKey, SAY_AS };
