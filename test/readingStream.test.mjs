import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { transform } from "esbuild";
import { toPcm16 } from "../src/lib/recordWave.ts";

const source = readFileSync(new URL("../src/lib/readingStream.ts", import.meta.url), "utf8");
const { code } = await transform(source, { loader: "ts", format: "cjs" });

function stream({ rate = 16000, language = "kk", native = false, local = true, token = null,
  page = "https://bookser.airl.kz" } = {}) {
  const sockets = [], results = [], timers = new Set();
  let now = 0;
  class Socket {
    static OPEN = 1;
    sent = [];
    bufferedAmount = 0;
    readyState = 0;
    constructor(url) { this.url = url; sockets.push(this); }
    open() { this.readyState = 1; return this.onopen?.(); }
    send(value) { assert.equal(this.readyState, 1); this.sent.push(value); }
    message(value) { this.onmessage?.({ data: JSON.stringify(value) }); }
    close() { this.readyState = 3; this.onclose?.(); }
  }
  const imports = {
    "./appAddress": { bookserOrigin: "https://bookser.airl.kz" },
    "./appSession": { sessionKey: () => token },
    "./firebase": { auth: { currentUser: { getIdToken: () => token } } },
    "./platform": { isNativeApp: native }, "./localData": { LOCAL_DATA: local }, "./recordWave": { toPcm16 },
  };
  const module = { exports: {} };
  runInNewContext(code, {
    module, require: name => imports[name], URL, location: new URL(page), WebSocket: Socket,
    performance: { now: () => now }, window: {
      setTimeout(fn) { timers.add(fn); return fn; }, clearTimeout(fn) { timers.delete(fn); },
    },
  });
  const client = new module.exports.ReadingStream(language, rate, (...args) => results.push(args));
  client.start();
  const feed = (n, value = 0.5) => {
    for (let i = 0; i < n; i++) {
      now += 40;
      client.push(new Float32Array(rate / 25).fill(value));
    }
  };
  return { client, socket: sockets[0], sockets, results, feed, timers, advance: ms => { now += ms; } };
}

test("the token appears only in the first text frame; browser cookies need no token", async () => {
  for (const options of [
    { native: true, token: "app-session", page: "capacitor://localhost" },
    { local: false, token: "user-id-token", language: "en" },
    { page: "http://localhost:5173", language: "ru" },
    {},
  ]) {
    const { socket, client, feed, timers } = stream(options);
    assert.equal(socket.url, options.page?.startsWith("http:") ? "ws://localhost:5173/api/speech/stream" :
      "wss://bookser.airl.kz/api/speech/stream");
    feed(1);
    assert.equal(socket.sent.length, 0);
    await socket.open();
    feed(1);
    assert.equal(socket.sent.length, 1);
    assert.deepEqual(JSON.parse(socket.sent[0]), { language: options.language ?? "kk",
      ...(options.language !== "en" && { frameMs: 20 }), ...(options.token && { token: options.token }) });
    socket.message({ ready: true });
    assert.equal(timers.size, 0);
    assert.deepEqual(socket.sent.slice(1).map(frame => frame.byteLength), [1280, 1280]);
    client.stop();
  }
});

test("irregular capture blocks produce exact little-endian 40 ms frames at phone sample rates", async () => {
  for (const rate of [16000, 22050, 44100, 48000, 96000]) {
    const { socket, client } = stream({ rate });
    await socket.open();
    socket.message({ ready: true });
    const audio = Float32Array.from({ length: rate / 25 * 2 }, (_, i) => i < rate / 25 ? -1 : 0.5);
    for (let i = 0; i < audio.length; i += 127) client.push(audio.subarray(i, i + 127));
    assert.equal(socket.sent.length, 3);
    for (const [i, frame] of socket.sent.slice(1).entries()) {
      assert.equal(frame.byteLength, 1280);
      const expected = Buffer.alloc(1280, i ? Buffer.from([0, 64]) : Buffer.from([0, 128]));
      assert.deepEqual(Buffer.from(frame), expected);
    }
    client.stop();
  }
});

test("bounded pre-roll preserves the original clock and sequenced partial/final updates", async () => {
  const { socket, feed, results, advance } = stream();
  await socket.open();
  feed(7, 0);
  feed(3, 0.5);
  socket.message({ ready: true });
  assert.equal(socket.sent.length, 4);
  for (const frame of socket.sent.slice(1)) assert.equal(Buffer.from(frame).readInt16LE(), 16384);
  const emit = (seq, text, final = false) => socket.message({ text, seq, final });
  emit(0, "bad"); emit(4, "future"); emit(1.5, "bad"); emit(2, "  бір  ");
  emit(1, "out of order"); emit(2, "duplicate"); emit(2, "", true); emit(2, "after final", true);
  emit(3, "екі", true);
  assert.deepEqual(results, [["бір", false, 0.36], ["", true, 0.36], ["екі", true, 0.4]]);
  feed(20);
  emit(4, "too far behind");
  advance(1000);
  emit(23, "too old", true);
  assert.equal(results.length, 3);
});

