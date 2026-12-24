import { test } from "node:test";
import assert from "node:assert/strict";
import { BookLanguage, bundledModel, packPath } from "../src/lib/bundledSpeech.ts";
import { LocalReadingHints } from "../src/lib/localReadingHints.ts";

const tick = () => new Promise(resolve => setImmediate(resolve));

function app(t, handler) {
  const previous = { window:globalThis.window, fetch: globalThis.fetch };
  t.after(() => {
    if (previous.window === undefined) delete globalThis.window;
    else globalThis.window = previous.window;
    globalThis.fetch = previous.fetch;
  });
  globalThis.window = {location: {href:"capacitor://localhost/read/an-edition?profile=1"}};
  globalThis.fetch = handler;
  return previous.fetch;
}

test("each native language opens a local blob, never a download, and revokes it on success or error", async t => {
  const paths = [], blobs = [];
  const nativeFetch = app(t, async (url, init) => {
    assert.equal(init.redirect, "error");
    assert.equal(init.credentials, "omit");
    paths.push(url);
    return new Response(new Uint8Array(1024*1024));
  });
  for (const language of ["ru", "kk", "en"]) {
    const signal = new AbortController().signal;
    const loading = bundledModel(language, signal, async (source, inner) => {
      assert.equal(signal, inner);
      assert.match(source, /^bookser-bundle:blob:/);
      const blob = source.slice("bookser-bundle:".length);
      blobs.push(blob);
      assert.equal((await (await nativeFetch(blob)).blob()).size, 1024*1024);
      if (language === "en") throw Error("decoder unavailable");
      return language;
    });
    if (language === "en") await assert.rejects(loading, /decoder unavailable/);
    else assert.equal(await loading, language);
    assert.equal(paths.at(-1), "capacitor://localhost" + packPath(language));
    await assert.rejects(nativeFetch(blobs.at(-1)));
  }
  assert.equal(new Set(paths).size, 3);
  assert.equal(paths.length, 3);
});

test("missing pack, cancellation or a remote origin never routes the app to a model server", async t => {
  const controller = new AbortController();
  let calls = 0;
  app(t, async () => {
    calls++;
    if (calls === 1) return new Response("Not found", { status:404 });
    if (calls === 2) return new Response("<html></html>");
    controller.abort();
    return new Response(new Uint8Array(1024*1024));
  });
  for (let i = 0; i < 3; i++) await assert.rejects(bundledModel("kk", controller.signal, assert.fail), /bundled language/);
  window.location.href = "https://bookser.airl.kz/";
  await assert.rejects(bundledModel("kk", new AbortController().signal, assert.fail), /local app bundle/);
  assert.equal(calls, 3);
});

test("warming does not request the microphone, and page turns reuse the language but no recognizer state", async () => {
  let loads = 0, terminated = 0, removed = 0;
  const decoders = [], seen = [];
  const model = {
    terminate() { terminated++; },
    KaldiRecognizer: class {
      constructor() { decoders.push(this); }
      on(name, fn) { this[name] = fn; }
      acceptWaveformFloat() {}
      remove() { removed++; }
    },
  };
  const book = new BookLanguage("kk", async lang => { assert.equal(lang, "kk"); loads++; return model; });
  const warm = book.get();
  const start = () => new LocalReadingHints(16000, () => book.get(), text => seen.push(text), {unavailable: assert.fail});
  const first = start();
  await tick();
  assert.equal(await warm, model);
  first.push(new Float32Array(960), .06);
  first.stop();
  const second = start();
  await tick();
  const result = text => ({ event:"result", result:{text} });
  decoders[0].result(result("ескі"));
  second.push(new Float32Array(960), .06);
  decoders[1].result(result("жаңа"));
  assert.deepEqual(seen, ["жаңа"]);
  second.stop();
  assert.equal(removed, 2);
  assert.equal(loads, 1);
  assert.equal(terminated, 0);
  book.dispose();
  assert.equal(terminated, 1);
});

test("an old page cannot kill a warming shared worker; closing the reader cancels a late load", async () => {
  const loading = Promise.withResolvers();
  let signal, terminated = 0;
  const book = new BookLanguage("ru", (_lang, s) => { signal = s; return loading.promise; });
  const first = new LocalReadingHints(16000, () => book.get(), assert.fail, {unavailable: assert.fail});
  const pending = book.get();
  first.stop();
  assert.ok(!signal.aborted);
  book.dispose();
  assert.ok(signal.aborted);
  loading.resolve({ terminate() { terminated++; } });
  await assert.rejects(pending, { name:"AbortError" });
  assert.equal(terminated, 1);
});
