// Classic worker: sherpa's browser distribution exposes these two globals via importScripts.
/* global SherpaOnnx, OfflineRecognizer */
let recognizer;
let rate = 16000;
let noise = 0.00012, recentPower = [], floorTick = 0, leadLength = 0;
let frames = [], lead = [], length = 0, voiced = 0, quiet = 0, previewed = false;

async function modelFile(url, cache) {
  if (cache) {
    try {
      const hit = await cache.match(url);
      if (hit) return hit;
      await cache.add(new Request(url, {cache:"force-cache"}));
      const saved = await cache.match(url);
      if (saved) return saved;
    } catch { /* Private browsing or insufficient storage. Use one in-memory response. */ }
  }
  const response = await fetch(url, {cache:"force-cache"});
  if (!response.ok) throw new Error("Model download failed");
  return response;
}

async function load(base) {
  importScripts(base + "sherpa-onnx-wasm-web.js", base + "sherpa-onnx-asr.js");
  const module = await SherpaOnnx({ locateFile: name => base + name, print() {}, printErr() {} });
  let cache;
  try { cache = await caches.open("bookser-kk-" + new URL(base).pathname.split("/").at(-2)); } catch { /* Optional cache. */ }
  for (const name of ["tokens.txt", "model.int8.onnx"]) {
    const response = await modelFile(base + name, cache);
    module.FS.createDataFile("/", name, new Uint8Array(await response.arrayBuffer()), true, false, true);
  }
  recognizer = new OfflineRecognizer({
    featConfig: {sampleRate: 16000, featureDim: 64},
    modelConfig: {nemoCtc: {model: "/model.int8.onnx"}, tokens: "/tokens.txt", numThreads: 1, provider: "cpu"},
    decodingMethod: "greedy_search",
  }, module);
  if (!recognizer.handle) throw new Error("Recognizer unavailable");
  for (const name of ["model.int8.onnx", "tokens.txt"]) module.FS.unlink("/" + name);
}

function decode(final) {
  if (voiced < rate * 0.095) return;
  const pcm = new Float32Array(length);
  let offset = 0;
  for (const frame of frames) { pcm.set(frame, offset); offset += frame.length; }
  const ratio = rate / 16000;
  const signal = rate === 16000 ? pcm : new Float32Array(Math.floor(length / ratio));
  if (signal !== pcm) {
    for (let i = 0; i < signal.length; i++) {
      const start = Math.floor(i * ratio), end = Math.min(length, Math.max(start + 1, Math.floor((i+1) * ratio)));
      let sum = 0;
      for (let j = start; j < end; j++) sum += pcm[j];
      signal[i] = sum / (end - start);
    }
  }
  const stream = recognizer.createStream();
  try {
    stream.acceptWaveform(16000, signal);
    recognizer.decode(stream);
    postMessage({type: "text", text: recognizer.getResult(stream).text.trim(), final});
  } finally { stream.free(); }
}

function endSegment() {
  decode(true);
  frames = []; lead = []; length = voiced = quiet = leadLength = 0; previewed = false;
}

function addFrame(frame) {
  let energy = 0, mean = 0;
  for (const value of frame) { mean += value; energy += value * value; }
  const rms = Math.sqrt(Math.max(0, energy / frame.length - (mean / frame.length) ** 2));
  recentPower.push(rms);
  if (recentPower.length > 180) recentPower.shift();
  if (++floorTick % 12 === 0) {
    const ordered = [...recentPower].sort((a,b) => a-b);
    noise = ordered[Math.floor(ordered.length * 0.1)];
  }
  const speech = rms > Math.max(0.00018, Math.min(0.012, noise * 2.5));
  if (!speech && !frames.length) {
    lead.push(frame); leadLength += frame.length;
    while (leadLength - lead[0].length > rate * 0.22) leadLength -= lead.shift().length;
    return;
  }
  if (!frames.length) {
    frames = lead; lead = [];
    length = leadLength; leadLength = 0;
  }
  frames.push(frame); length += frame.length;
  if (speech) { voiced += frame.length; quiet = 0; } else quiet += frame.length;
  if (quiet >= rate * 0.7 || length >= rate * 22 || (length >= rate * 14 && quiet > rate * 0.18)) endSegment();
  else if (!previewed && voiced > rate * 2.1) { previewed = true; decode(false); }
}

self.onmessage = async ({ data }) => {
  try {
    if (data.type === "load") {
      await load(data.base);
      postMessage({type: "ready"});
    } else if (data.type === "start") {
      rate = data.rate; noise = 0.00012; recentPower = []; floorTick = 0;
    } else if (data.type === "audio") {
      const width = Math.round(rate * 0.02);
      for (let i = 0; i < data.frame.length; i += width) addFrame(data.frame.subarray(i, i + width));
    }
    else if (data.type === "finish") { endSegment(); postMessage({type: "finished"}); }
  } catch { postMessage({type: "failed"}); }
};
