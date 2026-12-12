const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readingResult } = require("../reading-agreement");

const timed = (tokens, timestamps) => ({ text: tokens.join(""), tokens, timestamps });

// One second of audio followed by a look that retains its last `keep` samples and adds 250 ms.
function compare(first, next, keep = 16000) {
  const previous = { id: 1, samples: new Float32Array(16000) };
  const current = { id: 2, samples: new Float32Array(keep + 4000) };
  assert.deepEqual(readingResult(first, { current: previous, keep: 0 }), { ...first, stablePrefix: 0 });
  const result = readingResult(next, { current, previous, keep });
  assert.deepEqual(result, { ...next, stablePrefix: result.stablePrefix });
  return result.stablePrefix;
}

test("two decodes may split subwords differently, but agreement ends at the first revision", () => {
  const first = timed(["жи", "ли", " ", "дед", " ", "и"], [0.08, 0.16, 0.32, 0.4, 0.6, 0.72]);
  const next = timed(["жил", "и", " ", "день", " ", "и"], [0.08, 0.2, 0.32, 0.4, 0.6, 0.72]);
  assert.equal(compare(first, next), 1);
});

test("only words entirely in the overlap count, after removing the previous window's dropped head", () => {
  const first = timed(["бір", " ", "қо", "ян"], [0.08, 0.4, 0.56, 0.8]);
  const next = timed(["қо", "ян", " ", "бар"], [0.16, 0.4, 0.56, 0.64]);
  assert.equal(compare(first, next, 9600), 1);
  assert.equal(compare(first, timed(["қо", "ян"], [0, 0.16]), 5760), 0, "cut inside the word");
  assert.equal(compare(first, timed(["бір"], [0.08]), 1600), 0, "new occurrence beyond the overlap");
  const tail = timed(["fox"], [0.96]);
  assert.equal(compare(tail, timed(["fox"], [1])), 0, "a new token outside the retained audio");
});

test("repetitions must refer to the same acoustic occurrence", () => {
  const pair = timed(["a", " ", "a"], [0.08, 0.2, 0.32]);
  assert.equal(compare(pair, timed(["a"], [0.32])), 0, "never find the next identical word");
  assert.equal(compare(pair, timed(["a"], [0.16])), 0, "time shifted two frames on a short word");
  assert.equal(compare(pair, timed(["a", " ", "a"], [0.12, 0.2, 0.32])), 2);
  const ambiguous = timed(["и", " ", "и"], [0.12, 0.12, 0.16]);
  const single = timed(["и"], [0.12]);
  assert.equal(compare(ambiguous, single), 0);
  assert.equal(compare(single, ambiguous), 0);
});

test("unknown or invalid timestamps do not become evidence", () => {
  const unknown = timed(["был", " ", "[unk]", " ", "дом"], [0.08, 0.16, 0.28, 0.4, 0.56]);
  assert.equal(compare(unknown, unknown), 1);
  const known = timed(["ба", "ла"], [0.08, 0.24]);
  for (const times of [[0.08], [0.08, NaN], [0.08, 0], [0.08, 0.64]]) {
    assert.equal(compare(known, timed(known.tokens, times)), 0);
  }
});
