const { spawn } = require("node:child_process");
const path = require("node:path");
const { existsSync, readFileSync } = require("node:fs");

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
  // Male voices for ru/kk keep their natural pitch: a lift makes a male voice sound cartoonish.
  if (language === "ru") return { speed: "0.98", pause: "0.18", noise: "0.6", rhythm: "0.78", pitch: 1 };
  if (language === "kk") return { speed: "1.0", pause: "0.18", noise: "0.6", rhythm: "0.78", pitch: 1 };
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

async function synthesizeVoice(language, text, slow, signal) {
  if (!["ru", "kk", "en"].includes(language)) throw new Error("Unknown voice");
  signal?.throwIfAborted();
  const model = path.join(voices, language, "voice.onnx");
  const config = JSON.parse(readFileSync(model + ".json", "utf8"));
  const rate = config.audio.sample_rate;
  if (![16000, 22050, 24000, 44100].includes(rate)) throw new Error("Unrecognized sample rate");
  const expressive = language === "ru" || language === "kk";
  // Kazakh: the clearest male ISSAI speaker (M2 scored best in the round-trip eval), F3 as fallback.
  const map = config.speaker_id_map ?? {};
  const speaker = language === "kk" ? (map[Object.keys(map).find((name) => /_M2$/.test(name))] ?? map.ISSAI_KazakhTTS2_F3) : undefined;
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

module.exports = { synthesizeVoice, voiceStyle, speakable };
