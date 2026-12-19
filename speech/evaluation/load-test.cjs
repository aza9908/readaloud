// Load test of the real speech server: N children read at the same time. Each child sends a
// 2.4 s reading window (real Kazakh speech) the way the app does: a new request as soon as the
// previous answer arrives, at most one every PROBE seconds. Reports answer time and refusals.
// Usage: node speech/evaluation/load-test.cjs READERS SECONDS
// Env: BOOKSER_DECODE_CONCURRENCY, BOOKSER_DECODE_THREADS, BOOKSER_DECODE_WAITING (server side).
// LOAD_TEXT=1: requests as the current app sends them (a reading session, the page words with
// the cursor word, so hotwords, the session context and the second opinion all run);
// LOAD_TEXT=near: the cursor word is a near miss of what is said, so every request is checked.
const Module = require("node:module");
const load = Module._load;
// The server only needs firebase-functions for its error class.
Module._load = function (request, ...rest) {
  if (request === "firebase-functions/v2/https") return { HttpsError: class extends Error { constructor(code, message) { super(message); this.code = code; } } };
  return load.call(this, request, ...rest);
};
const { readFileSync, mkdtempSync } = require("node:fs");
const { join } = require("node:path");
const { tmpdir } = require("node:os");
const { createSpeechServer } = require("../kazakhstan.js");

const readers = Number(process.argv[2] ?? 8);
const seconds = Number(process.argv[3] ?? 30);
const PROBE = 0.5;

const pcm = readFileSync(join(__dirname, "../../test/fixtures/device-speech/kazakhstan.s16"));
const window = pcm.subarray(0, Math.min(pcm.length, 2 * Math.round(2.4 * 16000)));
const header = Buffer.alloc(44);
header.write("RIFF", 0); header.writeUInt32LE(36 + window.length, 4); header.write("WAVE", 8);
header.write("fmt ", 12); header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(1, 22);
header.writeUInt32LE(16000, 24); header.writeUInt32LE(32000, 28); header.writeUInt16LE(2, 32); header.writeUInt16LE(16, 34);
header.write("data", 36); header.writeUInt32LE(window.length, 40);
const body = JSON.stringify({ language: "kk", mimeType: "audio/wav", audioBase64: Buffer.concat([header, window]).toString("base64") });
const text = process.env.LOAD_TEXT;
const cursorWord = text === "near" ? "қазақстанда" : "қазақстан";
// LOAD_LANGUAGES=kk,ru,en: readers take the languages in turn (RU and EN read their own fixture sentence).
const languages = (process.env.LOAD_LANGUAGES || "kk").split(",").filter(Boolean);
const clip = file => { const raw = readFileSync(join(__dirname, "../../test/fixtures/device-speech", file)); return raw.subarray(0, Math.min(raw.length, 2 * Math.round(2.4 * 16000))); };
const windows = { kk: window, ru: clip("fluent-ru.s16"), en: clip("fluent-en.s16") };
const expects = { kk: ["біздің", cursorWord, "елі", "үлкен", "және", "әдемі"], ru: ["мама", "мыла", "раму", "книга", "лес", "дом"],
  en: ["the", "little", "fox", "ran", "into", "forest"] };
const sessionBody = child => { const language = languages[child % languages.length];
  return JSON.stringify({ language, session: (child + 1).toString(16).padStart(24, "0"), prevLength: 0, keep: 0,
    pcm: windows[language].toString("base64"), expect: expects[language], at: 1, lead: 0 }); };

const usageFile = join(mkdtempSync(join(tmpdir(), "load-")), "usage.sqlite");
const server = createSpeechServer({ verifyToken: async token => token, usageFile });

server.listen(0, "127.0.0.1", async () => {
  const { port } = server.address();
  const url = `http://127.0.0.1:${port}/api/speech/reading`;
  // Warm the model once.
  await fetch(url, { method: "POST", headers: { authorization: "Bearer warm", "content-type": "application/json" }, body });
  const times = [], statuses = {};
  const cpuBefore = process.cpuUsage();
  const until = Date.now() + seconds * 1000;
  await Promise.all(Array.from({ length: readers }, async (_, child) => {
    await new Promise(r => setTimeout(r, Math.random() * 500));
    while (Date.now() < until) {
      const started = Date.now();
      const response = await fetch(url, { method: "POST", headers: { authorization: "Bearer child" + child, "content-type": "application/json" }, body: text ? sessionBody(child) : body });
      await response.arrayBuffer();
      const took = (Date.now() - started) / 1000;
      statuses[response.status] = (statuses[response.status] ?? 0) + 1;
      if (response.status === 200) times.push(took);
      else await new Promise(r => setTimeout(r, 350));
      await new Promise(r => setTimeout(r, Math.max(0, PROBE - took) * 1000));
    }
  }));
  times.sort((a, b) => a - b);
  const q = p => times[Math.min(times.length - 1, Math.floor(times.length * p))]?.toFixed(2);
  console.log("LOAD " + JSON.stringify({
    readers, text: text ?? "", languages: languages.join(","), concurrency: process.env.BOOKSER_DECODE_CONCURRENCY ?? "2", threads: process.env.BOOKSER_DECODE_THREADS ?? "auto",
    answers: times.length, perReaderPerSecond: +(times.length / readers / seconds).toFixed(2),
    answerMedianS: +q(.5), answerP95S: +q(.95), statuses,
    // CPU seconds of the whole speech process per answer (all decoder threads, spinning included).
    cpuPerAnswerS: +((({ user, system }) => (user + system) / 1e6)(process.cpuUsage(cpuBefore)) / Math.max(1, times.length)).toFixed(3), rssMb: Math.round(process.memoryUsage().rss / 1048576),
  }));
  server.close();
  process.exit(0);
});
