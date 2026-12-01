/* global OnlineRecognizer */
import { openSpeechModel } from "./onnxSpeechRuntime.js";

const files = ["tokens.txt", "encoder.int8.onnx", "decoder.int8.onnx", "joiner.int8.onnx"];
const sampleRate = 16000;
// The transducer exports log scores per subword. Average within each word so length
// does not penalize a correctly spoken word. Hold very weak words for a fresh try.
const minimumWordScore = Math.log(0.22);

let recognizer, stream, attempt, inputRate, reading, previous, speechSamples;

async function load(base, runtime) {
  const module = await openSpeechModel(base, runtime, files);
  recognizer = new OnlineRecognizer({
    featConfig: { sampleRate, featureDim: 80 },
    modelConfig: {
      transducer: { encoder: "/encoder.int8.onnx", decoder: "/decoder.int8.onnx", joiner: "/joiner.int8.onnx" },
      tokens: "/tokens.txt", numThreads: 1, provider: "cpu", modelType: "zipformer2",
    },
    // Greedy decoding appends subwords. A following word boundary closes the previous word.
    decodingMethod: "greedy_search", enableEndpoint: 1,
    rule1MinTrailingSilence: 2.4, rule2MinTrailingSilence: 0.85, rule3MinUtteranceLength: 45,
  }, module);
  if (!recognizer.handle) throw new Error("Russian recognizer unavailable");
  for (const file of files) module.FS.unlink("/" + file);
}

function closeStream() {
  stream?.free();
  stream = undefined;
}

function wordTranscript({ tokens, ys_probs: scores }, final) {
  const words = [];
  let word = "", sum = 0, pieces = 0;
  const add = () => {
    if (word) words.push(word !== "<unk>" && sum / pieces >= minimumWordScore ? word : "[unk]");
    word = ""; sum = pieces = 0;
  };
  tokens.forEach((token, index) => {
    if (/^\s/u.test(token)) add();
    if (!token.trim()) return;
    word += token.trim(); sum += scores[index] ?? -Infinity; pieces++;
  });
  if (final) add();
  return words.join(" ");
}

function publish(final) {
  const result = recognizer.getResult(stream);
  const value = reading ? wordTranscript(result, final) : result.text.trim();
  if (final || value !== previous) {
    postMessage({type:"text", id:attempt, text:value, final});
    previous = final ? "" : value;
  }
}

function accept(frame) {
  // Sherpa resamples the actual microphone rate (usually 44.1 or 48 kHz).
  stream.acceptWaveform(inputRate, frame);
  while (recognizer.isReady(stream)) recognizer.decode(stream);
}

function audio(frame) {
  // Inference needs a chunk at a time. Do not stringify an unchanged hypothesis
  // for every 20–90 ms input buffer.
  let power = 0;
  for (let i = 0; i < frame.length; i += 8) power += frame[i] ** 2;
  if (power * 8 > frame.length * 1e-8) speechSamples += frame.length;
  stream.acceptWaveform(inputRate, frame);
  let changed = false;
  while (recognizer.isReady(stream)) { recognizer.decode(stream); changed = true; }
  if (!changed) return;
  if (recognizer.isEndpoint(stream)) {
    if (previous || speechSamples >= inputRate * 0.08) publish(true);
    recognizer.reset(stream);
    speechSamples = 0;
  } else if (speechSamples >= inputRate * 0.08) publish(false);
}

self.onmessage = async ({ data }) => {
  try {
    if (data.type === "load") {
      await load(data.base, data.runtime);
      postMessage({type:"ready"});
    } else if (data.type === "start") {
      closeStream();
      attempt = data.id; inputRate = data.rate; reading = data.reading;
      stream = recognizer.createStream(); previous = ""; speechSamples = 0;
    } else if (data.id !== attempt || !stream) return;
    else if (data.type === "audio") audio(data.frame);
    else if (data.type === "cancel") closeStream();
    else if (data.type === "finish") {
      if (speechSamples >= inputRate * 0.08) {
        accept(new Float32Array(Math.round(inputRate * 0.8)));
        stream.inputFinished();
        while (recognizer.isReady(stream)) recognizer.decode(stream);
        publish(true);
      }
      closeStream();
      postMessage({type:"finished", id:attempt});
    }
  } catch {
    closeStream();
    postMessage({type:"failed",id:data.id});
  }
};
