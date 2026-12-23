// Scaling and protection of the speech server: admission control (fast 503 + Retry-After),
// per-address and per-family limits, readiness and draining, Prometheus metrics, the privacy of
// the logs and the content-hash voice path. No model is needed: the decoder is a stub.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { mkdtempSync, mkdirSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");

const cache = mkdtempSync(path.join(tmpdir(), "bookser-scale-voice-"));
process.env.BOOKSER_VOICE_CACHE = cache;
const { createSpeechServer, speechConfig } = require("../kazakhstan");
const ops = require("../ops");

const pcm = (count, from = 1) => {
  const bytes = Buffer.alloc(count * 2);
  for (let i = 0; i < count; i++) bytes.writeInt16LE((from + i) % 30000, i * 2);
  return bytes.toString("base64");
};
const look = (session, samples = 8000) => ({ language: "kk", session: Buffer.from(session).toString("hex").padEnd(24, "0"), prevLength: 0, keep: 0, pcm: pcm(samples) });

async function start(t, { config = {}, readAloud, log, verifyToken = async token => token, ...rest } = {}) {
  const lines = [];
  const server = createSpeechServer({
    verifyToken,
    usageFile: path.join(mkdtempSync(path.join(tmpdir(), "bookser-scale-")), "usage.db"),
    readAloud: readAloud ?? (async () => ({ text: "секретное слово", tokens: ["секретное", " ", "слово"], timestamps: [0, 0.4, 0.5] })),
    config: { ...speechConfig({}), summaryS: 0, ...config },
    log: log ?? ops.createLogger("speech", line => lines.push(line)),
    ...rest,
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise(resolve => { server.closeAllConnections?.(); server.close(resolve); }));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const post = (body, family = "family-1", headers = {}) => fetch(origin + "/api/speech/reading", {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + family, ...headers }, body: JSON.stringify(body),
  });
  return { server, origin, post, lines };
}

/** A decoder that holds every request until `release()`. */
function heldDecoder() {
  const held = [];
  return {
    held,
    readAloud: () => new Promise(resolve => held.push(() => resolve({ text: "", tokens: [], timestamps: [] }))),
    release: () => { while (held.length) held.shift()(); },
  };
}
const until = async (check) => { for (let i = 0; i < 200 && !check(); i++) await new Promise(r => setTimeout(r, 5)); };

test("a full node answers at once with 503, Retry-After and retryAfterMs; a family's own limit stays 429", async (t) => {
  const decoder = heldDecoder();
  const { post } = await start(t, { config: { maxConcurrent: 1, maxWaiting: 1, retryAfterS: 3 }, readAloud: decoder.readAloud });
  const first = post(look("a1"), "family-a");
  await until(() => decoder.held.length === 1);
  const second = post(look("b1"), "family-b");
  await new Promise(r => setTimeout(r, 30));
  const started = Date.now();
  const third = await post(look("c1"), "family-c");
  assert.equal(third.status, 503);
  assert.equal(third.headers.get("retry-after"), "3");
  assert.deepEqual(await third.json(), { code: "unavailable", reason: "overloaded", retryAfterMs: 3000 });
  assert.ok(Date.now() - started < 500, "the refusal does not wait for a decoder");
  decoder.release();
  await until(() => decoder.held.length > 0);
  decoder.release();
  for (const response of await Promise.all([first, second])) assert.equal(response.status, 200);

  // A family with two looks in flight is told it is busy, as before (the app retries it).
  const roomy = heldDecoder();
  const family = await start(t, { config: { maxConcurrent: 4, maxWaiting: 4 }, readAloud: roomy.readAloud });
  const looks = [family.post(look("a1"), "family-a"), family.post(look("a2"), "family-a")];
  await until(() => roomy.held.length === 2);
  const tooMany = await family.post(look("a3"), "family-a");
  assert.equal(tooMany.status, 429);
  assert.equal((await tooMany.json()).code, "busy");
  roomy.release();
  for (const response of await Promise.all(looks)) assert.equal(response.status, 200);
});

test("admission by expected wait: with BOOKSER_DECODE_MAX_WAIT_MS a look that would queue too long is shed", async (t) => {
  const decoder = heldDecoder();
  const { post } = await start(t, { config: { maxConcurrent: 1, maxWaiting: 40, maxWaitMs: 100 }, readAloud: decoder.readAloud });
  const first = post(look("a1"), "family-a");
  await until(() => decoder.held.length === 1);
  // The smoothed decode time starts at 0.4 s, so even one request ahead is more than 100 ms.
  const second = await post(look("b1"), "family-b");
  assert.equal(second.status, 503);
  assert.equal((await second.json()).reason, "overloaded");
  decoder.release();
  assert.equal((await first).status, 200);
});

