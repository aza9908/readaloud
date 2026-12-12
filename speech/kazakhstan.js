// Decodes run on libuv's thread pool (4 by default); leave room for file and network work.
process.env.UV_THREADPOOL_SIZE ??= "12";
const { createServer } = require("node:http");
const { initializeApp } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");
const { readAudio, decodeAudio, SAMPLE_RATE } = require("./audio");
const { recognize, recognizeReading, hasRussianModel } = require("./model");
const { expectedWords } = require("./hotwords");
const { checkSounds } = require("./phones");
const { synthesizeVoice, synthesizeSyllables, MOODS } = require("./guide-voice");
const { usageLedger } = require("./usage");
const { cleanPhrase, cleanReading } = require("./clean-transcript");
const { createMetrics, processMetrics, rateLimiter, clientAddress, createLogger, latencyWindow, gracefulShutdown, identityCache } = require("./ops");
const { voiceStats, voiceCacheFile, voiceCacheDir } = require("./guide-voice");
const { voiceLanguage } = require("./spoken-text");
const { readFile } = require("node:fs/promises");
const { createStreaming } = require("./streaming");
const path = require("node:path");

const origins = new Set(["https://bookser.airl.kz", "https://readai-4f87b.web.app", "capacitor://localhost"]);
// A Bookser session key from the iPhone app. Firebase ID tokens have three dotted parts.
const sessionKey = /^[a-f0-9]{64}$/;
const languages = new Set(["kk", "ru", "en"]);
const maxBody = 3 * 1024 * 1024;

/**
 * Scaling and protection settings, all from the environment so one image serves every node.
 * Every default keeps the single-VPS behaviour; docs/SCALING.md lists the values for a fleet.
 */
function speechConfig(env = process.env) {
  const num = (name, fallback) => env[name] === undefined || env[name] === "" || !Number.isFinite(Number(env[name])) ? fallback : Number(env[name]);
  return {
    // Decodes run at once (each uses BOOKSER_DECODE_THREADS cores) and requests allowed to wait.
    maxConcurrent: num("BOOKSER_DECODE_CONCURRENCY", 0) || Math.max(2, Math.min(8, require("node:os").availableParallelism?.() ?? 2)),
    maxWaiting: num("BOOKSER_DECODE_WAITING", 0) || 40,
    // Admission control: refuse at once (503 + Retry-After) when the expected wait for a decoder
    // is longer than this. 0: only the queue length limits (as before).
    maxWaitMs: num("BOOKSER_DECODE_MAX_WAIT_MS", 0),
    retryAfterS: Math.max(1, num("BOOKSER_RETRY_AFTER_S", 2)),
    // Requests a second per client address and per family (token buckets). 0: off; nginx limits addresses.
    ipRate: num("BOOKSER_IP_RATE", 0), ipBurst: num("BOOKSER_IP_BURST", 0),
    userRate: num("BOOKSER_USER_RATE", 0), userBurst: num("BOOKSER_USER_BURST", 0),
    trustedProxies: (env.BOOKSER_TRUSTED_PROXIES || "127.0.0.1,::1,::ffff:127.0.0.1").split(",").map(item => item.trim()).filter(Boolean),
    // /metrics: open on loopback; with a token it asks for "Authorization: Bearer <token>".
    metricsToken: env.BOOKSER_METRICS_TOKEN || "",
    // Cached ElevenLabs lines by content hash for a CDN (GET /api/speech/voice/...). Off by default.
    voicePublic: env.BOOKSER_VOICE_PUBLIC === "1",
    keepAliveMs: num("BOOKSER_KEEPALIVE_MS", 5000),
    summaryS: num("BOOKSER_LOG_SUMMARY_S", 60),
  };
}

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
 * The last few windows of a session are kept: the app sends its next look while the previous one
 * is still being decoded, and two looks may arrive out of order.
 */
