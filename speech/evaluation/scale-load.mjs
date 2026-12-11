// Load test at scale: N children reading aloud with the app's pacing (speech/ASR traffic) and M
// families using the data API at the same time, in steps of rising load, against running servers
// (one or several speech workers behind nginx, the data server alone or in cluster mode).
// It finds the knee of the latency curve and reports the measured cost per reader.
//
// Usage:
//   node speech/evaluation/scale-load.mjs --speech http://127.0.0.1:8080 --metrics http://127.0.0.1:9001,http://127.0.0.1:9002 \
//     --steps 2,4,8,12,16 --step-seconds 40 [--data http://127.0.0.1:8798 --origin http://127.0.0.1:4173 --families 200]
//
// Reader model (src/lib/readingAudio.ts tuning, kept in step with the app):
//   - a child reads 40-120 words a minute (0.5-1.5 s a word), phrases of 3-8 words, 0.8-2 s quiet
//     between phrases, a page every 4-6 phrases with 3-6 s for the page turn and Shyraq's line;
//   - while speaking, a look leaves every max(minProbe, paceShare x word time, decodeShare x last
//     answer) seconds, one look in flight; the window grows from 0.3 s up to minWindow (4.8 s) and is
//     then trimmed to leftContext (1.05 s) plus the new audio, sent as a delta (new audio only);
//   - one probe at each pause; nothing during page turns.
// Audio is real Kazakh speech from test/fixtures (no child's voice is used anywhere).
// Data model (src/lib/bookserStore.ts, ReadingPage autosave): a reading family saves a checkpoint
// every 15 s and reads a document every 20 s; a browsing parent polls the profiles list every 2.5 s.
//
// Output: one "SCALE {json}" line per step and "SCALE-SUMMARY {json}" with the knee: the highest
// step whose reading answer p95 <= --slo (1.5 s) with fewer than 2 % of looks refused.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const args = Object.fromEntries(process.argv.slice(2).reduce((pairs, arg, i, all) => {
  if (arg.startsWith("--")) pairs.push([arg.slice(2), all[i + 1]?.startsWith("--") ? "1" : all[i + 1]]);
  return pairs;
}, []));
const speechUrl = args.speech;
const metricUrls = (args.metrics ?? "").split(",").filter(Boolean);
const steps = (args.steps ?? "4,8,12,16").split(",").map(Number);
const stepSeconds = Number(args["step-seconds"] ?? 40);
const warmSeconds = Number(args["warm-seconds"] ?? 8);
const slo = Number(args.slo ?? 1.5);
const dataUrl = args.data;
const origin = args.origin ?? "http://127.0.0.1:4173";
const families = Number(args.families ?? 0);
const readingShare = Number(args["reading-share"] ?? 0.5);
const language = args.language ?? "kk";
const RATE = 16000;
const TUNING = { firstProbe: 0.3, minProbe: 0.25, minWindow: 4.8, leftContext: 1.05, paceShare: 0.45, decodeShare: 1, fastPaceBelow: 0.45 };
const SLOW = { minProbe: 0.35, paceShare: 0.6, decodeShare: 1.15 };

const here = fileURLToPath(new URL(".", import.meta.url));
const speech = readFileSync(join(here, "../../test/fixtures/device-speech/kazakhstan.s16"));
const speechSamples = speech.length / 2;
const audio = (from, length) => {
  const out = Buffer.alloc(length * 2);
  for (let i = 0; i < length; i++) out.writeInt16LE(speech.readInt16LE(2 * ((from + i) % speechSamples)), 2 * i);
  return out.toString("base64");
};
const expect = ["біздің", "қазақстан", "елі", "үлкен", "және", "әдемі"];
const sleep = ms => new Promise(resolve => setTimeout(resolve, Math.max(0, ms)));
const between = (low, high) => low + Math.random() * (high - low);

