// Streaming candidates against the production offline decode, on the cursor-latency recordings
// (fast-reading.mjs: Piper, book pages; joined sets have exact word ends; substitute / skip pages have one
// wrong word). Same runner, same audio, one process.
//
// Per recording and decoder:
//   credit     the decoder's text, fed word by word into the app's VerifiedReadingCursor (partials, then a
//              final), as cursor-latency.mjs finds the word ends of a sentence: share of page words credited,
//              pages finished, and on substitute / skip pages whether the wrong word was credited (false credit)
//   emission   streaming only, joined sets: the audio time at which a page word is first written exactly (the
//              exact prefix of the page, VerifiedReadingCursor.ahead) minus the word's true end, with and without
//              the compute time of the chunk that wrote it
//   cpu        compute seconds per second of audio (one thread)
// Offline controls: speech/model.js recognizeReading on each sentence with its page words as hotwords (the
// production decoder on a whole sentence) and without them (plain beam).
//
// Usage: node --import tsx speech/evaluation/stream-bench.mjs LANGUAGE FAST_DIR
//   STREAMS="label=MODEL_DIR:CONTEXT_MS,..."  BENCH_LIMIT recordings per set (24)
//   BENCH_SETS (joined-fast,fluent-fast,substitute,skip)
// Prints BENCH lines. No audio or transcript is stored; only counts and times.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";
import { VerifiedReadingCursor } from "../../src/lib/verifiedReading.ts";
import { expectedWords } from "../../src/lib/expectedWords.ts";

const require = createRequire(import.meta.url);
const { StreamModel, GigaStream } = require("../gigaam-stream.js");
const { recognizeReading } = require("../model.js");
const serverWords = require("../hotwords.js").expectedWords;
const [language, dir] = process.argv.slice(2);
const RATE = 16000, PACKET = 320;
const LIMIT = Number(process.env.BENCH_LIMIT ?? 24);
const SETS = (process.env.BENCH_SETS ?? "joined-fast,fluent-fast,substitute,skip").split(",");
const streams = (process.env.STREAMS ?? "").split(",").filter(Boolean).map(item => {
  const [label, rest] = item.split("="); const at = rest.lastIndexOf(":");
  return { label, dir: rest.slice(0, at), context: Number(rest.slice(at + 1)) };
});
const pageWords = text => text.split(/\s+/).filter(w => /[\p{L}\p{N}]/u.test(w));
const quantile = (values, q) => values.length ? [...values].sort((a, b) => a - b)[Math.min(values.length - 1, Math.floor(values.length * q))] : NaN;
const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
const load = path => { const pcm = readFileSync(join(dir, path + ".s16")); const out = new Float32Array(pcm.length / 2); for (let i = 0; i < out.length; i++) out[i] = pcm.readInt16LE(2 * i) / 32768; return out; };

/** Credit of a decoded text: words fed one by one as partials, then the final, through the app's cursor. */
function credit(page, heard) {
  const cursor = new VerifiedReadingCursor();
  cursor.setPage(page);
  const credited = new Set();
  for (let n = 1; n <= heard.length; n++) {
    const before = cursor.cursor;
    const result = cursor.confirm(heard.slice(0, n).join(" "), n === heard.length);
    for (let w = before; w < cursor.cursor; w++) if (!result.skipped?.includes(w)) credited.add(w);
  }
  return { credited, finished: cursor.cursor >= page.length };
}

/** Sentences of a recording (fluent rows carry segments; joined rows are one page, decoded whole). */
const pieces = (row, audio) => row.segments ? row.segments.map(s => ({ samples: audio.subarray(s.start, s.end), reference: s.reference }))
  : [{ samples: audio, reference: row.reference }];

const decoders = [
  { label: "offline-hotwords", offline: true, hot: true },
  { label: "offline-plain", offline: true, hot: false },
  ...await Promise.all(streams.map(async s => ({ ...s, model: await StreamModel.load(s.dir) }))),
];

for (const set of SETS) {
  const rows = manifest.filter(row => row.set === set).slice(0, LIMIT);
  for (const decoder of decoders) {
    let words = 0, creditedWords = 0, pages = 0, falseCredit = 0, cpu = 0, seconds = 0;
    const delays = [], delaysCompute = [], chunkCompute = [];
    for (const row of rows) {
      const audio = load(row.path);
      const page = pageWords(row.reference);
      const heard = [];
      let offset = 0;
      for (const piece of pieces(row, audio)) {
        if (decoder.offline) {
          const started = process.cpuUsage();
          const expect = decoder.hot ? serverWords(expectedWords(pageWords(piece.reference), language)) : [];
          const result = await recognizeReading(piece.samples, language, expect);
          const used = process.cpuUsage(started); cpu += (used.user + used.system) / 1e6;
          heard.push(...result.text.split(/\s+/).filter(Boolean));
        } else {
          const stream = new GigaStream(decoder.model, { language, contextMs: decoder.context });
          const local = pageWords(piece.reference);
          const ahead = new VerifiedReadingCursor();
          ahead.setPage(local);
          let shown = 0;
          for (let at = 0; at < piece.samples.length; at += PACKET) {
            const t0 = performance.now(), cpu0 = stream.cpu;
            const got = await stream.accept(piece.samples.subarray(at, at + PACKET));
            const ms = performance.now() - t0;
            if (stream.cpu > cpu0) chunkCompute.push(ms);
            const index = ahead.ahead(got.map(([text]) => text));
            const now = (Math.min(at + PACKET, piece.samples.length) + offset) / RATE;
            for (; shown < index; shown++) {
              const end = row.ends?.[shown + heard.length];
              if (end == null || row.segments) continue;
              delays.push(now - end); delaysCompute.push(now + ms / 1000 - end);
            }
          }
          const words = await stream.accept(new Float32Array(0), true);
          cpu += stream.cpu;
          heard.push(...words.map(([text]) => text));
        }
        seconds += piece.samples.length / RATE;
        offset += piece.samples.length;
      }
      const result = credit(page, heard);
      if (set === "substitute" || set === "skip") { if (result.credited.has(row.target)) falseCredit++; }
      else { words += page.length; creditedWords += result.credited.size; if (result.finished) pages++; }
    }
    const pct = (a, b) => +(100 * a / Math.max(1, b)).toFixed(1);
    const ms = v => Number.isFinite(v) ? Math.round(v * 1000) : null;
    console.log("BENCH " + JSON.stringify({ language, set, decoder: decoder.label, recordings: rows.length,
      ...(set === "substitute" || set === "skip" ? { falseCredit: pct(falseCredit, rows.length) } : { wordCredit: pct(creditedWords, words), pagesFinished: pct(pages, rows.length) }),
      ...(delays.length ? { emitP50ms: ms(quantile(delays, .5)), emitP95ms: ms(quantile(delays, .95)), emitWithComputeP50ms: ms(quantile(delaysCompute, .5)),
        emitWithComputeP95ms: ms(quantile(delaysCompute, .95)), wordsTimed: delays.length } : {}),
      ...(chunkCompute.length ? { chunkComputeP50ms: Math.round(quantile(chunkCompute, .5)), chunkComputeP95ms: Math.round(quantile(chunkCompute, .95)) } : {}),
      corePerSecond: +(cpu / Math.max(1e-9, seconds)).toFixed(3) }));
  }
}
process.exit(0);
