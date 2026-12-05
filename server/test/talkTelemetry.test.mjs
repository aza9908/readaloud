import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createApp } from "../app.mjs";
import { openDatabase, RequestError } from "../store.mjs";
import { summarizeTalk, talkEvent, talkTelemetry } from "../talkTelemetry.mjs";

test("a talk event keeps only the outcome, language, durations, a known code and two flags", () => {
  const event = talkEvent({ cause: "transcribe-timeout", language: "kk", listenMs: 2400.4, transcribeMs: 15000, code: "weird",
    text: "never kept", uid: "never kept", audio: "never kept", historyTurns: 4, hasPage: true }, false);
  assert.deepEqual(event, { cause: "transcribe-timeout", language: "kk", signedIn: false, listenMs: 2400, transcribeMs: 15000,
    code: "other", historyTurns: 4, hasPage: true });
  assert.throws(() => talkEvent({ cause: "whatever", language: "ru" }), RequestError);
  assert.throws(() => talkEvent({ cause: "ok", language: "de" }), RequestError);
  assert.throws(() => talkEvent({ cause: "ok", language: "ru", chatMs: -1 }), RequestError);
  assert.equal(talkEvent({ cause: "ok", language: "ru", chatMs: 1e9 }, true).chatMs, 120000);
});

test("one summary line every 50 events, with counts and medians, and a cap per minute", () => {
  const lines = [];
  const record = talkTelemetry({ every: 50, perMinute: 120, log: line => lines.push(line), now: () => 0 });
  for (let i = 0; i < 49; i++) record({ cause: i % 7 ? "ok" : "empty", language: i % 2 ? "ru" : "kk", chatMs: 3000, transcribeMs: 1000 }, true);
  assert.equal(lines.length, 0);
  record({ cause: "chat-failed", language: "ru", code: "chat-unavailable" }, false);
  assert.equal(lines.length, 1);
  assert.match(lines[0], /^Shyraq talk: 50 turns; causes: ok 42, empty 7, chat-failed 1; languages: kk 25, ru 25; codes: chat-unavailable 1;/);
  assert.match(lines[0], /median listen -, speech -, transcribe 1\.0s, chat 3\.0s, turnaround -; no session 1/);
  for (let i = 0; i < 200; i++) record({ cause: "ok", language: "en" }, true);
  assert.equal(lines.length, 2, "only 120 events a minute are counted");
  assert.match(summarizeTalk([{ cause: "ok", language: "en", signedIn: true }]), /1 turns/);
});

test("the data server takes talk telemetry without a session and never needs text", async t => {
  const dir = await mkdtemp(join(tmpdir(), "bookser-telemetry-"));
  const file = join(dir, "test.sqlite");
  openDatabase(file).close();
  const origin = "http://127.0.0.1:4173";
  const seen = [];
  const server = createApp({ file, origin, verifyIdentity: async () => { throw new RequestError(401, "unauthenticated"); },
    telemetry: (body, signedIn) => { seen.push(talkEvent(body, signedIn)); return { ok: true }; } });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(async () => { await new Promise(resolve => server.close(resolve)); await rm(dir, { recursive: true, force: true }); });
  const post = (data, headers = {}) => fetch(`http://127.0.0.1:${server.address().port}/api/bookser/talk/telemetry`, {
    method: "POST", headers: { Origin: origin, "Content-Type": "application/json", ...headers }, body: JSON.stringify(data) });
  assert.equal((await post({ cause: "no-input", language: "ru", listenMs: 2500 })).status, 200);
  assert.deepEqual(seen, [{ cause: "no-input", language: "ru", signedIn: false, listenMs: 2500 }]);
  assert.equal((await post({ cause: "nope", language: "ru" })).status, 400);
  assert.equal((await post({ cause: "ok", language: "ru" }, { Origin: "https://elsewhere.example" })).status, 403);
  assert.equal((await post({ cause: "ok", language: "ru", padding: "x".repeat(4000) })).status, 413);
});