const KEPT_WINDOWS = 3;
function readingWindows() {
  const windows = new Map();
  const maxSamples = Math.round(7.5 * SAMPLE_RATE);
  const join = (uid, data) => {
    const now = Date.now();
    if (windows.size > 400) for (const [key, entry] of windows) if (now - entry.at > 120000) windows.delete(key);
    if (typeof data.session !== "string" || !/^[a-f0-9]{16,64}$/.test(data.session) ||
        !Number.isInteger(data.prevLength) || !Number.isInteger(data.keep) || typeof data.pcm !== "string" ||
        data.keep < 0 || data.prevLength < 0 || data.keep > data.prevLength || data.pcm.length > 4 * Math.ceil(maxSamples * 2 / 3) ||
        [data.id, data.prevId].some(id => id !== undefined && !(Number.isInteger(id) && id >= 0 && id < 2 ** 31))) {
      throw problem(400, "invalid-argument");
    }
    const key = uid + ":" + data.session;
    const recent = windows.get(key)?.recent ?? [];
    // The window the app built this look on: named by `prevId` (an older app sends only its length).
    const previous = data.prevLength > 0 ? recent.find(window => window.samples.length === data.prevLength &&
      (data.prevId === undefined || window.id === data.prevId))?.samples : undefined;
    if (data.prevLength > 0 && !previous) throw problem(409, "resend");
    const bytes = Buffer.from(data.pcm, "base64");
    if (bytes.length % 2) throw problem(400, "invalid-argument");
    const kept = data.keep ? previous.subarray(previous.length - data.keep) : new Float32Array(0);
    const samples = new Float32Array(Math.min(maxSamples, kept.length + bytes.length / 2));
    samples.set(kept.subarray(0, samples.length));
    for (let i = kept.length; i < samples.length; i++) samples[i] = bytes.readInt16LE((i - kept.length) * 2) / 32768;
    windows.set(key, { recent: [{ samples, id: data.id }, ...recent].slice(0, KEPT_WINDOWS), at: now });
    return samples;
  };
  join.size = () => windows.size;
  /** A reading look of this session arrived in the last two minutes. */
  join.has = (uid, session) => windows.has(uid + ":" + session);
  return join;
}

/** An error that sheds load: 503 with Retry-After, so the app waits or reads on the device. */
function overloaded(retryAfterS) {
  return Object.assign(new Error("overloaded"), { status: 503, code: "unavailable", reason: "overloaded", retryAfterS });
}

const VOICE_PATH = /^\/api\/speech\/voice\/(kk|ru|en)\/([a-f0-9]{64})\.mp3$/;

