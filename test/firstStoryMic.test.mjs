import { test } from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { build } from "esbuild";

// Replay the compact decoder's callbacks through the actual matcher, motion
// and hook. No microphone access, model download, browser speech or network.
const bundle = await build({
  entryPoints: ["src/hooks/useFirstStoryMic.ts"], platform: "node", format: "cjs",
  bundle: true, alias: { "@": resolve("src") }, write: false,
  plugins: [{name: "offline-input", setup(b) {
    b.onResolve({filter: /^(?:@\/lib\/(deviceSpeech|audioSession)|react)$/}, ({ path }) => ({ path, namespace: "fixture" }));
    b.onLoad({filter: /.*/, namespace: "fixture"}, () => ({contents: `
      export const useState = state => [state, fixture.publish];
      export const useMemo = make => make();
      export const useEffect = attach => { fixture.release = attach(); };
      export const deviceSpeechAvailable = () => fixture.supported;
      export const languageDownloadMB = () => 45;
      export const useForRecording = on => fixture.holds.push(on);
      export class DeviceSpeech {
        constructor(lang) { fixture.models.push(lang); }
        async start(events, compact) {
          fixture.calls.push({events, compact});
          events.stage("model");
        }
        stop() { fixture.stopped++; }
        dispose() { fixture.disposed++; }
      }`}));
  }}],
});

function harness(lang = "ru", text = "Жили-были дед да баба.") {
  const state = [], frames = new Map(), deadlines = new Map();
  let id = 0, time = 0;
  const host = new EventTarget();
  host.setTimeout = (fn, ms) => { deadlines.set(++id, {fn, ms}); return id; };
  const doc = new EventTarget();
  doc.hidden = false;
  const fixture = {
    calls: [], holds: [], models: [], stopped: 0, disposed: 0, supported: true,
    publish: value => state.push(value),
    get now() { return state.at(-1); },
    get events() { return this.calls.at(-1).events; },
    listen() {
      this.mic.request();
      if (this.now.stage === "ask") this.mic.start();
      assert.equal(this.calls.at(-1).compact, true);
      this.events.stage("microphone");
      this.events.listening();
    },
    drain() {
      while (frames.size) {
        const [key, fn] = frames.entries().next().value;
        frames.delete(key);
        fn(time += 16);
        assert.ok(time < 10000, "motion must stop without new speech");
      }
    },
    host, doc, deadlines, frames, state,
  };
  const mod = {exports:{}};
  new Function("module", "fixture", "window", "document", "requestAnimationFrame", "cancelAnimationFrame",
    "clearTimeout", bundle.outputFiles[0].text)(mod, fixture, host, doc, fn => {
      frames.set(++id, fn); return id;
    }, key => frames.delete(key), key => deadlines.delete(key));
  fixture.mic = mod.exports.useFirstStoryMic(lang, text).mic;
  return fixture;
}

for (const [lang, text, spoken] of [
  ["ru", "Жили-были дед да баба. Была у них курочка Ряба.", "жили были дед да баба была у них курочка ряба"],
  ["kk", "Ертеде бір шал мен кемпір болыпты. Бір күні кемпір қазанға бауырсақ пісіріпті.",
    "ерте де бір шал мен кемпір болыпты бір күні кемпір қазанға бауырсақ пісіріпті"],
  ["en", "Once upon a time, a little old woman baked a gingerbread man.",
    "once upon a time a little old woman baked a gingerbread man"],
]) {
  test(lang + " advances only on speech, every word in order; only a final closes the mic", () => {
    const f = harness(lang, text);
    const count = text.split(" ").length;
    assert.deepEqual(f.models, []);
    f.mic.request();
    assert.equal(f.now.stage, "ask");
    assert.deepEqual(f.calls, []);
    f.mic.stop();
    assert.equal(f.now.stage, "idle");
    f.listen();
    assert.deepEqual(f.models, [lang]);
    assert.deepEqual(f.holds, [true]);
    for (const wrong of ["", "   ", "[unk]", "noise", spoken.split(" ").at(-1)]) {
      f.events.transcript(wrong, false);
      f.drain();
      assert.equal(f.now.mark, 0);
    }
    f.events.transcript(spoken, false);
    f.events.transcript(spoken, false);
    f.drain();
    assert.equal(f.now.mark, count - 1);
    assert.equal(f.now.verified, 0);
    assert.equal(f.stopped, 0);
    f.events.transcript(spoken, true);
    assert.equal(f.stopped, 1);
    assert.equal(f.deadlines.size, 0);
    assert.deepEqual(f.holds, [true,false]);
    f.drain();
    assert.equal(f.now.stage, "done");
    assert.equal(f.now.verified, count);
    assert.deepEqual([...new Set(f.state.map(s => s.mark))], Array.from({length: count + 1}, (_,i) => i));
    f.listen();
    assert.deepEqual(f.models, [lang]);
    assert.equal(f.now.mark, 0);
    assert.equal(f.now.verified, 0);
    f.release();
    assert.equal(f.stopped, 2);
    assert.equal(f.disposed, 1);
  });
}
test("misses cannot skip a difficult word, retries follow the next confirmed word", () => {
  const f = harness();
  f.listen();
  for (const text of ["мышь", "мышь", "[unk]", "дед да баба"]) {
    f.events.transcript(text, true); f.drain();
    assert.equal(f.now.verified, 0);
    assert.equal(f.now.mark, 0);
    assert.equal(f.now.retry, true);
  }
  f.events.transcript("жили были дед", true); f.drain();
  assert.equal(f.now.verified, 2);
  f.events.transcript("да баба", true); f.drain();
  assert.equal(f.now.stage, "done");
});

