// Decodes run on libuv's thread pool (4 by default); leave room for file and network work.
process.env.UV_THREADPOOL_SIZE ??= "12";
const { createHash } = require("node:crypto");
const { createServer } = require("node:http");
const { DatabaseSync } = require("node:sqlite");
const { initializeApp } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");
const { readAudio, decodeAudio, SAMPLE_RATE } = require("./audio");
const { recognize, recognizeReading, hasRussianModel } = require("./model");
const { expectedWords } = require("./hotwords");
const { checkSounds } = require("./phones");
const { synthesizeVoice } = require("./guide-voice");

const origins = new Set(["https://bookser.airl.kz", "https://readai-4f87b.web.app", "capacitor://localhost"]);
// A Bookser session key from the iPhone app. Firebase ID tokens have three dotted parts.
const sessionKey = /^[a-f0-9]{64}$/;
const languages = new Set(["kk", "ru", "en"]);
const maxBody = 3 * 1024 * 1024;
// Monthly speech budget per family. Live reading re-sends a sliding window several times a
// second, so it is charged per request (about real time), not per second of audio in the window:
// charging the whole window used up an hour of budget in ~10 minutes of reading and then cut
// recognition off mid-book.
const monthlySeconds = 30 * 3600;
// Decodes run at once (each uses BOOKSER_DECODE_THREADS cores) and requests allowed to wait.
const maxConcurrent = Number(process.env.BOOKSER_DECODE_CONCURRENCY) ||
  Math.max(2, Math.min(8, require("node:os").availableParallelism?.() ?? 2));
const maxWaiting = Number(process.env.BOOKSER_DECODE_WAITING) || 40;

function problem(status, code) {
  return Object.assign(new Error(code), { status, code });
}

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader("Cache-Control", "no-store");
  if (body === undefined) return res.end();
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  return res.end(JSON.stringify(body));
}

async function readRequest(req, limit = maxBody) {
  if (!/^application\/json(?:\s*;|$)/i.test(req.headers["content-type"] || "")) {
    throw problem(415, "invalid-argument");
  }
  if (Number(req.headers["content-length"]) > limit) throw problem(413, "invalid-argument");
  const chunks = [];
  let size = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > limit) throw problem(413, "invalid-argument");
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")); }
  catch { throw problem(400, "invalid-argument"); }
}

function usageLedger(file) {
  const db = new DatabaseSync(file);
  db.exec(`CREATE TABLE IF NOT EXISTS speech_usage (
    month TEXT NOT NULL, family TEXT NOT NULL, seconds INTEGER NOT NULL,
    PRIMARY KEY (month, family)
  ) STRICT`);
  const prune = db.prepare("DELETE FROM speech_usage WHERE month < ?");
  const reserve = db.prepare(`INSERT INTO speech_usage VALUES (?, ?, ?) ON CONFLICT (month, family)
    DO UPDATE SET seconds = speech_usage.seconds + excluded.seconds
    WHERE speech_usage.seconds + excluded.seconds <= ?`);
  const refund = db.prepare("UPDATE speech_usage SET seconds = seconds - ? WHERE month = ? AND family = ?");
  let currentMonth;
  return (uid, seconds) => {
    const month = new Date().toISOString().slice(0, 7);
    if (currentMonth !== month) {
      prune.run(month);
      currentMonth = month;
    }
    const family = createHash("sha256").update(uid).digest("hex");
    if (!reserve.run(month, family, seconds, monthlySeconds).changes) throw problem(429, "resource-exhausted");
    return () => refund.run(seconds, month, family);
  };
}

/**
 * Live-reading windows by session. The app sends only audio that is new since its last look;
 * the server joins it to the end of the previous window. A window is at most 7.5 s of 16 kHz audio.
 */