/** Shared counters of the current step. */
let stats;
const resetStats = () => {
  stats = { times: [], statuses: {}, resends: 0, looks: 0, audioS: 0, dataTimes: {}, dataStatuses: {}, dataRequests: 0, refused: 0 };
};
resetStats();
const record = (bucket, key) => { bucket[key] = (bucket[key] ?? 0) + 1; };

async function post(family, body) {
  const started = performance.now();
  const response = await fetch(speechUrl + "/api/speech/reading", {
    method: "POST", headers: { authorization: "Bearer " + family, "content-type": "application/json" }, body: JSON.stringify(body),
  });
  const answer = await response.json().catch(() => ({}));
  return { status: response.status, answer, seconds: (performance.now() - started) / 1000, retryAfterMs: answer?.retryAfterMs };
}

/** One child reading until `signal` aborts. */
async function reader(index, signal) {
  const family = "reader-" + index;
  const secondsPerWord = between(0.5, 1.5);
  const timing = secondsPerWord < TUNING.fastPaceBelow ? TUNING : { ...TUNING, ...SLOW };
  let sessionCount = 0, lastAnswer = 0.4, offset = Math.floor(Math.random() * speechSamples);
  await sleep(Math.random() * 2000);
  while (!signal.aborted) {
    const session = (index * 100000 + ++sessionCount).toString(16).padStart(24, "0");
    let id = 0, sentLength = 0;
    const phrases = 4 + Math.floor(Math.random() * 3);
    for (let p = 0; p < phrases && !signal.aborted; p++) {
      const phraseSeconds = (3 + Math.floor(Math.random() * 6)) * secondsPerWord;
      const phraseStart = performance.now();
      let lastLook = phraseStart, phraseWindow = 0;
      await sleep(timing.firstProbe * 1000);
      while (!signal.aborted) {
        const spoken = (performance.now() - phraseStart) / 1000;
        const fresh = Math.min(spoken, (performance.now() - lastLook) / 1000);
        lastLook = performance.now();
        // A whole window (first look of a phrase, or after a refusal) holds at most minWindow seconds, as in the app.
        const freshSamples = Math.max(1, Math.round((phraseWindow ? fresh : Math.min(spoken, timing.minWindow)) * RATE));
        // Credited words are trimmed from the front once the window passes minWindow.
        const keepSeconds = phraseWindow ? Math.min(phraseWindow, phraseWindow + fresh > timing.minWindow ? timing.leftContext : phraseWindow) : 0;
        const keep = Math.round(keepSeconds * RATE);
        const delta = keep > 0 && sentLength >= keep;
        const length = (delta ? keep : 0) + freshSamples;
        const body = { language, session, id: ++id, ...(delta ? { prevId: id - 1 } : {}), prevLength: delta ? sentLength : 0, keep: delta ? keep : 0,
          pcm: audio(offset, delta ? freshSamples : length), expect };
        offset += freshSamples;
        let answer = await post(family, body).catch(() => ({ status: 0, seconds: 0 }));
        if (answer.status === 409) {
          stats.resends++;
          answer = await post(family, { ...body, prevId: undefined, prevLength: 0, keep: 0, pcm: audio(offset - length, length) }).catch(() => ({ status: 0, seconds: 0 }));
        }
        stats.looks++;
        record(stats.statuses, answer.status);
        if (answer.status === 200) {
          stats.times.push(answer.seconds);
          stats.audioS += length / RATE;
          sentLength = length;
          phraseWindow = length / RATE;
          lastAnswer = answer.seconds;
        } else {
          stats.refused++;
          sentLength = 0;
          phraseWindow = 0;
          // The app's backoff: Retry-After when the server sends it, else 350 ms doubling.
          await sleep(answer.retryAfterMs ? answer.retryAfterMs * between(0.8, 1.2) : 350);
        }
        if (spoken >= phraseSeconds) break;
        const interval = Math.max(timing.minProbe, timing.paceShare * secondsPerWord, timing.decodeShare * lastAnswer);
        await sleep(lastLook + interval * 1000 - performance.now());
      }
      await sleep(between(800, 2000));
    }
    await sleep(between(3000, 6000));
  }
}

