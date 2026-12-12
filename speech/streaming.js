// Native GigaAM streaming for the reading cursor's anchor (speech/gigaam-stream.js), behind a switch.
//
// BOOKSER_STREAMING lists the languages, each with its chunk in ms: "ru:320,en:320,kk:640" (a bare "ru"
// takes the default below; "" or "0" is off). Unset, it is DEFAULT_STREAMING: the languages whose gate passed
// (speech/evaluation/README.md, "Native GigaAM streaming"). A language without its model files never streams. RU/EN run GigaAM v4, KK runs GigaAM Multilingual v2: the
// language picks the exported model directory under BOOKSER_ASR_MODEL_DIR (BOOKSER_STREAM_DIR_<LANG>
// overrides it). The offline Multilingual v2 decode of speech/model.js stays the credit authority;
// a stream only moves the purple focus and anchors the predictive syllable layer.
//
// onnxruntime-node runs a session on the calling thread, so streams run in worker threads
// (BOOKSER_STREAM_WORKERS, default: cores, at most 4). A reader's stream is pinned to one worker by its
// key; each worker loads a model the first time one of its readers needs it. Idle streams are dropped.
const path = require("node:path");
const { existsSync } = require("node:fs");
const { Worker } = require("node:worker_threads");
const os = require("node:os");

const DEFAULTS = {
  ru: { contextMs: 320, model: "gigaam-v4-stream" },
  en: { contextMs: 320, model: "gigaam-v4-stream" },
  kk: { contextMs: 640, model: "gigaam-mlv2-stream" },
};
const CONTEXTS = new Set([160, 320, 640]);
const DEFAULT_STREAMING = "ru:320,en:320";

/** BOOKSER_STREAMING → { language: { contextMs, dir } } for the languages switched on. */
function streamingConfig(env = process.env) {
  const value = (env.BOOKSER_STREAMING ?? DEFAULT_STREAMING).trim();
  const modelDir = env.BOOKSER_ASR_MODEL_DIR || path.join(__dirname, "models");
  const config = {};
  if (!value || value === "0") return config;
  for (const item of value.split(",").map(part => part.trim()).filter(Boolean)) {
    const [language, ms] = item.split(":");
    const fallback = DEFAULTS[language];
    if (!fallback) continue;
    const contextMs = ms === undefined ? fallback.contextMs : Number(ms);
    if (!CONTEXTS.has(contextMs)) continue;
    const dir = env["BOOKSER_STREAM_DIR_" + language.toUpperCase()] || path.join(modelDir, fallback.model);
    config[language] = { contextMs, dir };
  }
  return config;
}

/** The streams of one server: a pool of worker threads, each holding the streams pinned to it. */
function createStreaming({ config = streamingConfig(), workers = Number(process.env.BOOKSER_STREAM_WORKERS) || Math.min(4, os.availableParallelism?.() ?? 2), idleMs = 30000 } = {}) {
  const languages = Object.keys(config).filter(language => existsSync(path.join(config[language].dir, "bookser.json")));
  const pool = [];
  let sequence = 0;
  const waiting = new Map();
  const start = index => {
    const worker = new Worker(path.join(__dirname, "streaming-worker.js"), { workerData: { config, idleMs } });
    worker.unref();
    worker.on("message", ({ id, result, error }) => {
      const entry = waiting.get(id);
      if (!entry) return;
      waiting.delete(id);
      if (error) entry.reject(Object.assign(new Error(error.message), { code: error.code }));
      else entry.resolve(result);
    });
    worker.on("error", error => {
      // A crashed worker loses its streams: their readers restart (409 restart) on the next look.
      for (const [id, entry] of waiting) if (entry.worker === index) { waiting.delete(id); entry.reject(Object.assign(error, { code: "restart" })); }
      pool[index] = start(index);
    });
    return worker;
  };
  const pick = key => {
    let hash = 0;
    for (let i = 0; i < key.length; i++) hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
    const index = hash % pool.length;
    pool[index] ??= start(index);
    return index;
  };
  if (languages.length) pool.length = Math.max(1, workers);
  const call = (key, message) => new Promise((resolve, reject) => {
    const index = pick(key);
    const id = ++sequence;
    waiting.set(id, { resolve, reject, worker: index });
    pool[index].postMessage({ id, key, ...message });
  });
  return {
    languages,
    /** The chunk of a language in seconds, or 0 when it does not stream. */
    chunkSeconds: language => languages.includes(language) ? config[language].contextMs / 1000 : 0,
    /**
     * Feed one reader's phrase. `utterance` names the phrase (a new one restarts the stream), `offset` is how
     * many samples of it were sent before (a mismatch answers code "restart": send the phrase from 0).
     * Resolves { words: [[text, start, end]...] (seconds from the phrase start), received, cpu }.
     */
    accept: (key, language, utterance, offset, samples) => call(key, { type: "accept", language, utterance, offset, samples }),
    /** Load the models now (at server start), so the first reader does not wait. */
    warm: () => Promise.all(pool.map((_, index) => {
      pool[index] ??= start(index);
      const id = ++sequence;
      return new Promise((resolve, reject) => { waiting.set(id, { resolve, reject, worker: index }); pool[index].postMessage({ id, type: "warm", languages }); });
    })),
    stats: () => Promise.all(pool.filter(Boolean).map((worker, index) => {
      const id = ++sequence;
      return new Promise((resolve, reject) => { waiting.set(id, { resolve, reject, worker: index }); worker.postMessage({ id, type: "stats" }); });
    })),
    close: () => Promise.all(pool.filter(Boolean).map(worker => worker.terminate())),
  };
}

module.exports = { streamingConfig, createStreaming, DEFAULTS, DEFAULT_STREAMING };
