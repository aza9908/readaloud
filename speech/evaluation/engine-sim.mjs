// Replays real recordings through the exact live-reading engine the website runs
// (ReadingAudio windows and probes → server GigaAM decode → CtcReading → VerifiedReadingCursor)
// on a simulated clock, and measures what the child sees: how long after finishing a word the
// cursor moves on. Decode time is real; network round trip is added.
//
// Two pacings per recording: "fluent" (the original audio) and "word" (a pause after every word,
// like a 5-7 year old reading word by word, which is where a stuck cursor hurts most).
//
// The scorecard (SCORECARD.md) adds three reading mistakes built from the same voice's single-word
// clips (isolated.json), with SIM_PACINGS=word,fluent,skip,substitute,silence:
//   skip        one page word left out: is it credited anyway?
//   substitute  one page word replaced by a different word of the book: is the page word credited?
//   silence     only room noise where a page should be read: is any word credited?
// and per pacing the stalls per page and the drift between the cursor and the reader.
//
// Usage: node --import tsx speech/evaluation/engine-sim.mjs ru|kk DIR [LIMIT]
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";
import { performance } from "node:perf_hooks";
import { ReadingAudio } from "../../src/lib/readingAudio.ts";
import { VerifiedReadingCursor } from "../../src/lib/verifiedReading.ts";
import { normalizeWord } from "../../src/lib/alignment.ts";
import { EXPECTED_WORDS, expectedWords } from "../../src/lib/expectedWords.ts";

const require = createRequire(import.meta.url);
const { recognizeReading, textAware, hotwordScore } = require("../model.js");
const [language, dir, limitArg] = process.argv.slice(2);
const RATE = 16000;
const CHUNK = 1024;          // what the audio worklet delivers, roughly
const RTT = Number(process.env.SIM_RTT ?? 0.12);
const PAUSE = Number(process.env.SIM_PAUSE ?? 0.65);
const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8")).slice(0, Number(limitArg ?? 24));
let DEBUG = process.env.SIM_DEBUG === "1";
// SIM_TUNE='{"firstProbe":0.6}' tries other engine timings without changing the app. Keys of
// VerifiedReadingCursor.rules and ReadingFocus.tuning go there, so the release reading rules can be
// scored as a same-run control: {"passContext":0,"lateCredit":0,"falseStart":0,"focusStrict":0}.
// Keys of PredictiveFocus.tuning / SyllableTracker.tuning switch the predictive focus ({"enabled":0} = off);
// it moves the focus only, never credit.
let ReadingFocus, PredictiveFocus, SyllableTracker;
try { ({ ReadingFocus } = await import("../../src/lib/readingFocus.ts")); } catch { ReadingFocus = undefined; }
try { ({ PredictiveFocus } = await import("../../src/lib/predictiveFocus.ts")); } catch { PredictiveFocus = undefined; }
try { ({ SyllableTracker } = await import("../../src/lib/syllableTracker.ts")); } catch { SyllableTracker = undefined; }
for (const [key, value] of Object.entries(JSON.parse(process.env.SIM_TUNE || "{}"))) {
  if (ReadingFocus && key in ReadingFocus.tuning) ReadingFocus.tuning[key] = value;
  else if (PredictiveFocus && key in PredictiveFocus.tuning) PredictiveFocus.tuning[key] = value;
  else if (SyllableTracker && key in SyllableTracker.tuning) SyllableTracker.tuning[key] = value;
  else if (VerifiedReadingCursor.rules && key in VerifiedReadingCursor.rules) VerifiedReadingCursor.rules[key] = value;
  else ReadingAudio.tuning[key] = value;
}
// SIM_TUNE {"simDebug":1}: the per-recording trace of SIM_DEBUG, for a scorecard run (which passes only SIM_TUNE).
if (ReadingAudio.tuning.simDebug === 1) DEBUG = true;
console.log("TUNING " + JSON.stringify({ ...ReadingAudio.tuning, textAware, hotwordScore, beamPaths: process.env.BOOKSER_BEAM_PATHS ?? 4,
  rules: VerifiedReadingCursor.rules ?? "release", focus: ReadingFocus?.tuning ?? "release", predictive: PredictiveFocus?.tuning ?? "none" }));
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

