const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { mkdtempSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { createSpeechServer } = require("../kazakhstan");

async function readingServer(readAloud) {
  const calls = [];
  const server = createSpeechServer({
    verifyToken: async () => "family-1",
    usageFile: path.join(mkdtempSync(path.join(tmpdir(), "bookser-windows-")), "usage.db"),
    readAloud: readAloud ?? (async samples => { calls.push(Array.from(samples.subarray(0, 4), sample => Math.round(sample * 32768))); return { text: "", tokens: [], timestamps: [] }; }),
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const post = body => fetch(origin + "/api/speech/reading", {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer token" }, body: JSON.stringify(body),
  });
  return { server, origin, post, calls };
}

/** `count` 16-bit samples counting up from `from`, base64. */
const pcm = (from, count) => {
  const bytes = Buffer.alloc(count * 2);
  for (let i = 0; i < count; i++) bytes.writeInt16LE((from + i) % 30000, i * 2);
  return bytes.toString("base64");
};

test("only a new numbered look on the same audio and language can confirm the prefix", async t => {
  const answer = { text: "the fox", tokens: ["the", " ", "fox"], timestamps: [0.08, 0.2, 0.4] };
  const { server, post } = await readingServer(async () => answer);
  t.after(() => server.close());
  const session = "ba".repeat(12);
  const first = { language: "en", session, id: 1, prevLength: 0, keep: 0, pcm: pcm(0, 16000) };
  const next = { ...first, id: 2, prevId: 1, prevLength: 16000, keep: 16000, pcm: pcm(16000, 4000) };
  assert.deepEqual(await (await post(first)).json(), { ...answer, stablePrefix: 0 });
  assert.deepEqual(await (await post(next)).json(), { ...answer, stablePrefix: 2 });
  assert.deepEqual(await (await post(next)).json(), { ...answer, stablePrefix: 0 }, "replayed request");
  const third = { ...next, id: 3, prevId: 2, prevLength: 20000, keep: 20000, language: "ru" };
  assert.equal((await (await post(third)).json()).stablePrefix, 0);
  assert.equal((await (await post({ ...first, id: 4 })).json()).stablePrefix, 0, "full resend");
  assert.equal((await (await post({ ...next, id: 5, prevId: 4, pcm: "" })).json()).stablePrefix, 0, "no new audio");
  assert.deepEqual(await (await post({ ...first, id: undefined })).json(), answer, "legacy client");
});

test("a slower earlier decode cannot overwrite the later window or hold up a response", async t => {
  const started = Promise.withResolvers();
  const slow = Promise.withResolvers();
  const cat = { text: "кот", tokens: ["кот"], timestamps: [0.2] };
  const whale = { text: "кит", tokens: ["кит"], timestamps: [0.2] };
  const { server, post } = await readingServer(samples => {
    if (samples.length !== 16000) return cat;
    started.resolve();
    return slow.promise;
  });
  t.after(() => { slow.resolve(whale); server.close(); });
  const first = { language: "ru", session: "ac".repeat(12), id: 1, prevLength: 0, keep: 0, pcm: pcm(0, 16000) };
  const delayed = post(first);
  await started.promise;
  const next = { ...first, id: 2, prevId: 1, prevLength: 16000, keep: 16000, pcm: pcm(16000, 4000) };
  assert.deepEqual(await (await post(next)).json(), { ...cat, stablePrefix: 0 });
  slow.resolve(whale);
  assert.deepEqual(await (await delayed).json(), { ...whale, stablePrefix: 0 });
  const third = { ...next, id: 3, prevId: 2, prevLength: 20000, keep: 20000 };
  assert.deepEqual(await (await post(third)).json(), { ...cat, stablePrefix: 1 });
});

test("a look may build on a window sent before the newest one (looks overlap and can arrive out of order)", async () => {
  const { server, post, calls } = await readingServer();
  const session = "ab".repeat(12);
  // A: one second. B builds on A; C was built on B but arrives first, then B, then D built on C.
  // B has A's length (the app trimmed as much as it added): only the window id tells them apart.
  assert.equal((await post({ language: "kk", session, id: 1, prevLength: 0, keep: 0, pcm: pcm(0, 16000) })).status, 200);
  const early = await post({ language: "kk", session, id: 3, prevId: 2, prevLength: 16000, keep: 8000, pcm: pcm(20000, 8000) });
  assert.equal(early.status, 409, "C's window is not on the server yet: the app sends C whole");
  assert.equal((await post({ language: "kk", session, id: 3, prevLength: 0, keep: 0, pcm: pcm(20000, 16000) })).status, 200);
  assert.equal((await post({ language: "kk", session, id: 2, prevId: 1, prevLength: 16000, keep: 12000, pcm: pcm(16000, 4000) })).status, 200);
  assert.deepEqual(calls[2], [4000, 4001, 4002, 4003], "B joined the end of A");
  assert.equal((await post({ language: "kk", session, id: 4, prevId: 3, prevLength: 16000, keep: 8000, pcm: pcm(1000, 8000) })).status, 200);
  assert.deepEqual(calls[3], [28000, 28001, 28002, 28003], "D joined the end of C, not of B, which has the same length");
  // An older app names windows by length only: the newest window of that length.
  assert.equal((await post({ language: "kk", session, prevLength: 16000, keep: 4000, pcm: pcm(0, 4000) })).status, 200);
  assert.deepEqual(calls[4], [5000, 5001, 5002, 5003]);
  // A window the server never had is still refused, so the app sends the look whole.
  const unknown = await post({ language: "kk", session, id: 5, prevId: 9, prevLength: 16000, keep: 100, pcm: pcm(0, 4000) });
  assert.equal(unknown.status, 409);
  assert.deepEqual(await unknown.json(), { code: "resend" });
  assert.equal((await post({ language: "kk", session, id: -1, prevLength: 0, keep: 0, pcm: pcm(0, 4000) })).status, 400);
  server.close();
});

test("only the last few windows of a session are kept", async () => {
  const { server, post } = await readingServer();
  const session = "cd".repeat(12);
  for (let i = 0; i < 5; i++) assert.equal((await post({ language: "kk", session, id: i, prevLength: 0, keep: 0, pcm: pcm(0, 8000 + i * 1000) })).status, 200);
  assert.equal((await post({ language: "kk", session, prevLength: 8000, keep: 4000, pcm: pcm(0, 4000) })).status, 409);
  assert.equal((await post({ language: "kk", session, prevLength: 12000, keep: 4000, pcm: pcm(0, 4000) })).status, 200);
  server.close();
});

test("an empty look (the app's warm-up) is answered without a decode", async () => {
  const { server, post, calls } = await readingServer();
  const answer = await post({ language: "ru", session: "ef".repeat(12), prevLength: 0, keep: 0, pcm: "", expect: ["кот"] });
  assert.equal(answer.status, 200);
  assert.deepEqual(await answer.json(), { text: "", tokens: [], timestamps: [] });
  assert.equal(calls.length, 0);
  server.close();
});

test("the browser may keep the reading preflight, so a look does not wait for one every few seconds", async () => {
  const { server, origin } = await readingServer();
  const response = await fetch(origin + "/api/speech/reading", { method: "OPTIONS", headers: { Origin: "capacitor://localhost" } });
  assert.equal(response.status, 204);
  assert.equal(response.headers.get("access-control-allow-origin"), "capacitor://localhost");
  assert.equal(response.headers.get("access-control-max-age"), "600");
  server.close();
});

test("an exact-zero suffix skips the decoder only after every nonzero sample was trimmed", async t => {
  const { server, post, calls } = await readingServer();
  t.after(() => server.close());
  const session = "cd".repeat(11);
  const bytes = Buffer.alloc(8000 * 2);
  bytes.writeInt16LE(-1, 4000 * 2);
  const first = { language: "kk", session, id: 1, prevLength: 0, keep: 0, pcm: bytes.toString("base64") };
  await post(first);
  const second = { ...first, id: 2, prevId: 1, prevLength: 8000, keep: 4000, pcm: Buffer.alloc(8000).toString("base64") };
  await post(second);
  assert.equal(calls[1][0], -1, "quiet speech survives the exact left trim");
  const reply = await post({ ...second, id: 3, prevId: 2 });
  assert.deepEqual(await reply.json(), { text: "", tokens: [], timestamps: [], stablePrefix: 0 });
  assert.equal(calls.length, 2);
  await post({ ...second, id: 4, prevId: 3, pcm: pcm(1, 4000) });
  assert.equal(calls.length, 3, "new speech starts decoding again");
});

test("a timed reading response reports only server durations, including the CPU queue", async t => {
  const { server, origin } = await readingServer();
  t.after(() => server.close());
  const response = await fetch(origin + "/api/speech/reading", {
    method: "POST", headers: { Origin: "capacitor://localhost", "Content-Type": "application/json", Authorization: "Bearer fixture" },
    body: JSON.stringify({ language: "kk", session: "cc".repeat(12), id: 1, prevLength: 0, keep: 0, pcm: pcm(5, 8000) }),
  });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("access-control-expose-headers"), "Server-Timing, Retry-After");
  assert.match(response.headers.get("server-timing"), /^prepare;dur=\d+\.\d, queue;dur=\d+\.\d, input;dur=\d+\.\d, asr;dur=\d+\.\d, align;dur=\d+\.\d, processcpu;dur=\d+\.\d$/);
});
