// Load test with the app's real request pattern: N children read at the same time, each replaying
// a request trace written by cursor-latency.mjs (LAT_TRACE): when each look leaves, how long its
// window is and how much of it is new audio. The windows hold real Kazakh speech and the page words
// (so the hotword decoder runs), and go in the delta format the app uses. A reader never has more
// looks on their way than PARALLEL, and only one while its last answer took longer than
// LOAD_OVERLAP_BELOW seconds (ReadingAudio.tuning.overlapBelow); a look that would exceed it waits, as in the app.
// Reports the answer time (what each look adds to the cursor lag) and the decode CPU it costs.
// Usage: node speech/evaluation/reading-load.cjs TRACE.json READERS SECONDS [PARALLEL]
// Env: LOAD_PORT: keep serving on this port (another process, e.g. cursor-latency.mjs with
//      LAT_URL, can read under this load) and BOOKSER_DECODE_* for the server.
const Module = require("node:module");
const load = Module._load;
Module._load = function (request, ...rest) {
  if (request === "firebase-functions/v2/https") return { HttpsError: class extends Error { constructor(code, message) { super(message); this.code = code; } } };
  return load.call(this, request, ...rest);
};
const { readFileSync, mkdtempSync } = require("node:fs");
const { join } = require("node:path");
const { tmpdir, cpus } = require("node:os");
const { createSpeechServer } = require("../kazakhstan.js");

const [traceFile, readersArg, secondsArg, parallelArg] = process.argv.slice(2);
const trace = JSON.parse(readFileSync(traceFile, "utf8")).filter(page => page.requests.length);
const readers = Number(readersArg ?? 16);
const seconds = Number(secondsArg ?? 30);
const parallel = Number(parallelArg ?? 1);
const overlapBelow = Number(process.env.LOAD_OVERLAP_BELOW ?? 0.6);
const RATE = 16000;

const speech = readFileSync(join(__dirname, "../../test/fixtures/device-speech/kazakhstan.s16"));
const speechSamples = speech.length / 2;
/** `length` samples of real speech starting at `from` (looped). */
function audio(from, length) {
  const out = Buffer.alloc(length * 2);
  for (let i = 0; i < length; i++) out.writeInt16LE(speech.readInt16LE(2 * ((from + i) % speechSamples)), 2 * i);
  return out;
}
const expect = ["біздің", "қазақстан", "елі", "үлкен", "және", "әдемі"];

const server = createSpeechServer({ verifyToken: async token => token, usageFile: join(mkdtempSync(join(tmpdir(), "load-")), "usage.sqlite") });
const port = Number(process.env.LOAD_PORT ?? 0);
server.listen(port, "127.0.0.1", async () => {
  const url = `http://127.0.0.1:${server.address().port}/api/speech/reading`;
  const post = (family, body) => fetch(url, { method: "POST", headers: { authorization: "Bearer " + family, "content-type": "application/json" }, body: JSON.stringify(body) });
  await (await post("warm", { language: "kk", session: "f".repeat(24), prevLength: 0, keep: 0, pcm: audio(0, RATE).toString("base64"), expect })).arrayBuffer();
  if (process.env.LOAD_PORT) console.log("LOAD-READY " + server.address().port);
  const times = [], statuses = {};
  let windowSeconds = 0, cpuBefore = process.cpuUsage();
  const started = Date.now();
  const until = started + seconds * 1000;
  const sleep = ms => new Promise(resolve => setTimeout(resolve, Math.max(0, ms)));
  await Promise.all(Array.from({ length: readers }, async (_, child) => {
    let page = (child * 5) % trace.length;
    let session = 0;
    const flights = new Set();
    let lastAnswer = 0;
    await sleep(Math.random() * 1000);
    while (Date.now() < until) {
      const { requests, seconds: pageSeconds } = trace[page];
      const pageStart = Date.now();
      const id = (child * 1000 + ++session).toString(16).padStart(24, "0");
      let previous = 0, looks = 0;
      for (const look of requests) {
        await sleep(pageStart + look.t * 1000 - Date.now());
        while (flights.size >= (lastAnswer <= overlapBelow ? parallel : 1)) await Promise.race(flights);
        if (Date.now() >= until) break;
        const length = Math.round(look.window * RATE), fresh = Math.min(length, Math.round(look.fresh * RATE));
        const keep = length - fresh;
        const delta = keep > 0 && previous >= keep;
        const body = { language: "kk", session: id, id: ++looks, ...(delta ? { prevId: looks - 1 } : {}), prevLength: delta ? previous : 0, keep: delta ? keep : 0,
          pcm: audio(child * 7919 + Math.round(look.t * RATE), delta ? fresh : length).toString("base64"), expect };
        previous = length;
        const sent = Date.now();
        const flight = (async () => {
          let response = await post("child" + child, body);
          if (response.status === 409) {
            await response.arrayBuffer();
            const { prevId, ...whole } = body;
            response = await post("child" + child, { ...whole, prevLength: 0, keep: 0, pcm: audio(child * 7919, length).toString("base64") });
          }
          await response.arrayBuffer();
          statuses[response.status] = (statuses[response.status] ?? 0) + 1;
          lastAnswer = (Date.now() - sent) / 1000;
          if (response.status === 200) { times.push(lastAnswer); windowSeconds += look.window; }
        })();
        flights.add(flight);
        flight.finally(() => flights.delete(flight));
      }
      await Promise.all(flights);
      await sleep(pageStart + pageSeconds * 1000 - Date.now());
      page = (page + 1) % trace.length;
    }
  }));
  const cpu = process.cpuUsage(cpuBefore);
  const elapsed = (Date.now() - started) / 1000;
  times.sort((a, b) => a - b);
  const q = p => +(times[Math.min(times.length - 1, Math.floor(times.length * p))] ?? NaN).toFixed(3);
  console.log("LOAD " + JSON.stringify({
    trace: traceFile.split("/").pop(), readers, parallel, cores: cpus().length,
    concurrency: process.env.BOOKSER_DECODE_CONCURRENCY ?? "auto", answers: times.length,
    perReaderPerSecond: +(times.length / readers / elapsed).toFixed(2), meanWindowS: +(windowSeconds / Math.max(1, times.length)).toFixed(2),
    answerMedianS: q(.5), answerP95S: q(.95), statuses,
    cpuCoresBusy: +((cpu.user + cpu.system) / 1e6 / elapsed).toFixed(2),
  }));
  server.close();
  process.exit(0);
});
