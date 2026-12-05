const fs = require("node:fs");
const path = require("node:path");
const { performance } = require("node:perf_hooks");
const { OfflineRecognizer } = require("sherpa-onnx-node");
const [variant, dataDir, modelDir, output] = process.argv.slice(2);
if (!["v1", "v2"].includes(variant) || !output) throw new Error("Usage: giga.cjs v1|v2 dataDir modelDir output.json");

const { openRecognizer } = require("../model");
const recognizer = variant === "v2" ? openRecognizer(modelDir) : new OfflineRecognizer({
  featConfig: { sampleRate: 16000, featureDim: 64 },
  modelConfig: {
    nemoCtc: { model: path.join(modelDir, "model.int8.onnx") },
    tokens: path.join(modelDir, "tokens.txt"), numThreads: 2, provider: "cpu",
  },
  decodingMethod: "greedy_search",
});
const results = [];
for (const row of JSON.parse(fs.readFileSync(path.join(dataDir, "manifest.json"), "utf8"))) {
  const pcm = fs.readFileSync(path.join(dataDir, row.path + ".s16"));
  const samples = new Float32Array(pcm.length / 2);
  for (let i = 0; i < samples.length; i++) samples[i] = pcm.readInt16LE(i * 2) / 32768;
  const stream = recognizer.createStream();
  const start = performance.now();
  stream.acceptWaveform({ sampleRate: 16000, samples });
  recognizer.decode(stream);
  const { text } = recognizer.getResult(stream);
  results.push({ path: row.path, text, ms: performance.now() - start });
}
fs.writeFileSync(output, JSON.stringify(results));
