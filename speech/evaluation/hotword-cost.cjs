// What the page-word hotwords cost per decode: the production beam (2 paths) on 2 s and 4 s windows
// with context graphs of different sizes (words x spellings), and the tokens each gives.
// Usage: node speech/evaluation/hotword-cost.cjs [REPEATS]   (fixture audio only, nothing stored)
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { performance } = require("node:perf_hooks");
const { openRecognizer, modelDir } = require("../model");
const { HotwordSpeller } = require("../hotwords");

const repeats = Number(process.argv[2] ?? 5);
const pcm = readFileSync(join(__dirname, "../../test/fixtures/device-speech/fluent-kk.s16"));
const source = new Float32Array(pcm.length / 2);
for (let i = 0; i < source.length; i++) source[i] = pcm.readInt16LE(2 * i) / 32768;
const words = ["біздің", "қазақстан", "елі", "үлкен", "және", "әдемі", "балалар", "мектепке", "барады", "кітап", "оқиды", "жақсы"];
const speller = HotwordSpeller.fromTokensFile(join(modelDir, "tokens.txt"));
const graph = (count, spellings, score = 3) => words.slice(0, count).flatMap(word => speller.spellings(word).slice(0, spellings)
  .map(pieces => pieces.join(" ") + " :" + (score / pieces.length).toFixed(3))).join("/");
const cases = { none: "", "1x1": graph(1, 1), "12x1": graph(12, 1), "12x2": graph(12, 2), "12x6": graph(12, 6), "12x6-score0.01": graph(12, 6, 0.01) };
(async () => {
  const recognizers = Object.fromEntries((process.env.HOT_PATHS ?? "2").split(",").map(paths =>
    [paths, openRecognizer(undefined, { beam: true, numThreads: 1, paths: Number(paths) })]));
  for (const seconds of [2, 4]) for (const [paths, r] of Object.entries(recognizers)) {
    const samples = source.subarray(0, seconds * 16000);
    const row = { seconds, paths };
    for (const [name, hot] of Object.entries(cases)) {
      const times = [];
      let text = "";
      for (let k = 0; k <= repeats; k++) {
        const stream = hot ? r.createStream(hot) : r.createStream();
        // HOT_OPTION=1: the per-stream switch of the patched library (ignored by the stock one).
        if (hot && process.env.HOT_OPTION === "1") stream.setOption("context_early_stop", "1");
        const t0 = performance.now();
        stream.acceptWaveform({ sampleRate: 16000, samples });
        text = (await r.decodeAsync(stream)).text;
        if (k) times.push(performance.now() - t0);
      }
      times.sort((a, b) => a - b);
      row[name] = Math.round(times[Math.floor(times.length / 2)]);
      row[name + "Text"] = text;
    }
    console.log("HOTWORD-COST " + JSON.stringify(row));
  }
  process.exit(0);
})();
