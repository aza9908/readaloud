// Cursor latency harness: how long after a word ENDS in the audio does the karaoke cursor move
// past it, for a fast reader (150-250 words a minute). Recordings come from fast-reading.mjs.
//
// The path is the production one: the audio is delivered in microphone-sized blocks to the app's
// ReadingAudio; its looks go over HTTP to the real speech server (speech/kazakhstan.js, GigaAM
// with the page words as hotwords), in the delta format ServerReading sends; the answers go back
// through ReadingAudio.accept → CtcReading → VerifiedReadingCursor, and the visible cursor follows
// the rule of useSpeechReader (showHeard moves the purple word on as soon as it is heard, credit
// waits for verification). Time is simulated: decode time is a VPS model (or measured), network
// round trip is added, so a run is repeatable.
//
// Per word: lag = (visible cursor passed the word) − (the word's end in the audio), split into
//   chunk    microphone block: the word's end reaches ReadingAudio (worklet batching)
//   cadence  until a look whose window holds the word's end leaves (probe timer; `blocked` part:
//            the reader's previous look was still on its way)
//   looks    later looks needed before the word was heard (or verified, for credit)
//   decode   server decode of the look that moved the cursor
//   network  round trip
// Also: credit lag (the word is verified), words never passed, focus rollbacks, decode CPU per
// second of reading, and on the substitute/skip sets the false credit and false focus.
//
// Usage: node --import tsx speech/evaluation/cursor-latency.mjs ru|kk|en DIR
// Env: LAT_SETS (default joined-fast,joined-faster,fluent-fast,fluent-faster,substitute,skip)
//      LAT_RTT seconds (0.08)   LAT_CHUNK samples at 16 kHz per microphone block (old app 1365 = 4096 at 48 kHz)
//      LAT_DECODE "fixed:A,B" decode = A + B × window seconds (default 0.10,0.11, the VPS with hotwords)
//                 or "measured:SCALE" (this machine's time × SCALE)
//      LAT_TUNE JSON overrides of ReadingAudio.tuning, VerifiedReadingCursor.rules and ReadingFocus.tuning
//               (each key goes where it is defined; e.g. {"focusPrefix":3} or the release rules
//               {"passContext":0,"lateCredit":0,"falseStart":0,"focusStrict":0})   LAT_URL an already running speech server
//      LAT_TRACE file: request trace for reading-load.cjs   LAT_LIMIT recordings per set   LAT_LABEL
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";
import { performance } from "node:perf_hooks";
import { ReadingAudio } from "../../src/lib/readingAudio.ts";
import { VerifiedReadingCursor, UNKNOWN_WORD } from "../../src/lib/verifiedReading.ts";
import { normalizeWord } from "../../src/lib/alignment.ts";
import { EXPECTED_WORDS, expectedWords } from "../../src/lib/expectedWords.ts";

const require = createRequire(import.meta.url);
const [language, dir] = process.argv.slice(2);
const RATE = 16000;
const RTT = Number(process.env.LAT_RTT ?? 0.08);
const CHUNK = Number(process.env.LAT_CHUNK ?? 341);
const [decodeKind, decodeArgs] = (process.env.LAT_DECODE ?? "fixed:0.10,0.11").split(":");
const decodeFixed = decodeArgs.split(",").map(Number);
const LIMIT = Number(process.env.LAT_LIMIT ?? 1000);
const DEBUG = process.env.LAT_DEBUG === "1";
const SETS = (process.env.LAT_SETS ?? "joined-fast,joined-faster,fluent-fast,fluent-faster,substitute,skip").split(",");
// The shared focus rule (src/lib/readingFocus.ts) where this checkout has it; the release rule otherwise
// (the workflow runs this harness on the release branch's code as "before").
let ReadingFocus;
try { ({ ReadingFocus } = await import("../../src/lib/readingFocus.ts")); } catch { ReadingFocus = undefined; }
for (const [key, value] of Object.entries(JSON.parse(process.env.LAT_TUNE || "{}"))) {
  if (ReadingFocus && key in ReadingFocus.tuning) ReadingFocus.tuning[key] = value;
  else if (VerifiedReadingCursor.rules && key in VerifiedReadingCursor.rules) VerifiedReadingCursor.rules[key] = value;
  else ReadingAudio.tuning[key] = value;
}
const parallel = ReadingAudio.tuning.parallel ?? 1;
const label = process.env.LAT_LABEL ?? "";
console.log("LATENCY-CONFIG " + JSON.stringify({ label, language, rtt: RTT, chunk: CHUNK, decode: process.env.LAT_DECODE ?? "fixed:0.10,0.11", tuning: { ...ReadingAudio.tuning, parallel },
  rules: VerifiedReadingCursor.rules ?? "release", focus: ReadingFocus?.tuning ?? "release" }));