test("resume after suspension discards stale pre-roll and unfinished frames", async () => {
  for (const duringLogin of [true, false]) {
    const { socket, client, advance, feed } = stream();
    await socket.open();
    if (duringLogin) feed(2);
    else {
      socket.message({ ready: true });
      client.push(new Float32Array(320));
    }
    advance(1200);
    if (duringLogin) socket.message({ ready: true });
    feed(2);
    assert.equal(socket.readyState, 3);
    assert.equal(socket.sent.length, 1);
  }
});

test("late credentials, socket failure, timeout and backpressure cannot replay audio", async () => {
  const token = Promise.withResolvers();
  const pending = stream({ native: true, token: token.promise });
  const opening = pending.socket.open();
  pending.client.stop();
  token.resolve("ignored");
  await opening;
  assert.deepEqual(pending.socket.sent, []);
  for (const reason of ["error", "stop", "close", "timeout", "pressure", "invalid", "missing token"]) {
    const { socket, client, sockets, feed, results, timers } = stream({ local: reason !== "missing token" });
    const receive = socket.onmessage;
    await socket.open();
    if (reason === "timeout") [...timers][0]();
    else if (reason === "invalid") socket.message({ ready: false });
    else socket.message({ ready: true });
    if (reason === "error") socket.onerror();
    if (reason === "stop") client.stop();
    if (reason === "close") socket.close();
    if (reason === "pressure") { socket.bufferedAmount = 3840; feed(1); }
    assert.equal(socket.readyState, 3, reason);
    assert.equal(timers.size, 0);
    client.start();
    feed(5);
    receive({ data: JSON.stringify({ seq: 1, text: "stale", final: true }) });
    assert.equal(sockets.length, 1);
    assert.deepEqual(results, []);
    assert.equal(socket.sent.length, reason === "missing token" ? 0 : 1);
  }
});

test("a withdrawn partial clears the hint but a heartbeat does not", async () => {
  const { socket, feed, results, client } = stream();
  await socket.open();
  socket.message({ ready: true });
  feed(3);
  socket.message({ seq: 1, text: "күн", final: false });
  socket.message({ seq: 2, text: "", final: false });
  socket.message({ seq: 3, text: "", final: false, retracted: true });
  assert.deepEqual(results, [["күн", false, 0.04], ["", false, 0.12]]);
  client.stop();
});

test("the Russian and Kazakh 20 ms streams preserve pre-roll, partial samples, clock and revisions on iPhone rates", async () => {
  for (const language of ["ru", "kk"]) for (const rate of [16000, 44100, 48000]) {
    const { socket, client, results, feed, advance } = stream({ rate, language, native: true, token: "app" });
    await socket.open();
    assert.equal(JSON.parse(socket.sent[0]).frameMs, 20);
    feed(4, 0);
    feed(3, 0.5);
    const hop = new Float32Array(rate / 100).fill(-1);
    client.push(hop);
    socket.message({ ready: true, frameMs: 20 });
    assert.equal(socket.sent.length, 7);
    for (const frame of socket.sent.slice(1)) {
      assert.equal(frame.byteLength, 640);
      assert.equal(Buffer.from(frame).readInt16LE(), 16384);
    }
    client.push(hop);
    assert.equal(socket.sent.length, 8);
    assert.equal(Buffer.from(socket.sent[7]).readInt16LE(), -32768);
    const emit = (seq, text, extra = {}) => socket.message({ seq, text, final: false, ...extra });
    emit(1, "место");
    emit(2, "место для");
    emit(1, "повтор");
    emit(3, "", { retracted: true });
    emit(7, "место", { final: true });
    emit(8, "будущее");
    feed(16);
    emit(8, "опоздало");
    advance(601);
    emit(39, "пауза");
    assert.deepEqual(results, [["место", false, 0.18], ["место для", false, 0.2],
      ["", false, 0.22], ["место", true, 0.3]]);
    client.stop();
  }
});

test("an older server pairs Russian half frames across login without shifting time", async () => {
  const { socket, results, client } = stream({ language: "ru" });
  await socket.open();
  client.push(new Float32Array(320).fill(-1));
  socket.message({ ready: true });
  assert.equal(socket.sent.length, 1);
  client.push(new Float32Array(320).fill(0.5));
  const frame = Buffer.from(socket.sent[1]);
  assert.equal(frame.length, 1280);
  assert.equal(frame.readInt16LE(638), -32768);
  assert.equal(frame.readInt16LE(640), 16384);
  socket.message({ seq: 1, text: "кот", final: false });
  assert.deepEqual(results, [["кот", false, 0.04]]);
  client.stop();
});
