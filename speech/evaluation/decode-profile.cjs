// Where one reading decode spends its time on this machine: GigaAM Multilingual v2 (production export)
// on windows of 1-6 s, greedy vs the production beam with hotwords, 1 vs 2 decoder threads, and whether
// 2 threads give the same tokens. One decode at a time (an idle server, a single reader).
// Usage: node speech/evaluation/decode-profile.cjs [REPEATS]
// Synthetic fixture audio only; nothing is stored.
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { performance } = require("node:perf_hooks");
const { openRecognizer, readingHotwords } = require("../model");

const repeats = Number(process.argv[2] ?? 5);
const pcm = readFileSync(join(__dirname, "../../test/fixtures/device-speech/fluent-kk.s16"));
const source = new Float32Array(pcm.length / 2);
for (let i = 0; i < source.length; i++) source[i] = pcm.readInt16LE(2 * i) / 32768;
const expect = ["біздің", "қазақстан", "елі", "үлкен", "және", "әдемі"];
const windowOf = seconds => {
  const out = new Float32Array(Math.round(seconds * 16000));
  for (let i = 0; i < out.length; i++) out[i] = source[i % source.length];
  return out;
};
const variants = {
  "beam2-hot-1t": { beam: true, numThreads: 1, hot: true },
  "beam2-hot-2t": { beam: true, numThreads: 2, hot: true },
  "beam2-1t": { beam: true, numThreads: 1, hot: false },
  "greedy-1t": { beam: false, numThreads: 1, hot: false },
};
(async () => {
  const recognizers = {};
  const texts = {};
  for (const [name, v] of Object.entries(variants)) recognizers[name] = openRecognizer(undefined, { beam: v.beam, numThreads: v.numThreads });
  const hot = readingHotwords(expect);
  for (const seconds of [1, 2, 3, 4, 5, 6]) {
    const samples = windowOf(seconds);
    const row = { seconds };
    for (const [name, v] of Object.entries(variants)) {
      const r = recognizers[name];
      const times = [];
      for (let k = 0; k <= repeats; k++) {
        const stream = v.hot && hot ? r.createStream(hot) : r.createStream();
        const t0 = performance.now();
        stream.acceptWaveform({ sampleRate: 16000, samples });
        const result = await r.decodeAsync(stream);
        if (k) times.push(performance.now() - t0);
        texts[name + seconds] = result.text + "|" + result.tokens.join(" ") + "|" + result.timestamps.map(t => t.toFixed(2)).join(",");
      }
      times.sort((a, b) => a - b);
      row[name] = Math.round(times[Math.floor(times.length / 2)]);
    }
    row.sameTokens2t = texts["beam2-hot-1t" + seconds] === texts["beam2-hot-2t" + seconds];
    console.log("DECODE-PROFILE " + JSON.stringify(row));
  }
  process.exit(0);
})();
