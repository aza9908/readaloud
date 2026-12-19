// Decodes a prepared sample (reading-prepare.py: manifest.json + .s16 files) through GigaAM streaming
// (speech/gigaam-stream.js) in 0.25 s packets, as a reader's phrase arrives, for fleurs.py score. Same output as
// reading-decode.cjs, plus the CPU seconds spent per second of audio (one thread).
// Usage: node stream-wer.cjs MODEL_DIR LANGUAGE CONTEXT_MS DIR OUT.json
const fs = require("node:fs");
const path = require("node:path");
const { StreamModel, GigaStream } = require("../gigaam-stream");

const [dir, language, context, dataDir, output] = process.argv.slice(2);
(async () => {
  const model = await StreamModel.load(dir);
  const results = [];
  let cpu = 0, seconds = 0;
  for (const row of JSON.parse(fs.readFileSync(path.join(dataDir, "manifest.json"), "utf8"))) {
    const pcm = fs.readFileSync(path.join(dataDir, row.path + ".s16"));
    const samples = new Float32Array(pcm.length / 2);
    for (let i = 0; i < samples.length; i++) samples[i] = pcm.readInt16LE(i * 2) / 32768;
    const stream = new GigaStream(model, { language, contextMs: Number(context) });
    const began = process.hrtime.bigint();
    for (let at = 0; at < samples.length; at += 4000) await stream.accept(samples.subarray(at, at + 4000));
    await stream.accept(new Float32Array(0), true);
    results.push({ path: row.path, text: stream.text, ms: Number(process.hrtime.bigint() - began) / 1e6 });
    cpu += stream.cpu;
    seconds += samples.length / 16000;
  }
  fs.writeFileSync(output, JSON.stringify(results));
  console.log("STREAM-CPU " + JSON.stringify({ language, context: Number(context), precision: model.meta.precision, recordings: results.length,
    audioSeconds: +seconds.toFixed(1), corePerStream: +(cpu / seconds).toFixed(4) }));
})().catch(error => { console.error(error); process.exitCode = 1; });
