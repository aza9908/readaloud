const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { DecodeQueue } = require("../decode-queue");

async function order(jobs) {
  const queue = new DecodeQueue();
  const responses = jobs.map(() => new EventEmitter());
  const seen = [];
  const started = jobs.map(([uid, samples, now = 0], i) =>
    queue.wait(uid, samples, responses[i], now).then(() => seen.push(i)));
  assert.equal(queue.length, jobs.length);
  while (queue.next()) await Promise.resolve();
  await Promise.all(started);
  assert.equal(queue.length, 0);
  for (const response of responses) assert.equal(response.listenerCount("close"), 0);
  return seen;
}

test("a short reading probe gets a slot earlier, but a long window can be passed only twice", async () => {
  assert.deepEqual(await order([["a", 64000], ["b", 6400], ["c", 6400], ["d", 6400]]), [1, 2, 0, 3]);
  assert.deepEqual(await order([["a", 64000], ["b", 48000], ["c", 6400]]), [2, 0, 1]);
  assert.deepEqual(await order([["a", 64000], ["b", 12800], ["c", 12800]]), [1, 0, 2], "bound total added audio");
});

test("preserve order for the same family, clips, similar windows and old requests", async () => {
  assert.deepEqual(await order([["a", 64000], ["b", 32000], ["a", 6400]]), [0, 2, 1]);
  assert.deepEqual(await order([["a", 64000], ["b", 0], ["c", 6400]]), [0, 1, 2]);
  assert.deepEqual(await order([["a", 14400], ["b", 6400]]), [0, 1]);
  assert.deepEqual(await order([["a", 64000], ["b", 6400, 400]]), [0, 1]);
});

test("cancelled openings immediately release their place and cannot consume a decoder", async () => {
  const queue = new DecodeQueue();
  const live = new EventEmitter(), cancelled = new EventEmitter();
  const first = queue.wait("a", 64000, live);
  const second = queue.wait("b", 6400, cancelled);
  assert.equal(queue.length, 2);
  cancelled.emit("close");
  assert.equal(queue.length, 1);
  assert.equal(await second, false);
  assert.equal(queue.next(), true);
  live.emit("close");
  assert.equal(await first, true);
  assert.equal(await queue.wait("c", 6400, { destroyed: true }), false);
  assert.equal(queue.next(), false);
});
