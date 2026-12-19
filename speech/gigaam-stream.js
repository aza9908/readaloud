// Native GigaAM streaming (v4 / Multilingual v2 RNN-T, 160/320/640 ms chunks) on onnxruntime-node.
//
// A port of GigaAM's own ONNX streaming runner (gigaam/onnx_utils.py OnnxGigaAMStreaming at the commit in
// .github/workflows/gigaam-streaming.yml): log-mel without centring → frontend graph (with its caches) on whole
// chunks of `subsampling × chunk` mel frames → step graph (per-layer attention / convolution caches, position,
// valid) → greedy RNN-T over the new encoder frames with the predictor state kept. Each audio sample is
// encoded once; a reader's state lives in one GigaStream. The graphs and bookser.json come from
// speech/evaluation/gigaam-stream-export.py; `test/gigaam-stream.test.js` and the workflow check this file
// against GigaAM's Python runner on the same audio.
//
// onnxruntime-node 1.17 runs a session synchronously on the calling thread, so the server runs streams in
// worker threads (speech/streaming.js), never on its event loop.
const { readFileSync } = require("node:fs");
const path = require("node:path");

// CPU of this thread (Node 23.9+ / 22.19+); the whole process's otherwise, which is right only while nothing
// else runs (the benchmarks), not under load.
const threadCpu = typeof process.threadCpuUsage === "function" ? () => process.threadCpuUsage() : () => process.cpuUsage();
const THREAD_CPU = typeof process.threadCpuUsage === "function";

/** Log-mel features as GigaAM's FeatureExtractor computes them with center=False (torchaudio MelSpectrogram, log). */
class MelFrontend {
  constructor(meta) {
    this.nfft = meta.n_fft;
    this.hop = meta.hop;
    this.mels = meta.n_mels;
    this.bins = (this.nfft >> 1) + 1;
    const window = Float32Array.from(meta.window);
    // torchaudio pads a shorter window to n_fft in the middle.
    this.window = new Float32Array(this.nfft);
    this.window.set(window, (this.nfft - window.length) >> 1);
    this.fb = Float32Array.from(meta.mel_fb); // bins x mels
    this.cos = new Float32Array(this.bins * this.nfft);
    this.sin = new Float32Array(this.bins * this.nfft);
    for (let k = 0; k < this.bins; k++) for (let n = 0; n < this.nfft; n++) {
      const angle = (2 * Math.PI * k * n) / this.nfft;
      this.cos[k * this.nfft + n] = Math.cos(angle);
      this.sin[k * this.nfft + n] = Math.sin(angle);
    }
    this.power = meta.power ?? 2;
    this.wave = new Float32Array(0);
    this.frame = new Float32Array(this.nfft);
    this.spectrum = new Float32Array(this.bins);
  }

  /** New samples in; the mel frames that became complete out (each a Float32Array of n_mels). */
  push(samples) {
    const wave = new Float32Array(this.wave.length + samples.length);
    wave.set(this.wave);
    wave.set(samples, this.wave.length);
    const count = wave.length >= this.nfft ? Math.floor((wave.length - this.nfft) / this.hop) + 1 : 0;
    const out = [];
    const { nfft, bins, mels, fb, cos, sin, frame, spectrum } = this;
    for (let f = 0; f < count; f++) {
      const offset = f * this.hop;
      for (let n = 0; n < nfft; n++) frame[n] = wave[offset + n] * this.window[n];
      for (let k = 0; k < bins; k++) {
        let re = 0, im = 0;
        const row = k * nfft;
        for (let n = 0; n < nfft; n++) { re += frame[n] * cos[row + n]; im -= frame[n] * sin[row + n]; }
        const magnitude = re * re + im * im;
        spectrum[k] = this.power === 2 ? magnitude : Math.pow(magnitude, this.power / 2);
      }
      const mel = new Float32Array(mels);
      for (let m = 0; m < mels; m++) {
        let sum = 0;
        for (let k = 0; k < bins; k++) sum += spectrum[k] * fb[k * mels + m];
        mel[m] = Math.log(Math.min(1e9, Math.max(1e-9, sum)));
      }
      out.push(mel);
    }
    this.wave = wave.slice(count * this.hop);
    return out;
  }
}

const DTYPES = { float32: Float32Array, int64: BigInt64Array, bool: Uint8Array, int32: Int32Array };

/** The four graphs of one exported streaming model, shared by every reader on a thread. */
class StreamModel {
  static async load(directory, { threads = 1 } = {}) {
    const ort = require("onnxruntime-node");
    const meta = JSON.parse(readFileSync(path.join(directory, "bookser.json"), "utf8"));
    const options = { executionProviders: ["cpu"], intraOpNumThreads: threads, interOpNumThreads: 1, graphOptimizationLevel: "all", logSeverityLevel: 3 };
    const open = name => ort.InferenceSession.create(path.join(directory, meta.files[name]), options);
    const [frontend, step, decoder, joint] = await Promise.all(["frontend", "step", "decoder", "joint"].map(open));
    return new StreamModel(ort, meta, { frontend, step, decoder, joint });
  }

