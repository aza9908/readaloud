import test from "node:test";
import assert from "node:assert/strict";
import { levelFor, levelSpan, rankFor, xpFor } from "../src/shyrak/progress.ts";

test("level 1 is 0 / 30, then the spans grow by 20", () => {
  assert.deepEqual(levelFor(0), { level: 1, rank: 0, xp: 0, from: 0, to: 30 });
  assert.equal(levelFor(29).level, 1);
  assert.equal(levelFor(30).level, 2);
  assert.equal(levelFor(30).to, 30 + levelSpan(2));
  assert.equal(levelFor(30 + 50).level, 3);
});

test("ranks follow levels and XP never goes negative", () => {
  assert.deepEqual([1, 3, 5, 8, 12, 40].map(rankFor), [0, 1, 2, 3, 4, 4]);
  assert.equal(levelFor(-5).xp, 0);
  assert.equal(levelFor(Number.NaN).level, 1);
  assert.equal(xpFor({ totalWords: 149 }), 29);
  assert.equal(xpFor({}), 0);
});
