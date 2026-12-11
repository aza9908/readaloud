// Builds the word-acceptance benchmark for text-aware reading: for a page word the reader is
// expected to say (target), a recording of what was actually said, and whether credit is deserved.
//
// Positives (credit deserved): every word of Bookser's own book sentences said alone, in two
// voices, natural and pitch-shifted up (child-like, +4 and +6 semitones with formants).
// Negatives (credit must be refused):
//   near    one letter substituted, dropped or added (target «кот», audio «кит»): real pairs from
//           the book vocabulary, a hand list (including the pairs of test/readerChanges.test.mjs)
//           and generated ones
//   random  a different word of similar length
//   trunc   only the beginning of the word (first syllable spoken, or the recording cut off)
//   noise   silence, hiss, hum, taps
//
// Usage: node speech/evaluation/word-cases.mjs ru|kk|en OUT_DIR [MAX_WORDS] [BASE_DIR]
//   BASE_DIR: output of tts-reading.mjs; its isolated.json words join as positives "base", so the
//   numbers stay comparable with the model comparison (asr-bench.py).
// Needs PIPER (binary), VOICES (dir with the .onnx voices) and ffmpeg.
// Writes OUT_DIR/*.s16 (16 kHz mono PCM16), audio.json (unique recordings) and cases.json.
import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

const [language, out, maxWordsArg, baseDir] = process.argv.slice(2);
const MAX_WORDS = Number(maxWordsArg ?? 240);
const RATE = 16000;
mkdirSync(out, { recursive: true });

// ── deterministic helpers ──
let seed = 20261204;
const random = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const pick = list => list[Math.floor(random() * list.length) % list.length];
const hash = text => { let h = 2166136261; for (const c of text) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619) >>> 0; } return h; };
const letters = word => [...word];
export const normalize = word => word.normalize("NFKC").toLowerCase().replace(/ё/gu, "е").replace(/[^\p{L}\p{N}]/gu, "");
function distance(a, b) {
  a = letters(a); b = letters(b);
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next.push(Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] !== b[j - 1] ? 1 : 0)));
    row = next;
  }
  return row[b.length];
}

// ── voices ──
const voiceFiles = language === "ru"
  ? [{ name: "ruslan", file: "ru_RU-ruslan-medium" }, { name: "irina", file: "ru_RU-irina-medium" }]
  : language === "en"
  // One English voice: amy and ryan on Hugging Face now need a newer Piper than the pinned one.
  ? [{ name: "lessac", file: "en_US-lessac-medium" }]
  : [{ name: "f3", file: "kk_KZ-issai-high", speaker: "ISSAI_KazakhTTS2_F3", fallback: 2 },
     { name: "iseke", file: "kk_KZ-issai-high", speaker: "ISSAI_KazakhTTS2_M1_Iseke", fallback: 1 }];
const voices = voiceFiles.map(voice => {
  const model = join(process.env.VOICES, voice.file + ".onnx");
  const config = JSON.parse(readFileSync(model + ".json", "utf8"));
  const speaker = voice.speaker ? (config.speaker_id_map?.[voice.speaker] ?? voice.fallback) : undefined;
  return { ...voice, model, rate: config.audio.sample_rate, speaker };
});

function readWave(file) {
  const bytes = readFileSync(file);
  let at = 12, rate = 22050, data;
  while (at + 8 <= bytes.length) {
    const id = bytes.toString("ascii", at, at + 4), size = bytes.readUInt32LE(at + 4);
    if (id === "fmt ") rate = bytes.readUInt32LE(at + 12);
    if (id === "data") { data = bytes.subarray(at + 8, Math.min(bytes.length, at + 8 + size)); break; }
    at += 8 + size + (size & 1);
  }
  const raw = new Float32Array(data.length >> 1);
  for (let i = 0; i < raw.length; i++) raw[i] = data.readInt16LE(i * 2) / 32768;
  return { raw, rate };
}