const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));

// ── the real speech server, in this process unless LAT_URL points to one ──
async function speechServer() {
  if (process.env.LAT_URL) return process.env.LAT_URL;
  const Module = require("node:module");
  const load = Module._load;
  Module._load = function (request, ...rest) {
    if (request === "firebase-functions/v2/https") return { HttpsError: class extends Error { constructor(code, message) { super(message); this.code = code; } } };
    return load.call(this, request, ...rest);
  };
  const { createSpeechServer } = require("../kazakhstan.js");
  // LAT_FAKE_DECODER=1: a decoder that hears each page word it was told to expect, one per 0.3 s of
  // window (a smoke test of the harness without the model; its numbers mean nothing).
  const readAloud = process.env.LAT_FAKE_DECODER === "1" ? async (samples, _language, expect) => {
    const count = Math.min(expect.length, Math.floor(samples.length / RATE / 0.3));
    const words = expect.slice(0, count);
    return { text: words.join(" "), tokens: words.flatMap((word, i) => i ? [" ", word] : [word]),
      timestamps: words.flatMap((_, i) => i ? [0.3 * i, 0.3 * i] : [0]) };
  } : undefined;
  const server = createSpeechServer({ verifyToken: async token => token, ...(readAloud && { readAloud }), usageFile: join(mkdtempSync(join(tmpdir(), "latency-")), "usage.sqlite") });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  server.unref();
  return `http://127.0.0.1:${server.address().port}`;
}
const url = (await speechServer()) + "/api/speech/reading";
const base64 = pcm => Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength).toString("base64");
const toPcm = samples => Int16Array.from(samples, sample => Math.round(Math.max(-1, Math.min(1, sample)) * (sample < 0 ? 32768 : 32767)));
async function post(body, family) {
  const response = await fetch(url, { method: "POST", headers: { authorization: "Bearer " + family, "content-type": "application/json" }, body: JSON.stringify(body) });
  const data = await response.json();
  if (!response.ok) throw Object.assign(new Error(data.code), { code: data.code });
  return data;
}
let sessions = 0;
const newSession = () => (++sessions).toString(16).padStart(24, "0");

function load(path) {
  const pcm = readFileSync(join(dir, path + ".s16"));
  const samples = new Float32Array(pcm.length / 2);
  for (let i = 0; i < samples.length; i++) samples[i] = pcm.readInt16LE(i * 2) / 32768;
  return samples;
}
const pageWords = text => text.split(/\s+/).filter(w => /[\p{L}\p{N}]/u.test(w));
let noiseSeed = 7;
const noise = () => { noiseSeed = (noiseSeed * 1103515245 + 12345) & 0x7fffffff; return (noiseSeed / 0x7fffffff - .5) * 0.004; };

/** Fluent recordings: word ends from one decode of each sentence (same parsing as engine-sim.mjs). */
async function sentenceEnds(samples, reference) {
  const page = pageWords(reference);
  const result = await post({ language, session: newSession(), prevLength: 0, keep: 0, pcm: base64(toPcm(samples)),
    expect: expectedWords(page, language) }, "truth");
  const spans = [];
  let current;
  result.tokens.forEach((token, i) => {
    if (!token.trim()) { if (current) spans.push(current); current = undefined; return; }
    const time = result.timestamps[i];
    if (!current) current = { start: time, end: time };
    current.end = time + 0.04;
  });
  if (current) spans.push(current);
  const duration = samples.length / RATE;
  const ends = spans.map((span, i) => Math.min(duration, spans[i + 1]?.start ?? duration, span.end + 0.12));
  // Which decoded word finished each page word: the app's own cursor decides.
  const cursor = new VerifiedReadingCursor();
  cursor.setPage(page);
  const heard = result.text.split(/\s+/).filter(Boolean);
  const at = new Array(page.length);
  for (let n = 1; n <= heard.length; n++) {
    const before = cursor.cursor;
    cursor.confirm(heard.slice(0, n).join(" "), n === heard.length);
    for (let w = before; w < cursor.cursor; w++) at[w] = ends[Math.min(n - 1, ends.length - 1)];
  }
  return at;
}
async function fluentEnds(samples, row) {
  const ends = [];
  for (const segment of row.segments) {
    const at = await sentenceEnds(samples.subarray(segment.start, segment.end), segment.reference);
    ends.push(...at.map(end => end === undefined ? undefined : end + segment.start / RATE));
  }
  return ends;
}