  constructor(ort, meta, sessions) {
    this.ort = ort;
    this.meta = meta;
    this.sessions = sessions;
    this.frameSeconds = meta.frame_shift_ms / 1000;
    this.contexts = Object.fromEntries(meta.contexts.map(c => [c.future_context_ms, c]));
    this.dynamic = sessions.step.inputNames.includes("context_frames");
    this.conditioned = sessions.step.inputNames.includes("language_vector");
    this.vocab = meta.vocab;
    this.blank = meta.blank;
  }

  tensor(type, data, dims) { return new this.ort.Tensor(type, data, dims); }
  zeros(spec) { return this.tensor(spec.dtype === "float32" ? "float32" : spec.dtype, new DTYPES[spec.dtype](spec.shape.reduce((a, b) => a * b, 1)), spec.shape); }
  int64(value) { return this.tensor("int64", BigInt64Array.from([BigInt(value)]), [1]); }
}

/** One reader's stream: feed samples, read the words heard so far (times in seconds from the stream's start). */
class GigaStream {
  constructor(model, { language, contextMs } = {}) {
    const meta = model.meta;
    this.model = model;
    const context = model.contexts[contextMs] ?? model.contexts[Math.max(...Object.keys(model.contexts).map(Number))];
    this.contextMs = context.future_context_ms;
    this.chunk = Math.round(this.contextMs / meta.frame_shift_ms);
    if (!model.dynamic && this.contextMs !== meta.contexts.at(-1).future_context_ms) throw new Error("fixed-context export");
    const vector = meta.languages?.[language] ?? meta.languages?.auto;
    this.language = model.conditioned ? model.tensor("float32", Float32Array.from(vector ?? []), [1, (vector ?? []).length]) : undefined;
    if (model.conditioned && !vector) throw new Error("no language vector for " + language);
    this.mel = new MelFrontend(meta);
    this.pending = [];
    this.front = meta.frontend_states.map(spec => model.zeros(spec));
    this.caches = meta.states.map(spec => model.zeros(spec));
    this.position = 0n;
    this.valid = 0n;
    this.frameOffset = 0;
    this.tokens = [];
    this.frames = [];
    this.last = undefined;      // last emitted token
    this.hidden = undefined;    // predictor state after feeding `last`
    this.prediction = undefined;
    this.predictionHidden = undefined;
    this.samples = 0;
    this.melFrames = 0;         // log-mel frames made so far
    this.cpu = 0;               // seconds of compute spent on this stream
  }

  /** Feed new 16 kHz samples (Float32Array); `final` encodes what is left (end of the utterance). */
  async accept(samples, final = false) {
    const began = threadCpu();
    this.samples += samples.length;
    const frames = this.mel.push(samples);
    this.melFrames += frames.length;
    this.pending.push(...frames);
    const size = this.model.meta.subsampling_factor * this.chunk;
    const count = final ? this.pending.length : Math.floor(this.pending.length / size) * size;
    // All whole chunks in one call, as GigaAM's runner does (the last, at `final`, zero-padded).
    if (count) await this.encode(this.pending.splice(0, count), size);
    const now = threadCpu();
    this.cpu += (now.user - began.user + now.system - began.system) / 1e6;
    return this.words();
  }

  async encode(frames, size) {
    const { model } = this;
    const { meta, sessions } = model;
    const mels = meta.n_mels;
    // Whole chunks of mel frames, zero-padded (log-mel 0) as GigaAM pads them.
    const physical = Math.ceil(frames.length / size) * size;
    const mel = new Float32Array(mels * physical);
    frames.forEach((frame, t) => { for (let m = 0; m < mels; m++) mel[m * physical + t] = frame[m]; });
    const frontIn = sessions.frontend.inputNames;
    const frontFeeds = { [frontIn[0]]: model.tensor("float32", mel, [1, mels, physical]), [frontIn[1]]: model.int64(frames.length) };
    frontIn.slice(2).forEach((name, i) => { frontFeeds[name] = this.front[i]; });
    const front = await sessions.frontend.run(frontFeeds);
    const frontOut = sessions.frontend.outputNames;
    this.front = frontOut.slice(2).map(name => front[name]);

    const feeds = {};
    let cache = 0;
    for (const name of sessions.step.inputNames) {
      if (name === "features") feeds[name] = front[frontOut[0]];
      else if (name === "feature_lengths") feeds[name] = front[frontOut[1]];
      else if (name === "context_frames") feeds[name] = model.int64(this.chunk);
      else if (name === "position") feeds[name] = model.tensor("int64", BigInt64Array.from([this.position]), [1]);
      else if (name === "cache_valid") feeds[name] = model.tensor("int64", BigInt64Array.from([this.valid]), [1]);
      else if (name === "language_vector") feeds[name] = this.language;
      else feeds[name] = this.caches[cache++];
    }
    const out = await sessions.step.run(feeds);
    const names = sessions.step.outputNames;
    const encoded = out[names[0]];
    const valid = Number(out[names[1]].data[0]);
    this.position = BigInt(out[names[2]].data[0]);
    this.valid = BigInt(out[names[3]].data[0]);
    this.caches = names.slice(4).map(name => out[name]);
    if (valid > 0) await this.decode(encoded, valid);
  }