function readingWindows() {
  const windows = new Map();
  const maxSamples = Math.round(7.5 * SAMPLE_RATE);
  return (uid, data) => {
    const now = Date.now();
    if (windows.size > 400) for (const [key, entry] of windows) if (now - entry.at > 120000) windows.delete(key);
    if (typeof data.session !== "string" || !/^[a-f0-9]{16,64}$/.test(data.session) ||
        !Number.isInteger(data.prevLength) || !Number.isInteger(data.keep) || typeof data.pcm !== "string" ||
        data.keep < 0 || data.prevLength < 0 || data.keep > data.prevLength || data.pcm.length > 4 * Math.ceil(maxSamples * 2 / 3)) {
      throw problem(400, "invalid-argument");
    }
    const key = uid + ":" + data.session;
    const previous = windows.get(key);
    if (data.prevLength > 0 && (!previous || previous.samples.length !== data.prevLength)) throw problem(409, "resend");
    const bytes = Buffer.from(data.pcm, "base64");
    if (bytes.length % 2) throw problem(400, "invalid-argument");
    const kept = data.keep ? previous.samples.subarray(previous.samples.length - data.keep) : new Float32Array(0);
    const samples = new Float32Array(Math.min(maxSamples, kept.length + bytes.length / 2));
    samples.set(kept.subarray(0, samples.length));
    for (let i = kept.length; i < samples.length; i++) samples[i] = bytes.readInt16LE((i - kept.length) * 2) / 32768;
    windows.set(key, { samples, at: now });
    return samples;
  };
}