/** Requests per recording, for reading-load.cjs: when each look left and how much audio it held. */
const trace = [];
let traceRequests;

/** One page read aloud through the live engine. */
async function live(audio, reference, truth, family) {
  const page = pageWords(reference);
  const engine = new ReadingAudio(RATE);
  const cursor = new VerifiedReadingCursor();
  cursor.setPage(page);
  const session = newSession();
  traceRequests = [];
  trace.push({ seconds: (audio.length + RATE * 2.5) / RATE, requests: traceRequests });
  const passedAt = [], creditAt = [], focusHeard = [], movedBy = [], creditBy = [];
  const firstCover = [], blocked = [], timer = [];
  let focusAhead = 0, visible = 0, rollbacks = 0, focusMoved = 0, now = 0, retryAt = 0;
  const focus = ReadingFocus ? new ReadingFocus(cursor) : undefined;
  let sent, mover, looks = 0;
  const flights = [];
  let requests = 0, decodeSeconds = 0, measuredSeconds = 0, verified = 0, skippedWords = 0;
  const pass = (to, by, heard) => {
    for (let w = 0; w < to; w++) if (passedAt[w] === undefined) { passedAt[w] = now; movedBy[w] = by; focusHeard[w] = heard; }
  };
  // useSpeechReader showHeard: the focus moves on over words heard exactly, in order, from the cursor.
  engine.onTentative = (spoken, settle = false) => {
    let index = cursor.cursor;
    if (focus) {
      const [rolled, moved] = [focus.rolledBack, focus.moved];
      index = focus.heard(spoken, settle);
      rollbacks += focus.rolledBack - rolled;
      focusMoved += focus.moved - moved;
    } else {
      for (const token of spoken) {
        const said = normalizeWord(token);
        if (!said || token === UNKNOWN_WORD) continue;
        while (index < page.length && !normalizeWord(cursor.wordAt(index))) index++;
        const target = normalizeWord(cursor.wordAt(index));
        if (!target || said !== target) break;
        index++;
      }
      if (!settle) index = Math.max(index, Math.min(focusAhead, page.length));
      if (settle && focusAhead > cursor.cursor) rollbacks += focusAhead - cursor.cursor;
      if (!settle && index > Math.max(focusAhead, cursor.cursor)) focusMoved += index - Math.max(focusAhead, cursor.cursor);
      focusAhead = settle ? cursor.cursor : index;
    }
    // The last word is shown done only when credited (the page then turns).
    const shown = Math.min(index, page.length - 1);
    if (shown > visible) pass(shown, mover, true);
    visible = Math.max(cursor.cursor, shown);
  };
  // useSpeechReader handleTranscript (server engine: streaming confirm of each verified phrase).
  const deliver = (text, final) => {
    const before = cursor.cursor;
    const result = cursor.confirm(text, final);
    verified += result.matched;
    skippedWords += result.skipped?.length ?? 0;
    for (let w = before; w < cursor.cursor; w++) {
      if (!result.skipped?.includes(w)) { creditAt[w] = now; creditBy[w] = mover; }
    }
    // A word passed over, then heard exactly on the next attempt (VerifiedReadingCursor lateCredit).
    for (const w of result.recovered ?? []) { creditAt[w] = now; creditBy[w] = mover; verified++; }
    if (cursor.cursor > before) { pass(cursor.cursor, mover, false); visible = cursor.cursor; }
    if (DEBUG) console.log(`  t=${now.toFixed(2)} ${final ? "FINAL" : "part "} «${text}» ${before}->${cursor.cursor}${result.mismatch ? " mismatch «" + result.mismatch + "»" : ""}`);
    return result.accepted;
  };

  const tail = new Float32Array(Math.round(RATE * 2.5));
  const total = audio.length + tail.length;
  const ends = truth.map(end => end === undefined ? undefined : Math.ceil(end * RATE / CHUNK) * CHUNK / RATE);
  for (let pos = 0; pos < total; pos += CHUNK) {
    const chunk = new Float32Array(CHUNK);
    for (let i = 0; i < CHUNK; i++) chunk[i] = (pos + i < audio.length ? audio[pos + i] : 0) + noise();
    engine.push(chunk);
    now = (pos + CHUNK) / RATE;
    // Answers arrive in the order they are ready.
    flights.sort((a, b) => a.done - b.done);
    while (flights.length && flights[0].done <= now) {
      const flight = flights.shift();
      mover = flight;
      engine.accept(flight.snapshot, flight.result, flight.seconds, deliver);
      mover = undefined;
    }
    let sentNow;
    const allowed = engine.looksAllowed ?? parallel;
    if (flights.length < allowed && now >= retryAt) {
      const snapshot = engine.snapshot();
      if (snapshot) {
        const from = Math.max(0, cursor.cursor - 1);
        const expect = expectedWords(Array.from({ length: EXPECTED_WORDS + 1 }, (_, i) => cursor.wordAt(from + i)), language);
        const pcm = toPcm(snapshot.samples);
        // The delta ServerReading sends: the new tail joined to the window sent last.
        const dropped = sent && sent.utterance === snapshot.utterance ? Math.round(snapshot.offset - sent.offset) : -1;
        const keep = sent && dropped >= 0 ? Math.min(sent.pcm.length - dropped, pcm.length) : 0;
        const usable = keep > 0 && dropped >= 0;
        const id = ++looks;
        const body = { language, session, id, ...(usable ? { prevId: sent.id } : {}), prevLength: usable ? sent.pcm.length : 0, keep: usable ? keep : 0,
          pcm: base64(usable ? pcm.subarray(keep) : pcm), ...(expect.length ? { expect } : {}) };
        sent = { utterance: snapshot.utterance, offset: snapshot.offset, pcm, id };
        const started = performance.now();
        let result;
        try { result = await post(body, family); }
        catch (error) {
          if (error.code !== "resend") throw error;
          const { prevId, ...whole } = body;
          result = await post({ ...whole, prevLength: 0, keep: 0, pcm: base64(pcm) }, family);
        }
        const wall = (performance.now() - started) / 1000;
        const window = snapshot.samples.length / RATE;
        const decode = decodeKind === "fixed" ? decodeFixed[0] + decodeFixed[1] * window : wall * Number(decodeArgs);
        requests++; decodeSeconds += decode; measuredSeconds += wall;
        const windowEnd = snapshot.utterance.start / RATE + snapshot.end;
        const flight = { snapshot, result, seconds: decode + RTT, sent: now, done: now + decode + RTT, decode, windowEnd };
        flights.push(flight);
        traceRequests.push({ t: +now.toFixed(3), window: +window.toFixed(3), fresh: +((usable ? pcm.length - keep : pcm.length) / RATE).toFixed(3), final: snapshot.final });
        for (let w = 0; w < page.length; w++) if (firstCover[w] === undefined && truth[w] !== undefined && windowEnd >= truth[w]) firstCover[w] = flight;
        sentNow = true;
        if (DEBUG) console.log(`  t=${now.toFixed(2)} look ${snapshot.final ? "final" : "part"} ${window.toFixed(2)}s «${result.text}»`);
      }
    }
    // Waiting words: the end is in the engine, no look holding it has left yet.
    if (!sentNow) for (let w = 0; w < page.length; w++) {
      if (ends[w] === undefined || ends[w] > now || firstCover[w] || passedAt[w] !== undefined) continue;
      const step = CHUNK / RATE;
      if (flights.length >= (engine.looksAllowed ?? parallel) || now < retryAt) blocked[w] = (blocked[w] ?? 0) + step;
      else timer[w] = (timer[w] ?? 0) + step;
    }
  }
  return { page, passedAt, creditAt, movedBy, creditBy, focusHeard, firstCover, blocked, timer, ends, rollbacks, focusMoved,
    requests, decodeSeconds, measuredSeconds, verified, skippedWords, finished: cursor.cursor >= page.length, seconds: audio.length / RATE };
}

