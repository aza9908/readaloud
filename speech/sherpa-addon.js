"use strict";
// Which sherpa-onnx native library the speech server decodes with.
//
// BOOKSER_CONTEXT_EARLY_STOP lists the languages (ru, kk, en, comma-separated) whose reading decodes keep the
// beam search's same-frame early stop with page-word hotwords (speech/sherpa/patch-context-early-stop.py).
// Empty or unset: nothing changes, the stock library from node_modules is the only one ever loaded.
// Set: the patched copy in BOOKSER_SHERPA_PATCHED_DIR (default ./sherpa-patched, installed next to the stock
// package by scripts/vps-apply.sh: the stock sherpa-onnx.node and libonnxruntime.so with the patched
// libsherpa-onnx-c-api.so, loaded through RPATH $ORIGIN) is loaded instead, if its checksum and stock
// version match; if it is missing, does not match or fails to load, the stock library is used and no stream
// gets the option. A language not listed never gets the option: its streams take the stock code path.
// Must be required before anything requires sherpa-onnx-node (speech/model.js does).
const { existsSync, readFileSync } = require("node:fs");
const { createHash } = require("node:crypto");
const path = require("node:path");
const Module = require("node:module");

const LANGUAGES = new Set(["ru", "kk", "en"]);
const STOCK_VERSION = "2.0.3";

/** The languages of BOOKSER_CONTEXT_EARLY_STOP; anything that is not ru / kk / en is ignored. */
function earlyStopLanguages(value = process.env.BOOKSER_CONTEXT_EARLY_STOP) {
  return new Set(String(value ?? "").split(",").map(item => item.trim().toLowerCase()).filter(item => LANGUAGES.has(item)));
}

/** Loads the patched addon into the require cache in place of the stock one. Returns why it did not. */
function usePatched(directory, { load = file => require(file), resolve = request => require.resolve(request) } = {}) {
  try {
    const library = path.join(directory, "libsherpa-onnx-c-api.so");
    const addonFile = path.join(directory, "sherpa-onnx.node");
    const sums = path.join(directory, "SHA256");
    if (![library, addonFile, sums].every(existsSync)) return "missing";
    const expected = readFileSync(sums, "utf8").trim().split(/\s+/)[0];
    const actual = createHash("sha256").update(readFileSync(library)).digest("hex");
    if (!/^[0-9a-f]{64}$/.test(expected) || expected !== actual) return "checksum";
    const version = JSON.parse(readFileSync(resolve("sherpa-onnx-node/package.json"), "utf8")).version;
    if (version !== STOCK_VERSION) return "version";
    const addon = load(addonFile);
    if (typeof addon?.offlineStreamSetOption !== "function") return "api";
    const target = resolve("sherpa-onnx-node/addon.js");
    if (require.cache[target]) return "late";
    const cached = new Module(target, module);
    cached.filename = target;
    cached.loaded = true;
    cached.exports = addon;
    require.cache[target] = cached;
    return "";
  } catch {
    return "load";
  }
}

const requested = earlyStopLanguages();
let active = new Set();
let library = "stock", fallback = "";
if (requested.size) {
  fallback = usePatched(process.env.BOOKSER_SHERPA_PATCHED_DIR || path.join(__dirname, "sherpa-patched"));
  if (!fallback) { library = "patched"; active = requested; }
}

/** Options for a reading stream of this language (only ever {} for a language not listed). */
function streamOptions(language) {
  return active.has(language) ? { context_early_stop: "1" } : {};
}

module.exports = { earlyStopLanguages, usePatched, streamOptions, library: () => library, fallback: () => fallback, requested };
