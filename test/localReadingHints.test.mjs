import {test} from "node:test";
import assert from "node:assert/strict";
import { LocalReadingHints, StableHint, installedModel } from "../src/lib/localReadingHints.ts";

const tick = () => new Promise(resolve => setImmediate(resolve));
function harness() {
  const events = {}, frames = [], shown = [], pending = Promise.withResolvers();
  let terminated = 0;
  const model = {
    terminate: () => { terminated++; },
    KaldiRecognizer: class {
      on(type, fn) { events[type] = fn; }
      acceptWaveformFloat(samples, rate) {
        assert.equal(rate, 16000);
        frames.push(samples.slice());
      }
    },
  };
  const hints = new LocalReadingHints(16000, () => pending.promise, (...args) => shown.push(args));
  let time = 0;
  return {
    hints, frames, shown, get terminated() { return terminated; },
    async ready() { pending.resolve(model); await tick(); },
    push(n = 960) { time += n / 16000; hints.push(new Float32Array(n).fill(.1), time); },
    partial(partial) { events.partialresult({event:"partialresult",result:{partial}}); },
    final(text) { events.result({event:"result",result:{text}}); },
  };
}

test("a clipped long word remains tentative until it survives five acoustic windows", () => {
  const guard = new StableHint();
  assert.equal(guard.accept("стали разногласия", false, 2), "стали");
  assert.equal(guard.accept("стали разногласия", false, 2.24), undefined);
  assert.equal(guard.accept("стали разногласия", false, 2.30), "стали разногласия");
  assert.equal(guard.accept("стали разные", false, 2.36), "стали");
  assert.equal(guard.accept("", false, 2.42), "");
  assert.equal(guard.accept("стали разные", true, 2.56), "стали разные");
});

test("cold start keeps only a bounded prefix in memory, and late results die on stop", async () => {
  const f = harness();
  f.push(1600); f.push(1600);
  await f.ready();
  assert.equal(f.frames[0].length, 3200);
  f.partial("был кот");
  assert.deepEqual(f.shown, [["был", false, .2]]);
  f.push(1920);
  assert.equal(f.frames.length, 3);
  f.final("был кот");
  assert.deepEqual(f.shown.at(-1), ["был кот", true, .26]);
  f.hints.stop();
  f.partial("был кот у реки");
  assert.equal(f.shown.length, 2);
  assert.equal(f.terminated, 1);
});

test("slow startup discards the prefix and a clipped rejoin cannot pass a lone word", async () => {
  const f = harness();
  f.push(24001);
  await f.ready();
  assert.equal(f.frames.length, 0);
  f.push(); f.final("hello");
  assert.equal(f.shown[0][0], "");
  f.hints.stop();
});

test("backpressure disables the optional decoder instead of replaying queued speech", async () => {
  const f = harness();
  await f.ready();
  f.push(960 * 8);
  assert.equal(f.terminated, 1);
  f.final("late answer");
  assert.equal(f.shown.length, 0);
});

test("cancellation during loading disposes a late model; absent storage cannot start a download", async () => {
  const f = harness();
  f.push();
  f.hints.stop();
  await f.ready();
  assert.equal(f.terminated, 1);
  assert.equal(f.frames.length, 0);
  assert.equal(await installedModel("https://bookser.airl.kz/assets/speech/test.vosk"), false);
});

test("switching away from a slow response mid-word requires more than a single match", async () => {
  const f = harness();
  await f.ready();
  f.hints.push(new Float32Array(960), 1.2);
  f.partial("кот был");
  assert.deepEqual(f.shown, [["", false, 1.2]]);
  f.hints.push(new Float32Array(960), 1.26);
  f.partial("кот был серый");
  assert.equal(f.shown.at(-1)[0], "кот был");
  f.hints.stop();
});