const quantile = (values, q) => {
  if (!values.length) return NaN;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))];
};
const ms = value => Number.isFinite(value) ? Math.round(value * 1000) : null;
const mean = values => values.length ? values.reduce((a, b) => a + b, 0) / values.length : NaN;

let family = 0;
for (const set of SETS) {
  const rows = manifest.filter(row => row.set === set).slice(0, LIMIT);
  if (!rows.length) continue;
  const lags = [], creditLags = [], parts = [], wpm = [], lastLags = [], innerLags = [];
  let words = 0, passed = 0, credited = 0, pages = 0, rollbacks = 0, focusMoved = 0, requests = 0, decodeSeconds = 0, measuredSeconds = 0, seconds = 0, skipped = 0;
  let falseCredit = 0, falseFocus = 0, mistakes = 0;
  for (const row of rows) {
    const audio = load(row.path);
    const truth = row.ends ?? await fluentEnds(audio, row);
    if (DEBUG) console.log(`REC ${row.path} «${row.reference}» ends ${truth.map(e => e?.toFixed(2)).join(" ")}`);
    const run = await live(audio, row.reference, truth, "reader" + (++family % 4));
    if (row.wpm) wpm.push(row.wpm);
    rollbacks += run.rollbacks; focusMoved += run.focusMoved; requests += run.requests; decodeSeconds += run.decodeSeconds; measuredSeconds += run.measuredSeconds; seconds += run.seconds;
    skipped += run.skippedWords;
    if (run.finished) pages++;
    if (set === "substitute" || set === "skip") {
      mistakes++;
      if (run.creditAt[row.target] !== undefined) falseCredit++;
      if (run.focusHeard[row.target]) falseFocus++;
      continue;
    }
    run.page.forEach((_, w) => {
      if (truth[w] === undefined) return;
      words++;
      if (run.creditAt[w] !== undefined) { credited++; creditLags.push(run.creditAt[w] - truth[w]); }
      if (run.passedAt[w] === undefined) return;
      passed++;
      const lag = run.passedAt[w] - truth[w];
      lags.push(lag);
      (w === run.page.length - 1 ? lastLags : innerLags).push(lag);
      const by = run.movedBy[w], first = run.firstCover[w];
      if (!by || !first) { parts.push({ lag, early: true }); return; }
      if (by.sent < first.sent) { parts.push({ lag, early: true }); return; }
      parts.push({ lag, chunk: run.ends[w] - truth[w], blocked: run.blocked[w] ?? 0, timer: run.timer[w] ?? 0,
        cadence: first.sent - run.ends[w], looks: by.sent - first.sent, decode: by.decode, network: RTT });
    });
  }
  const report = { label, language, set, recordings: rows.length, wpmMedian: quantile(wpm, .5) || undefined };
  if (set === "substitute" || set === "skip") {
    Object.assign(report, { falseCredit: (100 * falseCredit / Math.max(1, mistakes)).toFixed(1) + "%",
      falseFocus: (100 * falseFocus / Math.max(1, mistakes)).toFixed(1) + "%", focusMoved, wrongFocus: (100 * rollbacks / Math.max(1, focusMoved)).toFixed(1) + "%", pagesFinished: (100 * pages / rows.length).toFixed(1) + "%" });
  } else {
    const timed = parts.filter(part => !part.early);
    const worst = timed.filter(part => part.lag >= quantile(lags, .9));
    const split = list => Object.fromEntries(["chunk", "timer", "blocked", "looks", "decode", "network"].map(key => [key, ms(mean(list.map(part => part[key])))]));
    Object.assign(report, {
      words, lagP50ms: ms(quantile(lags, .5)), lagP95ms: ms(quantile(lags, .95)), lagMeanMs: ms(mean(lags)),
      // Without the page's last word, which is shown done only when credited (the page then turns).
      innerP50ms: ms(quantile(innerLags, .5)), innerP95ms: ms(quantile(innerLags, .95)), lastWordP50ms: ms(quantile(lastLags, .5)),
      creditP50ms: ms(quantile(creditLags, .5)), creditP95ms: ms(quantile(creditLags, .95)),
      neverPassed: (100 * (words - passed) / Math.max(1, words)).toFixed(1) + "%",
      wordCredit: (100 * credited / Math.max(1, words)).toFixed(1) + "%", skipped: (100 * skipped / Math.max(1, words)).toFixed(1) + "%",
      pagesFinished: (100 * pages / rows.length).toFixed(1) + "%", earlyShare: (100 * (parts.length - timed.length) / Math.max(1, parts.length)).toFixed(1) + "%",
      rollbackWordsPerPage: +(rollbacks / rows.length).toFixed(2),
      // Wrong optimistic highlights: words the focus passed before verification that it then had to give back.
      focusMoved, wrongFocus: (100 * rollbacks / Math.max(1, focusMoved)).toFixed(1) + "%",
      meanSplitMs: split(timed), slowestTenthSplitMs: split(worst),
    });
  }
  Object.assign(report, { requestsPerSecond: +(requests / seconds).toFixed(2), decodeCpuPerSecond: +(decodeSeconds / seconds).toFixed(3),
    measuredDecodeMs: Math.round(1000 * measuredSeconds / Math.max(1, requests)) });
  console.log("LATENCY " + JSON.stringify(report));
}
if (process.env.LAT_TRACE) writeFileSync(process.env.LAT_TRACE, JSON.stringify(trace));
process.exit(0);