// What a reading session's request carries besides the words (PR #79: the cursor index and the
// server's memory of the last word heard); used only where this checkout has them.
const { expectedContext } = await import("../../src/lib/expectedWords.ts");
let SessionContext;
try { ({ SessionContext } = require("../context.js")); } catch { SessionContext = undefined; }
// A word the reader has finished but the cursor has not passed for this long is a stall.
const STALL_S = 1.5;
// Native GigaAM streaming (BOOKSER_STREAMING, speech/streaming.js): stream looks as ServerReading sends them,
// one at a time, each costing its measured time × SIM_STREAM_SCALE (default 1); their words move the focus
// only (ReadingAudio.acceptStream), so credit, false credit and stalls must not change.
const streaming = process.env.BOOKSER_STREAMING ? require("../streaming.js").createStreaming() : undefined;
const streamChunk = streaming?.chunkSeconds(language) ?? 0;
if (streamChunk) await streaming.warm();
console.log("SIM-STREAM " + JSON.stringify({ language, chunk: streamChunk }));
let streamPages = 0;

async function live(audio, reference, truth) {
  const engine = new ReadingAudio(RATE);
  engine.streamChunk = streamChunk;
  const streamKey = "sim:" + (++streamPages).toString(16).padStart(16, "0");
  let streamFlight;
  const cursor = new VerifiedReadingCursor();
  cursor.setPage(words(reference));
  const credited = [], focused = [], verifiedAt = [];
  let behindSum = 0, aheadMax = 0, aheadSamples = 0, samplesTaken = 0;
  const page = words(reference);
  let simNow = 0;
  // What the child sees: the purple focus moves past a word as soon as a partial result hears it
  // (same rule as showHeard in useSpeechReader).
  const focus = ReadingFocus ? new ReadingFocus(cursor) : undefined;
  focus?.setPage?.(page, language);
  const moved = to => { for (let w = cursor.cursor; w < to; w++) if (focused[w] === undefined) focused[w] = simNow; };
  // The predictive focus (useSpeechReader showNucleus / showTick).
  if (focus?.nucleus && engine.tracker) {
    engine.tracker.onNucleus = nucleus => moved(focus.nucleus(nucleus));
    engine.onBlock = time => moved(focus.tick(time));
  }
  engine.onTentative = (spoken, settle = false, timing) => {
    if (focus) {
      moved(focus.heard(spoken, settle, timing));
      return;
    }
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
  const session = SessionContext ? new SessionContext() : undefined;
  let utterance;
  const tail = new Float32Array(Math.round(RATE * 2.5));
  const total = audio.length + tail.length;
  for (let pos = 0; pos < total; pos += CHUNK) {
    const chunk = new Float32Array(CHUNK);
    for (let i = 0; i < CHUNK; i++) chunk[i] = (pos + i < audio.length ? audio[pos + i] : 0) + noise();
    const now = (pos + CHUNK) / RATE;
    simNow = now;
    engine.push(chunk);
    if (flight && now >= flight.done) {
      const { snapshot, result, seconds } = flight;
      flight = undefined;
      engine.accept(snapshot, result, seconds, (text, final) => {
        const before = cursor.cursor;
        const { accepted, mismatch, matched, skipped, recovered = [] } = cursor.confirm(text, final);
        verified += matched + recovered.length; skippedWords += (skipped?.length ?? 0) - recovered.length;
        // Credited = passed and not among the skipped (a skipped word is shown, never credited),
        // or passed over and then heard exactly on the next attempt (lateCredit).
        for (let w = before; w < cursor.cursor; w++) if (!skipped?.includes(w)) verifiedAt[w] = now;
        for (const w of recovered) verifiedAt[w] = now;
        if (DEBUG) console.log(`  t=${now.toFixed(2)} deliver ${final ? "FINAL" : "part "} «${text}» accepted=${accepted} mismatch=«${mismatch}» cursor ${before}->${cursor.cursor} expect «${cursor.wordAt(cursor.cursor)}»`);
        for (let w = before; w < cursor.cursor; w++) { credited[w] = now; if (focused[w] === undefined) focused[w] = now; }
        return accepted;
      });
    }
    if (streamFlight && now >= streamFlight.done) {
      if (streamFlight.answer) engine.acceptStream(streamFlight.snapshot, streamFlight.answer);
      streamFlight = undefined;
    }
    if (streamChunk && !streamFlight) {
      const snapshot = engine.streamSnapshot();
      if (snapshot) {
        const started = performance.now();
        let answer;
        try { answer = await streaming.accept(streamKey, language, snapshot.id, snapshot.offset, snapshot.samples); }
        catch { engine.streamFailed(snapshot); }
        const seconds = (performance.now() - started) / 1000 * Number(process.env.SIM_STREAM_SCALE ?? 1);
        streamFlight = { snapshot, answer, done: now + seconds + RTT };
      }
    }
    if (!flight) {
      const snapshot = engine.snapshot();
      if (snapshot) {
        const started = performance.now();
        // The same page context the app sends: the word before the cursor and the next few.
        const from = Math.max(0, cursor.cursor - 1);
        const around = Array.from({ length: EXPECTED_WORDS + 1 }, (_, i) => cursor.wordAt(from + i));
        let expect = expectedWords(around, language), options;
        if (expectedContext) {
          const context = expectedContext(around, cursor.cursor > 0 ? 1 : 0, language);
          expect = context.expect;
          if (session && snapshot.utterance !== utterance) { utterance = snapshot.utterance; session.begin(); }
          options = { at: context.at >= 0 ? context.at : undefined, lead: snapshot.lead, session };
        }
        const result = await recognizeReading(snapshot.samples, language, expect, options);
        // SIM_DECODE_SCALE: scale this machine's decode time to the production server's
        // (measured on the VPS: 1 s window 0.17 s, 2 s window 0.22-0.26 s).
        // SIM_DECODE_FIXED="A,B": a fixed decode time of A + B × window seconds instead of the measured
        // one, so a replay gives the same answer every time (the scorecard; its latency is measured apart).
        const fixed = process.env.SIM_DECODE_FIXED?.split(",").map(Number);
        const seconds = fixed?.length === 2 ? fixed[0] + fixed[1] * snapshot.samples.length / RATE
          : (performance.now() - started) / 1000 * Number(process.env.SIM_DECODE_SCALE ?? 1);
        requests++; decodeMs += seconds * 1000;
        flight = { snapshot, result, seconds: seconds + RTT, done: now + seconds + RTT };
        if (DEBUG) console.log(`  t=${now.toFixed(2)} probe ${snapshot.final ? "final" : "partial"} window=${(snapshot.samples.length / RATE).toFixed(2)}s heard «${result.text}»`);
      }
    }
    // Drift: page words the reader has finished minus words the cursor has passed.
    if (truth && pos < audio.length) {
      const read = truth.filter(end => end !== undefined && end <= now).length;
      const gap = read - cursor.cursor;
      samplesTaken++;
      if (gap > 0) behindSum += gap;
      if (gap < 0) { aheadSamples++; aheadMax = Math.max(aheadMax, -gap); }
    }
  }
  return { credited, focused, verifiedAt, requests, decodeMs, total: words(reference).length, finished: cursor.cursor, verified, skippedWords,
    endTime: total / RATE, driftBehind: samplesTaken ? behindSum / samplesTaken : 0, driftAheadMax: aheadMax, aheadShare: samplesTaken ? aheadSamples / samplesTaken : 0 };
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

/** Stall episodes: a word the cursor sat on for more than STALL_S after the reader had finished it. */
function stallsOf(run, truth) {
  let count = 0, arrived = 0;
  for (let w = 0; w < run.total; w++) {
    if (truth[w] === undefined) continue;
    const moved = run.credited[w];
    const since = Math.max(truth[w], arrived);
    if (moved === undefined) { if (run.endTime - since > STALL_S) count++; break; }
    if (moved - since > STALL_S) count++;
    arrived = moved;
  }
  return count;
}

// ── reading mistakes, built from the single-word clips of each sentence ──
function mistakes() {
  const isolated = JSON.parse(readFileSync(join(dir, "isolated.json"), "utf8"));
  const sentences = new Map();
  for (const row of isolated) {
    const s = Number(/^iso-(\d+)-/.exec(row.path)?.[1]);
    if (!sentences.has(s)) sentences.set(s, []);
    sentences.get(s).push(row);
  }
  const clean = word => normalizeWord(word);
  const all = isolated.filter(row => clean(row.reference).length >= 3);
  const distance = (a, b) => {
    a = [...a]; b = [...b];
    let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) { const next = [i]; for (let j = 1; j <= b.length; j++) next.push(Math.min(prev[j] + 1, next[j - 1] + 1, prev[j - 1] + (a[i - 1] !== b[j - 1]))); prev = next; }
    return prev[b.length];
  };
  const pages = [];
  for (const [s, clips] of [...sentences].sort((a, b) => a[0] - b[0]).slice(0, Number(limitArg ?? 24))) {
    if (clips.length < 3) continue;
    // The word to leave out or replace: a word of 3+ letters, not the first or the last.
    const middle = clips.map((clip, i) => i).filter(i => i > 0 && i < clips.length - 1 && clean(clips[i].reference).length >= 3);
    if (!middle.length) continue;
    const target = middle[s % middle.length];
    const said = clean(clips[target].reference);
    const others = all.filter(row => !clips.includes(row) && distance(clean(row.reference), said) >= 2 &&
      Math.abs([...clean(row.reference)].length - [...said].length) <= 2);
    const substitute = others[(s * 7 + 3) % Math.max(1, others.length)];
    pages.push({ s, clips, target, substitute });
  }
  return pages;
}
function concat(parts) {
  const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const part of parts) { out.set(part, at); at += part.length; }
  return out;
}
/** The sentence read word by word from its clips; `replace` maps a word index to another clip or null (left out). */
function readPage(page, replace = new Map()) {
  const parts = [new Float32Array(Math.round(RATE * 0.5))];
  for (let i = 0; i < page.clips.length; i++) {
    const clip = replace.has(i) ? replace.get(i) : page.clips[i];
    if (!clip) continue;
    parts.push(load(clip.path), new Float32Array(Math.round(RATE * 0.35)));
  }
  return concat(parts);
}
/** Room noise only: faint hiss, a low hum and two taps, for as long as the page would take. */
function roomNoise(seconds, s) {
  let state = 97 + s;
  const rnd = () => { state = (state * 1103515245 + 12345) & 0x7fffffff; return state / 0x7fffffff - .5; };
  const n = Math.round(RATE * seconds);
  const audio = Float32Array.from({ length: n }, (_, i) => 0.006 * rnd() + 0.01 * Math.sin(2 * Math.PI * 100 * i / RATE));
  for (let t = 0; t < 2; t++) { const at = Math.floor((0.2 + 0.5 * t) * n); for (let k = 0; k < 600 && at + k < n; k++) audio[at + k] += 0.15 * rnd() * Math.exp(-k / 90); }
  return audio;
}

