// One speech worker for the scale test (.github/workflows/scale-test.yml): the real
// speech/kazakhstan.js server with the real decoder, on PORT, with a test identity (the bearer
// value is the family). Never deployed: the VPS release copies speech/*.js only, not evaluation/.
// Usage: node speech/evaluation/scale-worker.cjs PORT
// Env: BOOKSER_DECODE_* and the other speechConfig settings, as on a real node.
const Module = require("node:module");
const load = Module._load;
// The server only needs firebase-functions for its error class (as in load-test.cjs).
Module._load = function (request, ...rest) {
  if (request === "firebase-functions/v2/https") return { HttpsError: class extends Error { constructor(code, message) { super(message); this.code = code; } } };
  return load.call(this, request, ...rest);
};
const { mkdtempSync } = require("node:fs");
const { join } = require("node:path");
const { tmpdir } = require("node:os");
const { createSpeechServer } = require("../kazakhstan.js");
const { recognize } = require("../model");
const { gracefulShutdown, createLogger } = require("../ops");

const port = Number(process.argv[2] ?? 0);
const log = createLogger("speech");
(async () => {
  await recognize(new Float32Array(16000));
  const server = createSpeechServer({
    verifyToken: async token => token || "anonymous",
    usageFile: join(mkdtempSync(join(tmpdir(), "scale-worker-")), "usage.sqlite"),
    log,
  });
  server.listen(port, "127.0.0.1", () => console.log("SCALE-WORKER-READY " + server.address().port));
  gracefulShutdown(server, { busy: () => server.inflight(), onDrain: () => { server.speechState.draining = true; }, log });
})().catch(error => { console.error(error); process.exit(1); });
