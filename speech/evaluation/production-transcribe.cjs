// Transcribes the comparison data with the model the site runs today (speech/model.js), so it is
// scored by asr-bench.py exactly like the candidates. Usage: node production-transcribe.cjs LANG FLEURS BOOK OUT.json
const fs = require("node:fs");
const path = require("node:path");
const { performance } = require("node:perf_hooks");
const { recognizeReading } = require("../model");
const [language, fleursDir, bookDir, out] = process.argv.slice(2);
const load = file => { const pcm = fs.readFileSync(file); const s = new Float32Array(pcm.length / 2); for (let i = 0; i < s.length; i++) s[i] = pcm.readInt16LE(i * 2) / 32768; return s; };
(async () => {
  const result = { texts: {}, decode2sMs: [] };
  const rows = [
    ...JSON.parse(fs.readFileSync(path.join(fleursDir, "manifest.json"))).map(r => path.join(fleursDir, r.path)),
    ...JSON.parse(fs.readFileSync(path.join(bookDir, "manifest.json"))).filter(r => r.pacing === "fluent").map(r => path.join(bookDir, r.path)),
    ...JSON.parse(fs.readFileSync(path.join(bookDir, "isolated.json"))).map(r => path.join(bookDir, r.path)),
  ];
  for (const file of rows) result.texts[file] = (await recognizeReading(load(file + ".s16"), language)).text;
  for (const r of JSON.parse(fs.readFileSync(path.join(fleursDir, "manifest.json"))).slice(0, 12)) {
    const w = load(path.join(fleursDir, r.path) + ".s16").subarray(0, 32000);
    await recognizeReading(w, language);
    const t = performance.now(); await recognizeReading(w, language); result.decode2sMs.push(performance.now() - t);
  }
  fs.writeFileSync(out, JSON.stringify(result));
})().catch(e => { console.error(e); process.exitCode = 1; });