function createSpeechServer({ verifyToken, usageFile, transcribe = recognize, pronounce = checkSounds, readAloud = recognizeReading,
    synthesize = synthesizeVoice }) {
  const charge = usageLedger(usageFile);
  const joinWindow = readingWindows();
  const families = new Map();
  const waiting = [];
  let running = 0;
  let pending = 0;
  const voiceFamilies = new Map();
  const voicesWaiting = [];
  let runningVoices = 0;
  let pendingVoices = 0;
  const server = createServer({ requestTimeout: 20000, headersTimeout: 10000 }, async (req, res) => {
    if (req.url === "/healthz" && req.method === "GET") return send(res, 200, { ok: true });

    const sounds = req.url === "/api/speech/pronunciation";
    const reading = req.url === "/api/speech/reading";
    const speak = req.url === "/api/speech/speak";
    if (!sounds && !reading && !speak && req.url !== "/api/speech/transcribe") return send(res, 404, { code: "not-found" });
    const origin = req.headers.origin;
    res.setHeader("Vary", "Origin");
    if (origin) {
      if (!origins.has(origin)) return send(res, 403, { code: "permission-denied" });
      res.setHeader("Access-Control-Allow-Origin", origin);
    }
    if (req.method === "OPTIONS") {
      res.setHeader("Access-Control-Allow-Methods", "POST");
      res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
      return send(res, 204);
    }
    if (req.method !== "POST") return send(res, 405, { code: "method-not-allowed" });

    let uid;
    let booked = false;
    let slot = false;
    let voiceBooked = false;
    let voiceSlot = false;
    try {
      const token = /^Bearer (\S{1,4096})$/.exec(req.headers.authorization || "")?.[1];
      if (!token && !req.headers.cookie) throw problem(401, "unauthenticated");
      uid = await verifyToken(token, req.headers.cookie);
      if (speak) {
        const queued = voiceFamilies.get(uid) ?? 0;
        if (queued >= 2 || pendingVoices >= 10) throw problem(429, "busy");
        voiceFamilies.set(uid, queued + 1);
        pendingVoices++;
        voiceBooked = true;
        const data = await readRequest(req, 16384);
        const text = typeof data?.text === "string" ? data.text.replace(/\s+/gu, " ").trim() : "";
        if (!languages.has(data?.language) || !text || text.length > 2600 ||
            !/[\p{L}\p{N}]/u.test(text) || /\p{Cc}/u.test(text)) throw problem(400, "invalid-argument");
        if (runningVoices < 2) runningVoices++;
        else await new Promise(resolve => voicesWaiting.push(resolve));
        voiceSlot = true;
        if (res.destroyed) return;
        const controller = new AbortController();
        res.once("close", () => controller.abort());
        const audio = await synthesize(data.language, text, data.slow === true, controller.signal);
        if (!res.destroyed) {
          res.setHeader("Content-Type", "audio/mpeg");
          res.setHeader("Cache-Control", "no-store");
          res.end(audio);
        }
        return;
      }
      const family = families.get(uid) ?? { reading: 0, clips: 0 };
      const kind = reading ? "reading" : "clips";
      if (family[kind] >= (reading ? 2 : 1) || pending >= maxConcurrent + maxWaiting) throw problem(429, "busy");
      family[kind]++;
      pending++;
      families.set(uid, family);
      booked = true;

      const data = await readRequest(req);
      if (!languages.has(data?.language) || (sounds &&
          (typeof data.word !== "string" || !/^[\p{L}\p{M}'’-]{1,64}$/u.test(data.word)))) {
        throw problem(400, sounds ? "failed-precondition" : "invalid-argument");
      }
      // Live reading may send only the new audio of its window (see readingWindows).
      const joined = reading && typeof data.session === "string" ? joinWindow(uid, data) : undefined;
      const audio = joined ? undefined : readAudio(data);
      if (running < maxConcurrent) running++;
      else {
        if (waiting.length >= maxWaiting) throw problem(429, "busy");
        await new Promise(resolve => waiting.push(resolve));
      }
      slot = true;
      if (res.destroyed) return;

      const samples = joined ?? await decodeAudio(audio, sounds ? 5.5 : reading ? 7.5 : 9);
      if (!sounds && (samples.length < SAMPLE_RATE / 4 || !samples.some(sample => sample !== 0))) {
        return send(res, 200, reading ? { text: "", tokens: [], timestamps: [] } : { transcript: "" });
      }
      const refund = charge(uid, reading ? 1 : Math.ceil(samples.length / SAMPLE_RATE));
      let answer;
      try {
        // The page words around the cursor (optional, older apps send none): the decoder is biased towards them.
        if (reading) answer = await readAloud(samples, data.language, expectedWords(data.expect));
        else if (sounds) answer = await pronounce(samples, data.word, data.language);
        else answer = { transcript: await transcribe(samples, data.language) };
      } catch (error) {
        refund();
        throw error;
      }
      if (!res.destroyed) send(res, 200, answer);
    } catch (error) {
      if (res.destroyed) return;
      if (error.status) send(res, error.status, { code: error.code });
      else if (error.code === "invalid-argument") send(res, 400, { code: "invalid-argument" });
      else {
        console.error("Speech request failed:", error.code ?? error.name ?? "Error");
        send(res, 503, { code: "unavailable" });
      }
    } finally {
      if (voiceBooked) {
        const remaining = voiceFamilies.get(uid) - 1;
        pendingVoices--;
        if (remaining) voiceFamilies.set(uid, remaining);
        else voiceFamilies.delete(uid);
      }
      if (voiceSlot) {
        const nextVoice = voicesWaiting.shift();
        if (nextVoice) nextVoice();
        else runningVoices--;
      }
      if (booked) {
        const family = families.get(uid);
        family[reading ? "reading" : "clips"]--;
        pending--;
        if (!family.reading && !family.clips) families.delete(uid);
      }
      if (slot) {
        const next = waiting.shift();
        if (next) next();
        else running--;
      }
    }
  });
  return server;
}

async function main() {
  const auth = getAuth(initializeApp({ projectId: process.env.BOOKSER_FIREBASE_PROJECT || "readai-4f87b" }));
  const verifyToken = async (token, cookie) => {
    if (!token || sessionKey.test(token)) {
      const headers = token ? { authorization: "Bearer " + token } : { cookie };
      const response = await fetch("http://127.0.0.1:8798/internal/speech-session", { headers, signal: AbortSignal.timeout(2500) });
      if (response.status === 401) throw problem(401, "unauthenticated");
      if (!response.ok) throw problem(503, "unavailable");
      return (await response.json()).uid;
    }
    try { return (await auth.verifyIdToken(token)).uid; }
    catch (error) {
      if (["auth/argument-error", "auth/invalid-id-token", "auth/id-token-expired"].includes(error.code)) {
        throw problem(401, "unauthenticated");
      }
      throw error;
    }
  };
  // Warm the model before making the HTTPS route available.
  await recognize(new Float32Array(SAMPLE_RATE));
  if (hasRussianModel) await recognize(new Float32Array(SAMPLE_RATE), "ru");
  createSpeechServer({ verifyToken, usageFile: process.env.BOOKSER_SPEECH_USAGE_FILE })
    .listen(Number(process.env.BOOKSER_SPEECH_PORT || 8797), "127.0.0.1", () => console.log("Bookser speech ready"));
}

if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { createSpeechServer };
