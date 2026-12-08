// Replays real recordings through the exact live-reading engine the website runs
// (ReadingAudio windows and probes → server GigaAM decode → CtcReading → VerifiedReadingCursor)
// on a simulated clock, and measures what the child sees: how long after finishing a word the
// cursor moves on. Decode time is real; network round trip is added.
//
// Two pacings per recording: "fluent" (the original audio) and "word" (a pause after every word,
// like a 5-7 year old reading word by word, which is where a stuck cursor hurts most).
//
// Usage: node --import tsx speech/evaluation/engine-sim.mjs ru|kk DIR [LIMIT]
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";
import { performance } from "node:perf_hooks";
import { ReadingAudio } from "../../src/lib/readingAudio.ts";
import { VerifiedReadingCursor } from "../../src/lib/verifiedReading.ts";
import { normalizeWord } from "../../src/lib/alignment.ts";
import { EXPECTED_WORDS, expectedContext } from "../../src/lib/expectedWords.ts";

const require = createRequire(import.meta.url);
const { recognizeReading, textAware, hotwordScore, contextSources, pitchConfig, verifyConfig } = require("../model.js");
const { SessionContext } = require("../context.js");
const [language, dir, limitArg] = process.argv.slice(2);
const RATE = 16000;
const CHUNK = 1024;          // what the audio worklet delivers, roughly
const RTT = Number(process.env.SIM_RTT ?? 0.12);
const PAUSE = Number(process.env.SIM_PAUSE ?? 0.65);
const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8")).slice(0, Number(limitArg ?? 24));
const DEBUG = process.env.SIM_DEBUG === "1";
// SIM_TUNE='{"firstProbe":0.6}' tries other engine timings without changing the app.
if (process.env.SIM_TUNE) Object.assign(ReadingAudio.tuning, JSON.parse(process.env.SIM_TUNE));
console.log("TUNING " + JSON.stringify({ ...ReadingAudio.tuning, textAware, hotwordScore, beamPaths: process.env.BOOKSER_BEAM_PATHS ?? 4,
  contextSources, pitch: pitchConfig ?? null, secondOpinion: verifyConfig ?? null }));
const words = text => text.split(/\s+/).filter(w => /[\p{L}\p{N}]/u.test(w));

let seed = 7;
const noise = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed / 0x7fffffff - .5) * 0.004; };

function load(path) {
  const pcm = readFileSync(join(dir, path + ".s16"));
  const samples = new Float32Array(pcm.length / 2);
  for (let i = 0; i < samples.length; i++) samples[i] = pcm.readInt16LE(i * 2) / 32768;
  return samples;
}

/** Word spans [start, end] in seconds from a full decode (CTC token times). */
function wordSpans(result, duration) {
  // Same parsing as the engine (kazakhReadingPace timedWords): tokens, spaces between words.
  const spans = [];
  let current;
  result.tokens.forEach((token, i) => {
    if (!token.trim()) { if (current) spans.push(current); current = undefined; return; }
    const time = result.timestamps[i];
    if (!current) current = { start: time, end: time };
    current.end = time + 0.04;
  });
  if (current) spans.push(current);
  // A CTC token is emitted near the start of its sound; the word ends a little after the last one.
  return spans.map((span, i) => ({ start: span.start,
    end: Math.min(duration, spans[i + 1]?.start ?? duration, span.end + 0.12) }));
}

/** Insert a pause after every word; returns the new audio and when each word ends in it. */
function wordByWord(samples, spans) {
  // Cut in the quietest 10 ms between two words: CTC marks a word after its sound begins, so a
  // cut at the marks would clip the next word's onset.
  const hop = RATE / 100;
  const energy = t => { let e = 0; const from = Math.max(0, Math.round(t * RATE)); for (let k = from; k < Math.min(samples.length, from + hop); k++) e += samples[k] ** 2; return e; };
  const cuts = spans.map((span, i) => {
    if (i + 1 >= spans.length) return samples.length;
    const from = Math.max(span.start + 0.05, span.end - 0.1), to = Math.max(from + 0.01, spans[i + 1].start - 0.01);
    let best = from, quietest = Infinity;
    for (let t = from; t <= to; t += 0.01) { const e = energy(t); if (e < quietest) { quietest = e; best = t; } }
    return Math.round(best * RATE);
  });
  const pieces = [], ends = [];
  let from = 0, length = 0;
  cuts.forEach((cut, i) => {
    const piece = samples.subarray(from, Math.max(from, cut));
    pieces.push(piece); length += piece.length;
    ends.push((length - (cut / RATE - spans[i].end) * RATE) / RATE);
    const pause = new Float32Array(Math.round(PAUSE * RATE));
    pieces.push(pause); length += pause.length;
    from = cut;
  });
  const out = new Float32Array(length);
  let at = 0;
  for (const piece of pieces) { out.set(piece, at); at += piece.length; }
  return { audio: out, ends };
}

