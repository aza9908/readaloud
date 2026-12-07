// The second-opinion model: GigaAM Multilingual CTC (220M, int8, MIT; ru, kk, en, ky, uz letters),
// run with onnxruntime-node. Its features are GigaAM v3 log-mel: 320-sample Hann window, hop 160,
// no centring, 64 HTK mel bands (filterbank and window from onnx-asr, MIT, in assets/gigaam-v3-mel.f32).
const path = require("node:path");
const { existsSync, readFileSync } = require("node:fs");

const revision = "458860e1983aef670dd9795fb6af603c82767d5d";
const url = "https://huggingface.co/istupakov/gigaam-multilingual-ctc-onnx/resolve/" + revision;
const directory = process.env.BOOKSER_CTC_MODEL_DIR ||
  path.join(process.env.BOOKSER_ASR_MODEL_DIR || path.join(__dirname, "models"), "ctc");
const files = {
  "multilingual_ctc.int8.onnx": [224762204, "e08e27ae5669b39f0c378fae101bbbb9a80505f74f9b66719c309bf5b894a480"],
  "multilingual_vocab.txt": [393, "4d130287892e1099fedfb3f93c4b4cf8a263151158801680b28977d1be4133f4"],
};
let installed = false;
const available = () => installed ||= Object.keys(files).every(name => existsSync(path.join(directory, name)));

const N_FFT = 320, HOP = 160, BINS = N_FFT / 2 + 1, MELS = 64;
let melTables;
function tables() {
  if (melTables) return melTables;
  const raw = readFileSync(path.join(__dirname, "assets", "gigaam-v3-mel.f32"));
  const data = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
  const window = data.subarray(0, N_FFT);
  const bank = data.subarray(N_FFT); // BINS × MELS, row-major
  const cos = new Float32Array(BINS * N_FFT), sin = new Float32Array(BINS * N_FFT);
  for (let k = 0; k < BINS; k++) for (let n = 0; n < N_FFT; n++) {
    const angle = 2 * Math.PI * k * n / N_FFT;
    cos[k * N_FFT + n] = Math.cos(angle); sin[k * N_FFT + n] = Math.sin(angle);
  }
  // Each mel band only spans a few bins: keep the non-zero range per band.
  const ranges = [];
  for (let m = 0; m < MELS; m++) {
    let first = -1, last = -1;
    for (let k = 0; k < BINS; k++) if (bank[k * MELS + m] > 0) { if (first < 0) first = k; last = k; }
    ranges.push([Math.max(0, first), last]);
  }
  melTables = { window, bank, cos, sin, ranges };
  return melTables;
}

/** Log-mel features, [MELS × frames] row-major (the layout the model takes), and the frame count. */
function features(samples) {
  const { window, bank, cos, sin, ranges } = tables();
  const frames = samples.length < N_FFT ? 0 : Math.floor((samples.length - N_FFT) / HOP) + 1;
  const out = new Float32Array(MELS * frames);
  const frame = new Float32Array(N_FFT);
  const power = new Float32Array(BINS);
  for (let t = 0; t < frames; t++) {
    const at = t * HOP;
    for (let n = 0; n < N_FFT; n++) frame[n] = samples[at + n] * window[n];
    for (let k = 0; k < BINS; k++) {
      let re = 0, im = 0;
      const base = k * N_FFT;
      for (let n = 0; n < N_FFT; n++) { re += frame[n] * cos[base + n]; im -= frame[n] * sin[base + n]; }
      power[k] = re * re + im * im;
    }
    for (let m = 0; m < MELS; m++) {
      let energy = 0;
      for (let k = ranges[m][0]; k <= ranges[m][1]; k++) energy += power[k] * bank[k * MELS + m];
      out[m * frames + t] = Math.log(Math.min(1e9, Math.max(1e-9, energy)));
    }
  }
  return { data: out, frames };
}

let session, vocabulary;
function vocab() {
  if (vocabulary) return vocabulary;
  const lines = readFileSync(path.join(directory, "multilingual_vocab.txt"), "utf8").split("\n").filter(Boolean);
  const ids = new Map();
  let blank = -1, size = 0;
  for (const line of lines) {
    const at = line.lastIndexOf(" ");
    const token = line.slice(0, at), id = Number(line.slice(at + 1));
    size = Math.max(size, id + 1);
    if (token === "<blk>") blank = id;
    else ids.set(token === "▁" ? " " : token, id);
  }
  vocabulary = { ids, blank, size };
  return vocabulary;
}

/** Token ids of a word (letters of the model's alphabet), or undefined when a letter is missing. */
function encodeWord(word) {
  const { ids } = vocab();
  const out = [];
  for (const letter of word) {
    const id = ids.get(letter);
    if (id === undefined) return undefined;
    out.push(id);
  }
  return out.length ? out : undefined;
}

async function open() {
  if (session) return session;
  const ort = require("onnxruntime-node");
  session = await ort.InferenceSession.create(path.join(directory, "multilingual_ctc.int8.onnx"), {
    intraOpNumThreads: Number(process.env.BOOKSER_CTC_THREADS) || 1, interOpNumThreads: 1,
  });
  return session;
}

/** Log-probabilities of a stretch of audio: { data: frames × vocabulary, frames, vocabulary, blank }. */
async function logProbs(samples) {
  const ort = require("onnxruntime-node");
  const model = await open();
  const { blank, size } = vocab();
  const feats = features(samples);
  if (feats.frames < 8) return undefined;
  const output = await model.run({
    features: new ort.Tensor("float32", feats.data, [1, MELS, feats.frames]),
    feature_lengths: new ort.Tensor("int64", BigInt64Array.from([BigInt(feats.frames)]), [1]),
  });
  const { data, dims } = output.log_probs;
  const frames = Math.min(dims[1], Number(output.encoded_lengths?.data?.[0] ?? dims[1]));
  const width = dims[2] ?? size;
  // The head already gives log-probabilities; normalise again so any export works the same.
  const probs = Float32Array.from(data.subarray(0, frames * width));
  for (let t = 0; t < frames; t++) {
    const row = probs.subarray(t * width, (t + 1) * width);
    let max = -Infinity, sum = 0;
    for (const value of row) if (value > max) max = value;
    for (const value of row) sum += Math.exp(value - max);
    const log = max + Math.log(sum);
    for (let v = 0; v < width; v++) row[v] -= log;
  }
  return { data: probs, frames, vocabulary: width, blank };
}

module.exports = { url, files, directory, available, features, encodeWord, logProbs, open, revision };
