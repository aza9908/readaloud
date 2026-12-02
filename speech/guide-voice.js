const { spawn } = require("node:child_process");
const path = require("node:path");
const { existsSync, readFileSync } = require("node:fs");

const releaseVoices = path.join(__dirname, "guide-voices");
const voices = process.env.BOOKSER_GUIDE_VOICES ||
  (existsSync(releaseVoices) ? releaseVoices : "/opt/bookser-speech/guide-voices");

async function synthesizeVoice(language, text, slow, signal) {
  if (!["ru", "kk", "en"].includes(language)) throw new Error("Unknown voice");
  signal?.throwIfAborted();
  const model = path.join(voices, language, "voice.onnx");
  const config = JSON.parse(readFileSync(model + ".json", "utf8"));
  const rate = config.audio.sample_rate;
  if (![16000, 22050, 24000, 44100].includes(rate)) throw new Error("Unrecognized sample rate");
  const expressive = language === "ru" || language === "kk";
  const speaker = language === "kk" ? config.speaker_id_map?.ISSAI_KazakhTTS2_F3 : undefined;
  const speed = language === "ru" ? (slow ? "1.25" : "1.11") :
    language === "kk" ? (slow ? "1.15" : "1.02") : (slow ? "1.16" : "1.01");
  const presence = expressive ? "equalizer=f=2750:width_type=o:width=1.25:g=2.25," +
    "acompressor=threshold=0.15:ratio=1.8:attack=12:release=91:makeup=1.6," : "";
  const filter = "aresample=24000,highpass=f=75," + presence + "alimiter=limit=0.86:level=false:latency=true";
  const voice = spawn(process.env.BOOKSER_GUIDE_PIPER || path.join(voices, "piper", "piper"), [
    "--model", model, "--length_scale", speed, "--sentence_silence", expressive ? "0.21" : "0.17",
    ...(Number.isInteger(speaker) ? ["--speaker", String(speaker)] : []),
    ...(expressive ? ["--noise_scale", "0.56", "--noise_w", "0.64"] : []), "--output_raw",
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
    voice.stdin.end(text.replace(/\s+/gu, " ").trim() + "\n");
  });
}

module.exports = { synthesizeVoice };
