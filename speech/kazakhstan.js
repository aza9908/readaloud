// Decodes run on libuv's thread pool (4 by default); leave room for file and network work.
process.env.UV_THREADPOOL_SIZE ??= "12";
const { createServer } = require("node:http");
const { initializeApp } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");
const { readAudio, decodeAudio, SAMPLE_RATE } = require("./audio");
const { recognize, recognizeReading, hasRussianModel, contextSources } = require("./model");
const { warmContextWord } = require("./context-voice");
const { expectedWords } = require("./hotwords");
const { SessionContext } = require("./context");
const { checkSounds } = require("./phones");
const { synthesizeVoice, synthesizeSyllables, MOODS } = require("./guide-voice");
const { usageLedger } = require("./usage");
const { cleanPhrase, cleanReading } = require("./clean-transcript");

const origins = new Set(["https://bookser.airl.kz", "https://readai-4f87b.web.app", "capacitor://localhost"]);
// A Bookser session key from the iPhone app. Firebase ID tokens have three dotted parts.
const sessionKey = /^[a-f0-9]{64}$/;
const languages = new Set(["kk", "ru", "en"]);
const maxBody = 3 * 1024 * 1024;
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
  res.setHeader("X-Content-Type-Options", "nosniff");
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
    // The end of the last word heard stays with the window (memory only) as context for the next one.
    const context = previous?.context ?? new SessionContext();
    if (!data.prevLength) context.begin();
    windows.set(key, { samples, at: now, context });
    return { samples, context };
  };
}

/**
 * Optional fields of a reading request (an older app sends none): `at`, the index in `expect` of
 * the word the cursor waits on, and `lead`, the seconds of context the app already put at the
 * start of the window. Anything malformed is ignored.
 */
function readingOptions(data, expect, session) {
  const options = { session };
  if (Number.isInteger(data.at) && data.at >= 0 && data.at < expect.length) options.at = data.at;
  if (typeof data.lead === "number" && Number.isFinite(data.lead) && data.lead >= 0 && data.lead <= 30) options.lead = data.lead;
  return options;
}

function createSpeechServer({ verifyToken, usageFile, transcribe = recognize, pronounce = checkSounds, readAloud = recognizeReading,
    synthesize = synthesizeVoice, synthesizeParts = synthesizeSyllables }) {
  const { charge, voice: reserveVoice } = usageLedger(usageFile);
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
        // A warm-up word said syllable by syllable: up to 12 syllables of letters (a stress mark allowed).
        const syllables = data.syllables;
        if (syllables !== undefined && (!Array.isArray(syllables) || !syllables.length || syllables.length > 12 ||
            !syllables.every(part => typeof part === "string" && /^[\p{L}\p{M}'’-]{1,16}$/u.test(part)))) {
          throw problem(400, "invalid-argument");
        }
        // How Shyraq feels in this line (optional; an older app sends none).
        if (data.mood !== undefined && !MOODS.includes(data.mood)) throw problem(400, "invalid-argument");
        if (runningVoices < 2) runningVoices++;
        else await new Promise(resolve => voicesWaiting.push(resolve));
        voiceSlot = true;
        if (res.destroyed) return;
        const controller = new AbortController();
        res.once("close", () => controller.abort());
        const reserve = chars => reserveVoice(uid, chars);
        const audio = syllables ? await synthesizeParts(data.language, syllables, controller.signal, reserve)
          : await synthesize(data.language, text, data.slow === true, controller.signal, reserve, data.mood);
        if (!res.destroyed) {
          res.setHeader("Content-Type", "audio/mpeg");
          res.setHeader("Cache-Control", "no-store");
          res.setHeader("X-Content-Type-Options", "nosniff");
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
      const held = reading && typeof data.session === "string" ? joinWindow(uid, data) : undefined;
      const joined = held?.samples;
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
        // Swear words never leave the server as text (clean-transcript.js); page words are kept.
        if (reading) {
          const expect = expectedWords(data.expect);
          answer = cleanReading(await readAloud(samples, data.language, expect, readingOptions(data, expect, held?.context)), expect);
        } else if (sounds) answer = await pronounce(samples, data.word, data.language);
        else answer = { transcript: cleanPhrase(await transcribe(samples, data.language)) };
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
  // Live Russian reading may still be on the small streaming model (BOOKSER_RU_READING=zipformer).
  if (hasRussianModel) await recognizeReading(new Float32Array(SAMPLE_RATE), "ru");
  // The context word for a first word after a pause (speech/context-voice.js), when switched on.
  if (contextSources.includes("voice")) await warmContextWord();
  createSpeechServer({ verifyToken, usageFile: process.env.BOOKSER_SPEECH_USAGE_FILE })
    .listen(Number(process.env.BOOKSER_SPEECH_PORT || 8797), "127.0.0.1", () => console.log("Bookser speech ready"));
}

if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { createSpeechServer, readingOptions };