/** One family on the data API until `signal` aborts: reading (checkpoints) or browsing (polls). */
async function dataFamily(index, signal) {
  const json = { Origin: origin, "Content-Type": "application/json" };
  let cookie = "";
  const call = async (route, body, method = "POST") => {
    const started = performance.now();
    const response = await fetch(dataUrl + "/api/bookser/" + route, { method, headers: { ...json, Cookie: cookie }, ...(method === "POST" ? { body: JSON.stringify(body) } : {}) });
    const set = response.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0];
    await response.arrayBuffer();
    const label = route === "store" ? "store/" + body.kind : route;
    (stats.dataTimes[label] ??= []).push((performance.now() - started) / 1000);
    record(stats.dataStatuses, response.status);
    stats.dataRequests++;
    return response.status;
  };
  await sleep(Math.random() * 3000);
  if (await call("auth/guest", {}) !== 200) return;
  const session = await (await fetch(dataUrl + "/api/bookser/session", { headers: { ...json, Cookie: cookie } })).json();
  const uid = session.user?.uid;
  if (!uid) return;
  const profile = `users/${uid}/profiles/p${index}`;
  const reading = `${profile}/sessions/s${index}`;
  await call("store", { kind: "commit", reads: [], writes: [
    { kind: "set", path: profile, data: { name: "Reader", totalWords: 0, totalMs: 0, createdAt: Date.now() } },
    { kind: "set", path: reading, data: { bookId: "b", currentPage: 0, currentWordIndex: 0, wordsRead: 0, durationMs: 0, wpm: 0, completed: false, updatedAt: Date.now() } },
  ] });
  const reads = index < families * readingShare;
  let words = 0, ms = 0, tick = 0;
  while (!signal.aborted) {
    if (reads) {
      await sleep(15000 / 3);
      tick++;
      if (tick % 3 === 0) {
        words += 12; ms += 15000;
        await call("checkpoint", { uid, profileId: `p${index}`, sessionId: `s${index}`, capturedAt: Date.now(), offset: -300,
          data: { currentPage: 1, currentWordIndex: words % 40, wordsRead: words, durationMs: ms, wpm: 48 } });
      }
      if (tick % 4 === 0) await call("store", { kind: "read", path: reading });
    } else {
      await sleep(2500);
      await call("store", { kind: "query", query: { path: `users/${uid}/profiles` } });
      if (++tick % 12 === 0) await call("session", undefined, "GET");
    }
  }
}

/** Sum of process_cpu_seconds_total and the largest resident memory over the speech workers. */
async function scrape() {
  let cpu = 0, rss = 0, shed = 0;
  for (const url of metricUrls) {
    const text = await (await fetch(url + "/metrics")).text().catch(() => "");
    cpu += Number(/^process_cpu_seconds_total (\S+)/m.exec(text)?.[1] ?? 0);
    rss = Math.max(rss, Number(/^process_resident_memory_bytes (\S+)/m.exec(text)?.[1] ?? 0));
    for (const match of text.matchAll(/^bookser_speech_rejected_total\{reason="overloaded"\} (\S+)/gm)) shed += Number(match[1]);
  }
  return { cpu, rss, shed };
}

const quantile = (values, p) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return +sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))].toFixed(3);
};