/** Resample to 16 kHz (linear) and trim silence, exactly like tts-reading.mjs. */
function tidy(raw, source) {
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

/** Speak many texts with one Piper process per voice. Returns Map(text → Float32Array). */
function speakAll(voice, texts) {
  const spoken = new Map();
  if (!texts.length) return spoken;
  const dir = join(out, ".tts-" + voice.name);
  mkdirSync(dir, { recursive: true });
  const lines = texts.map((text, i) => JSON.stringify({ text, output_file: join(dir, i + ".wav"), ...(voice.speaker === undefined ? {} : { speaker_id: voice.speaker }) }));
  const run = spawnSync(process.env.PIPER, ["--model", voice.model, "--json-input", "--length_scale", "1.05"],
    { input: lines.join("\n") + "\n", maxBuffer: 256 << 20 });
  let single = 0;
  texts.forEach((text, i) => {
    const file = join(dir, i + ".wav");
    if (run.status === 0 && existsSync(file)) {
      const { raw, rate } = readWave(file);
      spoken.set(text, tidy(raw, rate));
      return;
    }
    // Fallback: one process per text (the way tts-reading.mjs does it).
    single++;
    const args = ["--model", voice.model, "--output_raw", "--length_scale", "1.05", ...(voice.speaker === undefined ? [] : ["--speaker", String(voice.speaker)])];
    const one = spawnSync(process.env.PIPER, args, { input: text + "\n", maxBuffer: 64 << 20 });
    // Some voices cannot phonemise an odd generated string (an English voice and "aɪ" in a made-up
    // word): leave that recording out rather than stop the benchmark.
    if (one.status !== 0) { console.log(`voice ${voice.name}: skipped «${text}»`); return; }
    const raw = new Float32Array(one.stdout.length >> 1);
    for (let k = 0; k < raw.length; k++) raw[k] = one.stdout.readInt16LE(k * 2) / 32768;
    spoken.set(text, tidy(raw, voice.rate));
  });
  rmSync(dir, { recursive: true, force: true });
  console.log(`voice ${voice.name}: ${texts.length} texts, ${single} spoken one by one`);
  return spoken;
}

function toPcm(samples) {
  const buffer = Buffer.alloc(samples.length * 2);
  for (let i = 0; i < samples.length; i++) buffer.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(samples[i] * 32767))), i * 2);
  return buffer;
}
function fromPcm(buffer) {
  const samples = new Float32Array(buffer.length >> 1);
  for (let i = 0; i < samples.length; i++) samples[i] = buffer.readInt16LE(i * 2) / 32768;
  return samples;
}

/** Child-like voice: raise pitch and formants by N semitones, keep the duration. */
function shift(samples, semitones) {
  const factor = 2 ** (semitones / 12);
  const run = spawnSync(process.env.BOOKSER_FFMPEG || "ffmpeg", ["-v", "error", "-f", "s16le", "-ar", String(RATE), "-ac", "1", "-i", "pipe:0",
    "-af", `asetrate=${Math.round(RATE * factor)},aresample=${RATE},atempo=${(1 / factor).toFixed(5)}`, "-f", "s16le", "pipe:1"],
    { input: toPcm(samples), maxBuffer: 64 << 20 });
  if (run.status !== 0) throw new Error("ffmpeg failed: " + run.stderr);
  return fromPcm(run.stdout);
}

// A quiet room, not digital silence: the same faint noise the engine simulator adds.
let noiseSeed = 7;
const hiss = () => { noiseSeed = (noiseSeed * 1103515245 + 12345) & 0x7fffffff; return (noiseSeed / 0x7fffffff - .5) * 0.004; };
const audioList = [];
function save(samples, info) {
  const pad = Math.round(RATE * 0.3);
  const whole = new Float32Array(samples.length + 2 * pad);
  whole.set(samples, pad);
  for (let i = 0; i < whole.length; i++) whole[i] += hiss();
  const path = "c" + audioList.length;
  writeFileSync(join(out, path + ".s16"), toPcm(whole));
  audioList.push({ path, seconds: +(whole.length / RATE).toFixed(2), ...info });
  return path;
}

// ── vocabulary from the books ──
const books = JSON.parse(readFileSync(new URL("../../seed/books.full.json", import.meta.url), "utf8")).filter(b => b.language === language);
const counts = new Map();
for (const book of books) for (const raw of book.text.split(/\s+/)) {
  const clean = raw.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
  // One lexical part only: «жили-были» is two words for the cursor.
  if (!clean || /[^\p{L}]/u.test(clean)) continue;
  const word = normalize(clean);
  if (word.length >= 2) counts.set(word, (counts.get(word) ?? 0) + 1);
}
const vocabulary = [...counts.keys()].sort((a, b) => hash(a) - hash(b));
const words = vocabulary.slice(0, MAX_WORDS);
const split = word => hash("split:" + word) % 2 ? "test" : "dev";

