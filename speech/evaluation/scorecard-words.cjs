// ASR scorecard (SCORECARD.md): the word benchmark of word-cases.mjs and the 2 s window latency,
// both through the production entry point speech/model.js recognizeReading, so whatever the
// server's environment switches on (hotwords, beam paths, a lever) is what gets measured.
//
//   node scorecard-words.cjs decode LANG WORDS_DIR OUT.json [EVERY] [AUGMENT_EVERY] [SHARD/OF] [AUGMENTS]
//     every EVERY-th case (and all noise cases, as production-words.cjs picks them) once as recorded
//     ("prod"), and every AUGMENT_EVERY-th of those once per augmentation of the robustness slices:
//     fast / slow (tempo 1.25 and 0.8, pitch kept), snr20 / snr10 (pink noise at that SNR).
//     Writes the format word-score.mjs reads: {language, cases:[{i, v:{variant:{t, p, ms}}}]}.
//   node scorecard-words.cjs latency LANG BOOK_DIR OUT.json
//     decode time of 2 s windows of the book sentences (tts-reading.mjs), three passes: p50 / p95.
//
// The request is the one the app sends: the page words around the cursor (pageContext of
// production-words.cjs), the index of the cursor word (`at`) and, for a word said alone, the end
// of the previous page word in the same voice as the reading session's memory (`session`). The
// current server ignores `at` and `session`; the first-word-context lever of PR #79 uses them.
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { performance } = require("node:perf_hooks");
const { recognizeReading } = require("../model");
const { normalizeExpected } = require("../hotwords");
const { pageContext } = require("./production-words.cjs");

const RATE = 16000;
const [mode, language, dir, out, everyArg = "2", augmentEveryArg = "2", shardArg = "0/1", augmentsArg = "fast,slow,snr20,snr10"] = process.argv.slice(2);
const load = file => { const pcm = fs.readFileSync(file); const s = new Float32Array(pcm.length / 2); for (let i = 0; i < s.length; i++) s[i] = pcm.readInt16LE(i * 2) / 32768; return s; };
const hash = text => { let h = 2166136261; for (const c of text) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619) >>> 0; } return h; };

/** Tempo change with the pitch kept (ffmpeg atempo), as a child reading faster or slower. */
function tempo(samples, factor) {
  const pcm = Buffer.alloc(samples.length * 2);
  for (let i = 0; i < samples.length; i++) pcm.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(samples[i] * 32767))), i * 2);
  const run = spawnSync(process.env.BOOKSER_FFMPEG || "ffmpeg", ["-v", "error", "-f", "s16le", "-ar", String(RATE), "-ac", "1", "-i", "pipe:0",
    "-af", `atempo=${factor}`, "-f", "s16le", "pipe:1"], { input: pcm, maxBuffer: 64 << 20 });
  if (run.status !== 0) throw new Error("ffmpeg atempo failed: " + run.stderr);
  const result = new Float32Array(run.stdout.length >> 1);
  for (let i = 0; i < result.length; i++) result[i] = run.stdout.readInt16LE(i * 2) / 32768;
  return result;
}

/** Active speech level: RMS over the 20 ms frames within 30 dB of the loudest one. */
function speechLevel(samples) {
  const frame = RATE / 50, energies = [];
  for (let at = 0; at + frame <= samples.length; at += frame) {
    let e = 0;
    for (let k = at; k < at + frame; k++) e += samples[k] ** 2;
    energies.push(e / frame);
  }
  const loudest = Math.max(0, ...energies);
  const active = energies.filter(e => e >= loudest / 1000);
  return active.length && loudest > 1e-7 ? Math.sqrt(active.reduce((a, b) => a + b, 0) / active.length) : 0;
}

/**
 * Pink noise (Paul Kellet's filter) at the given SNR against the active speech level, seeded per
 * case so every run adds the same noise. A clip without speech gets the noise of a typical word (RMS 0.05).
 */
function withNoise(samples, snr, seed) {
  let state = seed >>> 0 || 1;
  const white = () => { state = (Math.imul(state, 1103515245) + 12345) >>> 0; return state / 2 ** 32 * 2 - 1; };
  const noise = new Float32Array(samples.length);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, power = 0;
  for (let i = 0; i < noise.length; i++) {
    const w = white();
    b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852;
    b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
    noise[i] = b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362; b6 = w * 0.115926;
    power += noise[i] ** 2;
  }
  const level = speechLevel(samples) || 0.05;
  const gain = level / Math.sqrt(power / Math.max(1, noise.length)) / 10 ** (snr / 20);
  return samples.map((value, i) => Math.max(-1, Math.min(1, value + gain * noise[i])));
}

