// Native GigaAM streaming (speech/gigaam-stream.js, speech/streaming.js, /api/speech/stream) without the model:
// the greedy RNN-T loop and word timing on a scripted model, the log-mel against a naive DFT, the switch, and
// the route. The runtime is checked against GigaAM's own Python runner on the real graphs by
// .github/workflows/gigaam-streaming.yml (stream-parity.cjs).
const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { mkdtempSync } = require("node:fs");
const { tmpdir } = require("node:os");
const ort = require("onnxruntime-node");
const { MelFrontend, StreamModel, GigaStream } = require("../gigaam-stream");
const { streamingConfig } = require("../streaming");
const { createSpeechServer } = require("../kazakhstan");

const hann = n => Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n));

function tinyMeta(overrides = {}) {
  const fb = [];
  for (let k = 0; k < 9; k++) for (let m = 0; m < 2; m++) fb.push(m === 0 ? (k < 5 ? 1 : 0) : (k >= 4 ? 0.5 : 0));
  return {
    n_fft: 16, hop: 4, win_length: 16, power: 2, n_mels: 2, window: hann(16), mel_fb: fb,
    frame_shift_ms: 40, subsampling_factor: 4, encoder_dim: 1, contexts: [{ future_context_ms: 80, left_context: 2 }],
    frontend_states: [], states: [{ shape: [1, 2], dtype: "float32" }], vocab: ["▁", "a", "b", "▁c"], charwise: false,
    blank: 4, max_symbols: 3, pred_hidden: 2, pred_rnn_layers: 1, languages: { kk: [1, 0] }, ...overrides,
  };
}

/** A scripted model: encoder frame f carries the value f; the joint emits `schedule[f]` in order at frame f. */
function scriptedModel(schedule, meta = tinyMeta()) {
  let frame = 0;
  const emitted = new Map();
  const steps = [];
  const tensor = (type, data, dims) => new ort.Tensor(type, data, dims);
  const sessions = {
    frontend: {
      inputNames: ["features", "feature_lengths"], outputNames: ["pre_encoded", "encoded_lengths"],
      async run(feeds) {
        const count = Number(feeds.feature_lengths.data[0]);
        const frames = Math.ceil(count / meta.subsampling_factor);
        const values = Float32Array.from({ length: feeds.features.dims[2] / meta.subsampling_factor }, (_, i) => frame + i);
        frame += frames;
        return { pre_encoded: tensor("float32", values, [1, values.length, 1]), encoded_lengths: tensor("int64", BigInt64Array.from([BigInt(frames)]), [1]) };
      },
    },
    step: {
      inputNames: ["features", "feature_lengths", "context_frames", "position", "cache_valid", "language_vector", "cache_0"],
      outputNames: ["encoded", "encoded_lengths", "next_position", "next_cache_valid", "next_cache_0"],
      async run(feeds) {
        steps.push({ context: Number(feeds.context_frames.data[0]), position: Number(feeds.position.data[0]), language: Array.from(feeds.language_vector.data) });
        const values = feeds.features.data;
        const valid = feeds.feature_lengths.data[0];
        return { encoded: tensor("float32", Float32Array.from(values), [1, 1, values.length]), encoded_lengths: tensor("int64", BigInt64Array.from([valid]), [1]),
          next_position: tensor("int64", BigInt64Array.from([feeds.position.data[0] + valid]), [1]), next_cache_valid: tensor("int64", BigInt64Array.from([2n]), [1]),
          next_cache_0: feeds.cache_0 };
      },
    },
    decoder: {
      inputNames: ["x", "hi", "ci"], outputNames: ["dec", "ho", "co"],
      async run(feeds) {
        return { dec: tensor("float32", Float32Array.from([Number(feeds.x.data[0]), 0]), [1, 1, 2]), ho: feeds.hi, co: feeds.ci };
      },
    },
    joint: {
      inputNames: ["enc", "dec"], outputNames: ["joint"],
      async run(feeds) {
        const window = feeds.enc.dims[2];
        const vocab = meta.vocab.length + 1;
        const logits = new Float32Array(window * vocab);
        let chosen = false;
        for (let w = 0; w < window; w++) {
          const f = feeds.enc.data[w];
          const repeat = w > 0 && f === feeds.enc.data[w - 1]; // clamped past the valid frames
          const list = schedule[f] ?? [];
          const done = emitted.get(f) ?? 0;
          const token = !chosen && !repeat && done < list.length ? list[done] : meta.blank;
          if (token !== meta.blank) { emitted.set(f, done + 1); chosen = true; }
          logits[w * vocab + token] = 1;
        }
        return { joint: tensor("float32", logits, [1, window, 1, vocab]) };
      },
    },
  };
  return { model: new StreamModel(ort, meta, sessions), steps };
}