const vowels = { ru: "аеиоуыэюя", kk: "аәеиоөуұүыіэюя", en: "aeiou" }[language];
const partner = language === "ru"
  ? { б: "п", п: "б", д: "т", т: "д", г: "к", к: "г", з: "с", с: "з", ж: "ш", ш: "ж", в: "ф", ф: "в", м: "н", н: "м", л: "р", р: "л", ч: "щ", щ: "ч", ц: "с", х: "к" }
  : language === "en"
  ? { b: "p", p: "b", d: "t", t: "d", g: "k", k: "g", z: "s", s: "z", v: "f", f: "v", m: "n", n: "m", l: "r", r: "l", c: "g", j: "ch" }
  : { б: "п", п: "б", д: "т", т: "д", г: "ғ", ғ: "г", к: "қ", қ: "к", з: "с", с: "з", ж: "ш", ш: "ж", м: "н", н: "ң", ң: "н", л: "р", р: "л", х: "қ", һ: "х" };
// Kazakh vowel harmony pairs are the confusions that matter most (ұн/үн, қол/көл).
const harmony = { а: "ә", ә: "а", о: "ө", ө: "о", ұ: "ү", ү: "ұ", ы: "і", і: "ы" };
const endings = { ru: ["а", "и", "ы", "у", "е", "й", "м"], kk: ["ы", "і", "а", "е", "н", "ң", "м"], en: ["s", "y", "e", "d", "n", "t"] }[language];

function substituted(word) {
  const chars = letters(word);
  for (let attempt = 0; attempt < 12; attempt++) {
    const at = Math.floor(random() * chars.length) % chars.length;
    const letter = chars[at];
    let other;
    if (vowels.includes(letter)) other = language === "kk" && harmony[letter] && random() < 0.6 ? harmony[letter] : pick(letters(vowels).filter(v => v !== letter));
    else other = partner[letter];
    if (!other) continue;
    const next = [...chars]; next[at] = other;
    return next.join("");
  }
  return undefined;
}
function shortened(word, end) {
  const chars = letters(word);
  if (chars.length < 3) return undefined;
  const at = end ? chars.length - 1 : 1 + Math.floor(random() * (chars.length - 2)) % (chars.length - 2);
  return chars.filter((_, i) => i !== at).join("");
}
function lengthened(word) {
  const chars = letters(word);
  if (random() < 0.6) return word + pick(endings);
  const at = 1 + Math.floor(random() * (chars.length - 1)) % Math.max(1, chars.length - 1);
  return [...chars.slice(0, at), pick(letters(vowels)), ...chars.slice(at)].join("");
}
function firstSyllable(word) {
  const chars = letters(word);
  const vowelAt = chars.findIndex(c => vowels.includes(c));
  if (vowelAt < 0 || chars.filter(c => vowels.includes(c)).length < 2 || chars.length < 5) return undefined;
  // кош-ка: a consonant followed by another consonant closes the syllable.
  const closed = chars[vowelAt + 1] && !vowels.includes(chars[vowelAt + 1]) && chars[vowelAt + 2] && !vowels.includes(chars[vowelAt + 2]);
  const syllable = chars.slice(0, vowelAt + (closed ? 2 : 1)).join("");
  return syllable.length >= 2 && syllable.length <= chars.length - 2 ? syllable : undefined;
}

// English pairs avoid homophones (sea/see, read/reed): no recogniser can tell those apart.
const handEnglish = [["cat", "cut"], ["cat", "cap"], ["dog", "dig"], ["big", "bag"], ["sit", "seat"], ["ship", "chip"], ["three", "tree"],
  ["fox", "box"], ["hat", "hot"], ["pen", "pin"], ["bear", "pear"], ["mouse", "house"], ["book", "look"], ["rocket", "pocket"],
  ["star", "stars"], ["dragon", "dragons"], ["friend", "friends"], ["bunny", "funny"], ["ball", "bell"], ["fish", "dish"],
  ["moon", "noon"], ["tail", "tall"], ["walk", "work"], ["light", "night"], ["quest", "guest"], ["jump", "bump"], ["little", "litter"],
  ["under", "thunder"], ["loved", "lived"], ["sun", "sum"], ["bed", "bad"], ["wet", "vet"], ["sing", "sang"], ["fly", "flew"]];
