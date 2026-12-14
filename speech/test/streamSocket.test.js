const assert = require("node:assert/strict");
const { once } = require("node:events");
const { createServer } = require("node:http");
const test = require("node:test");
const { Client } = require("faye-websocket");
const { attachReadingStream } = require("../reading-stream");
const { createMetrics } = require("../ops");

const website = "https://bookser.airl.kz";
const phone = "capacitor://localhost";
const hello = (language = "ru", token = "fixture-token") => JSON.stringify({ language, token });
const frame = Buffer.alloc(1280);
frame.writeInt16LE(-32768, 0);
frame.writeInt16LE(32767, 1278);

// Exercise a real HTTP upgrade, WebSocket framing, family limits and cleanup.
// Only the recognizer and the identity provider are doubles.
async function fixture(t, { audio = () => ({ text: "", final: false }), verify, mayRead = () => true } = {}) {
  const server = createServer();
  const sockets = new Set(), calls = [], auth = [], metrics = createMetrics(), state = { draining: false };
  let stopped = 0;
  server.on("connection", socket => {
    sockets.add(socket);
    socket.once("close", () => sockets.delete(socket));
  });
  const noteReading = attachReadingStream(server, {
    decoder: {
      async send(sid, op, data) {
        calls.push({ sid, op, data });
        if (op === "audio") return audio(sid, data);
      },
      stop() { stopped++; },
    },
    async verifyToken(token, cookie) {
      auth.push({ token, cookie });
      return verify ? verify(token, cookie) : "family-" + (token || cookie);
    },
    mayRead, origins: new Set([website, phone]), config: { trustedProxies: [] }, metrics, state,
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(async () => {
    for (const socket of sockets) socket.destroy();
    await new Promise(resolve => server.close(resolve));
    assert.equal(stopped, 1);
  });

  const connect = (origin = phone, cookie, suffix = "") => {
    const headers = { Origin: origin, ...(cookie && { Cookie: cookie }) };
    const ws = new Client("ws://127.0.0.1:" + server.address().port + "/api/speech/stream" + suffix, null, { headers });
    ws.messages = [];
    ws.on("message", event => ws.messages.push(JSON.parse(event.data)));
    ws.closed = new Promise(resolve => ws.once("close", resolve));
    return ws;
  };
  async function start(message = hello(), ...params) {
    const ws = connect(...params);
    await once(ws, "open");
    const ready = once(ws, "message");
    ws.send(message);
    await ready;
    assert.equal(ws.messages.shift().ready, true);
    return ws;
  }
  return { connect, start, calls, auth, metrics, state, noteReading };
}

test("reading stream rejects a foreign origin, credentials in the URL and new connections during shutdown", { timeout: 5000 }, async t => {
  const { connect, auth, calls, state } = await fixture(t);
  for (const [origin, suffix, draining] of [
    ["https://other.invalid", "", false], [phone, "?token=fixture", false], [website, "", true],
  ]) {
    state.draining = draining;
    const ws = connect(origin, undefined, suffix);
    await once(ws, "error");
    assert.equal(ws.statusCode, 403);
    await ws.closed;
  }
  assert.deepEqual(auth, []);
  assert.deepEqual(calls, []);
});

test("invalid messages, unauthenticated and suspended families cannot start a recognizer", { timeout: 5000 }, async t => {
  const { connect, calls, auth } = await fixture(t, {
    verify(token) {
      if (token === "expired") throw Error("invalid");
      return token;
    },
    mayRead: uid => uid !== "suspended",
  });
  for (const invalid of ["{", frame, '{"language":"ru"}', hello("xx"), hello("ru", "a b"),
    hello("en", "expired"), hello("kk", "suspended")]) {
    const ws = connect();
    await once(ws, "open");
    ws.send(invalid);
    assert.equal((await ws.closed).code, 4000);
    assert.deepEqual(ws.messages, []);
  }
  assert.deepEqual(auth.map(a => a.token), ["expired", "suspended"]);
  assert.deepEqual(calls, []);
});

test("Russian, Kazakh and English use distinct IDs, exact PCM and private metrics with no credit fields", { timeout: 5000 }, async t => {
  const { start, calls, auth, metrics } = await fixture(t, { audio: () => ({ text: "private-text", final: false }) });
  const ids = new Set();
  for (const language of ["ru", "kk", "en"]) {
    const ws = language === "kk" ? await start(JSON.stringify({ language }), website, "session=parent") : await start(hello(language));
    const response = once(ws, "message");
    ws.send(frame);
    await response;
    const [reply] = ws.messages;
    assert.equal(reply.text, "private-text");
    assert.equal(reply.seq, 1);
    assert.equal(reply.final, false);
    assert.ok(Number.isFinite(reply.ms) && reply.ms >= 0);
    for (const key of ["stablePrefix", "credit", "points"]) assert.equal(key in reply, false);
    ws.close();
    await ws.closed;
    const sid = calls.at(-1).sid;
    ids.add(sid);
    assert.deepEqual(calls.slice(-3), [
      { sid, op: "start", data: { language } },
      { sid, op: "audio", data: { pcm: frame.toString("base64") } },
      { sid, op: "end", data: undefined },
    ]);
  }
  assert.equal(ids.size, 3);
  assert.deepEqual(auth.map(({ token, cookie }) => token || cookie), ["fixture-token", "session=parent", "fixture-token"]);
  const log = metrics.text();
  assert.match(log, /^bookser_stream_sessions 0$/m);
  assert.match(log, /^bookser_stream_frame_seconds_count 3$/m);
  assert.doesNotMatch(log, /private-text|fixture-token|parent|family-|[A-Za-z0-9+/]{100}/);
  for (const id of ids) assert.ok(!log.includes(id));
});

test("silence gives no word, identical partials count once, profanity is filtered before sending", { timeout: 5000 }, async t => {
  const results = ["", "күн", "күн", "", "күн fuck"];
  const { start } = await fixture(t, { audio: () => ({ text: results.shift(), final: !results.length }) });
  const ws = await start(hello("kk"));
  const final = new Promise(resolve => ws.on("message", event => {
    if (JSON.parse(event.data).final) resolve();
  }));
  for (let i = 0; i < 5; i++) ws.send(Buffer.alloc(frame.length));
  await final;
  assert.deepEqual(ws.messages.map(r => [r.seq, r.text, r.final]), [[1, "", false], [2, "күн", false], [4, "", false], [5, "күн [unk]", true]]);
  assert.equal(ws.messages[0].retracted, undefined);
  assert.equal(ws.messages[2].retracted, true);
  ws.close();
  await ws.closed;
});

test("bad PCM and fake transcripts close their stream before any decoder or marker update", { timeout: 5000 }, async t => {
  const { start, calls, state } = await fixture(t);
  for (const data of [Buffer.alloc(1279), Buffer.alloc(1282), '{"text":"forged","final":true}', frame]) {
    const ws = await start();
    state.draining = data === frame;
    ws.send(data);
    assert.equal((await ws.closed).code, 4000);
    assert.deepEqual(ws.messages, []);
  }
  assert.deepEqual(calls.map(c => c.op), Array(4).fill(["start", "end"]).flat());
});

test("an overloaded stream drops its pending replies and frees the family slot for a fresh reader", { timeout: 5000 }, async t => {
  const pending = Promise.withResolvers();
  const { start, connect, calls, metrics } = await fixture(t, { audio: () => pending.promise });
  const first = await start(), second = await start();
  const refused = connect();
  await once(refused, "open");
  refused.send(hello());
  assert.equal((await refused.closed).code, 4000);
  assert.equal(calls.length, 2);
  for (let i = 0; i < 9; i++) first.send(frame);
  assert.equal((await first.closed).code, 4000);
  assert.equal(calls.filter(c => c.op === "audio").length, 8);
  assert.equal(calls.filter(c => c.op === "end").length, 1);
  const fresh = await start();
  pending.resolve({ text: "stale", final: true });
  second.close();
  fresh.close();
  await Promise.all([second.closed, fresh.closed]);
  assert.deepEqual([...first.messages, ...second.messages, ...fresh.messages], []);
  assert.equal(calls.filter(c => c.op === "end").length, 3);
  assert.match(metrics.text(), /^bookser_stream_sessions 0$/m);
});

test("disconnect during authentication never starts a session, even when verification later succeeds", { timeout: 5000 }, async t => {
  const verifying = Promise.withResolvers(), result = Promise.withResolvers();
  const { connect, calls, metrics } = await fixture(t, { verify: () => {
    verifying.resolve();
    return result.promise;
  } });
  const ws = connect();
  await once(ws, "open");
  ws.send(hello());
  await verifying.promise;
  ws.close();
  await ws.closed;
  result.resolve("family");
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(calls, []);
  assert.match(metrics.text(), /^bookser_stream_sessions 0$/m);
});

test("a paused microphone times out and a revoked family loses its active stream on recheck", { timeout: 5000 }, async t => {
  t.mock.timers.enable({ apis: ["Date", "setInterval"], now: Date.now() });
  let allowed = true;
  const { start, auth, calls } = await fixture(t, {
    mayRead: () => allowed,
    audio: () => ({ text: "test", final: true }),
  });
  const idle = await start();
  t.mock.timers.tick(11000);
  assert.equal((await idle.closed).code, 4000);
  const live = await start();
  for (let i = 0; i < 3; i++) {
    t.mock.timers.tick(8000);
    const next = once(live, "message");
    live.send(frame);
    await next;
  }
  assert.equal(auth.length, 2);
  allowed = false;
  t.mock.timers.tick(1000);
  assert.equal((await live.closed).code, 4000);
  assert.equal(auth.length, 3);
  assert.equal(calls.filter(c => c.op === "end").length, 2);
});

test("only the same family's metered reading extends a stream beyond the opening allowance", { timeout: 15000 }, async t => {
  t.mock.timers.enable({ apis: ["Date", "setInterval"], now: Date.now() });
  const { start, noteReading } = await fixture(t, { audio: () => ({ text: "test", final: true }) });
  const ws = await start();
  async function second() {
    for (let i = 0; i < 25; i++) {
      t.mock.timers.tick(40);
      const next = once(ws, "message");
      ws.send(frame);
      await next;
    }
  }
  for (let i = 0; i < 50; i++) {
    noteReading("family-fixture-token");
    await second();
  }
  t.mock.timers.tick(8000);
  ws.send(frame);
  await once(ws, "message");
  t.mock.timers.tick(8000);
  for (let i = 0; i < 45; i++) {
    noteReading("different-family");
    await second();
  }
  // The small refill while reading can allow another second.
  for (let i = 0; i < 55 && ws.readyState === 1; i++) {
    t.mock.timers.tick(40);
    const event = new Promise(resolve => {
      function done() { ws.off("message", done); ws.off("close", done); resolve(); }
      ws.on("message", done);
      ws.on("close", done);
    });
    ws.send(frame);
    await event;
  }
  assert.equal((await ws.closed).code, 4000);
});

test("negotiated sessions in all three languages send 20 ms PCM, with no in-session size changes", { timeout: 5000 }, async t => {
  const { calls, connect } = await fixture(t);
  for (const language of ["ru", "en", "kk"]) {
    const ws = connect();
    await once(ws, "open");
    const ready = once(ws, "message");
    ws.send(JSON.stringify({ language, token: "fixture-token", frameMs: 20 }));
    await ready;
    assert.deepEqual(ws.messages.shift(), { ready: true, frameMs: 20 });
    const valid = frame.subarray(0, 640);
    const reply = once(ws, "message");
    ws.send(valid);
    await reply;
    assert.equal(ws.messages[0].seq, 1);
    assert.equal(calls.at(-1).data.pcm, valid.toString("base64"));
    ws.send(frame);
    await ws.closed;
    assert.equal(calls.at(-1).op, "end");
  }
});

for (const language of ["ru", "kk", "en"]) test(language + " • a busy stream drains short bursts in order and timestamps the last sample", { timeout: 5000 }, async t => {
  const first = Promise.withResolvers();
  let calls = 0;
  const harness = await fixture(t, { audio: () => ++calls === 1 ? first.promise : { text: "жаңа" + calls, final: false } });
  const ws = await harness.start(JSON.stringify({ language, token: "fixture-token", frameMs: 20 }));
  const frames = Array.from({length: 10}, (_, i) => Buffer.alloc(640, i + 1));
  const done = new Promise(resolve => ws.on("message", e => {
    if (JSON.parse(e.data).seq === frames.length) resolve();
  }));
  for (const packet of frames) ws.send(packet);
  // The artificial stall must not delay dispatch of the first packet.
  await new Promise(resolve => setTimeout(resolve, 90));
  assert.equal(calls, 1);
  first.resolve({ text: "бір", final: false });
  await done;
  const bytes = harness.calls.filter(c => c.op === "audio").map(c => Buffer.from(c.data.pcm,"base64"));
  assert.deepEqual(Buffer.concat(bytes), Buffer.concat(frames));
  assert.ok(bytes.every(b => b.length <= 6 * 640));
  assert.deepEqual(ws.messages.map(m => m.seq), [1, 7, 10]);
  assert.match(harness.metrics.text(), /^bookser_stream_backlog_seconds_count 2$/m);
  ws.close();
});

test("a closed Kazakh stream discards queued samples before a new session", { timeout: 5000 }, async t => {
  const first = Promise.withResolvers();
  const { start, calls } = await fixture(t, { audio: () => first.promise });
  const ws = await start(JSON.stringify({ language: "kk", token: "fixture-token", frameMs: 20 }));
  for (let i = 0; i < 8; i++) ws.send(frame.subarray(0, 640));
  ws.send(frame); // malformed for this connection
  await ws.closed;
  first.resolve({ text: "ескі", final: true });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls.filter(c => c.op === "audio").length, 1);
  assert.deepEqual(ws.messages, []);
});

test("Kazakh Wi-Fi bursts can only spend time already elapsed, with no extra initial audio", { timeout: 5000 }, async t => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  let n = 0;
  const { start, calls, metrics } = await fixture(t, { audio: () => ({ text: "сөз" + ++n, final: false }) });
  const hello = JSON.stringify({ language: "kk", token: "fixture-token", frameMs: 20 });
  const live = await start(hello);
  const packet = frame.subarray(0, 640);
  const reply = once(live, "message");
  live.send(packet);
  await reply;
  t.mock.timers.tick(800);
  const done = new Promise(resolve => live.on("message", e => {
    if (JSON.parse(e.data).seq === 41) resolve();
  }));
  for (let i = 0; i < 40; i++) live.send(packet);
  await done;
  assert.equal(calls.filter(c => c.op === "audio").reduce((n,c) => n + Buffer.from(c.data.pcm, "base64").length, 0), 41 * 640);
  live.close();
  await live.closed;

  const fresh = await start(hello);
  for (let i = 0; i < 19; i++) fresh.send(packet);
  assert.equal((await fresh.closed).code, 4000);
  assert.match(metrics.text(), /^bookser_stream_closures_total\{reason="frame_rate"\} 1$/m);
});

test("internal close counters distinguish worker failure, backlog and malformed PCM without exposing details", {timeout: 5000}, async t => {
  const busy = Promise.withResolvers();
  let fail = true;
  const { start, metrics } = await fixture(t, {
    audio: () => { if (fail) throw new Error("private-text"); return busy.promise; },
  });
  const broken = await start();
  broken.send(frame);
  const closed = await broken.closed;
  assert.equal(closed.code, 4000);
  assert.equal(closed.reason, "");
  fail = false;
  const full = await start();
  for (let i = 0; i < 9; ++i) full.send(frame);
  assert.equal((await full.closed).code, 4000);
  busy.resolve({text:"private-text",final:true});
  const invalid = await start();
  invalid.send("private-text");
  assert.equal((await invalid.closed).code, 4000);
  const log = metrics.text();
  assert.match(log, /^bookser_stream_closures_total\{reason="decoder"\} 1$/m);
  assert.match(log, /^bookser_stream_closures_total\{reason="backlog"\} 1$/m);
  assert.match(log, /^bookser_stream_closures_total\{reason="protocol"\} 1$/m);
  assert.doesNotMatch(log, /private-text|fixture-token|family-/);
});