test("greedy RNN-T over streamed chunks: tokens at their frames, words with times, one encode per sample", async () => {
  // Frame 1: «a», «b» (several symbols in one frame); frame 5: «▁c»; frame 6: a lone «▁»; frame 7: «a».
  const { model, steps } = scriptedModel({ 1: [1, 2], 5: [3], 6: [0], 7: [1] });
  const stream = new GigaStream(model, { language: "kk", contextMs: 80 });
  // 32 mel frames = 8 encoder frames = 4 chunks of 2; fed in uneven pieces.
  const samples = new Float32Array(16 + 31 * 4).map((_, i) => Math.sin(i));
  await stream.accept(samples.subarray(0, 50));
  await stream.accept(samples.subarray(50, 100));
  await stream.accept(samples.subarray(100));
  await stream.accept(new Float32Array(0), true);
  assert.deepEqual(stream.tokens, [1, 2, 3, 0, 1]);
  assert.deepEqual(stream.frames, [1, 1, 5, 6, 7]);
  assert.deepEqual(stream.words(), [["ab", 0.04, 0.08], ["c", 0.2, 0.24], ["a", 0.28, 0.32]]);
  assert.equal(stream.text, "ab c a");
  assert.ok(steps.every(step => step.context === 2), "the chunk (80 ms = 2 frames) goes to the dynamic graph");
  // 50 samples → 9 mel frames, one chunk of 8 ready; +50 → 14 pending, one chunk; +40 → 16, two chunks at once.
  assert.deepEqual(steps.map(step => step.position), [0, 2, 4], "whole chunks only, all ready chunks in one call");
  assert.deepEqual(steps[0].language, [1, 0], "the language vector is passed");
  assert.equal(stream.frameOffset, 8, "every encoder frame decoded once");
  assert.equal(stream.next, 16 + (32 + 8 - 1) * 4, "the next chunk (8 more mel frames) needs this many samples");
});

test("a frame that keeps emitting moves on after max_symbols", async () => {
  const { model } = scriptedModel({ 0: [1, 1, 1, 1, 1] });
  const stream = new GigaStream(model, { language: "kk", contextMs: 80 });
  await stream.accept(new Float32Array(16 + 31 * 4), true);
  assert.deepEqual(stream.tokens, [1, 1, 1], "three symbols at most in one frame");
});

test("log-mel matches a naive DFT and does not depend on how the audio is cut", () => {
  const meta = tinyMeta();
  const signal = Float32Array.from({ length: 200 }, (_, i) => Math.sin(i * 0.7) * 0.3 + Math.cos(i * 0.13) * 0.2);
  const whole = new MelFrontend(meta).push(signal);
  const pieces = new MelFrontend(meta);
  const cut = [...pieces.push(signal.subarray(0, 37)), ...pieces.push(signal.subarray(37, 120)), ...pieces.push(signal.subarray(120))];
  assert.equal(whole.length, Math.floor((200 - 16) / 4) + 1);
  assert.deepEqual(cut.map(frame => Array.from(frame)), whole.map(frame => Array.from(frame)));
  const window = hann(16);
  for (const f of [0, 7, whole.length - 1]) {
    const power = [];
    for (let k = 0; k < 9; k++) {
      let re = 0, im = 0;
      for (let n = 0; n < 16; n++) { const x = signal[f * 4 + n] * window[n]; re += x * Math.cos((2 * Math.PI * k * n) / 16); im -= x * Math.sin((2 * Math.PI * k * n) / 16); }
      power.push(re * re + im * im);
    }
    for (let m = 0; m < 2; m++) {
      const mel = power.reduce((sum, p, k) => sum + p * meta.mel_fb[k * 2 + m], 0);
      assert.ok(Math.abs(whole[f][m] - Math.log(Math.min(1e9, Math.max(1e-9, mel)))) < 1e-4);
    }
  }
});