const hand = language === "en" ? handEnglish : language === "ru"
  ? [["кот", "кит"], ["дом", "дым"], ["стол", "стул"], ["сон", "сын"], ["сок", "сук"], ["мышка", "мишка"], ["дочка", "точка"],
     ["бочка", "почка"], ["коза", "коса"], ["лук", "люк"], ["был", "бил"], ["мыл", "мил"], ["рад", "ряд"], ["дом", "том"],
     ["мука", "муки"], ["муки", "муке"], ["старик", "старика"], ["старуха", "старухи"], ["лиса", "лисы"], ["волк", "волки"],
     ["угол", "уголь"], ["мел", "мель"], ["брат", "брать"], ["ел", "ель"], ["вес", "весь"], ["шар", "жар"], ["гора", "кора"],
     ["день", "тень"], ["дело", "тело"], ["бабушка", "бабушки"], ["книга", "книги"], ["рука", "руки"], ["вода", "воды"],
     ["лес", "лис"], ["ночь", "дочь"], ["печка", "речка"], ["палка", "галка"], ["рак", "лак"], ["рожки", "ложки"],
     ["белка", "булка"], ["зайка", "чайка"], ["колобок", "колобка"], ["песенку", "песенка"], ["окошко", "окошка"]]
  : [["қол", "кол"], ["ұн", "үн"], ["тіл", "тил"], ["кітап", "кіта"], ["ат", "ет"], ["от", "ет"], ["бас", "бес"], ["қыз", "қаз"],
     ["жол", "жел"], ["ана", "ата"], ["көл", "кел"], ["ай", "ой"], ["қар", "қыр"], ["көз", "күз"], ["бір", "бар"], ["тау", "тай"],
     ["бала", "дала"], ["қала", "бала"], ["сегіз", "семіз"], ["қой", "қол"], ["жаз", "жас"], ["күн", "түн"], ["ел", "ер"],
     ["он", "ол"], ["ұл", "ұн"], ["мен", "сен"], ["кел", "кет"], ["бар", "бас"], ["жер", "жел"], ["қол", "көл"], ["алма", "алда"],
     ["шал", "шам"], ["бала", "балам"], ["ата", "атам"], ["үй", "үйі"], ["тас", "бас"], ["қас", "қаз"], ["сөз", "көз"],
     ["нан", "жан"], ["кемпір", "кемпірі"], ["ұлы", "ұлу"], ["сапар", "сапары"]];

// ── plan every recording before speaking, so each voice runs once ──
const nearPlan = [];   // { target, said, sub }
const seenNear = new Set();
const addNear = (target, said, sub) => {
  if (!said || normalize(said) === normalize(target) || seenNear.has(target + ">" + said)) return;
  seenNear.add(target + ">" + said);
  nearPlan.push({ target, said, sub });
};
for (const [a, b] of hand) { addNear(a, b, "hand"); addNear(b, a, "hand"); }
// Real pairs of the book vocabulary one edit apart.
for (let i = 0; i < vocabulary.length; i++) for (let j = i + 1; j < vocabulary.length; j++) {
  const a = vocabulary[i], b = vocabulary[j];
  if (Math.abs(letters(a).length - letters(b).length) > 1 || distance(a, b) !== 1) continue;
  addNear(a, b, "book"); addNear(b, a, "book");
}
for (const word of words) {
  if (letters(word).length < 3) continue;
  addNear(word, substituted(word), "sub");
  if (hash("del:" + word) % 2) addNear(word, shortened(word, true), "del-end");
  else addNear(word, shortened(word, false), "del-mid");
  if (hash("add:" + word) % 3 !== 0) addNear(word, lengthened(word), "add");
}
const truncPlan = words.map(word => ({ target: word, said: firstSyllable(word) })).filter(row => row.said);

