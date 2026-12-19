// Builds a fast-reading benchmark for the cursor latency harness (cursor-latency.mjs) from
// Bookser's own book sentences, three to a page, spoken by Piper:
//   joined-<pace>  every word synthesised on its own and joined with short gaps, so the exact
//                  end of every page word is known (the ground truth for "word ended → cursor moved");
//   fluent-<pace>  the whole sentence synthesised at once (natural coarticulation); word ends come
//                  from a full decode in the harness, as engine-sim.mjs does;
//   substitute / skip  the joined reading with one middle word replaced by another book word, or
//                  left out: the false-accept checks for the engine.
// Paces: fast (Piper length scale 0.85, gaps 40-100 ms) and faster (0.7, gaps 20-60 ms); the
// manifest records the words per minute each recording really has.
// Usage: node speech/evaluation/fast-reading.mjs ru|kk|en OUT_DIR [SENTENCES, default 48 = 16 pages]
// Needs PIPER (binary) and VOICES (dir with ru_RU-ruslan-medium / kk_KZ-issai-high / en_US-lessac-medium .onnx).
import { readFileSync, writeFileSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

const [language, out, countArg] = process.argv.slice(2);
const count = Number(countArg ?? 48);
const RATE = 16000;
const voice = { ru: "ru_RU-ruslan-medium", kk: "kk_KZ-issai-high", en: "en_US-lessac-medium" }[language];
const model = join(process.env.VOICES, voice + ".onnx");
const config = JSON.parse(readFileSync(model + ".json", "utf8"));
const source = config.audio.sample_rate;
const PAGE = 3;
// FAST_PACES picks paces (default fast,faster); "normal" (Piper's own pace, gaps 0.1-0.25 s) is a
// child reading at an ordinary speed. FAST_BANDS=1 takes the same number of sentences from every age
// band (6-7, 8-9, 10-11, 12-14) and records the band of each page (stuck-words.mjs reports by band).
// Beginners (word by word): "word" pauses 0.6-1.5 s between words, "alone" 2.5-3.5 s (every word said on its
// own after a long silence), "slow" the same pauses with every word stretched (Piper length scale 1.5).
// These paces make joined pages only (no fluent variant).
const allPaces = { normal: { scale: 1.0, gap: [0.1, 0.25] }, fast: { scale: 0.85, gap: [0.04, 0.1] }, faster: { scale: 0.7, gap: [0.02, 0.06] },
  word: { scale: 1.0, gap: [0.6, 1.5], joinedOnly: true }, alone: { scale: 1.0, gap: [2.5, 3.5], joinedOnly: true },
  slow: { scale: 1.5, gap: [0.6, 1.5], joinedOnly: true } };
const paces = Object.fromEntries((process.env.FAST_PACES ?? "fast,faster").split(",").map(pace => [pace, allPaces[pace]]).filter(([, value]) => value));
mkdirSync(out, { recursive: true });
const scratch = join(out, "scratch");

let seed = 23;
const random = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const letters = word => word.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}'-]/gu, "");

function readWave(file) {
  const bytes = readFileSync(file);
  let at = 12, data;
  while (at + 8 <= bytes.length) {
    const id = bytes.toString("ascii", at, at + 4), size = bytes.readUInt32LE(at + 4);
    if (id === "data") { data = bytes.subarray(at + 8, at + 8 + size); break; }
    at += 8 + size + (size & 1);
  }
  const raw = new Float32Array(data.length / 2);
  for (let i = 0; i < raw.length; i++) raw[i] = data.readInt16LE(i * 2) / 32768;
  return raw;
}

/** 16 kHz, leading and trailing silence trimmed (10 ms margin). */
function prepare(raw) {
  const length = Math.floor(raw.length * RATE / source);
  const audio = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    const x = i * source / RATE, k = Math.floor(x), f = x - k;
    audio[i] = (raw[k] ?? 0) * (1 - f) + (raw[k + 1] ?? 0) * f;
  }
  let first = 0, last = audio.length - 1;
  while (first < last && Math.abs(audio[first]) < 0.01) first++;
  while (last > first && Math.abs(audio[last]) < 0.01) last--;
  return audio.slice(Math.max(0, first - 160), Math.min(audio.length, last + 160));
}

/**
 * Synthesises many texts, one Piper process per speaker and batch: one WAV per input line
 * (--output_dir, files named by time). A text the voice cannot phonemise stops Piper, so a failed
 * batch is split in halves until that text is found and left out.
 */
