// Classic worker: sherpa's browser distribution exposes these two globals via importScripts.
/* global OfflineRecognizer */
import { openSpeechModel } from "./onnxSpeechRuntime.js";
let recognizer, attempt;
let rate = 16000;
let noise = 0.00012, recentPower = [], floorTick = 0, leadLength = 0;
let frames = [], lead = [], length = 0, voiced = 0, quiet = 0, previewed = false;

async function load(base) {
  const names = ["tokens.txt", "model.int8.onnx"];
  const module = await openSpeechModel(base, base, names);
  recognizer = new OfflineRecognizer({
    featConfig: {sampleRate: 16000, featureDim: 64},
    modelConfig: {nemoCtc: {model: "/model.int8.onnx"}, tokens: "/tokens.txt", numThreads: 1, provider: "cpu"},
    decodingMethod: "greedy_search",
  }, module);
  if (!recognizer.handle) throw new Error("Recognizer unavailable");
  for (const name of names) module.FS.unlink("/" + name);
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
