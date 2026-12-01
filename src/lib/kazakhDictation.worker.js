// Classic worker: sherpa's browser distribution exposes these two globals via importScripts.
/* global SherpaOnnx, OfflineRecognizer */
let recognizer, attempt;
let rate = 16000;
let noise = 0.00012, recentPower = [], floorTick = 0, leadLength = 0;
let frames = [], lead = [], length = 0, voiced = 0, quiet = 0, previewed = false;

const partSize = 4 * 1024 * 1024;

function openWeights(key) {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("bookser-dictation-" + key, 1);
    req.onupgradeneeded = () => req.result.createObjectStore("files");
    req.onsuccess = () => resolve(req.result);
    req.onerror = req.onblocked = () => reject(new Error("Cache unavailable"));
  });
}

function getPart(db, key) {
  return new Promise((resolve,reject) => {
    const req = db.transaction("files").objectStore("files").get(key);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function putPart(db, key, value) {
  return new Promise((resolve,reject) => {
    const tx = db.transaction("files","readwrite");
    tx.objectStore("files").put(value,key);
    tx.oncomplete = resolve;
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}

async function modelFile(base, name, db) {
  if (db) {
    try {
      const size = await getPart(db,name);
      if (Number.isSafeInteger(size) && size > 0) {
        const bytes = new Uint8Array(size);
        for (let i = 0; i < size; i += partSize) {
          const part = await getPart(db,[name,i]);
          if (part?.byteLength !== Math.min(partSize,size-i)) throw new Error("Incomplete model");
          bytes.set(part,i);
        }
        return bytes;
      }
    } catch { /* Storage may have been evicted. Recover from the same-origin file. */ }
  }
  const response = await fetch(base + name, {cache:"force-cache"});
  if (!response.ok) throw new Error("Model download failed");
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (db) {
    try {
      // Small records also work in WebKit private sessions. Commit the size only after all parts.
      for (let i = 0; i < bytes.length; i += partSize) await putPart(db,[name,i],bytes.slice(i,i+partSize));
      await putPart(db,name,bytes.length);
    } catch { /* In a full or ephemeral store the open book can still reuse this worker. */ }
  }
  return bytes;
}

async function load(base) {
  importScripts(base + "sherpa-onnx-wasm-web.js", base + "sherpa-onnx-asr.js");
  const module = await SherpaOnnx({ locateFile: name => base + name, print() {}, printErr() {} });
  let db;
  try { db = await openWeights(new URL(base).pathname.split("/").at(-2)); } catch { /* Optional disk cache. */ }
  try {
    for (const name of ["tokens.txt", "model.int8.onnx"]) {
      module.FS.createDataFile("/", name, await modelFile(base,name,db), true, false, true);
    }
  } finally { db?.close(); }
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
    postMessage({type: "text", id:attempt, text: recognizer.getResult(stream).text.trim(), final});
  } finally { stream.free(); }
}

function resetSegment() {
  frames = []; lead = []; length = voiced = quiet = leadLength = 0; previewed = false;
}

function endSegment() { decode(true); resetSegment(); }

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
      resetSegment(); attempt = data.id; rate = data.rate; noise = 0.00012; recentPower = []; floorTick = 0;
    } else if (data.id !== attempt) return;
    else if (data.type === "cancel") { resetSegment(); attempt = undefined; }
    else if (data.type === "audio") {
      const width = Math.round(rate * 0.02);
      for (let i = 0; i < data.frame.length; i += width) addFrame(data.frame.subarray(i, i + width));
    }
    else if (data.type === "finish") { endSegment(); postMessage({type: "finished",id:attempt}); }
  } catch { postMessage({type: "failed",id:data.id}); }
};