  async predict() {
    const { model } = this;
    const { meta, sessions } = model;
    const label = model.tensor("int64", BigInt64Array.from([BigInt(this.last ?? model.blank)]), [1, 1]);
    const shape = [meta.pred_rnn_layers, 1, meta.pred_hidden];
    const size = shape.reduce((a, b) => a * b, 1);
    const [h, c] = this.hidden ?? [model.tensor("float32", new Float32Array(size), shape), model.tensor("float32", new Float32Array(size), shape)];
    const inputs = sessions.decoder.inputNames;
    const out = await sessions.decoder.run({ [inputs[0]]: label, [inputs[1]]: h, [inputs[2]]: c });
    const names = sessions.decoder.outputNames;
    this.prediction = out[names[0]];                 // (1, 1, H)
    this.predictionHidden = [out[names[1]], out[names[2]]];
  }

  /** Greedy RNN-T over the new encoder frames, eight frames per joint call (blank frames keep the prediction). */
  async decode(encoded, valid) {
    const { model } = this;
    const { meta, sessions } = model;
    const [, dim, total] = encoded.dims;
    const data = encoded.data;
    const window = 8;
    const vocabSize = model.vocab.length + 1;
    const jointIn = sessions.joint.inputNames;
    let position = 0, repeats = 0;
    while (position < valid) {
      if (!this.prediction) await this.predict();
      const enc = new Float32Array(dim * window);
      for (let d = 0; d < dim; d++) for (let w = 0; w < window; w++) {
        enc[d * window + w] = data[d * total + Math.min(position + w, valid - 1)];
      }
      const pred = model.tensor("float32", this.prediction.data, [1, meta.pred_hidden, 1]);
      const out = await sessions.joint.run({ [jointIn[0]]: model.tensor("float32", enc, [1, dim, window]), [jointIn[1]]: pred });
      const logits = out[sessions.joint.outputNames[0]].data; // (1, window, 1, V)
      const count = Math.min(window, valid - position);
      let delta = -1, token = model.blank;
      for (let w = 0; w < count; w++) {
        let best = 0, bestValue = -Infinity;
        for (let v = 0; v < vocabSize; v++) { const x = logits[w * vocabSize + v]; if (x > bestValue) { bestValue = x; best = v; } }
        if (best !== model.blank) { delta = w; token = best; break; }
      }
      if (delta < 0) { position += count; repeats = 0; continue; }
      position += delta;
      repeats = delta ? 1 : repeats + 1;
      this.tokens.push(token);
      this.frames.push(position + this.frameOffset);
      this.last = token;
      this.hidden = this.predictionHidden;
      this.prediction = this.predictionHidden = undefined;
      if (repeats >= meta.max_symbols) { position++; repeats = 0; }
    }
    this.frameOffset += valid;
  }

  /** Words heard so far: [text, start, end] in seconds; the last one may still be unfinished. */
  words() {
    const { vocab, meta, frameSeconds } = this.model;
    const words = [];
    let current;
    this.tokens.forEach((token, i) => {
      const piece = vocab[token];
      const time = this.frames[i] * frameSeconds;
      const boundary = meta.charwise ? piece === " " : piece.startsWith("▁");
      const text = meta.charwise ? (piece === " " ? "" : piece) : piece.replace(/^▁/, "");
      if (boundary || !current) {
        if (current?.text) words.push(current);
        current = { text: "", start: time, end: time + frameSeconds };
      }
      if (text) {
        if (!current.text) current.start = time;
        current.text += text;
        current.end = time + frameSeconds;
      }
    });
    if (current?.text) words.push(current);
    return words.map(word => [word.text, +word.start.toFixed(3), +word.end.toFixed(3)]);
  }

  get text() { return this.words().map(([text]) => text).join(" "); }

  /** Samples of the stream needed before the next chunk can be encoded (the app sends its next look then). */
  get next() {
    const { meta } = this.model;
    const encoded = this.melFrames - this.pending.length;
    return meta.n_fft + (encoded + meta.subsampling_factor * this.chunk - 1) * meta.hop;
  }
}

module.exports = { MelFrontend, StreamModel, GigaStream, THREAD_CPU };
