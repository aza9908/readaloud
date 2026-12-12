// One worker thread of speech/streaming.js: GigaAM streaming models and the reader streams pinned here.
const { parentPort, workerData } = require("node:worker_threads");
const { StreamModel, GigaStream } = require("./gigaam-stream");

const { config, idleMs } = workerData;
const models = new Map();
const streams = new Map();
const MAX_STREAMS = 200;

function model(language) {
  const { dir } = config[language];
  if (!models.has(dir)) models.set(dir, StreamModel.load(dir, { threads: 1 }));
  return models.get(dir);
}

function sweep(now) {
  for (const [key, stream] of streams) if (now - stream.at > idleMs) streams.delete(key);
  while (streams.size > MAX_STREAMS) streams.delete(streams.keys().next().value);
}

async function accept({ key, language, utterance, offset, samples }) {
  if (!config[language]) throw Object.assign(new Error("not streaming"), { code: "unavailable" });
  const now = Date.now();
  sweep(now);
  let entry = streams.get(key);
  if (!entry || entry.utterance !== utterance || entry.language !== language) {
    // A new phrase starts its stream at sample 0; anything else is a lost earlier piece.
    if (offset !== 0) { streams.delete(key); throw Object.assign(new Error("restart"), { code: "restart" }); }
    entry = { stream: new GigaStream(await model(language), { language, contextMs: config[language].contextMs }), utterance, language };
    streams.set(key, entry);
  } else if (entry.stream.samples !== offset) {
    streams.delete(key);
    throw Object.assign(new Error("restart"), { code: "restart" });
  }
  entry.at = now;
  const before = entry.stream.cpu;
  const words = await entry.stream.accept(samples);
  // `heard`: seconds of the phrase the encoder has consumed (the words cover up to here).
  // `next`: samples of the phrase the next chunk needs; the app sends its next look once it has them.
  return { words, received: entry.stream.samples, next: entry.stream.next, heard: +(entry.stream.frameOffset * entry.stream.model.frameSeconds).toFixed(3),
    cpu: +(entry.stream.cpu - before).toFixed(4) };
}

// One message at a time: onnxruntime-node runs on this thread anyway, and a reader's looks stay in order.
let chain = Promise.resolve();
parentPort.on("message", message => { chain = chain.then(() => handle(message)); });

async function handle(message) {
  try {
    let result;
    if (message.type === "accept") result = await accept(message);
    else if (message.type === "warm") { await Promise.all(message.languages.map(model)); result = { warm: message.languages }; }
    else if (message.type === "stats") result = { streams: streams.size, models: models.size };
    parentPort.postMessage({ id: message.id, result });
  } catch (error) {
    parentPort.postMessage({ id: message.id, error: { message: error.message, code: error.code ?? "internal" } });
  }
}