const texts = voices.map(() => new Set());
words.forEach(word => voices.forEach((_, v) => texts[v].add(word)));
nearPlan.forEach((row, i) => texts[i % voices.length].add(row.said));
truncPlan.forEach((row, i) => texts[i % voices.length].add(row.said));
const spoken = voices.map((voice, v) => speakAll(voice, [...texts[v]]));

// ── positives ──
const cases = [];
const clip = new Map(); // word|voice|pitch → audio path
const clean = new Map(); // word|voice → trimmed samples
for (const word of words) voices.forEach((voice, v) => {
  const audio = spoken[v].get(word);
  if (!audio) return;
  clean.set(word + "|" + v, audio);
  const pitches = hash("p6:" + word) % 4 === 0 ? [0, 4, 6] : [0, 4];
  for (const pitch of pitches) {
    const path = save(pitch ? shift(audio, pitch) : audio, { said: word, voice: voice.name, pitch });
    clip.set(`${word}|${v}|${pitch}`, path);
    cases.push({ cls: "pos", sub: pitch ? "pitch" + pitch : "plain", target: word, said: word, audio: path, voice: voice.name, pitch, split: split(word) });
  }
});

// ── the same words after the previous page word, as the app sends them (readingAudio keepContext
//    prepends the last 0.8 s of the previous word to a word read alone) ──
const contextWord = word => words[(hash("prev:" + word) % (words.length - 1) + 1 + Math.max(0, words.indexOf(word))) % words.length];
const gap = new Float32Array(Math.round(RATE * 0.16));
function withContext(previous, samples) {
  const keep = Math.min(previous.length, Math.round(RATE * 0.8));
  const lead = previous.slice(previous.length - keep);
  const whole = new Float32Array(lead.length + gap.length + samples.length);
  whole.set(lead, 0); whole.set(samples, lead.length + gap.length);
  return whole;
}
for (const word of words) voices.forEach((voice, v) => {
  const previous = contextWord(word);
  const before = spoken[v].get(previous);
  if (!before || previous === word || !clean.get(word + "|" + v)) return;
  const audio = withContext(before, clean.get(word + "|" + v));
  const path = save(hash("cp:" + word) % 2 ? shift(audio, 4) : audio, { said: previous + " " + word, voice: voice.name, pitch: hash("cp:" + word) % 2 ? 4 : 0 });
  cases.push({ cls: "pos", sub: "context", target: word, said: word, context: previous, audio: path, voice: voice.name, pitch: hash("cp:" + word) % 2 ? 4 : 0, split: split(word) });
});

// ── near words ──
nearPlan.forEach((row, i) => {
  const v = i % voices.length;
  const audio = spoken[v].get(row.said);
  if (!audio) return;
  const pitch = i % 4 >= 2 ? 4 : 0;
  const path = save(pitch ? shift(audio, pitch) : audio, { said: row.said, voice: voices[v].name, pitch });
  cases.push({ cls: "near", sub: row.sub, target: row.target, said: row.said, audio: path, voice: voices[v].name, pitch, split: split(row.target) });
  // The same wrong word after a page word: false acceptance where the bias can act.
  if (row.sub === "hand" || row.sub === "book") {
    const previous = contextWord(row.target);
    const before = spoken[v].get(previous);
    if (!before || previous === row.said) return;
    const ctx = save(withContext(before, audio), { said: previous + " " + row.said, voice: voices[v].name, pitch: 0 });
    cases.push({ cls: "near", sub: "context", target: row.target, said: row.said, context: previous, audio: ctx, voice: voices[v].name, pitch: 0, split: split(row.target) });
  }
});

// ── a different word of similar length (reuses the positive recordings) ──
for (const target of words) {
  const size = letters(target).length;
  const others = words.filter(other => Math.abs(letters(other).length - size) <= 1 &&
    distance(other, target) >= Math.max(2, Math.ceil(0.6 * Math.max(size, letters(other).length))));
  for (let n = 0; n < 2 && others.length; n++) {
    const said = pick(others), v = Math.floor(random() * voices.length) % voices.length, pitch = random() < 0.5 ? 0 : 4;
    const audio = clip.get(`${said}|${v}|${pitch}`);
    if (audio) cases.push({ cls: "random", sub: "word", target, said, audio, voice: voices[v].name, pitch, split: split(target) });
  }
}