test("twenty readers sharing an address have separate verified reading budgets", async t => {
  const { post } = await start(t);
  for (let round = 0; round < 3; round++) {
    const responses = await Promise.all(Array.from({ length: 20 }, (_, index) =>
      post(look("round-" + round + "-" + index), "guest-" + index)));
    for (const response of responses) {
      assert.equal(response.status, 200);
      await response.json();
    }
  }
  // A flood from one authenticated account must not spend a classmate's budget.
  let limited = false;
  for (let n = 0; n < 45; n++) {
    const response = await post(look("extra-" + n), "guest-1");
    if (response.status === 429) { limited = true; break; }
    await response.json();
  }
  assert.equal(limited, true);
  assert.equal((await post(look("next"), "guest-2")).status, 200);
});

test("per-address and per-family token buckets refuse with 429 once spent", async (t) => {
  const { post } = await start(t, { config: { ipRate: 1, ipBurst: 2 } });
  assert.equal((await post(look("a1"), "family-a")).status, 200);
  assert.equal((await post(look("a2"), "family-b")).status, 200);
  const third = await post(look("a3"), "family-c");
  assert.equal(third.status, 429);
  // Behind nginx the address comes from X-Real-IP: another child in another home is not limited.
  assert.equal((await post(look("a4"), "family-d", { "X-Real-IP": "203.0.113.7" })).status, 200);

  const family = await start(t, { config: { userRate: 1, userBurst: 1 } });
  assert.equal((await family.post(look("b1"), "family-a")).status, 200);
  assert.equal((await family.post(look("b2"), "family-a")).status, 429);
  assert.equal((await family.post(look("b3"), "family-b")).status, 200);
});

test("liveness, readiness and draining: a draining node fails readiness and sheds looks with 503", async (t) => {
  const { origin, post, server } = await start(t);
  assert.equal((await fetch(origin + "/healthz")).status, 200);
  const ready = await fetch(origin + "/readyz");
  assert.equal(ready.status, 200);
  assert.equal((await ready.json()).ok, true);
  server.speechState.draining = true;
  assert.equal((await fetch(origin + "/readyz")).status, 503);
  assert.equal((await fetch(origin + "/healthz")).status, 200, "a draining node is still alive");
  const refused = await post(look("d1"));
  assert.equal(refused.status, 503);
  assert.equal(refused.headers.get("connection"), "close");
  assert.equal((await refused.json()).reason, "overloaded");
});

test("graceful shutdown waits for the looks in flight, then exits", async (t) => {
  const decoder = heldDecoder();
  const { server, post } = await start(t, { readAloud: decoder.readAloud });
  const inflight = post(look("g1"));
  await until(() => decoder.held.length === 1);
  let finished = false;
  const lines = [];
  const shutdown = ops.gracefulShutdown(server, {
    signals: [], timeoutMs: 5000, busy: () => server.inflight(), log: (event, fields) => lines.push({ event, ...fields }),
    onDrain: () => { server.speechState.draining = true; }, done: () => { finished = true; },
  });
  shutdown.begin("SIGTERM");
  await new Promise(r => setTimeout(r, 250));
  assert.equal(finished, false, "it does not exit while a look is being decoded");
  decoder.release();
  assert.equal((await inflight).status, 200);
  await until(() => finished);
  assert.equal(finished, true);
  assert.deepEqual(lines.map(line => line.event), ["shutdown.begin", "shutdown.done"]);
});

test("Prometheus metrics: requests, decode and answer histograms, queue gauges, audio seconds; a token guards them", async (t) => {
  const { origin, post } = await start(t);
  assert.equal((await post(look("m1"))).status, 200);
  const text = await (await fetch(origin + "/metrics")).text();
  for (const name of ["bookser_speech_requests_total{route=\"reading\",status=\"200\"} 1", "bookser_speech_answer_seconds_count{route=\"reading\"} 1",
    "bookser_speech_decode_seconds_count{route=\"reading\"} 1", "bookser_speech_queue_depth 0", "bookser_speech_decode_slots",
    "bookser_speech_audio_seconds_total{route=\"reading\"} 0.5", "bookser_voice_cache_total{result=\"hit\"}", "process_cpu_seconds_total",
    "process_resident_memory_bytes", "bookser_speech_ready 1"]) {
    assert.ok(text.includes(name), "missing " + name);
  }
  const guarded = await start(t, { config: { metricsToken: "scrape-me" } });
  assert.equal((await fetch(guarded.origin + "/metrics")).status, 401);
  assert.equal((await fetch(guarded.origin + "/metrics", { headers: { Authorization: "Bearer scrape-me" } })).status, 200);
});

