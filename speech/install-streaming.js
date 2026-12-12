// Installs the native GigaAM streaming models (speech/streaming-models.json) for the languages BOOKSER_STREAMING
// switches on (its default included, speech/streaming.js), under BOOKSER_ASR_MODEL_DIR, with every size and
// SHA-256 checked. The files are the int8 export of .github/workflows/gigaam-streaming-export.yml; they are not on
// Hugging Face, so BOOKSER_STREAM_MODEL_URL names where they were published (BASE/<dir>/<file>). Without it, or
// for a language whose files are missing, that language simply does not stream: the offline decode and the
// window looks work as before.
const path = require("node:path");
const { install } = require("./install-model");
const { streamingConfig } = require("./streaming");
const { models } = require("./streaming-models.json");

async function main() {
  const base = (process.env.BOOKSER_STREAM_MODEL_URL || "").replace(/\/+$/, "");
  const dirs = [...new Set(Object.values(streamingConfig()).map(entry => entry.dir))];
  if (!dirs.length) return console.log("BOOKSER_STREAMING is off: no streaming model to install.");
  if (!base) return console.log("BOOKSER_STREAM_MODEL_URL is not set: streaming models not installed (" + dirs.map(dir => path.basename(dir)).join(", ") + ").");
  for (const dir of dirs) {
    const entry = models[path.basename(dir)];
    if (!entry) throw new Error("No streaming model listed for " + dir);
    await install(dir, base + "/" + path.basename(dir), entry.files);
  }
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