function speakBatch(texts, scale, speaker) {
  rmSync(scratch, { recursive: true, force: true });
  mkdirSync(scratch, { recursive: true });
  const run = spawnSync(process.env.PIPER, ["--model", model, "--output_dir", scratch, "--length_scale", String(scale),
    ...(speaker === undefined ? [] : ["--speaker", String(speaker)])], { input: texts.join("\n") + "\n", maxBuffer: 64 << 20 });
  const files = readdirSync(scratch).filter(name => name.endsWith(".wav")).sort((a, b) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0));
  if (run.status === 0 && files.length === texts.length) return files.map(name => prepare(readWave(join(scratch, name))));
  if (texts.length === 1) { console.log(`not voiced: «${texts[0]}» ${String(run.stderr).split("\n").find(line => /error/u.test(line)) ?? ""}`); return [undefined]; }
  const half = Math.ceil(texts.length / 2);
  return [...speakBatch(texts.slice(0, half), scale, speaker), ...speakBatch(texts.slice(half), scale, speaker)];
}
function speakAll(items, scale) {
  const out = new Array(items.length);
  for (const speaker of new Set(items.map(item => item.speaker))) {
    const mine = items.map((item, i) => ({ item, i })).filter(({ item }) => item.speaker === speaker);
    const audio = speakBatch(mine.map(({ item }) => item.text.replace(/\s+/gu, " ")), scale, speaker);
    mine.forEach(({ i }, k) => { out[i] = audio[k]; });
  }
  return out;
}

function save(name, parts) {
  const total = parts.reduce((n, p) => n + p.length, 0);
  const buffer = Buffer.alloc(total * 2);
  let at = 0;
  for (const part of parts) for (const sample of part) buffer.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(sample * 32767))), 2 * at++);
  writeFileSync(join(out, name + ".s16"), buffer);
  return total / RATE;
}
const silence = seconds => new Float32Array(Math.round(seconds * RATE));
const distance = (a, b) => {
  a = [...a]; b = [...b];
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) { const next = [i]; for (let j = 1; j <= b.length; j++) next.push(Math.min(prev[j] + 1, next[j - 1] + 1, prev[j - 1] + (a[i - 1] !== b[j - 1]))); prev = next; }
  return prev[b.length];
};

const books = JSON.parse(readFileSync(new URL("../../seed/books.full.json", import.meta.url), "utf8")).filter(b => b.language === language);
const sentences = [];
const bandOf = new Map();
for (const book of books) for (const sentence of book.text.split(/(?<=[.!?…])\s+/u)) {
  const words = sentence.split(/\s+/).filter(w => /[\p{L}]/u.test(w));
  // The page's own script only: a Latin word in a Russian sentence is not something its voice can say.
  const script = language === "en" ? /^[\p{Script=Latin}\s\p{P}]+$/u : /^[\p{Script=Cyrillic}\s\p{P}]+$/u;
  if (words.length >= 6 && words.length <= 14 && script.test(sentence)) {
    const text = sentence.replace(/\s+/gu, " ").trim();
    sentences.push(text);
    if (!bandOf.has(text)) bandOf.set(text, book.band);
  }
}
const spread = (list, n) => list.filter((_, i) => i % Math.max(1, Math.floor(list.length / n)) === 0).slice(0, n);
let picked = spread(sentences, count);
if (process.env.FAST_BANDS === "1") {
  // Whole pages of one band: count/4 sentences per band, rounded down to pages of three.
  const per = Math.floor(count / 4 / PAGE) * PAGE;
  picked = ["6-7", "8-9", "10-11", "12-14"].flatMap(band => spread(sentences.filter(text => bandOf.get(text) === band), per));
}
// A page is three sentences, as in the books: most words are then passed by the purple focus as
// soon as they are heard, and only the page's last word waits for its credit (the page turns).
const pages = [];
for (let i = 0; i + PAGE <= picked.length; i += PAGE) pages.push(picked.slice(i, i + PAGE));
const speakers = language === "kk" ? [config.speaker_id_map?.ISSAI_KazakhTTS2_F3 ?? 2, config.speaker_id_map?.ISSAI_KazakhTTS2_M1_Iseke ?? 1] : [undefined];
const pageWords = sentence => sentence.split(/\s+/).filter(w => /[\p{L}\p{N}]/u.test(w));
const manifest = [];