const AUGMENTS = {
  fast: samples => tempo(samples, 1.25),
  slow: samples => tempo(samples, 0.8),
  snr20: (samples, id) => withNoise(samples, 20, hash("snr20:" + id)),
  snr10: (samples, id) => withNoise(samples, 10, hash("snr10:" + id)),
};

async function decodeOnce(samples, expect, options) {
  const started = performance.now();
  const result = await recognizeReading(samples, language, expect, options);
  return { t: result.text.trim(), p: [], ms: Math.round(performance.now() - started) };
}

async function decode() {
  const cases = JSON.parse(fs.readFileSync(path.join(dir, "cases.json"), "utf8"));
  const vocabulary = [...new Set(cases.filter(row => row.cls === "pos").map(row => row.target))];
  const augments = augmentsArg.split(",").filter(name => AUGMENTS[name]);
  // A previous page word in the same voice and pitch, for the session memory of a word said alone.
  const clips = new Map();
  for (const row of cases) if (row.cls === "pos" && (row.sub === "plain" || row.sub.startsWith("pitch"))) {
    const key = row.voice + "|" + row.pitch;
    if (!clips.has(key)) clips.set(key, []);
    clips.get(key).push(row);
  }
  const previousClip = row => {
    const list = clips.get(row.voice + "|" + row.pitch) ?? clips.get([...clips.keys()][0]) ?? [];
    const others = list.filter(other => other.target !== row.target && other.target !== row.said);
    const other = others[hash("tail:" + row.id) % Math.max(1, others.length)];
    if (!other) return { word: undefined, samples: undefined };
    const audio = load(path.join(dir, other.audio + ".s16"));
    // The clip has 0.3 s of room noise on both sides; the session holds the last 0.45 s of the word.
    const end = audio.length - Math.round(RATE * 0.3);
    return { word: other.target, samples: audio.slice(Math.max(Math.round(RATE * 0.3), end - Math.round(RATE * 0.45)), end) };
  };
  const every = Number(everyArg), augmentEvery = Number(augmentEveryArg);
  const [shard, of] = shardArg.split("/").map(Number);
  // A hash of the case id, not its parity: word-cases.mjs writes a near word and the same word after
  // a page word next to each other, so every second id would drop one kind entirely.
  const mine = cases.filter(row => row.cls === "noise" || hash("pick:" + row.id) % every === 0).filter((_, n) => n % of === shard);
  const result = [];
  let done = 0;
  const started = Date.now();
  for (const [n, row] of mine.entries()) {
    const samples = load(path.join(dir, row.audio + ".s16"));
    const tail = row.context ? undefined : previousClip(row);
    const previous = row.context ?? tail.word;
    const expect = pageContext(row.target, vocabulary, row.said, previous);
    const at = expect.indexOf(normalizeExpected(row.target));
    const options = { at: at >= 0 ? at : undefined, lead: 0, session: { recent: () => tail?.samples } };
    const answer = { i: row.id, v: { prod: await decodeOnce(samples, expect, options) } };
    if (n % augmentEvery === 0) for (const name of augments) answer.v["prod@" + name] = await decodeOnce(AUGMENTS[name](samples, row.id), expect, options);
    result.push(answer);
    if (++done % 100 === 0 || done === mine.length) {
      fs.writeFileSync(out, JSON.stringify({ language, set: "scorecard", every, augmentEvery, cases: result }));
      console.log(`decoded ${done}/${mine.length} in ${Math.round((Date.now() - started) / 1000)} s`);
    }
  }
}

async function latency() {
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8")).filter(row => row.pacing === "fluent");
  const windows = manifest.map(row => {
    const clip = load(path.join(dir, row.path + ".s16"));
    // The first 2 s of speech: the 0.5 s lead of tts-reading.mjs is skipped, as the app sends speech.
    const from = Math.round(RATE * 0.3);
    const expect = row.reference.split(/\s+/).map(normalizeExpected).filter(Boolean).slice(0, 12);
    return { samples: clip.slice(from, from + 2 * RATE), expect };
  });
  for (const w of windows.slice(0, 2)) await decodeOnce(w.samples, w.expect, { at: 0, lead: 0 });
  const times = [];
  for (let pass = 0; pass < 3; pass++) for (const w of windows) times.push((await decodeOnce(w.samples, w.expect, { at: 0, lead: 0 })).ms);
  times.sort((a, b) => a - b);
  const q = p => times[Math.min(times.length - 1, Math.ceil(p * times.length) - 1)];
  const report = { language, windows: times.length, p50Ms: q(0.5), p95Ms: q(0.95), meanMs: Math.round(times.reduce((a, b) => a + b, 0) / times.length) };
  console.log("SCORELATENCY " + JSON.stringify(report));
  fs.writeFileSync(out, JSON.stringify(report));
}

(mode === "latency" ? latency() : decode()).catch(error => { console.error(error); process.exitCode = 1; });
