const { spawn } = require("node:child_process");
const path = require("node:path");
const os = require("node:os");
const { existsSync, readFileSync, mkdirSync, writeFileSync, renameSync, mkdtempSync, rmSync } = require("node:fs");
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
  // The stress mark (U+0301) is for ElevenLabs; Piper would read it as a pause or drop the letter.
  const clean = text.replace(/\u0301/gu, "").replace(/\s+/gu, " ").trim();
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
// A native female speaker per language: an English voice reading Russian or Kazakh carried an
// English accent and wrong stress. Russian uses Multilingual v2, which places Russian stress best.
const SHYRAQ_VOICES = {
  ru: { voice: process.env.BOOKSER_ELEVEN_VOICE_RU || "GN4wbsbejSnGSa1AzjH5", model: "eleven_multilingual_v2" }, // Ekaterina
  kk: { voice: process.env.BOOKSER_ELEVEN_VOICE_KK || "biokABXKofsvZPlKbROC", model: "eleven_v3" },              // Azhar
  en: { voice: process.env.BOOKSER_ELEVEN_VOICE_EN || "Gvt0qzlFKLLx6pLJkZoi", model: "eleven_v3" },              // Vexa
};
const voiceCache = process.env.BOOKSER_VOICE_CACHE || "/var/lib/bookser-speech/voice-cache";
// Respellings so the voice says names the way we say them.
// «Бу́ксер»: stress on the first syllable and a soft «е» (a plain «Буксер» came out as «Буксиор»,
// «Буксэр» sounded hard).
const SAY_AS = { ru: [[/Буксер/gu, "Бу\u0301ксер"], [/Шырақ/gu, "Шырак"]], kk: [], en: [[/Shyraq/gu, "Shuh-rahk"], [/Bookser/gu, "Book-ser"]] };

/**
 * Teaching speed. Pilot testers found warm-up words too fast. Where the model takes a speed
 * (Multilingual v2, Russian) it is asked for SLOW_SPEED; eleven_v3 (Kazakh, English) has no speed
 * setting, so its normal audio is slowed here with ffmpeg's atempo, which keeps the pitch.
 */
const SLOW_SPEED = 0.75;
const SLOW_TEMPO = 0.8;
/** Quiet between syllables when a word is said syllable by syllable. */
const SYLLABLE_GAP = 0.25;
const speedSupported = model => model !== "eleven_v3";

/**
 * mode: false/"normal", true/"slow", or "syllables". The speed is part of the key, so changing it
 * never serves audio made at the old speed.
 */
function cacheKey(language, text, mode) {
  const { voice, model } = SHYRAQ_VOICES[language];
  const kind = mode === true || mode === "slow" ? (speedSupported(model) ? `slow-${SLOW_SPEED}` : `slow-atempo-${SLOW_TEMPO}`)
    : mode === "syllables" ? `syllables-${SYLLABLE_GAP}` : "normal";
  return createHash("sha256").update([voice, model, language, kind, text].join("\u0000")).digest("hex");
}

/** Request body for ElevenLabs: the language is stated so the voice never guesses it. */
function elevenRequest(language, text, slow) {
  const { model } = SHYRAQ_VOICES[language];
  return {
    text, model_id: model,
    // Multilingual v2 reads the language from the text; v3 takes it explicitly.
    ...(model === "eleven_v3" ? { language_code: language } : {}),
    ...(slow && speedSupported(model) ? { voice_settings: { speed: SLOW_SPEED } } : {}),
  };
}

function remember(file, audio) {
  try {
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file + ".part", audio);
    renameSync(file + ".part", file);
  } catch { /* Cache is a saving, not a requirement. */ }
}

/** Run ffmpeg with `input` on stdin (or none), resolve with its mp3 output. */
function ffmpeg(args, input, signal) {
  signal?.throwIfAborted();
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.BOOKSER_FFMPEG || "ffmpeg", ["-nostdin", "-hide_banner", "-v", "error", "-threads", "1", ...args],
      { stdio: [input ? "pipe" : "ignore", "pipe", "ignore"] });
    const chunks = [];
    let bytes = 0, settled = false;
    const fail = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", fail);
      child.kill("SIGKILL");
      reject(new Error("Guide audio unavailable"));
    };
    const timer = setTimeout(fail, 15000);
    signal?.addEventListener("abort", fail, { once: true });
    child.once("error", fail);
    child.stdout.on("data", buffer => { bytes += buffer.length; if (bytes > 3000000) fail(); else chunks.push(buffer); });
    child.once("close", code => {
      if (settled) return;
      if (code !== 0 || bytes < 120) { fail(); return; }
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", fail);
      resolve(Buffer.concat(chunks));
    });
    if (input) { child.stdin.on("error", fail); child.stdin.end(input); }
  });
}

const MP3_OUT = ["-c:a", "libmp3lame", "-b:a", "64k", "-f", "mp3", "pipe:1"];

/** The same audio slower, pitch kept (eleven_v3 has no speed setting). */
function slowDown(audio, signal, tempo = SLOW_TEMPO) {
  return ffmpeg(["-i", "pipe:0", "-af", `atempo=${tempo}`, ...MP3_OUT], audio, signal);
}

/**
 * ffmpeg filter that trims the silence around each of `count` clips, puts `gap` seconds of quiet
 * after every clip but the last, and joins them into one mono 24 kHz track.
 */
