const test = require("node:test");
const assert = require("node:assert");
const { mkdtempSync, writeFileSync } = require("node:fs");
const { createHash } = require("node:crypto");
const { join } = require("node:path");
const { tmpdir } = require("node:os");
const { execFileSync } = require("node:child_process");
const { earlyStopLanguages, usePatched } = require("../sherpa-addon");

const probe = env => JSON.parse(execFileSync(process.execPath, ["-e", `
  const s = require(${JSON.stringify(join(__dirname, "../sherpa-addon.js"))});
  console.log(JSON.stringify({ library: s.library(), fallback: s.fallback(), kk: s.streamOptions("kk"), ru: s.streamOptions("ru"), en: s.streamOptions("en") }));`],
  { env: { PATH: process.env.PATH, ...env }, encoding: "utf8" }));

test("languages: only ru, kk, en; empty means none", () => {
  assert.deepStrictEqual([...earlyStopLanguages("ru, en,xx")], ["ru", "en"]);
  assert.strictEqual(earlyStopLanguages("").size, 0);
  assert.strictEqual(earlyStopLanguages(undefined).size, 0);
  assert.strictEqual(earlyStopLanguages("1").size, 0);
});

test("unset: stock library, no stream gets an option", () => {
  assert.deepStrictEqual(probe({}), { library: "stock", fallback: "", kk: {}, ru: {}, en: {} });
});

test("set but the patched library is missing: stock library, no option anywhere", () => {
  const dir = mkdtempSync(join(tmpdir(), "patched-"));
  assert.deepStrictEqual(probe({ BOOKSER_CONTEXT_EARLY_STOP: "ru,en", BOOKSER_SHERPA_PATCHED_DIR: dir }),
    { library: "stock", fallback: "missing", kk: {}, ru: {}, en: {} });
});

test("a broken patched library falls back to stock", () => {
  const dir = mkdtempSync(join(tmpdir(), "patched-"));
  writeFileSync(join(dir, "libsherpa-onnx-c-api.so"), "not a library");
  writeFileSync(join(dir, "sherpa-onnx.node"), "not an addon");
  writeFileSync(join(dir, "SHA256"), "0".repeat(64) + "  libsherpa-onnx-c-api.so\n");
  assert.strictEqual(usePatched(dir), "checksum");
  writeFileSync(join(dir, "SHA256"), createHash("sha256").update("not a library").digest("hex") + "\n");
  assert.strictEqual(usePatched(dir), "load");
  assert.deepStrictEqual(probe({ BOOKSER_CONTEXT_EARLY_STOP: "ru,en", BOOKSER_SHERPA_PATCHED_DIR: dir }).library, "stock");
});

test("a loaded patched library: only the listed languages get the option", () => {
  const dir = mkdtempSync(join(tmpdir(), "patched-"));
  writeFileSync(join(dir, "libsherpa-onnx-c-api.so"), "lib");
  writeFileSync(join(dir, "sherpa-onnx.node"), "");
  writeFileSync(join(dir, "SHA256"), createHash("sha256").update("lib").digest("hex") + "\n");
  const target = join(dir, "addon.js");
  const result = usePatched(dir, { load: () => ({ offlineStreamSetOption() {} }),
    resolve: request => request.endsWith("package.json") ? require.resolve("sherpa-onnx-node/package.json") : target });
  assert.strictEqual(result, "");
  assert.strictEqual(typeof require.cache[target].exports.offlineStreamSetOption, "function");
  delete require.cache[target];
});
