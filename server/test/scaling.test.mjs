// The data server at scale: readiness and metrics, allowances shared by several processes,
// cluster mode with graceful shutdown, and the storage switch that refuses an unfinished driver.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createApp } from "../app.mjs";
import { sharedCounters } from "../counters.mjs";
import { shyraqChat } from "../shyraqChat.mjs";
import { RequestError } from "../store.mjs";
import { postgresPool, storageSettings } from "../storage.mjs";

const here = fileURLToPath(new URL(".", import.meta.url));
const origin = "http://127.0.0.1:4173";

async function temporary(t) {
  const dir = await mkdtemp(join(tmpdir(), "bookser-scale-data-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

const freePort = () => new Promise(resolve => {
  const probe = createServer().listen(0, "127.0.0.1", () => { const { port } = probe.address(); probe.close(() => resolve(port)); });
});

test("the data server's ops helpers are a copy of the speech service's (each service deploys on its own)", () => {
  assert.equal(readFileSync(join(here, "../ops.cjs"), "utf8"), readFileSync(join(here, "../../speech/ops.js"), "utf8"));
});

test("readiness follows draining, metrics count requests by route and never name a family", async (t) => {
  const file = join(await temporary(t), "data.sqlite");
  const server = createApp({ file, origin, verifyIdentity: async () => { throw new RequestError(401, "unauthenticated"); } });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  assert.equal((await fetch(base + "/readyz")).status, 200);
  const guest = await fetch(base + "/api/bookser/auth/guest", { method: "POST", headers: { Origin: origin, "Content-Type": "application/json" }, body: "{}" });
  assert.equal(guest.status, 200);
  await fetch(base + "/api/bookser/no-such-route-" + "x".repeat(40), { method: "POST", headers: { Origin: origin, "Content-Type": "application/json" }, body: "{}" });
  const text = await (await fetch(base + "/metrics")).text();
  assert.match(text, /bookser_data_requests_total\{route="auth\/guest",status="200"\} 1/);
  assert.match(text, /bookser_data_requests_total\{route="other",status="404"\} 1/);
  assert.match(text, /bookser_data_request_seconds_count\{route="auth\/guest"\} 1/);
  assert.doesNotMatch(text, /guest-[0-9a-f-]{36}/);
  server.dataState.draining = true;
  assert.equal((await fetch(base + "/readyz")).status, 503);
  assert.equal((await fetch(base + "/healthz")).status, 200);
});

test("allowances are shared by every process: a family that used its chats in one process is refused in another", async (t) => {
  const file = join(await temporary(t), "data.sqlite");
  const first = sharedCounters(file, "chat_allowance");
  const second = sharedCounters(file, "chat_allowance");
  const other = sharedCounters(file, "retell_allowance");
  t.after(() => { first.close(); second.close(); other.close(); });
  const day = "2026-12-11";
  first.set(`family/${day}`, 60);
  assert.equal(second.get(`family/${day}`), 60);
  assert.equal(other.get(`family/${day}`), undefined, "each service has its own table");
  assert.equal(second.size, 1);
  assert.deepEqual([...second.keys()], [`family/${day}`]);
  let calls = 0;
  const chat = shyraqChat({ apiKey: "test-key-never-sent", counters: second, now: () => Date.parse(day + "T09:00:00Z"),
    fetcher: async () => { calls++; throw new Error("no network in tests"); } });
  await assert.rejects(chat("family", { language: "ru", question: "Привет, как дела?" }), error => error.status === 429 && error.code === "chat-limit");
  assert.equal(calls, 0);
  assert.equal(second.delete(`family/${day}`), true);
  assert.equal(first.get(`family/${day}`), undefined);
});

test("storage: SQLite is the only driver switched on; Postgres is refused until it exists; pool sizes fit max_connections", () => {
  assert.deepEqual(storageSettings({ BOOKSER_DATA_FILE: "/x.sqlite" }), { driver: "sqlite", file: "/x.sqlite" });
  assert.throws(() => storageSettings({ BOOKSER_STORAGE: "postgres" }), /planned but not enabled/);
  assert.throws(() => storageSettings({ BOOKSER_STORAGE: "mongo" }), /Unknown/);
  const pool = postgresPool({ nodes: 3, processesPerNode: 4, maxConnections: 100, reserved: 10 });
  assert.equal(pool.ok, true);
  assert.equal(pool.max, 7);
  assert.ok(pool.total <= 90);
  assert.equal(postgresPool({ nodes: 20, processesPerNode: 8, maxConnections: 100 }).ok, false);
});

test("cluster mode: several processes answer on one port, the primary sums their metrics, SIGTERM drains and exits", { timeout: 60000 }, async (t) => {
  const dir = await temporary(t);
  const [port, metricsPort] = [await freePort(), await freePort()];
  const child = spawn(process.execPath, [join(here, "../main.mjs")], {
    env: { ...process.env, BOOKSER_DATA_WORKERS: "2", BOOKSER_DATA_PORT: String(port), BOOKSER_DATA_METRICS_PORT: String(metricsPort),
      BOOKSER_DATA_FILE: join(dir, "data.sqlite"), BOOKSER_REQUIRE_SNAPSHOT: "0", BOOKSER_DATA_ORIGIN: origin, BOOKSER_DRAIN_MS: "2000" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  child.stdout.on("data", chunk => { output += chunk; });
  child.stderr.on("data", chunk => { output += chunk; });
  t.after(() => { if (child.exitCode === null) child.kill("SIGKILL"); });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100 && (output.match(/Bookser data ready/g) ?? []).length < 2; i++) await new Promise(r => setTimeout(r, 100));
  assert.equal((output.match(/Bookser data ready/g) ?? []).length, 2, output);
  for (let i = 0; i < 6; i++) {
    const response = await fetch(base + "/api/bookser/auth/guest", { method: "POST", headers: { Origin: origin, "Content-Type": "application/json" }, body: "{}" });
    assert.equal(response.status, 200);
  }
  let text = "";
  for (let i = 0; i < 80; i++) {
    text = await (await fetch(`http://127.0.0.1:${metricsPort}/metrics`)).text();
    if (/bookser_data_requests_total\{route="auth\/guest",status="200"\} 6/.test(text)) break;
    await new Promise(r => setTimeout(r, 100));
  }
  assert.match(text, /bookser_data_workers 2/);
  assert.match(text, /bookser_data_requests_total\{route="auth\/guest",status="200"\} 6/);
  child.kill("SIGTERM");
  const [code] = await once(child, "exit");
  assert.equal(code, 0);
  assert.match(output, /"event":"shutdown.begin"/);
  assert.doesNotMatch(output, /guest-[0-9a-f-]{36}/, "no uid in the logs");
});
