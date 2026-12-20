// The painted marker's pacing (ReadingMotion, owner 17 Dec 2026: «быстрый курсор до предела, но беглый
// и плавный от слова к слову»): one word per step, never a jump; a backlog after a stall eases out
// instead of flashing past. The actual paint guard takes priority over the target budget.
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { ReadingMotion } from "../src/lib/readingMotion.ts";

const saved = { ...ReadingMotion.tuning };
afterEach(() => Object.assign(ReadingMotion.tuning, saved));
const words = n => Array.from({ length: n }, (_, i) => "слово" + i);
/** Frames every 16.7 ms from `from`; returns the times (ms, rounded) each word was reached. */
function run(motion, goal, from, until, opts = {}) {
  motion.aim(goal, 0, 99);
  const at = [];
  for (let t = from; t <= until; t += 1000 / 60) {
    const before = motion.index;
    const index = motion.step(t);
    assert.ok(index - before <= (opts.skip ?? 1), "never more than one word per frame");
    if (index > before) at.push(Math.round(t - from));
  }
  return at;
}

test("after a stall a backlog of three eases out: no three words within 150 ms", () => {
  const motion = new ReadingMotion();
  motion.reset(0, words(20));
  const at = run(motion, 3, 1000, 2000);
  assert.equal(at.length, 3);
  assert.equal(at[0], 0, "the first word goes at once");
  assert.ok(at[2] - at[0] > 150, "eased: " + at.join(", "));
  assert.ok(at[2] <= 200, "still quick: " + at.join(", "));
  ReadingMotion.tuning.glide = 0;
  const old = new ReadingMotion();
  old.reset(0, words(20));
  const burst = run(old, 3, 1000, 2000);
  assert.ok(burst[2] - burst[0] <= 150, "the release rule flashed three words in " + (burst[2] - burst[0]) + " ms");
});

test("the isolated unguarded planner stays within its 420 ms budget for eight words", () => {
  const motion = new ReadingMotion();
  motion.reset(0, words(20));
  run(motion, 1, 0, 100);
  const at = run(motion, 9, 400, 1400);
  assert.equal(at.length, 8);
  assert.ok(at.at(-1) <= 420, "8 words in " + at.at(-1) + " ms");
  for (let i = 1; i < at.length; i++) assert.ok(at[i] - at[i - 1] >= 40, "visible steps: " + at.join(", "));
});

test("a single new word still goes at once; two words keep 60 ms", () => {
  const motion = new ReadingMotion();
  motion.reset(0, words(20));
  run(motion, 1, 0, 50);
  assert.deepEqual(run(motion, 2, 300, 400), [0]);
  const two = run(motion, 4, 600, 800);
  assert.equal(two[0], 0);
  assert.ok(two[1] >= 60 && two[1] <= 80, two.join(", "));
});

test("punctuation tokens take no step of their own and the marker never goes back", () => {
  const motion = new ReadingMotion();
  motion.reset(0, ["Дед", "—", "баба", "ушли"]);
  run(motion, 2, 0, 200, { skip: 2 });
  assert.equal(motion.index, 2);
  motion.aim(0, 0, 4);
  motion.step(500);
  assert.equal(motion.index, 2);
});