function syllableFilter(count, gap = SYLLABLE_GAP) {
  const trim = "silenceremove=start_periods=1:start_threshold=-50dB,areverse,silenceremove=start_periods=1:start_threshold=-50dB,areverse";
  const parts = [];
  for (let i = 0; i < count; i++) {
    parts.push(`[${i}:a]aresample=24000,aformat=sample_fmts=fltp:channel_layouts=mono,${trim}${i < count - 1 ? `,apad=pad_dur=${gap}` : ""}[s${i}]`);
  }
  const inputs = Array.from({ length: count }, (_, i) => `[s${i}]`).join("");
  return parts.join(";") + `;${inputs}concat=n=${count}:v=0:a=1[out]`;
}

/** Several mp3 clips as one, with SYLLABLE_GAP between them. */
async function joinWithGaps(clips, signal, gap = SYLLABLE_GAP) {
  if (clips.length === 1) return clips[0];
  const dir = mkdtempSync(path.join(os.tmpdir(), "bookser-syllables-"));
  try {
    const files = clips.map((clip, i) => { const file = path.join(dir, `${i}.mp3`); writeFileSync(file, clip); return file; });
    return await ffmpeg([...files.flatMap(file => ["-i", file]), "-filter_complex", syllableFilter(clips.length, gap), "-map", "[out]", ...MP3_OUT],
      null, signal);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

async function elevenVoice(language, text, slow, signal, reserve) {
  const key = process.env.ELEVENLABS_API_KEY;
  if (!key) return undefined;
  const clean = text.replace(/\s+/gu, " ").trim();
  if (!clean || clean.length > 1200) return undefined;
  const file = path.join(voiceCache, language, cacheKey(language, clean, slow) + ".mp3");
  try { return readFileSync(file); } catch { /* Not spoken yet. */ }
  if (slow && !speedSupported(SHYRAQ_VOICES[language].model)) {
    // eleven_v3: the normal line (itself cached and shared with normal speech), slowed here.
    const normal = await elevenVoice(language, clean, false, signal, reserve);
    if (!normal) return undefined;
    const slowed = await slowDown(normal, signal);
    remember(file, slowed);
    return slowed;
  }
  // A cache miss costs ElevenLabs characters. The caller's ledger decides whether this family may
  // still spend them this month; when it refuses, the line is spoken by Piper instead.
  if (reserve && !reserve(clean.length)) return undefined;
  const said = SAY_AS[language].reduce((line, [pattern, spoken]) => line.replace(pattern, spoken), clean);
  const timeout = AbortSignal.timeout(15000);
  const response = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${SHYRAQ_VOICES[language].voice}?output_format=mp3_44100_64`, {
    method: "POST",
    headers: { "xi-api-key": key, "content-type": "application/json", accept: "audio/mpeg" },
    body: JSON.stringify(elevenRequest(language, said, slow)),
    signal: signal && AbortSignal.any ? AbortSignal.any([signal, timeout]) : timeout,
  });
  if (!response.ok) throw new Error("ElevenLabs " + response.status);
  const audio = Buffer.from(await response.arrayBuffer());
  if (audio.length < 400 || audio.length > 1500000) throw new Error("ElevenLabs audio size");
  remember(file, audio);
  return audio;
}

/** One line, and whether it came from ElevenLabs (cacheable as Shyraq's voice) or Piper. */
async function voiceWithSource(language, text, slow, signal, reserve) {
  if (!["ru", "kk", "en"].includes(language)) throw new Error("Unknown voice");
  try {
    const audio = await elevenVoice(language, text, slow, signal, reserve);
    if (audio) return { audio, source: "eleven" };
  } catch (error) {
    if (signal?.aborted) throw error;
    console.warn("Shyraq voice: ElevenLabs unavailable, using Piper:", error.message);
  }
  return { audio: await piperVoice(language, text, slow, signal), source: "piper" };
}

async function synthesizeVoice(language, text, slow, signal, reserve) {
  return (await voiceWithSource(language, text, slow, signal, reserve)).audio;
}

/**
 * A word said syllable by syllable: each syllable at teaching speed, the silence around it
 * trimmed, SYLLABLE_GAP of quiet between them. Kept on disk when every syllable was Shyraq's
 * ElevenLabs voice (a Piper stand-in is not cached, so the real voice replaces it later).
 */
async function synthesizeSyllables(language, syllables, signal, reserve) {
  if (!["ru", "kk", "en"].includes(language)) throw new Error("Unknown voice");
  const parts = syllables.map(part => String(part).replace(/\s+/gu, "").trim()).filter(Boolean);
  if (!parts.length || parts.length > 12) throw new Error("Invalid syllables");
  const file = path.join(voiceCache, language, cacheKey(language, parts.join("\u00b7"), "syllables") + ".mp3");
  if (process.env.ELEVENLABS_API_KEY) try { return readFileSync(file); } catch { /* Not spoken yet. */ }
  // Three at a time: a long word should not open twelve requests at once.
  const voiced = new Array(parts.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(3, parts.length) }, async () => {
    while (next < parts.length) {
      const index = next++;
      voiced[index] = await voiceWithSource(language, parts[index], true, signal, reserve);
    }
  }));
  const audio = await joinWithGaps(voiced.map(part => part.audio), signal);
  if (voiced.every(part => part.source === "eleven")) remember(file, audio);
  return audio;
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

module.exports = { synthesizeVoice, synthesizeSyllables, voiceStyle, speakable, cacheKey, SAY_AS, SHYRAQ_VOICES, elevenRequest,
  slowDown, joinWithGaps, syllableFilter, SLOW_SPEED, SLOW_TEMPO, SYLLABLE_GAP };