/** Which full-decode word finished each reference word (via the app's own cursor). */
function referenceEnds(reference, heardText, ends) {
  const cursor = new VerifiedReadingCursor();
  cursor.setPage(words(reference));
  const heard = heardText.split(/\s+/).filter(Boolean);
  const at = [];
  for (let n = 1; n <= heard.length; n++) {
    const before = cursor.cursor;
    cursor.confirm(heard.slice(0, n).join(" "), n === heard.length);
    for (let w = before; w < cursor.cursor; w++) at[w] = ends[Math.min(n - 1, ends.length - 1)];
  }
  return at;
}

async function live(audio, reference) {
  const engine = new ReadingAudio(RATE);
  const cursor = new VerifiedReadingCursor();
  cursor.setPage(words(reference));
  const credited = [], focused = [];
  const page = words(reference);
  let simNow = 0;
  // What the child sees: the purple focus moves past a word as soon as a partial result hears it
  // (same rule as showHeard in useSpeechReader).
  engine.onTentative = spoken => {
    let index = cursor.cursor;
    for (const token of spoken) {
      const said = normalizeWord(token);
      if (!said || token === "[unk]") continue;
      if (said !== normalizeWord(page[index] ?? "")) break;
      if (focused[index] === undefined) focused[index] = simNow;
      index++;
    }
  };
  let flight, requests = 0, decodeMs = 0, verified = 0, skippedWords = 0;
  // What the server keeps for the reading session (memory only): the end of the last word heard.
  const session = new SessionContext();
  let utterance;
  const tail = new Float32Array(Math.round(RATE * 2.5));
  const total = audio.length + tail.length;
  for (let pos = 0; pos < total; pos += CHUNK) {
    const chunk = new Float32Array(CHUNK);
    for (let i = 0; i < CHUNK; i++) chunk[i] = (pos + i < audio.length ? audio[pos + i] : 0) + noise();
    engine.push(chunk);
    const now = (pos + CHUNK) / RATE;
    simNow = now;
    if (flight && now >= flight.done) {
      const { snapshot, result, seconds } = flight;
      flight = undefined;
      engine.accept(snapshot, result, seconds, (text, final) => {
        const before = cursor.cursor;
        const { accepted, mismatch, matched, skipped } = cursor.confirm(text, final);
        verified += matched; skippedWords += skipped?.length ?? 0;
        if (DEBUG) console.log(`  t=${now.toFixed(2)} deliver ${final ? "FINAL" : "part "} «${text}» accepted=${accepted} mismatch=«${mismatch}» cursor ${before}->${cursor.cursor} expect «${cursor.wordAt(cursor.cursor)}»`);
        for (let w = before; w < cursor.cursor; w++) { credited[w] = now; if (focused[w] === undefined) focused[w] = now; }
        return accepted;
      });
    }
    if (!flight) {
      const snapshot = engine.snapshot();
      if (snapshot) {
        const started = performance.now();
        // The same page context the app sends: the word before the cursor and the next few.
        const from = Math.max(0, cursor.cursor - 1);
        // The app sends a fresh window (prevLength 0) when a new utterance starts.
        if (snapshot.utterance !== utterance) { utterance = snapshot.utterance; session.begin(); }
        const { expect, at } = expectedContext(Array.from({ length: EXPECTED_WORDS + 1 }, (_, i) => cursor.wordAt(from + i)), cursor.cursor > 0 ? 1 : 0, language);
        const result = await recognizeReading(snapshot.samples, language, expect, { at: at >= 0 ? at : undefined, lead: snapshot.lead, session });
        // SIM_DECODE_SCALE: scale this machine's decode time to the production server's
        // (measured on the VPS: 1 s window 0.17 s, 2 s window 0.22-0.26 s).
        const seconds = (performance.now() - started) / 1000 * Number(process.env.SIM_DECODE_SCALE ?? 1);
        requests++; decodeMs += seconds * 1000;
        flight = { snapshot, result, seconds: seconds + RTT, done: now + seconds + RTT };
        if (DEBUG) console.log(`  t=${now.toFixed(2)} probe ${snapshot.final ? "final" : "partial"} window=${(snapshot.samples.length / RATE).toFixed(2)}s heard «${result.text}»`);
      }
    }
  }
  return { credited, focused, requests, decodeMs, total: words(reference).length, finished: cursor.cursor, verified, skippedWords };
}