test("logs never carry audio, transcripts, page words, tokens or uids", async (t) => {
  const lines = [];
  const { post } = await start(t, {
    log: ops.createLogger("speech", line => lines.push(line)),
    config: { summaryS: 0.05 },
    readAloud: async () => { throw Object.assign(new Error("decoder crashed on секретное слово"), { code: "секретное слово" }); },
  });
  const failed = await post({ ...look("p1"), expect: ["секретное", "слово"] }, "uid-of-a-child");
  assert.equal(failed.status, 503);
  assert.equal((await post(look("p2"), "uid-of-a-child")).status, 503);
  await new Promise(r => setTimeout(r, 120));
  assert.ok(lines.some(line => JSON.parse(line).event === "speech.error"));
  assert.ok(lines.some(line => JSON.parse(line).event === "speech.summary"));
  for (const line of lines) {
    assert.doesNotMatch(line, /секрет|слово|uid-of-a-child|AAAA/u);
    assert.ok(Object.keys(JSON.parse(line)).every(key => key === "at" || ops.LOG_FIELDS.has(key)));
  }
  // The logger itself drops any field that is not on the list and any value that is not a short code.
  const kept = [];
  ops.createLogger("x", line => kept.push(JSON.parse(line)))("e", { transcript: "hello", route: "reading", code: "two words", pcm: "AAAA", ms: 12.3456 });
  assert.deepEqual(Object.keys(kept[0]).sort(), ["at", "event", "ms", "route", "service"]);
});

test("cached voice lines have an immutable content-hash address when BOOKSER_VOICE_PUBLIC=1", async (t) => {
  const key = "a".repeat(64);
  mkdirSync(path.join(cache, "kk"), { recursive: true });
  writeFileSync(path.join(cache, "kk", key + ".mp3"), Buffer.alloc(600, 1));
  const closed = await start(t);
  assert.equal((await fetch(`${closed.origin}/api/speech/voice/kk/${key}.mp3`)).status, 404, "off by default");
  const open = await start(t, { config: { voicePublic: true } });
  const response = await fetch(`${open.origin}/api/speech/voice/kk/${key}.mp3`);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "public, max-age=31536000, immutable");
  assert.equal(response.headers.get("content-type"), "audio/mpeg");
  assert.equal((await response.arrayBuffer()).byteLength, 600);
  assert.equal((await fetch(`${open.origin}/api/speech/voice/kk/${"b".repeat(64)}.mp3`)).status, 404);
  assert.equal((await fetch(`${open.origin}/api/speech/voice/kk/../../etc.mp3`)).status, 404);
});

test("ops helpers: buckets refill, identities are cached for a while, worker metrics add up", async () => {
  let now = 0;
  const bucket = ops.rateLimiter({ rate: 2, burst: 2, now: () => now });
  assert.equal(bucket.take("a"), 0);
  assert.equal(bucket.take("a"), 0);
  assert.ok(bucket.take("a") > 0);
  now += 500;
  assert.equal(bucket.take("a"), 0);
  assert.equal(ops.rateLimiter({ rate: 0 }).take("a"), 0, "rate 0 is off");

  let calls = 0, clock = 0;
  const cache = ops.identityCache({ ttlMs: 1000, now: () => clock });
  const verify = async token => { calls++; return "uid-" + token; };
  assert.equal(await cache.resolve("k", undefined, verify), "uid-k");
  assert.equal(await cache.resolve("k", undefined, verify), "uid-k");
  assert.equal(calls, 1);
  clock += 1001;
  await cache.resolve("k", undefined, verify);
  assert.equal(calls, 2);
  await assert.rejects(cache.resolve("bad", undefined, async () => { throw new Error("401"); }));

  const one = ops.createMetrics(), two = ops.createMetrics();
  for (const registry of [one, two]) {
    registry.counter("c_total", "c").inc({ route: "x" }, 2);
    registry.histogram("h_seconds", "h", [1]).observe(0.5);
  }
  const text = ops.renderSnapshot(ops.mergeSnapshots([one.snapshot(), two.snapshot()]));
  assert.match(text, /c_total\{route="x"\} 4/);
  assert.match(text, /h_seconds_bucket\{le="1"\} 2/);
  assert.match(text, /h_seconds_count 2/);
});
