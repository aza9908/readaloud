// Builds a reading benchmark from Bookser's own children's books: each sentence is spoken
// (1) word by word, every word fully articulated, with child-like pauses of 0.35-1.1 s, and
// (2) fluently. The word-by-word recordings carry the exact time each word ends.
// Usage: node speech/evaluation/tts-reading.mjs ru|kk|en OUT_DIR [SENTENCES]
// Needs PIPER (binary) and VOICES (dir with ru_RU-ruslan-medium / kk_KZ-issai-high / en_US-lessac-medium .onnx).
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

const [language, out, countArg] = process.argv.slice(2);
const count = Number(countArg ?? 24);
const RATE = 16000;
const voice = { ru: "ru_RU-ruslan-medium", kk: "kk_KZ-issai-high", en: "en_US-lessac-medium" }[language];
const model = join(process.env.VOICES, voice + ".onnx");
const config = JSON.parse(readFileSync(model + ".json", "utf8"));
const source = config.audio.sample_rate;
mkdirSync(out, { recursive: true });

let seed = 11;
const random = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };

function speak(text, speaker) {
  const args = ["--model", model, "--output_raw", "--length_scale", "1.05", ...(speaker === undefined ? [] : ["--speaker", String(speaker)])];
  const run = spawnSync(process.env.PIPER, args, { input: text + "\n", maxBuffer: 64 << 20 });
  if (run.status !== 0) throw new Error("piper failed: " + run.stderr);
  const pcm = run.stdout;
  const raw = new Float32Array(pcm.length / 2);
  for (let i = 0; i < raw.length; i++) raw[i] = pcm.readInt16LE(i * 2) / 32768;
  // Resample to 16 kHz (linear) and trim leading/trailing silence.
  const length = Math.floor(raw.length * RATE / source);
  const audio = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    const x = i * source / RATE, k = Math.floor(x), f = x - k;
    audio[i] = (raw[k] ?? 0) * (1 - f) + (raw[k + 1] ?? 0) * f;
  }
  let first = 0, last = audio.length - 1;
  while (first < last && Math.abs(audio[first]) < 0.01) first++;
  while (last > first && Math.abs(audio[last]) < 0.01) last--;
  return audio.subarray(Math.max(0, first - 160), Math.min(audio.length, last + 160));
}

function save(name, parts) {
  const total = parts.reduce((n, p) => n + p.length, 0);
  const buffer = Buffer.alloc(total * 2);
  let at = 0;
  for (const part of parts) for (const sample of part) buffer.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(sample * 32767))), 2 * at++);
  writeFileSync(join(out, name + ".s16"), buffer);
}

const books = JSON.parse(readFileSync(new URL("../../seed/books.full.json", import.meta.url), "utf8")).filter(b => b.language === language);
const sentences = [];
for (const book of books) for (const sentence of book.text.split(/(?<=[.!?…])\s+/u)) {
  const n = sentence.split(/\s+/).filter(w => /[\p{L}]/u.test(w)).length;
  if (n >= 4 && n <= 12) sentences.push(sentence.trim());
}
const picked = sentences.filter((_, i) => i % Math.max(1, Math.floor(sentences.length / count)) === 0).slice(0, count);
const speakers = language === "kk" ? [config.speaker_id_map?.ISSAI_KazakhTTS2_F3 ?? 2, config.speaker_id_map?.ISSAI_KazakhTTS2_M1_Iseke ?? 1] : [undefined];
const manifest = [];
// Each word on its own as well: a 5-7 year old reads word by word, so a model must recognise a
// single word said alone, not only fluent sentences.
const isolated = [];
picked.forEach((sentence, s) => {
  // A sentence the voice cannot phonemise is left out (logged), so one odd word cannot stop the benchmark.
  try { build(sentence, s); } catch (error) { console.log(`skipped sentence ${s} «${sentence}»: ${String(error.message).split("\n")[0]}`); }
});
function build(sentence, s) {
  const speaker = speakers[s % speakers.length];
  const words = sentence.split(/\s+/).filter(Boolean);
  const lead = new Float32Array(Math.round(RATE * 0.5));
  const parts = [lead], ends = [], clips = [];
  let at = lead.length;
  for (const word of words) {
    const clean = word.replace(/^[«"„(—–-]+|[»"“).,!?…:;—–-]+$/gu, "");
    if (!/[\p{L}\p{N}]/u.test(clean)) continue;
    const audio = speak(clean, speaker);
    parts.push(audio); at += audio.length; ends.push(at / RATE);
    const name = `iso-${s}-${isolated.length + clips.length}`;
    save(name, [new Float32Array(RATE * 0.3), audio, new Float32Array(RATE * 0.3)]);
    clips.push({ path: name, reference: clean });
    const pause = new Float32Array(Math.round(RATE * (0.35 + 0.75 * random())));
    parts.push(pause); at += pause.length;
  }
  const fluent = speak(sentence, speaker);
  save(`word-${s}`, parts);
  manifest.push({ path: `word-${s}`, reference: sentence, pacing: "word", ends });
  save(`fluent-${s}`, [lead, fluent, new Float32Array(RATE)]);
  manifest.push({ path: `fluent-${s}`, reference: sentence, pacing: "fluent" });
  isolated.push(...clips);
}
writeFileSync(join(out, "manifest.json"), JSON.stringify(manifest, null, 1));
writeFileSync(join(out, "isolated.json"), JSON.stringify(isolated, null, 1));
console.log(`built ${manifest.length} ${language} recordings from ${picked.length} sentences`);
