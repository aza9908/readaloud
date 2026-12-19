// Concurrent streaming readers on this machine: N worker threads, each with its own GigaAM streaming
// session, each fed a recording in real time in 20 ms packets (as the app sends them). Reports the compute
// time of the packets that completed a chunk (the delay the stream adds on top of the chunk), how far the
// streams fell behind real time, and the CPU cores used.
// Usage: node speech/evaluation/stream-load.cjs MODEL_DIR LANGUAGE CONTEXT_MS FAST_DIR READERS [SECONDS]
const { Worker, isMainThread, parentPort, workerData } = require("node:worker_threads");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");

if (isMainThread) {
  const [dir, language, context, fast, readers, seconds = "30"] = process.argv.slice(2);
  const manifest = JSON.parse(readFileSync(join(fast, "manifest.json"), "utf8")).filter(r => r.set.startsWith("fluent"));
  const n = Number(readers);
  let ready = 0, done = 0;
  const results = [];
  const workers = [];
  let cpu0, wall0;
  for (let i = 0; i < n; i++) {
    const w = new Worker(__filename, { workerData: { dir, language, context: Number(context), file: join(fast, manifest[i % manifest.length].path + ".s16"), seconds: Number(seconds) } });
    workers.push(w);
    w.on("message", m => {
      if (m.ready && ++ready === n) { cpu0 = process.cpuUsage(); wall0 = performance.now(); workers.forEach(x => x.postMessage("go")); }
      if (m.result) { results.push(m.result); if (++done === n) finish(); }
    });
    w.on("error", e => { console.error(e); process.exit(1); });
  }
  function finish() {
    const used = process.cpuUsage(cpu0), wall = (performance.now() - wall0) / 1000;
    const chunk = results.flatMap(r => r.chunk).sort((a, b) => a - b);
    const q = p => chunk[Math.min(chunk.length - 1, Math.floor(chunk.length * p))];
    console.log("STREAM-LOAD " + JSON.stringify({ language, context: Number(context), readers: n, chunks: chunk.length,
      chunkComputeP50ms: Math.round(q(.5)), chunkComputeP95ms: Math.round(q(.95)), behindMaxMs: Math.round(Math.max(...results.map(r => r.behind))),
      cores: +(((used.user + used.system) / 1e6) / wall).toFixed(2), corePerReader: +(((used.user + used.system) / 1e6) / wall / n).toFixed(3),
      rssMb: Math.round(process.memoryUsage().rss / 1048576) }));
    process.exit(0);
  }
} else {
  const { StreamModel, GigaStream } = require("../gigaam-stream.js");
  (async () => {
    const model = await StreamModel.load(workerData.dir);
    const pcm = readFileSync(workerData.file);
    const audio = new Float32Array(pcm.length / 2);
    for (let i = 0; i < audio.length; i++) audio[i] = pcm.readInt16LE(2 * i) / 32768;
    parentPort.postMessage({ ready: true });
    await new Promise(r => parentPort.once("message", r));
    const start = performance.now() + Math.random() * 300;
    const chunk = [];
    let behind = 0, stream = new GigaStream(model, { language: workerData.language, contextMs: workerData.context }), at = 0;
    for (let k = 0; k * 0.02 < workerData.seconds; k++) {
      const due = start + k * 20;
      const wait = due - performance.now();
      if (wait > 0) await new Promise(r => setTimeout(r, wait)); else behind = Math.max(behind, -wait);
      if (at + 320 > audio.length) { await stream.accept(new Float32Array(0), true); stream = new GigaStream(model, { language: workerData.language, contextMs: workerData.context }); at = 0; }
      const cpu = stream.cpu, t0 = performance.now();
      await stream.accept(audio.subarray(at, at + 320));
      if (stream.cpu > cpu) chunk.push(performance.now() - t0);
      at += 320;
    }
    parentPort.postMessage({ result: { chunk, behind } });
  })();
}