// Hypothesis check: is a word said on its own recognised as well as with the previous word before it?
if (process.env.SIM_ISOLATED === "1") {
  const norm = w => (w ?? "").toLowerCase().replace(/ё/g, "е").replace(/[^\p{L}\p{N}]/gu, "");
  const pad = new Float32Array(Math.round(RATE * 0.3));
  const join = (...parts) => { const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out; };
  let alone = 0, withContext = 0, total = 0;
  for (const row of manifest) {
    const samples = load(row.path);
    const full = await recognizeReading(samples, language);
    const spans = wordSpans(full, samples.length / RATE);
    const said = full.text.split(/\s+/).filter(Boolean);
    if (said.length !== spans.length) continue;
    const { audio, ends } = wordByWord(samples, spans);
    // Rebuild each word's piece from the word-by-word audio boundaries.
    let start = 0;
    const pieces = ends.map((end, i) => { const from = start; const to = Math.round((end + 0.02) * RATE); start = Math.round((end + PAUSE) * RATE) + (i + 1 < ends.length ? 0 : 0); return audio.subarray(from, Math.min(audio.length, to + Math.round(0.05 * RATE))); });
    for (let i = 1; i < pieces.length; i++) {
      total++;
      const a = (await recognizeReading(join(pad, pieces[i], pad), language)).text.split(/\s+/).filter(Boolean);
      if (norm(a.at(-1)) === norm(said[i])) alone++;
      const c = (await recognizeReading(join(pad, pieces[i - 1], pad, pieces[i], pad), language)).text.split(/\s+/).filter(Boolean);
      if (norm(c.at(-1)) === norm(said[i])) withContext++;
    }
  }
  console.log("ISOLATED " + JSON.stringify({ language, words: total, alone: (100 * alone / total).toFixed(1) + "%", withPreviousWord: (100 * withContext / total).toFixed(1) + "%" }));
  process.exit(0);
}

const quantile = (values, q) => values.length ? values[Math.min(values.length - 1, Math.floor(values.length * q))] : NaN;
for (const pacing of (process.env.SIM_PACINGS ?? "word,fluent").split(",")) {
  const lags = [], stalls = [], focusLags = [];
  let creditedWords = 0, verifiedWords = 0, skippedTotal = 0, totalWords = 0, pages = 0, requests = 0, audioSeconds = 0, decodeMs = 0;
  const prebuilt = manifest.some(row => row.pacing);
  for (const row of manifest) {
    if (prebuilt && row.pacing !== pacing) continue;
    const samples = load(row.path);
    let audio, truth;
    if (prebuilt && row.ends) {
      // Spoken word by word: the exact end of every page word is known.
      audio = samples; truth = row.ends;
    } else {
      const full = await recognizeReading(samples, language);
      const spans = wordSpans(full, samples.length / RATE);
      if (!spans.length) continue;
      const built = pacing === "word" && !prebuilt ? wordByWord(samples, spans) : { audio: samples, ends: spans.map(s => s.end) };
      audio = built.audio;
      truth = referenceEnds(row.reference, full.text, built.ends);
    }
    if (DEBUG) console.log(`REC ${row.path} ref «${row.reference}»\n  ends ${truth.map(e => e?.toFixed(2)).join(" ")}`);
    const run = await live(audio, row.reference);
    requests += run.requests; decodeMs += run.decodeMs; audioSeconds += audio.length / RATE;
    creditedWords += run.finished; totalWords += run.total; verifiedWords += run.verified; skippedTotal += run.skippedWords;
    if (run.finished >= run.total) pages++;
    let worst = 0;
    run.credited.forEach((time, w) => {
      if (truth[w] === undefined || time === undefined) return;
      const lag = time - truth[w];
      lags.push(lag); worst = Math.max(worst, lag);
    });
    stalls.push(worst);
    run.focused.forEach((time, w) => { if (truth[w] !== undefined && time !== undefined) focusLags.push(time - truth[w]); });
  }
  lags.sort((a, b) => a - b); stalls.sort((a, b) => a - b); focusLags.sort((a, b) => a - b);
  const report = {
    language, pacing, recordings: stalls.length,
    cursorReached: (100 * creditedWords / totalWords).toFixed(1) + "%",
    wordCredit: (100 * verifiedWords / totalWords).toFixed(1) + "%",
    skipped: (100 * skippedTotal / totalWords).toFixed(1) + "%",
    pagesFinished: (100 * pages / Math.max(1, stalls.length)).toFixed(1) + "%",
    focusMoveMedianS: +quantile(focusLags, .5).toFixed(2), focusMoveP90S: +quantile(focusLags, .9).toFixed(2),
    lagMedianS: +quantile(lags, .5).toFixed(2), lagP90S: +quantile(lags, .9).toFixed(2),
    over1sShare: (100 * lags.filter(l => l > 1).length / Math.max(1, lags.length)).toFixed(1) + "%",
    worstStallMedianS: +quantile(stalls, .5).toFixed(2),
    requestsPerAudioSecond: +(requests / audioSeconds).toFixed(2),
    decodeMsMean: Math.round(decodeMs / Math.max(1, requests)),
  };
  console.log("ENGINE " + JSON.stringify(report));
}
