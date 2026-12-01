// Classic worker: sherpa's browser distribution exposes these two globals via importScripts.
/* global OfflineRecognizer */
import { openSpeechModel } from "./onnxSpeechRuntime.js";
import { CtcReading, ReadingPace } from "./kazakhReadingPace.js";
let recognizer, attempt, reading, pace;
let audioAt = 0, segmentStart = 0, skippedSamples = 0, nextProbe = 0;
let rate = 16000;
let noise = 0.00012, recentPower = [], floorTick = 0, leadLength = 0;
let frames = [], lead = [], length = 0, voiced = 0, quiet = 0, previewed = false;
let remaining, phraseAudio;
let proposal, pendingCut, nextProposal = 0;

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

function decode(final, whole = false) {
  if (voiced < rate * 0.095) return;
  // Give the CTC model a consistent amount of context after the last sound.
  // Waiting longer for a slow reader should not alter a short word's transcript.
  const paddedLength = (reading && final ? length - quiet + Math.round(rate * 0.52) : length) + (whole ? skippedSamples : 0);
  const pcm = new Float32Array(paddedLength);
  let offset = 0;
  for (const frame of whole ? phraseAudio : frames) {
    const part = frame.subarray(0, paddedLength - offset);
    pcm.set(part, offset);
    offset += part.length;
    if (offset === paddedLength) break;
  }
  if (reading) {
    let peak = 0;
    for (const sample of pcm) peak = Math.max(peak, Math.abs(sample));
    // Normalize after activity detection so it still sees raw microphone levels.
    if (peak > Math.max(0.004, noise * 12) && peak < 0.15) {
      const gain = Math.min(5, 0.32 / peak);
      for (let i = 0; i < pcm.length; i++) pcm[i] *= gain;
    }
  }
  const stream = recognizer.createStream();
  try {
    // Let Sherpa resample the microphone with its band-limited filter.
    stream.acceptWaveform(rate, pcm);
    recognizer.decode(stream);
    return recognizer.getResult(stream);
  } finally { stream.free(); }
}

function publish(final) {
  const started = performance.now();
  const shortensEndpoint = length > rate * 3.6 && pendingCut - skippedSamples/rate > 1.0;
  if (pendingCut !== undefined && (!final || shortensEndpoint)) {
    let drop = 0;
    while (drop < frames.length && skippedSamples + frames[drop].length <= pendingCut * rate) {
      const count = frames[drop++].length;
      length -= count; skippedSamples += count;
    }
    frames = frames.slice(drop);
    voiced = Math.min(voiced,length);
    pendingCut = undefined;
  }
  const result = decode(final);
  if (!result) return;
  if (!reading) {
    postMessage({type:"text",id:attempt,text:result.text.trim(),final});
    return;
  }
  const end = (skippedSamples + length) / rate;
  const update = reading.read(result, skippedSamples / rate, end, segmentStart, final);
  if (final) {
    let text = update.text;
    if (update.lostBoundary) {
      // A short context can change the spelling of an earlier word. When the
      // phrase is still buffered, the exact cursor can verify one full pass.
      const full = !skippedSamples ? result : phraseAudio ? decode(true, true) : undefined;
      text = full?.text.trim() || reading.closed.map(word => word.text).join(" ");
    }
    postMessage({type:"text",id:attempt,text,final});
  }
  else if (update.verified) {
    proposal = {...update, id: ++nextProposal};
    postMessage({type:"text",id:attempt,text:update.text,final,proposal:proposal.id});
  }
  // Keep real-time input responsive even when a phone processes the model slowly.
  nextProbe = end + Math.max(pace.probeInterval, (performance.now() - started) / 1000 * 1.15);
}

function acceptProposal({id, accepted}) {
  if (!reading || proposal?.id !== id) return;
  if (accepted) {
    reading.closed = proposal.verified;
    // If the reader pauses next, finish with the current acoustic context.
    // Drop credited audio only when another live window actually needs it.
    pendingCut = proposal.cut ?? pendingCut;
  }
  proposal = undefined;
}

function resetSegment() {
  frames = []; lead = []; length = voiced = quiet = leadLength = skippedSamples = 0; previewed = false;
  phraseAudio = undefined;
  proposal = pendingCut = undefined;
  nextProbe = 0.92;
  if (reading) reading = new CtcReading(pace);
}

function endSegment() { publish(true); resetSegment(); }

function addFrame(frame, live) {
  audioAt += frame.length / rate;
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
    if (reading) phraseAudio = frames.slice();
    length = leadLength; leadLength = 0;
    segmentStart = audioAt - (length + frame.length) / rate;
  }
  frames.push(frame); length += frame.length;
  if (phraseAudio) {
    if (skippedSamples + length <= rate * 12) phraseAudio.push(frame); else phraseAudio = undefined;
  }
  if (speech) { voiced += frame.length; quiet = 0; } else quiet += frame.length;
  const pause = reading ? pace.waitForPause : 0.7;
  if (quiet >= rate * pause || length >= rate * 22) endSegment();
  // Preserve the whole phrase for its endpoint when the reader is already pausing.
  else if (reading && live && quiet < rate * 0.16 && (skippedSamples + length) / rate >= nextProbe && voiced > rate * 0.46) publish(false);
  else if (!reading && length >= rate * 14 && quiet > rate * 0.18) endSegment();
  else if (!reading && !previewed && voiced > rate * 2.1) { previewed = true; publish(false); }
}

self.onmessage = async ({ data }) => {
  try {
    if (data.type === "load") {
      await load(data.base);
      postMessage({type: "ready"});
    } else if (data.type === "start") {
      if (!data.reading || !pace) { pace = new ReadingPace(); audioAt = 0; }
      reading = data.reading ? new CtcReading(pace) : undefined;
      resetSegment(); attempt = data.id; rate = data.rate; noise = 0.00012; recentPower = []; floorTick = 0;
      remaining = undefined;
    } else if (data.id !== attempt) return;
    else if (data.type === "verify") acceptProposal({id:data.proposal, accepted:data.accepted});
    else if (data.type === "cancel") { resetSegment(); remaining = undefined; attempt = undefined; }
    else if (data.type === "audio") {
      const width = Math.round(rate * 0.02);
      if (!reading) {
        for (let i = 0; i < data.frame.length; i += width) addFrame(data.frame.subarray(i, i + width), true);
      } else {
        let samples = data.frame;
        if (remaining?.length) {
          samples = new Float32Array(remaining.length + data.frame.length);
          samples.set(remaining);
          samples.set(data.frame, remaining.length);
        }
        const captured = data.captureAt ?? Infinity;
        let i = 0;
        for (; i + width <= samples.length; i += width) {
          // A slow inference can leave audio waiting in the worker's queue.
          // Preserve its samples and endpoints, and analyze only the live snapshots.
          addFrame(samples.subarray(i, i + width), performance.timeOrigin + performance.now() - captured <= 240);
        }
        remaining = samples.subarray(i);
      }
    }
    else if (data.type === "finish") {
      if (remaining?.length) addFrame(remaining, false);
      remaining = undefined;
      endSegment();
      postMessage({type: "finished",id:attempt});
    }
  } catch { postMessage({type: "failed",id:data.id}); }
};