for (const pacing of ["skip", "substitute", "silence"].filter(p => (process.env.SIM_PACINGS ?? "").split(",").includes(p))) {
  let runs = 0, wrongCredit = 0, recovered = 0, creditedWords = 0, pageWords = 0;
  for (const page of mistakes()) {
    const reference = page.clips.map(clip => clip.reference).join(" ");
    let audio;
    if (pacing === "skip") audio = readPage(page, new Map([[page.target, null]]));
    else if (pacing === "substitute") { if (!page.substitute) continue; audio = readPage(page, new Map([[page.target, page.substitute]])); }
    else audio = roomNoise(0.5 + 0.9 * page.clips.length, page.s);
    const run = await live(audio, reference);
    runs++;
    if (pacing === "silence") { const any = run.verifiedAt.some(t => t !== undefined); wrongCredit += any ? 1 : 0; creditedWords += run.verifiedAt.filter(t => t !== undefined).length; pageWords += run.total; }
    else {
      wrongCredit += run.verifiedAt[page.target] !== undefined ? 1 : 0;
      // The reader went on after the mistake: does the cursor follow to the end of the page?
      recovered += run.finished >= run.total ? 1 : 0;
    }
    if (DEBUG) console.log(`MISTAKE ${pacing} «${reference}» target «${page.clips[page.target].reference}» -> ${run.verifiedAt[page.target] !== undefined ? "CREDITED" : "refused"}`);
  }
  const report = { language, pacing, recordings: runs, falseCredit: (100 * wrongCredit / Math.max(1, runs)).toFixed(1) + "%" };
  if (pacing === "silence") report.wordsCredited = (100 * creditedWords / Math.max(1, pageWords)).toFixed(1) + "%";
  else report.pagesFinished = (100 * recovered / Math.max(1, runs)).toFixed(1) + "%";
  console.log("ENGINE " + JSON.stringify(report));
}