test("BOOKSER_STREAMING: languages with their chunk; unknown languages and chunks are ignored; RU and EN by default", () => {
  const byDefault = streamingConfig({ BOOKSER_ASR_MODEL_DIR: "/m" });
  assert.deepEqual(Object.fromEntries(Object.entries(byDefault).map(([language, entry]) => [language, entry.contextMs])), { ru: 320, en: 320 });
  assert.deepEqual(streamingConfig({ BOOKSER_STREAMING: "" }), {});
  assert.deepEqual(streamingConfig({ BOOKSER_STREAMING: "0" }), {});
  const config = streamingConfig({ BOOKSER_STREAMING: "ru, en:160, kk:640, de:320, kk:999", BOOKSER_ASR_MODEL_DIR: "/m" });
  assert.deepEqual(Object.keys(config), ["ru", "en", "kk"]);
  assert.equal(config.ru.contextMs, 320);
  assert.equal(config.en.contextMs, 160);
  assert.equal(config.kk.contextMs, 640);
  assert.equal(config.ru.dir, path.join("/m", "gigaam-v4-stream"));
  assert.equal(config.kk.dir, path.join("/m", "gigaam-mlv2-stream"));
  assert.equal(streamingConfig({ BOOKSER_STREAMING: "kk", BOOKSER_STREAM_DIR_KK: "/x" }).kk.dir, "/x");
});

async function streamServer(accept) {
  const calls = [];
  const streaming = {
    languages: ["kk"],
    chunkSeconds: language => language === "kk" ? 0.64 : 0,
    accept: async (...args) => { calls.push(args); return accept(...args); },
    close: async () => {},
  };
  const server = createSpeechServer({
    verifyToken: async () => "family-1", streaming,
    usageFile: path.join(mkdtempSync(path.join(tmpdir(), "bookser-stream-")), "usage.db"),
    readAloud: async () => ({ text: "", tokens: [], timestamps: [] }),
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const post = (route, body) => fetch(origin + "/api/speech/" + route, {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer token" }, body: JSON.stringify(body),
  });
  return { server, post, calls };
}

const pcm = count => Buffer.alloc(count * 2, 1).toString("base64");

test("the stream route: words for a streaming language, refusals otherwise; reading answers advertise the chunk", async () => {
  const { server, post, calls } = await streamServer(async (key, language, utterance, offset, samples) => {
    if (offset === 123) throw Object.assign(new Error("restart"), { code: "restart" });
    return { words: [["сәлем", 0.1, 0.4]], received: offset + samples.length, heard: 0.64, cpu: 0.01 };
  });
  const session = "ab".repeat(12);
  const ok = await post("stream", { language: "kk", session, utterance: 1, offset: 0, pcm: pcm(8000) });
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), { words: [["сәлем", 0.1, 0.4]], received: 8000, heard: 0.64 });
  assert.equal(calls[0][0], "family-1:" + session, "a reader's stream is keyed by family and session");
  assert.equal(calls[0][4].length, 8000);
  assert.equal((await post("stream", { language: "ru", session, utterance: 1, offset: 0, pcm: pcm(10) })).status, 404, "Russian does not stream here");
  assert.equal((await post("stream", { language: "kk", session: "x", utterance: 1, offset: 0, pcm: pcm(10) })).status, 400);
  assert.equal((await post("stream", { language: "kk", session, utterance: -1, offset: 0, pcm: pcm(10) })).status, 400);
  assert.equal((await post("stream", { language: "kk", session, utterance: 1, offset: 0, pcm: pcm(16000 * 4) })).status, 400, "at most three seconds a look");
  const restart = await post("stream", { language: "kk", session, utterance: 1, offset: 123, pcm: pcm(10) });
  assert.equal(restart.status, 409);
  assert.deepEqual(await restart.json(), { code: "restart" });
  // Past three seconds of a phrase, a stream needs a reading look of the same session: no free recogniser.
  assert.equal((await post("stream", { language: "kk", session, utterance: 1, offset: 16000 * 4, pcm: pcm(10) })).status, 409);
  const look = await post("reading", { language: "kk", session, prevLength: 0, keep: 0, pcm: pcm(8000) });
  assert.equal((await look.json()).stream, 0.64, "the reading answer tells the app to stream, and the chunk");
  assert.equal((await post("stream", { language: "kk", session, utterance: 1, offset: 16000 * 4, pcm: pcm(10) })).status, 200);
  const russian = await post("reading", { language: "ru", session: "cd".repeat(12), prevLength: 0, keep: 0, pcm: pcm(8000) });
  assert.equal((await russian.json()).stream, undefined);
  server.close();
});