const results = [];
const dataStop = new AbortController();
const dataUsers = dataUrl && families ? Array.from({ length: families }, (_, i) => dataFamily(i, dataStop.signal).catch(() => {})) : [];
if (!speechUrl) {
  // Data only: one long step.
  await sleep(warmSeconds * 1000);
  resetStats();
  const started = performance.now();
  await sleep(stepSeconds * 1000);
  const elapsed = (performance.now() - started) / 1000;
  const routes = Object.fromEntries(Object.entries(stats.dataTimes).map(([route, times]) => [route, { n: times.length, p50: quantile(times, 0.5), p95: quantile(times, 0.95) }]));
  const all = Object.values(stats.dataTimes).flat();
  const line = { families, readingShare, seconds: +elapsed.toFixed(1), requestsPerSecond: +(stats.dataRequests / elapsed).toFixed(1),
    perFamilyPerSecond: +(stats.dataRequests / elapsed / families).toFixed(3), p50: quantile(all, 0.5), p95: quantile(all, 0.95), p99: quantile(all, 0.99),
    statuses: stats.dataStatuses, routes };
  console.log("SCALE-DATA " + JSON.stringify(line));
  dataStop.abort();
  process.exit(0);
}

for (const readers of steps) {
  const stop = new AbortController();
  const children = Array.from({ length: readers }, (_, i) => reader(i, stop.signal).catch(() => {}));
  await sleep(warmSeconds * 1000);
  resetStats();
  const before = await scrape();
  const started = performance.now();
  await sleep(stepSeconds * 1000);
  const after = await scrape();
  const elapsed = (performance.now() - started) / 1000;
  const snapshot = stats;
  stop.abort();
  await Promise.all(children);
  const ok = snapshot.times.length;
  const refusedShare = snapshot.looks ? snapshot.refused / snapshot.looks : 0;
  const cpuSeconds = after.cpu - before.cpu;
  const all = Object.values(snapshot.dataTimes).flat();
  const line = {
    readers, seconds: +elapsed.toFixed(1), looks: snapshot.looks, answered: ok,
    looksPerReaderPerSecond: +(snapshot.looks / readers / elapsed).toFixed(2),
    answerP50: quantile(snapshot.times, 0.5), answerP95: quantile(snapshot.times, 0.95), answerP99: quantile(snapshot.times, 0.99),
    refusedShare: +refusedShare.toFixed(4), resends: snapshot.resends, statuses: snapshot.statuses,
    meanWindowS: ok ? +(snapshot.audioS / ok).toFixed(2) : null,
    cpuCoresBusy: +(cpuSeconds / elapsed).toFixed(2),
    cpuSecondsPerReaderMinute: +(cpuSeconds / readers / (elapsed / 60)).toFixed(2),
    cpuSecondsPerAudioSecond: snapshot.audioS ? +(cpuSeconds / snapshot.audioS).toFixed(3) : null,
    maxWorkerRssMb: Math.round(after.rss / 1048576), shedTotal: after.shed - before.shed,
    ...(families ? { dataFamilies: families, dataRequestsPerSecond: +(snapshot.dataRequests / elapsed).toFixed(1), dataP95: quantile(all, 0.95), dataStatuses: snapshot.dataStatuses } : {}),
  };
  results.push(line);
  console.log("SCALE " + JSON.stringify(line));
  await sleep(3000);
}
dataStop.abort();
const within = results.filter(step => step.answerP95 !== null && step.answerP95 <= slo && step.refusedShare < 0.02);
const knee = within.at(-1);
// Cost per reader from the steps below the knee: past it the cores are full and the cost looks smaller.
const cost = within.filter(step => step.cpuSecondsPerReaderMinute > 0);
console.log("SCALE-SUMMARY " + JSON.stringify({
  slo, kneeReaders: knee?.readers ?? 0, kneeP95: knee?.answerP95 ?? null,
  firstOver: results.find(step => !within.includes(step))?.readers ?? null,
  cpuSecondsPerReaderMinute: cost.length ? +(cost.reduce((sum, step) => sum + step.cpuSecondsPerReaderMinute, 0) / cost.length).toFixed(2) : null,
  maxWorkerRssMb: Math.max(0, ...results.map(step => step.maxWorkerRssMb)),
}));
process.exit(0);