for (const pacing of (process.env.SIM_PACINGS ?? "word,fluent").split(",").filter(p => p === "word" || p === "fluent")) {
  const lags = [], stalls = [], focusLags = [];
  let creditedWords = 0, verifiedWords = 0, skippedTotal = 0, totalWords = 0, pages = 0, requests = 0, audioSeconds = 0, decodeMs = 0;
  let cleanPages = 0, stallEpisodes = 0, driftBehind = 0, driftAheadMax = 0, aheadShare = 0;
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
    const run = await live(audio, row.reference, truth);
    if (run.verified >= run.total) cleanPages++;
    stallEpisodes += stallsOf(run, truth);
    driftBehind += run.driftBehind; driftAheadMax = Math.max(driftAheadMax, run.driftAheadMax); aheadShare += run.aheadShare;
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
    cleanPages: (100 * cleanPages / Math.max(1, stalls.length)).toFixed(1) + "%",
    stallsPerPage: +(stallEpisodes / Math.max(1, stalls.length)).toFixed(2),
    driftBehindWords: +(driftBehind / Math.max(1, stalls.length)).toFixed(2),
    driftAheadMaxWords: driftAheadMax,
    aheadShare: (100 * aheadShare / Math.max(1, stalls.length)).toFixed(1) + "%",
    requestsPerAudioSecond: +(requests / audioSeconds).toFixed(2),
    decodeMsMean: Math.round(decodeMs / Math.max(1, requests)),
  };
  console.log("ENGINE " + JSON.stringify(report));
}
