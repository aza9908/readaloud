// Round trip for Shyraq's Russian voice: every word of ru-voice-words.json is spoken the way the
// speech service speaks it (guide-voice.js elevenRequest, one request per word, the stress marks
// the app adds), the clips are joined with pauses, ElevenLabs Scribe transcribes the result, and
// roundtrip-score.js says which words were heard as something else.
//
//   ELEVENLABS_API_KEY=… node --import tsx speech/evaluation/tts-roundtrip.mjs OUT_DIR [options]
//
// Options (defaults = production):
//   --marks prod|all|none   stress marks as the app sends them, on every word, or none
//   --model ID              e.g. eleven_v3 (then language_code "ru" is sent, as for KK/EN)
//   --voice ID              another voice id
//   --normal                normal speed instead of the teaching speed (slow)
//   --warmups              the actual first three practice words of every Russian book
//   --limit N               only the first N words
//   --yes                   spend the credits (without it the script prints the estimate and stops)
//
// Clips stay in OUT_DIR, so a second run with the same options only pays for the transcription.
// What a round trip can hear: a word replaced by another word. It cannot hear a slightly reduced
// vowel that still spells the same word, and it cannot hear stress; see README.md (Shyraq's
// Russian voice) for what was measured with it.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { practicePronunciation } from "../../src/lib/practicePronunciation.ts";
import { bookStressTable } from "../../src/lib/narrationStress.ts";
import { pickTrickyWords } from "../../src/lib/trickyWords.ts";

const require = createRequire(import.meta.url);
const { elevenRequest, SHYRAQ_VOICES } = require("../guide-voice.js");
const { score, summary } = require("./roundtrip-score.js");

const [out, ...rest] = process.argv.slice(2);
if (!out) throw new Error("usage: node --import tsx speech/evaluation/tts-roundtrip.mjs OUT_DIR [--warmups] [--marks prod|all|none] [--model ID] [--voice ID] [--normal] [--limit N] [--yes]");
const option = name => { const at = rest.indexOf("--" + name); return at >= 0 ? rest[at + 1] : undefined; };
const marks = option("marks") ?? "prod";
const model = option("model") ?? SHYRAQ_VOICES.ru.model;
const voice = option("voice") ?? SHYRAQ_VOICES.ru.voice;
const slow = !rest.includes("--normal");
const limit = Number(option("limit") ?? Infinity);
const key = process.env.ELEVENLABS_API_KEY;

const warmups = rest.includes("--warmups");
const entries = (warmups
  ? JSON.parse(readFileSync(new URL("../../seed/books.full.json", import.meta.url), "utf8"))
    .filter(book => book.language === "ru")
    .flatMap(book => {
      const overrides = bookStressTable(book.stress);
      return pickTrickyWords(book.pages, "ru", {}, 3).map(({ word }) => ({
        word, from: book.title, stressed: practicePronunciation(word, "ru", overrides).spoken,
      }));
    })
  : JSON.parse(readFileSync(new URL("./ru-voice-words.json", import.meta.url), "utf8"))).slice(0, limit);
const sent = entry => marks === "none" ? entry.word : marks === "all" || warmups ? entry.stressed
  : practicePronunciation(entry.word, "ru").spoken;

function body(text) {
  const request = elevenRequest("ru", text, slow);
  request.model_id = model;
  if (model === "eleven_v3") {
    request.language_code = "ru";
    delete request.voice_settings; // eleven_v3 takes no speed; the service slows its audio with ffmpeg
  }
  return request;
}

const characters = entries.reduce((sum, entry) => sum + body(sent(entry)).text.length, 0);
console.log(`${entries.length} words, ${characters} characters of TTS (${model}, ${slow ? "slow" : "normal"}, marks: ${marks}),` +
  ` about ${Math.round(entries.length * 1.3)} s of audio to transcribe.`);
if (!rest.includes("--yes")) { console.log("Estimate only. Add --yes to spend the credits."); process.exit(0); }
if (!key) throw new Error("Set ELEVENLABS_API_KEY");

mkdirSync(out, { recursive: true });
const tag = [model, voice, slow ? "slow" : "normal", marks, warmups ? "books" : "sample"].join("-");
const clips = [];
for (const [index, entry] of entries.entries()) {
  const payload = JSON.stringify(body(sent(entry)));
  const keyHash = createHash("sha256").update(payload).digest("hex").slice(0, 16);
  const file = join(out, `${tag}-${String(index).padStart(3, "0")}-${keyHash}.mp3`);
  if (!existsSync(file)) {
    const response = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voice}?output_format=mp3_44100_64`, {
      method: "POST", headers: { "xi-api-key": key, "content-type": "application/json", accept: "audio/mpeg" },
      body: payload, signal: AbortSignal.timeout(30000),
    });
    if (!response.ok) throw new Error(`ElevenLabs ${response.status} for ${entry.word}`);
    writeFileSync(file, Buffer.from(await response.arrayBuffer()));
  }
  clips.push(file);
}

// One file, 0.6 s of quiet after every word, so the transcript keeps the words apart.
const joined = join(out, `${tag}-all.mp3`);
const inputs = clips.flatMap(file => ["-i", file]);
const filter = clips.map((_, i) => `[${i}:a]aresample=24000,aformat=channel_layouts=mono,apad=pad_dur=0.6[a${i}]`).join(";") +
  ";" + clips.map((_, i) => `[a${i}]`).join("") + `concat=n=${clips.length}:v=0:a=1[out]`;
const ffmpeg = spawnSync(process.env.BOOKSER_FFMPEG || "ffmpeg", ["-v", "error", "-y", ...inputs, "-filter_complex", filter, "-map", "[out]", "-b:a", "64k", joined]);
if (ffmpeg.status !== 0) throw new Error("ffmpeg could not join the clips: " + ffmpeg.stderr);

const form = new FormData();
form.append("model_id", "scribe_v1");
form.append("tag_audio_events", "false");
form.append("file", new Blob([readFileSync(joined)], { type: "audio/mpeg" }), "words.mp3");
const response = await fetch("https://api.elevenlabs.io/v1/speech-to-text", {
  method: "POST", headers: { "xi-api-key": key }, body: form, signal: AbortSignal.timeout(300000),
});
if (!response.ok) throw new Error("Scribe " + response.status);
const transcript = await response.json();

const rows = score(entries, transcript.text);
const result = { model, voice, slow, marks, language_probability: transcript.language_probability, summary: summary(rows), rows };
writeFileSync(join(out, `${tag}-report.json`), JSON.stringify(result, null, 2) + "\n");
console.log(JSON.stringify(result.summary), "language probability", transcript.language_probability);
for (const row of rows.filter(row => row.verdict !== "match")) console.log(`${row.verdict.padEnd(8)} ${row.word} → ${row.heard}`);