function createSpeechServer({ verifyToken, usageFile, transcribe = recognize, pronounce = checkSounds, readAloud = recognizeReading,
    synthesize = synthesizeVoice, synthesizeParts = synthesizeSyllables, config = speechConfig(), log = createLogger("speech"),
    metrics = createMetrics(), streaming = createStreaming() }) {
  const { maxConcurrent, maxWaiting } = config;
  const { charge, voice: reserveVoice } = usageLedger(usageFile);
  const joinWindow = readingWindows();
  const byAddress = rateLimiter({ rate: config.ipRate, burst: config.ipBurst || Math.max(1, config.ipRate * 4) });
  const byFamily = rateLimiter({ rate: config.userRate, burst: config.userBurst || Math.max(1, config.userRate * 4) });
  const state = { ready: true, draining: false };
  // Decode seconds per request, smoothed: the expected wait for a decoder is queue / slots x this.
  let decodeEwma = 0.4;
  const recent = latencyWindow();
  const summary = { requests: 0, rejected: 0, errors: 0, queueMax: 0 };

  const requests = metrics.counter("bookser_speech_requests_total", "Speech requests answered, by route and HTTP status.");
  const rejected = metrics.counter("bookser_speech_rejected_total", "Requests refused before a decode, by reason.");
  const answerTime = metrics.histogram("bookser_speech_answer_seconds", "Request received to answer sent, by route (what a reading look adds to the cursor lag).");
  const decodeTime = metrics.histogram("bookser_speech_decode_seconds", "Decoder time of one request, by route.");
  const queueTime = metrics.histogram("bookser_speech_queue_wait_seconds", "Time a request waited for a decoder slot.", [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2, 4, 8]);
  const audioSeconds = metrics.counter("bookser_speech_audio_seconds_total", "Seconds of audio decoded, by route (divide CPU seconds by this for the cost of a second of reading).");
  const voiceBytes = metrics.counter("bookser_voice_bytes_total", "Bytes of Shyraq's voice sent, by source (post: synthesised or cached; get: content-hash path).");
  metrics.gauge("bookser_speech_queue_depth", "Requests waiting for a decoder slot.", () => [[{}, waiting.length]]);
  metrics.gauge("bookser_speech_decodes_running", "Decodes running now.", () => [[{}, running]]);
  metrics.gauge("bookser_speech_decode_slots", "Decodes allowed at once (BOOKSER_DECODE_CONCURRENCY).", () => [[{}, maxConcurrent]]);
  metrics.gauge("bookser_speech_queue_limit", "Requests allowed to wait (BOOKSER_DECODE_WAITING).", () => [[{}, maxWaiting]]);
  metrics.gauge("bookser_speech_reading_sessions", "Live reading sessions holding a window on this node.", () => [[{}, joinWindow.size()]]);
  metrics.gauge("bookser_speech_voice_inflight", "Voice lines being synthesised or waiting.", () => [[{}, pendingVoices]]);
  metrics.gauge("bookser_speech_ready", "1 while the node takes traffic, 0 while starting or draining.", () => [[{}, state.ready && !state.draining ? 1 : 0]]);
  metrics.gauge("bookser_voice_cache_total", "Shyraq voice lines since start by cache result (miss: paid ElevenLabs characters; piper: the free fallback).", () => [
    [{ result: "hit" }, voiceStats.hits], [{ result: "miss" }, voiceStats.misses], [{ result: "piper" }, voiceStats.piper]], "counter");
  const stopProcessMetrics = processMetrics(metrics);

  const reject = (reason, error) => {
    rejected.inc({ reason });
    summary.rejected++;
    return error;
  };
  const shed = () => reject("overloaded", overloaded(config.retryAfterS));
  /** True when a new request would wait longer than BOOKSER_DECODE_MAX_WAIT_MS for a decoder. */
  const tooLong = () => config.maxWaitMs > 0 && running >= maxConcurrent &&
    Math.ceil((waiting.length + 1) / maxConcurrent) * decodeEwma * 1000 > config.maxWaitMs;

  const families = new Map();
  const waiting = [];
  let running = 0;
  let pending = 0;
  const voiceFamilies = new Map();
  const voicesWaiting = [];
  let runningVoices = 0;
  let pendingVoices = 0;
  /**
   * A live reader's phrase, a chunk at a time, through native GigaAM streaming (speech/streaming.js): the
   * words heard so far, for the purple focus and the predictive layer's anchor. Never credit. Not charged to
   * the family's seconds (the reading looks of the same audio are). A stream needs a reading look of the
   * same session within two minutes once it holds more than three seconds, so it is no free recogniser.
   */
  const streamFamilies = new Map();
  const streamAudio = metrics.counter("bookser_speech_stream_audio_seconds_total", "Seconds of reading audio encoded by the streaming model, by language.");
  const streamCpu = metrics.counter("bookser_speech_stream_cpu_seconds_total", "CPU seconds spent by the streaming model, by language (divide by its audio seconds: cores per reader).");
  async function answerStream(req, res, uid) {
    const queued = streamFamilies.get(uid) ?? 0;
    if (queued >= 2) throw reject("family-busy", problem(429, "busy"));
    streamFamilies.set(uid, queued + 1);
    try {
      const data = await readRequest(req, 256 * 1024);
      const maxSamples = 3 * SAMPLE_RATE;
      if (!streaming.chunkSeconds(data?.language)) throw problem(404, "not-found");
      if (typeof data.session !== "string" || !/^[a-f0-9]{16,64}$/.test(data.session) || !Number.isInteger(data.utterance) ||
          data.utterance < 0 || data.utterance >= 2 ** 31 || !Number.isInteger(data.offset) || data.offset < 0 ||
          data.offset > 600 * SAMPLE_RATE || typeof data.pcm !== "string" || data.pcm.length > 4 * Math.ceil(maxSamples * 2 / 3)) {
        throw problem(400, "invalid-argument");
      }
      if (data.offset > 3 * SAMPLE_RATE && !joinWindow.has(uid, data.session)) throw problem(409, "restart");
      const bytes = Buffer.from(data.pcm, "base64");
      if (bytes.length % 2) throw problem(400, "invalid-argument");
      const samples = new Float32Array(bytes.length / 2);
      for (let i = 0; i < samples.length; i++) samples[i] = bytes.readInt16LE(i * 2) / 32768;
      const started = performance.now();
      let answer;
      try { answer = await streaming.accept(uid + ":" + data.session, data.language, data.utterance, data.offset, samples); }
      catch (error) { throw error.code === "restart" ? problem(409, "restart") : error; }
      decodeTime.observe((performance.now() - started) / 1000, { route: "stream" });
      streamAudio.inc({ language: data.language }, samples.length / SAMPLE_RATE);
      streamCpu.inc({ language: data.language }, answer.cpu);
      if (!res.destroyed) send(res, 200, { words: answer.words, received: answer.received, heard: answer.heard, next: answer.next });
    } finally {
      const left = streamFamilies.get(uid) - 1;
      if (left) streamFamilies.set(uid, left);
      else streamFamilies.delete(uid);
    }
  }

  const server = createServer({ requestTimeout: 20000, headersTimeout: 10000, keepAliveTimeout: config.keepAliveMs }, async (req, res) => {
    // Liveness: the process answers. Readiness: it may take traffic (model warm, not draining).
    if (req.url === "/healthz" && req.method === "GET") return send(res, 200, { ok: true });
    if (req.url === "/readyz" && req.method === "GET") {
      const ok = state.ready && !state.draining;
      return send(res, ok ? 200 : 503, { ok, draining: state.draining, queue: waiting.length, running, slots: maxConcurrent });
    }
    if (req.url === "/metrics" && req.method === "GET") {
      if (config.metricsToken && req.headers.authorization !== "Bearer " + config.metricsToken) return send(res, 401, { code: "unauthenticated" });
      res.statusCode = 200;
      res.setHeader("Content-Type", "text/plain; version=0.0.4; charset=utf-8");
      res.setHeader("Cache-Control", "no-store");
      return res.end(metrics.text());
    }
    if (state.draining) res.setHeader("Connection", "close");
    const voiceFile = config.voicePublic && req.method === "GET" ? VOICE_PATH.exec(req.url ?? "") : null;
    if (voiceFile) {
      // Content-addressed and immutable: a CDN may keep it for a year. Only lines already cached.
      try {
        const audio = await readFile(path.join(voiceCacheDir, voiceFile[1], voiceFile[2] + ".mp3"));
        res.statusCode = 200;
        res.setHeader("Content-Type", "audio/mpeg");
        res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
        res.setHeader("ETag", `"${voiceFile[2]}"`);
        res.setHeader("Access-Control-Allow-Origin", "*");
        res.setHeader("X-Content-Type-Options", "nosniff");
        voiceBytes.inc({ source: "get" }, audio.length);
        requests.inc({ route: "voice", status: 200 });
        return res.end(audio);
      } catch {
        requests.inc({ route: "voice", status: 404 });
        return send(res, 404, { code: "not-found" });
      }
    }

    const sounds = req.url === "/api/speech/pronunciation";
    const reading = req.url === "/api/speech/reading";
    const speak = req.url === "/api/speech/speak";
    const stream = req.url === "/api/speech/stream";
    if (!sounds && !reading && !speak && !stream && req.url !== "/api/speech/transcribe") return send(res, 404, { code: "not-found" });
    const origin = req.headers.origin;
    res.setHeader("Vary", "Origin");
    if (origin) {
      if (!origins.has(origin)) return send(res, 403, { code: "permission-denied" });
      res.setHeader("Access-Control-Allow-Origin", origin);
    }
    if (req.method === "OPTIONS") {
      res.setHeader("Access-Control-Allow-Methods", "POST");
      res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
      // The app (capacitor://localhost) sends a reading look several times a second. Without a
      // max age the browser repeats this preflight every 5 s, an extra round trip on a word.
      res.setHeader("Access-Control-Max-Age", "600");
      return send(res, 204);
    }
    if (req.method !== "POST") return send(res, 405, { code: "method-not-allowed" });
    const route = reading ? "reading" : sounds ? "pronunciation" : speak ? "speak" : stream ? "stream" : "transcribe";
    const received = performance.now();
    let decodeStarted = 0;
    res.once("finish", () => {
      requests.inc({ route, status: res.statusCode });
      summary.requests++;
      if (res.statusCode >= 500 && res.statusCode !== 503) summary.errors++;
      if (res.statusCode === 200) {
        const took = (performance.now() - received) / 1000;
        answerTime.observe(took, { route });
        if (route === "reading") recent.add(took);
      }
    });

    let uid;
    let booked = false;
    let slot = false;
    let voiceBooked = false;
    let voiceSlot = false;
    try {
      const token = /^Bearer (\S{1,4096})$/.exec(req.headers.authorization || "")?.[1];
      if (!token && !req.headers.cookie) throw problem(401, "unauthenticated");
      // Per address first (cheap, before any token check), then per family once it is known.
      if (byAddress.take(clientAddress(req, config.trustedProxies))) throw reject("ip-rate", problem(429, "busy"));
      uid = await verifyToken(token, req.headers.cookie);
      if (byFamily.take(uid)) throw reject("user-rate", problem(429, "busy"));
      // The node is going away: the next look goes to another node (nginx retries a 503 there).
      if (state.draining) throw reject("draining", overloaded(1));
      if (speak) {
        const queued = voiceFamilies.get(uid) ?? 0;
        if (queued >= 2) throw reject("family-busy", problem(429, "busy"));
        if (pendingVoices >= 10) throw reject("voice-busy", problem(429, "busy"));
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
          // A whole line kept in the voice cache also has a content-hash address a CDN can serve.
          if (config.voicePublic && !syllables) {
            const voice = voiceLanguage(data.language, text);
            const file = voiceCacheFile(voice, text, data.slow === true, data.mood);
            res.setHeader("X-Bookser-Voice", `/api/speech/voice/${voice}/${path.basename(file)}`);
          }
          voiceBytes.inc({ source: "post" }, audio.length);
          res.end(audio);
        }
        return;
      }
      if (stream) return await answerStream(req, res, uid);
      const family = families.get(uid) ?? { reading: 0, clips: 0 };
      const kind = reading ? "reading" : "clips";
      if (family[kind] >= (reading ? 2 : 1)) throw reject("family-busy", problem(429, "busy"));
      // The node is full: answer at once so the app retries after Retry-After or reads on the device.
      if (pending >= maxConcurrent + maxWaiting || tooLong()) throw shed();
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
      // Too short to hold a word (the app's warm-up look opens the connection with an empty one):
      // answered at once, without waiting for a decoder behind other readers.
      if (joined && joined.length < SAMPLE_RATE / 4) return send(res, 200, { text: "", tokens: [], timestamps: [] });
      const audio = joined ? undefined : readAudio(data);
      const queued = performance.now();
      if (running < maxConcurrent) running++;
      else {
        if (waiting.length >= maxWaiting || tooLong()) throw shed();
        await new Promise(resolve => waiting.push(resolve));
        summary.queueMax = Math.max(summary.queueMax, waiting.length + 1);
      }
      slot = true;
      queueTime.observe((performance.now() - queued) / 1000);
      if (res.destroyed) return;
      decodeStarted = performance.now();

      const samples = joined ?? await decodeAudio(audio, sounds ? 5.5 : reading ? 7.5 : 9);
      if (!sounds && (samples.length < SAMPLE_RATE / 4 || !samples.some(sample => sample !== 0))) {
        return send(res, 200, reading ? { text: "", tokens: [], timestamps: [] } : { transcript: "" });
      }
      audioSeconds.inc({ route }, samples.length / SAMPLE_RATE);
      const refund = charge(uid, reading ? 1 : Math.ceil(samples.length / SAMPLE_RATE));
      let answer;
      try {
        // The page words around the cursor (optional, older apps send none): the decoder is biased towards them.
        // Swear words never leave the server as text (clean-transcript.js); page words are kept.
        if (reading) {
          const expect = expectedWords(data.expect);
          answer = cleanReading(await readAloud(samples, data.language, expect), expect);
          // This language streams (BOOKSER_STREAMING): the app also sends the phrase to /api/speech/stream
          // in chunks of this many seconds, for the focus. Credit stays with this answer.
          const chunk = streaming.chunkSeconds(data.language);
          if (chunk) answer = { ...answer, stream: chunk };
        } else if (sounds) answer = await pronounce(samples, data.word, data.language);
        else answer = { transcript: cleanPhrase(await transcribe(samples, data.language)) };
      } catch (error) {
        refund();
        throw error;
      }
      const decoded = (performance.now() - decodeStarted) / 1000;
      decodeTime.observe(decoded, { route });
      decodeEwma = decodeEwma * 0.9 + decoded * 0.1;
      if (!res.destroyed) send(res, 200, answer);
    } catch (error) {
      if (res.destroyed) return;
      if (error.reason === "overloaded") {
        res.setHeader("Retry-After", String(Math.ceil(error.retryAfterS)));
        send(res, 503, { code: error.code, reason: error.reason, retryAfterMs: Math.ceil(error.retryAfterS * 1000) });
      } else if (error.status) send(res, error.status, { code: error.code });
      else if (error.code === "invalid-argument") send(res, 400, { code: "invalid-argument" });
      else {
        log("speech.error", { route, code: typeof error.code === "string" ? error.code : error.name ?? "Error" });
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
  // One line a minute: load, answer times and refusals. Never audio, words or who read.
  const summaryTimer = config.summaryS > 0 ? setInterval(() => {
    if (!summary.requests) return;
    const { p50, p95, p99 } = recent.take();
    log("speech.summary", { seconds: config.summaryS, requests: summary.requests, rejected: summary.rejected, errors: summary.errors,
      p50, p95, p99, queue: waiting.length, queueMax: summary.queueMax, running, slots: maxConcurrent, sessions: joinWindow.size(),
      hits: voiceStats.hits, misses: voiceStats.misses, piper: voiceStats.piper, rssMb: Math.round(process.memoryUsage().rss / 1048576) });
    Object.assign(summary, { requests: 0, rejected: 0, errors: 0, queueMax: 0 });
  }, config.summaryS * 1000) : undefined;
  summaryTimer?.unref();
  server.on("close", () => { clearInterval(summaryTimer); stopProcessMetrics(); streaming.close(); });
  server.streaming = streaming;
  /** Requests booked or decoding (for graceful shutdown). */
  server.inflight = () => pending + pendingVoices;
  server.speechState = state;
  return server;
}

async function main() {
  const config = speechConfig();
  const log = createLogger("speech");
  const auth = getAuth(initializeApp({ projectId: process.env.BOOKSER_FIREBASE_PROJECT || "readai-4f87b" }));
  // The data server that knows Bookser sessions (another host when speech runs on its own nodes).
  const dataUrl = (process.env.BOOKSER_DATA_INTERNAL_URL || "http://127.0.0.1:8798").replace(/\/+$/, "");
  // A reading look comes several times a second: who holds a key is remembered for a few seconds.
  const identities = identityCache({ ttlMs: Number(process.env.BOOKSER_IDENTITY_CACHE_MS ?? 20000) });
  const checkToken = async (token, cookie) => {
    if (!token || sessionKey.test(token)) {
      const headers = token ? { authorization: "Bearer " + token } : { cookie };
      const response = await fetch(dataUrl + "/internal/speech-session", { headers, signal: AbortSignal.timeout(2500) });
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
  const verifyToken = (token, cookie) => identities.resolve(token, cookie, checkToken);
  // A voice-only node (BOOKSER_SPEECH_ROLE=voice) never decodes, so it does not load the 800 MB model.
  if (process.env.BOOKSER_SPEECH_ROLE !== "voice") {
    // Warm the model before making the HTTPS route available.
    await recognize(new Float32Array(SAMPLE_RATE));
    // Live Russian reading may still be on the small streaming model (BOOKSER_RU_READING=zipformer).
    if (hasRussianModel) await recognizeReading(new Float32Array(SAMPLE_RATE), "ru");
  }
  const server = createSpeechServer({ verifyToken, usageFile: process.env.BOOKSER_SPEECH_USAGE_FILE, config, log });
  // Streaming models (BOOKSER_STREAMING) are loaded before the route opens, like the offline one.
  if (process.env.BOOKSER_SPEECH_ROLE !== "voice" && server.streaming.languages.length) {
    await server.streaming.warm();
    log("speech.streaming", { languages: server.streaming.languages.map(language => language + ":" + server.streaming.chunkSeconds(language)) });
  }
  const host = process.env.BOOKSER_SPEECH_HOST || "127.0.0.1";
  const port = Number(process.env.BOOKSER_SPEECH_PORT || 8797);
  server.listen(port, host, () => {
    console.log("Bookser speech ready");
    log("speech.ready", { host, port, slots: config.maxConcurrent, queue: config.maxWaiting, role: process.env.BOOKSER_SPEECH_ROLE || "all" });
  });
  // systemd and Kubernetes send SIGTERM: stop taking looks, finish those in flight, then exit.
  gracefulShutdown(server, {
    timeoutMs: Number(process.env.BOOKSER_DRAIN_MS) || 10000,
    busy: () => server.inflight(),
    onDrain: () => { server.speechState.draining = true; },
    log,
  });
}

if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { createSpeechServer, speechConfig };