for (const [pace, { scale, gap, joinedOnly }] of Object.entries(paces)) {
  // Every page word on its own, and every sentence whole, per speaker.
  const items = [], whole = [];
  pages.forEach((page, p) => page.forEach((sentence, s) => {
    whole.push({ p, s, text: sentence, speaker: speakers[p % speakers.length] });
    pageWords(sentence).forEach((word, w) =>
      items.push({ p, s, w, text: word.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ""), speaker: speakers[p % speakers.length] }));
  }));
  const clips = speakAll(items, scale);
  const fluent = joinedOnly ? [] : speakAll(whole, scale);
  const clip = (p, s, w) => clips[items.findIndex(item => item.p === p && item.s === s && item.w === w)];

  pages.forEach((page, p) => {
    const words = page.flatMap((sentence, s) => pageWords(sentence).map((word, w) => ({ word, s, w, audio: clip(p, s, w) })));
    if (words.some(item => !item.audio)) { console.log(`skipped page ${p}: a word was not voiced`); return; }
    const reference = page.join(" ");
    // Gaps are drawn once per page, so the mistake variants keep the same rhythm. A fast reader
    // takes a short breath between sentences.
    const gaps = words.map((item, i) => i + 1 >= words.length ? 0 : words[i + 1].s !== item.s && !joinedOnly ? 0.3 + 0.2 * random() :
      gap[0] + (gap[1] - gap[0]) * random() + (/[,;:]$/u.test(item.word) ? 0.12 : 0));
    const join = (replace = new Map()) => {
      const parts = [silence(0.4)], ends = [];
      let at = parts[0].length;
      words.forEach((item, i) => {
        const audio = replace.has(i) ? replace.get(i) : item.audio;
        if (audio) { parts.push(audio); at += audio.length; }
        ends.push(at / RATE);
        const pause = silence(gaps[i]);
        parts.push(pause); at += pause.length;
      });
      return { parts, ends };
    };
    const name = `${pace}-${p}`;
    const clean = join();
    const seconds = save("joined-" + name, clean.parts);
    const band = bandOf.get(page[0]);
    manifest.push({ set: "joined-" + pace, band, path: "joined-" + name, reference, ends: clean.ends, wpm: Math.round(words.length / (seconds - 0.4) * 60) });
    // Fluent: each sentence voiced whole; the harness finds the word ends by decoding each sentence.
    const sentences = page.map((_, s) => fluent[whole.findIndex(item => item.p === p && item.s === s)]);
    if (!joinedOnly && sentences.every(Boolean)) {
      const parts = [silence(0.4)], segments = [];
      let at = parts[0].length;
      sentences.forEach((audio, s) => {
        segments.push({ reference: page[s], start: at, end: at + audio.length });
        parts.push(audio); at += audio.length;
        if (s + 1 < sentences.length) { const pause = silence(gaps[words.findLastIndex(item => item.s === s)]); parts.push(pause); at += pause.length; }
      });
      const total = save("fluent-" + name, parts);
      manifest.push({ set: "fluent-" + pace, band, path: "fluent-" + name, reference, segments, wpm: Math.round(words.length / (total - 0.4) * 60) });
    }
    if (pace !== "fast") return;
    // One word of 3+ letters in the middle sentence is replaced by a different book word, or left out;
    // the reader goes on to the end of the page.
    const middle = words.map((_, i) => i).filter(i => words[i].s === 1 && i > 0 && i < words.length - 1 && [...letters(words[i].word)].length >= 3);
    if (!middle.length) return;
    const target = middle[p % middle.length];
    const said = letters(words[target].word);
    const others = items.map((item, i) => ({ item, audio: clips[i] })).filter(({ item, audio }) => audio && item.p !== p &&
      item.speaker === speakers[p % speakers.length] && distance(letters(item.text), said) >= 2 &&
      Math.abs([...letters(item.text)].length - [...said].length) <= 2 && [...letters(item.text)].length >= 3 &&
      !words.some(({ word }) => letters(word) === letters(item.text)));
    const other = others[(p * 7 + 3) % Math.max(1, others.length)];
    if (other) {
      const swapped = join(new Map([[target, other.audio]]));
      save("substitute-" + p, swapped.parts);
      manifest.push({ set: "substitute", band, path: "substitute-" + p, reference, ends: swapped.ends, target, said: other.item.text });
    }
    const skipped = join(new Map([[target, null]]));
    save("skip-" + p, skipped.parts);
    manifest.push({ set: "skip", band, path: "skip-" + p, reference, ends: skipped.ends, target });
  });
}
rmSync(scratch, { recursive: true, force: true });
writeFileSync(join(out, "manifest.json"), JSON.stringify(manifest, null, 1));
const sets = {};
for (const row of manifest) (sets[row.set] ??= []).push(row.wpm ?? 0);
console.log("BUILT " + JSON.stringify(Object.fromEntries(Object.entries(sets).map(([set, wpm]) =>
  [set, { recordings: wpm.length, wpmMedian: wpm.sort((a, b) => a - b)[Math.floor(wpm.length / 2)] }]))));