for (const action of ["pagehide", "background", "bookser:end-review", "stop", "unmount"]) {
  test(action + " stops the microphone, cancels frames and rejects late transcripts", () => {
    const f = harness();
    f.listen();
    const old = f.events;
    old.transcript("жили были дед", false);
    assert.equal(f.frames.size, 1);
    if (action === "stop") f.mic.stop();
    else if (action === "unmount") f.release();
    else if (action === "background") {
      f.doc.hidden = true;
      f.doc.dispatchEvent(new Event("visibilitychange"));
    } else f.host.dispatchEvent(new Event(action));
    assert.equal(f.frames.size, 0);
    assert.equal(f.deadlines.size, 0);
    assert.equal(f.stopped, 1);
    assert.deepEqual(f.holds, [true,false]);
    const before = f.state.length;
    old.listening(); old.failed("error"); old.transcript("жили были дед да баба", true);
    assert.equal(f.state.length, before);
    assert.equal(f.frames.size, 0);
  });
}
test("cancel during language download or OS permission cannot restart capture", () => {
  const f = harness();
  f.mic.request();
  f.mic.start();
  const prior = f.events;
  f.mic.stop();
  f.mic.request();
  f.mic.start();
  f.events.stage("microphone");
  prior.stage("microphone"); prior.listening();
  assert.equal(f.now.stage, "microphone");
  assert.equal(f.deadlines.size, 1);
  const current = f.events;
  f.mic.stop();
  current.listening();
  assert.equal(f.now.stage, "idle");
  assert.equal(f.deadlines.size, 0);
});
test("unsupported, denied and model failures do not initiate an alternate capture", () => {
  const f = harness();
  f.supported = false; f.mic.request();
  assert.equal(f.now.stage, "unsupported");
  assert.equal(f.models.length, 0);
  f.supported = true;
  for (const [reason, stage] of [["model","download"],["permission","permission"],["microphone","failed"],["activation","activation"]]) {
    f.mic.request(); if (f.now.stage === "ask") f.mic.start();
    const count = f.calls.length;
    f.events.failed("private detail", reason);
    assert.equal(f.now.stage, stage);
    assert.equal(f.calls.length, count);
    assert.ok(!JSON.stringify(f.now).includes("private detail"));
    assert.equal(f.holds.at(-1), false);
  }
});
test("the safety deadline stops the microphone and cannot manufacture progress", () => {
  const f = harness();
  f.listen();
  const [deadline] = f.deadlines.values();
  assert.equal(deadline.ms, 60000);
  deadline.fn();
  assert.equal(f.stopped, 1);
  assert.equal(f.now.stage, "quiet");
  assert.equal(f.now.verified, 0);
});

test("a corrected interim points back to the first unconfirmed word so it can be retried", () => {
  const f = harness();
  f.listen();
  f.events.transcript("жили были дед да", false); f.drain();
  assert.equal(f.now.mark, 3);
  f.events.transcript("жили были мышь", true); f.drain();
  assert.equal(f.now.mark, 1);
  assert.equal(f.now.verified, 1);
  assert.equal(f.now.retry, true);
  f.events.transcript("дед да", false); f.drain();
  assert.equal(f.now.mark, 3);
  f.events.transcript("", true); f.drain();
  assert.equal(f.now.mark, 1);
  f.events.transcript("дед да баба", true); f.drain();
  assert.equal(f.now.stage, "done");
});

test("no capture before approval or after cancellation, even if the model loader resolves late", () => {
  const f = harness();
  f.mic.start();
  f.mic.request();
  f.mic.stop();
  f.mic.start();
  assert.equal(f.calls.length, 0);
  f.mic.request(); f.mic.start();
  const [timeout] = f.deadlines.values();
  timeout.fn();
  assert.equal(f.now.stage, "download");
  f.events.stage("microphone"); f.events.listening();
  assert.equal(f.now.stage, "download");
  assert.equal(f.deadlines.size, 0);
});