// ── only the beginning of the word ──
truncPlan.forEach((row, i) => {
  const v = i % voices.length;
  const pitch = i % 4 >= 2 ? 4 : 0;
  const syllable = spoken[v].get(row.said);
  if (!syllable || !clean.get(row.target + "|" + v)) return;
  const path = save(pitch ? shift(syllable, pitch) : syllable, { said: row.said, voice: voices[v].name, pitch });
  cases.push({ cls: "trunc", sub: "syllable", target: row.target, said: row.said, audio: path, voice: voices[v].name, pitch, split: split(row.target) });
  // The same word cut off in the middle, as when a child stops and starts again.
  const whole = clean.get(row.target + "|" + v);
  const keep = Math.round(whole.length * (0.4 + 0.15 * random()));
  const cut = whole.slice(0, keep);
  const fade = Math.min(cut.length, Math.round(RATE * 0.015));
  for (let k = 0; k < fade; k++) cut[cut.length - 1 - k] *= k / fade;
  const cutPath = save(pitch ? shift(cut, pitch) : cut, { said: row.target + "~", voice: voices[v].name, pitch });
  cases.push({ cls: "trunc", sub: "cut", target: row.target, said: row.target + "~", audio: cutPath, voice: voices[v].name, pitch, split: split(row.target) });
});

// ── no speech at all ──
const sounds = {
  quiet: n => new Float32Array(n),
  hiss: (n, level) => Float32Array.from({ length: n }, () => (random() - .5) * 2 * level),
  hum: (n, level) => Float32Array.from({ length: n }, (_, i) => level * (Math.sin(2 * Math.PI * 100 * i / RATE) + 0.5 * Math.sin(2 * Math.PI * 200 * i / RATE) + 0.25 * Math.sin(2 * Math.PI * 300 * i / RATE))),
  taps: (n, level) => { const a = new Float32Array(n); for (let t = 0; t < 4; t++) { const at = Math.floor(random() * (n - 800)); for (let k = 0; k < 600; k++) a[at + k] += level * (random() - .5) * 2 * Math.exp(-k / 90); } return a; },
  rumble: (n, level) => { const a = new Float32Array(n); let low = 0; for (let i = 0; i < n; i++) { low = 0.97 * low + 0.03 * (random() - .5) * 2; a[i] = level * 8 * low; } return a; },
};
const noisePaths = [];
for (const [name, make] of Object.entries(sounds)) for (const level of name === "quiet" ? [0] : [0.01, 0.05, 0.2]) for (const seconds of [0.7, 1.4]) {
  noisePaths.push({ path: save(make(Math.round(RATE * seconds), level), { said: "", voice: name, pitch: 0 }), name });
}
noisePaths.forEach(({ path, name }, i) => {
  for (let n = 0; n < 2; n++) {
    const target = words[(i * 7 + n * 13) % words.length];
    cases.push({ cls: "noise", sub: name, target, said: "", audio: path, voice: name, pitch: 0, split: split(target) });
  }
});

// ── the model comparison's own single words, for a comparable baseline ──
if (baseDir && existsSync(join(baseDir, "isolated.json"))) {
  for (const row of JSON.parse(readFileSync(join(baseDir, "isolated.json"), "utf8"))) {
    const parts = row.reference.normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
    if (parts.length !== 1) continue;
    const target = normalize(parts[0]);
    const path = "b-" + row.path;
    writeFileSync(join(out, path + ".s16"), readFileSync(join(baseDir, row.path + ".s16")));
    audioList.push({ path, said: target, voice: "base", pitch: 0 });
    cases.push({ cls: "pos", sub: "base", target, said: target, audio: path, voice: "base", pitch: 0, split: split(target) });
  }
}

cases.forEach((row, i) => { row.id = i; });
writeFileSync(join(out, "audio.json"), JSON.stringify(audioList));
writeFileSync(join(out, "cases.json"), JSON.stringify(cases));
const tally = {};
for (const row of cases) tally[row.cls + "/" + row.sub] = (tally[row.cls + "/" + row.sub] ?? 0) + 1;
console.log("CASES " + JSON.stringify({ language, words: words.length, vocabulary: vocabulary.length, recordings: audioList.length, cases: cases.length, tally }));
