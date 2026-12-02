// Decodes a prepared sample with the production reading path (speech/model.js recognizeReading):
// GigaAM v2 for Kazakh, the streaming Zipformer for Russian, with the same confidence rule.
// Usage: node reading-decode.cjs ru|kk DIR OUT.json
const fs = require("node:fs");
const path = require("node:path");
const { performance } = require("node:perf_hooks");
const { recognizeReading, openRecognizer } = require("../model");
// READING_MODEL=giga decodes Russian with GigaAM v2 too, to compare with the Zipformer.
let giga;
async function decode(samples) {
  if (process.env.READING_MODEL !== "giga" || language !== "ru") return recognizeReading(samples, language);
  giga ??= openRecognizer();
  const stream = giga.createStream();
  stream.acceptWaveform({ sampleRate: 16000, samples });
  return giga.decodeAsync(stream);
}
const [language, dir, output] = process.argv.slice(2);

(async () => {
  const results = [];
  for (const row of JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8"))) {
    const pcm = fs.readFileSync(path.join(dir, row.path + ".s16"));
    const samples = new Float32Array(pcm.length / 2);
    for (let i = 0; i < samples.length; i++) samples[i] = pcm.readInt16LE(i * 2) / 32768;
    const start = performance.now();
    const result = await decode(samples);
    results.push({ path: row.path, text: result.text, ms: performance.now() - start });
  }
  fs.writeFileSync(output, JSON.stringify(results));
  // One line per recording so the transcripts can be replayed against cursor changes offline.
  for (const r of results) console.log("DECODED " + JSON.stringify(r));
  console.log(`decoded ${results.length} ${language} recordings`);
})().catch(error => { console.error(error); process.exitCode = 1; });
