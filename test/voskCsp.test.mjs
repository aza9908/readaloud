import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createContext, runInContext } from "node:vm";
import { voskCsp } from "../scripts/vosk-csp.mjs";

const id = createRequire(import.meta.url).resolve("vosk-browser");
const source = readFileSync(id, "utf8");
const worker = js => Buffer.from(js.split("var WorkerFactory = createBase64WorkerFactory('")[1].split("'")[0], "base64").toString();
const wasm = js => js.split('wasmBinaryFile="data:application/octet-stream;base64,')[1].split('"')[0];

async function load(js) {
  // Exercise real WASM and its embind methods without a microphone or a model.
  const location = { href:"blob:https://example.invalid/test" };
  const context = createContext({
    location, self:{ location, addEventListener() {} }, console, atob, btoa,
    setTimeout, clearTimeout, importScripts() {}, TextDecoder, TextEncoder, URL,
    fetch(url) {
      assert.ok(url.startsWith("data:application/octet-stream;base64,"));
      return fetch(url);
    }
  }, {codeGeneration:{strings:false,wasm:true}});
  return runInContext(js.replace("new RecognizerWorker();", "self.module = LoadVosk({});") + ";self.module", context);
}

test("on-device recognition initializes without JS eval or acoustic decoder changes", async () => {
  const stock = worker(source);
  const safe = worker(voskCsp().transform(source, id).code);
  assert.ok(wasm(stock).length > 100000);
  assert.equal(wasm(stock), wasm(safe));
  await assert.rejects(load(stock), { name:"EvalError" });
  const mod = await load(safe);
  assert.equal(typeof mod.Model, "function");
  assert.equal(typeof mod.Recognizer, "function");
  mod.SetLogLevel(-1);
  assert.equal(mod.GetLogLevel(), -1);
});

test("the Vosk adapter ignores other modules and fails closed on version changes", () => {
  const plugin = voskCsp();
  assert.equal(plugin.transform(source, "/app/reader.js"), undefined);
  const modified = source.replace("WorkerFactory = createBase64WorkerFactory('", "WorkerFactory = createBase64WorkerFactory('QUJD");
  assert.throws(() => plugin.transform(modified, id), /Unexpected Vosk worker/);
});

test("a cache-only hint never downloads or writes, even if storage is evicted during startup", async () => {
  const script = worker(voskCsp().transform(source, id).code)
    .replace("new RecognizerWorker();", "self.worker = new RecognizerWorker();")
    .replace("=> LoadVosk()", "=> Promise.resolve(self.mock)");
  const url = "https://bookser.airl.kz/assets/speech/example-0.1.vosk";
  const path = "/vosk/" + url.replace(/\W/g, "_");
  let installed = true, downloaded = 0;
  const syncs = [], opened = [];
  const location = { href:"blob:https://bookser.airl.kz/test" };
  const mock = {
    SetLogLevel() {},
    FS: {
      mkdir() {}, mount() {}, isFile: mode => mode === 1,
      stat(file) {
        assert.equal(file, path + "/extracted.ok");
        if (!installed) throw Error("evicted");
        return { mode:1 };
      },
    },
    syncFilesystem(load) { syncs.push(load); return Promise.resolve(); },
    downloadAndExtract() { downloaded++; },
    Model: class { constructor(dir) { opened.push(dir); } },
  };
  const context = createContext({
    location, self:{ location, mock, addEventListener() {} }, console, atob, btoa,
    setTimeout, clearTimeout, importScripts() {}, TextDecoder, TextEncoder, URL,
  }, {codeGeneration:{strings:false,wasm:true}});
  const recognizer = runInContext(script + ";self.worker", context);
  assert.equal(await recognizer.load("bookser-cache:" + url), true);
  installed = false;
  await assert.rejects(recognizer.load("bookser-cache:" + url), /evicted/);
  assert.deepEqual(opened, [path]);
  assert.deepEqual(syncs, [true, true]);
  assert.equal(downloaded, 0);
  assert.equal(await recognizer.load(url), true);
  assert.deepEqual(syncs, [true, true, true, false]);
  assert.equal(downloaded, 1);
});

test("the iOS worker accepts only in-memory pack URLs and never mounts IndexedDB", async () => {
  const script = worker(voskCsp().transform(source,id).code)
    .replace("new RecognizerWorker();", "self.worker = new RecognizerWorker();")
    .replace("=> LoadVosk()", "=> Promise.resolve(self.mock)");
  const extracted = [];
  const location = {href:"blob:null/test"};
  const mock = {
    SetLogLevel() {},
    FS: {mkdir(){}, mount:assert.fail},
    syncFilesystem:assert.fail,
    downloadAndExtract(url) { extracted.push(url); },
    Model: class {},
  };
  const context = createContext({
    location, self:{ location, mock, addEventListener() {} }, console, atob, btoa,
    setTimeout, clearTimeout, importScripts() {}, TextDecoder, TextEncoder, URL,
  }, {codeGeneration:{strings:false,wasm:true}});
  const recognizer = runInContext(script + ";self.worker", context);
  assert.equal(await recognizer.load("bookser-bundle:blob:null/bookser-model"), true);
  await assert.rejects(recognizer.load("bookser-bundle:https://example.invalid/remote"), /in-memory/);
  assert.deepEqual(extracted, ["blob:null/bookser-model"]);
});
