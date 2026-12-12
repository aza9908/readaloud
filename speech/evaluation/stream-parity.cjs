// Checks speech/gigaam-stream.js against GigaAM's own Python ONNX streaming runner (reference.json from
// gigaam-stream-export.py): same clip, same 0.25 s packets, every context. Prints one PARITY line per context
// with the transcript match, token agreement and CPU per second of audio on one thread. Exits 1 when an fp32
// transcript differs at all, or an int8 one by more than two words: onnxruntime-node 1.17's int8 kernels round a
// little differently from the Python onnxruntime 1.23 that wrote the reference (fp32 matches token for token).
// Usage: node stream-parity.cjs MODEL_DIR reference.json clip.f32 (16 kHz mono float32, as gigaam.load_audio reads it)
const { readFileSync } = require("node:fs");
const { StreamModel, GigaStream, MelFrontend } = require("../gigaam-stream");

const [dir, referencePath, clipPath] = process.argv.slice(2);
const reference = JSON.parse(readFileSync(referencePath, "utf8"));
const raw = readFileSync(clipPath);
const audio = new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4);

(async () => {
  const model = await StreamModel.load(dir);
  const meta = model.meta;
  // Features of the first second, against torchaudio's.
  const mel = new MelFrontend(meta).push(audio.subarray(0, 16000 + meta.n_fft));
  const want = reference.features_first_second; // n_mels x frames
  let worst = 0;
  for (let t = 0; t < Math.min(mel.length, want[0].length); t++) for (let m = 0; m < meta.n_mels; m++) worst = Math.max(worst, Math.abs(mel[t][m] - want[m][t]));
  console.log("MEL " + JSON.stringify({ frames: mel.length, reference: want[0].length, maxAbsDiff: +worst.toFixed(5) }));
  let failed = worst > 1e-2;
  const precision = meta.precision;
  for (const run of reference.runs.filter(item => item.precision === precision)) {
    const stream = new GigaStream(model, { language: run.language, contextMs: run.context });
    const started = process.hrtime.bigint();
    for (let at = 0; at < audio.length; at += run.packet) await stream.accept(audio.subarray(at, at + run.packet));
    await stream.accept(new Float32Array(0), true);
    const wall = Number(process.hrtime.bigint() - started) / 1e9;
    const text = stream.text;
    const want = run.text.trim().split(/\s+/).join(" ");
    const same = stream.tokens.filter((token, i) => token === run.tokens[i]).length;
    const frames = stream.frames.filter((frame, i) => frame === run.frames[i]).length;
    const ok = text === want;
    const a = text.split(" "), b = want.split(" ");
    const row = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
      let diagonal = row[0];
      row[0] = i;
      for (let j = 1; j <= b.length; j++) { const up = row[j]; row[j] = Math.min(row[j] + 1, row[j - 1] + 1, diagonal + (a[i - 1] === b[j - 1] ? 0 : 1)); diagonal = up; }
    }
    const wordEdits = row[b.length];
    failed ||= precision === "int8" ? wordEdits > 2 : !ok;
    console.log("PARITY " + JSON.stringify({ precision, context: run.context, ok, wordEdits, tokens: `${same}/${run.tokens.length} (${stream.tokens.length})`,
      frames: `${frames}/${run.frames.length}`, nodeCorePerStream: +(stream.cpu / (audio.length / 16000)).toFixed(4),
      nodeWallPerSecond: +(wall / (audio.length / 16000)).toFixed(4), pythonCorePerStream: run.core_per_stream, text: ok ? undefined : text, want: ok ? undefined : want }));
  }
  process.exitCode = failed ? 1 : 0;
})().catch(error => { console.error(error); process.exitCode = 1; });
