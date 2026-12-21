import assert from "node:assert/strict";
import { once } from "node:events";
import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createApp } from "../app.mjs";
import { createStore, openDatabase, RequestError } from "../store.mjs";

const origin = "http://127.0.0.1:4173";
const mirror = "https://readai-4f87b.web.app";
const user = "existing-guest";
const profile = `users/${user}/profiles/saved-profile`;
const session = profile + "/sessions/saved-session";
const bookmark = profile + "/openBooks/saved-story";
const fixture = { currentPage: 3, currentWordIndex: 12, wordsRead: 77, durationMs: 191000, completed: false, pronunciation: { practice: 2 } };

async function fixtureApp(t, extra = {}) {
  const dir = await mkdtemp(join(tmpdir(), "bookser-data-"));
  const file = join(dir, "test.sqlite");
  const db = openDatabase(file);
  const tree = createStore(db);
  tree.commit(user, [], [
    { kind: "set", path: profile, data: { name: "Test reader", totalWords: 77 } },
    { kind: "set", path: session, data: fixture },
    { kind: "set", path: bookmark, data: { sessionId: "saved-session" } },
    { kind: "set", path: "books/saved-story", data: { ownerId: user, isCustom: true, title: "Test story", language: "kk", pages: ["Test passage"] } },
  ]);
  db.close();
  const server = createApp({ file, origin, verifyIdentity: async (token, googleOnly) => {
    if (token === "google-proof") return { uid: "account-with-google", isAnonymous: false };
    if (token === "guest-proof" && !googleOnly) return { uid: user, isAnonymous: true };
    throw new RequestError(401, "unauthenticated");
  }, ...extra });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(async () => { await new Promise(resolve => server.close(resolve)); await rm(dir, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${server.address().port}`;
  function browser() {
    let cookie = "";
    return {
      async post(route, data, headers) {
        const response = await fetch(base + "/api/bookser/" + route, {
          method: "POST", headers: { Origin: origin, "Content-Type": "application/json", Cookie: cookie, ...headers },
          body: JSON.stringify(data),
        });
        const updated = response.headers.get("set-cookie");
        if (updated) { assert.match(updated, /HttpOnly; SameSite=Lax/); cookie = updated.split(";")[0]; }
        return { status: response.status, data: await response.json() };
      },
      async get(route) {
        const response = await fetch(base + route, { headers: { Cookie: cookie } });
        return { status: response.status, data: await response.json() };
      },
    };
  }
  return browser;
}

test("a previous guest opens the same profile, book and bookmark; a separate account cannot read them", async t => {
  const browser = await fixtureApp(t);
  const old = browser(), stranger = browser();
  assert.equal((await old.post("store", { kind: "read", path: session })).status, 401);
  assert.equal((await old.post("auth/exchange", { token: "guest-proof", google: true })).status, 401);
  assert.equal((await old.post("auth/exchange", { token: "guest-proof" })).data.user.uid, user);
  assert.deepEqual((await old.post("store", { kind: "read", path: session })).data.data, fixture);
  assert.equal((await old.post("store", { kind: "read", path: bookmark })).data.data.sessionId, "saved-session");
  assert.equal((await old.post("store", { kind: "read", path: "books/saved-story" })).data.data.title, "Test story");
  assert.deepEqual((await old.get("/internal/speech-session")).data, { uid: user });
  const google = await stranger.post("auth/exchange", { token: "google-proof", google: true });
  assert.deepEqual(google.data.user, { uid: "account-with-google", isAnonymous: false });
  for (const path of [session, bookmark, "books/saved-story"]) assert.equal((await stranger.post("store", { kind: "read", path })).status, 403);
  assert.equal((await stranger.post("auth/select", { uid: user })).status, 403);
  assert.equal((await stranger.post("auth/confirm", { token: "guest-proof" })).status, 401);
  await old.post("auth/logout", {});
  assert.equal((await old.get("/api/bookser/session")).data.user, null);
});

test("a pre-migration browser handoff is bound to the destination tab and can only be redeemed once", async t => {
  const browser = await fixtureApp(t);
  const old = browser(), next = browser(), wrong = browser();
  const verifier = "be".repeat(32);
  const challenge = createHash("sha256").update(verifier).digest("hex");
  assert.equal((await old.post("transfer/issue", { challenge }, { Origin: "https://different.example", Authorization: "Bearer guest-proof" })).status, 403);
  const issued = await old.post("transfer/issue", { challenge }, { Origin: mirror, Authorization: "Bearer guest-proof" });
  assert.equal(issued.status, 200);
  const ticket = issued.data.ticket;
  assert.equal((await wrong.post("transfer/redeem", { ticket, verifier: "cd".repeat(32) })).status, 403);
  assert.equal((await next.post("transfer/redeem", { ticket, verifier })).data.user.uid, user);
  assert.equal((await wrong.post("transfer/redeem", { ticket, verifier })).status, 403);
  assert.deepEqual((await next.post("store", { kind: "read", path: session })).data.data, fixture);
});

test("overlapping saves preserve newer progress and report counters", async t => {
  const browser = await fixtureApp(t);
  const family = browser();
  await family.post("auth/exchange", { token: "guest-proof" });
  const initial = (await family.post("store", { kind: "read", path: session })).data;
  const mark = page => ({ kind: "commit", reads: [{ path: session, revision: initial.revision }], writes: [
    { kind: "update", path: session, data: { currentPage: page, "pronunciation.matched": { __bookserTransform: "increment", amount: 1 } } },
    { kind: "update", path: profile, data: { totalWords: { __bookserTransform: "increment", amount: 3 } } },
  ] });
  assert.equal((await family.post("store", mark(4))).status, 200);
  assert.equal((await family.post("store", mark(2))).status, 409);
  const report = await family.post("store", { kind: "query", query: { path: profile + "/sessions", filters: [{ field: "completed", value: false }] } });
  assert.equal(report.data[0].data.currentPage, 4);
  assert.deepEqual(report.data[0].data.pronunciation, { practice: 2, matched: 1 });
  assert.equal((await family.post("store", { kind: "read", path: profile })).data.data.totalWords, 80);
  const unsafe = JSON.parse('{"kind":"commit","reads":[],"writes":[{"kind":"update","path":"' + session + '","data":{"__proto__.flag":true}}]}');
  assert.equal((await family.post("store", unsafe)).status, 400);
});

test("a closing tab can save the bookmark and report in one request", async t => {
  const browser = await fixtureApp(t);
  const family = browser();
  await family.post("auth/exchange", { token: "guest-proof" });
  const capturedAt = Date.now();
  const reading = { uid: user, profileId: "saved-profile", sessionId: "saved-session", capturedAt, offset: -300,
    data: { currentPage: 4, currentWordIndex: 3, wordsRead: 80, durationMs: 201000, skippedWords: 2, wpm: 24 } };
  assert.equal((await browser().post("checkpoint", reading)).status, 401);
  assert.equal((await family.post("checkpoint", { ...reading, uid: "different-family" })).status, 403);
  assert.equal((await family.post("checkpoint", reading)).status, 200);
  assert.equal((await family.post("checkpoint", { ...reading, capturedAt: capturedAt - 1, data: { ...reading.data, currentPage: 2 } })).status, 200);
  assert.equal((await family.post("checkpoint", reading)).status, 200);
  const saved = (await family.post("store", { kind: "read", path: session })).data.data;
  assert.deepEqual([saved.currentPage, saved.currentWordIndex, saved.wordsRead, saved.skippedWords], [4, 3, 80, 2]);
  assert.deepEqual(Object.values(saved.days)[0], { words: 3, ms: 10000, skipped: 2 });
  assert.equal((await family.post("store", { kind: "read", path: profile })).data.data.totalWords, 80);
});

test("a Telegram parent signs in, re-proves the account for sensitive actions and cannot reuse an old proof", async t => {
  const verifyTelegram = (data, maxAge) => {
    if (data?.hash !== "signed") throw new RequestError(401, "unauthenticated");
    if (data.age > maxAge) throw new RequestError(401, "unauthenticated");
    return { uid: "telegram-" + data.id, isAnonymous: false };
  };
  const browser = await fixtureApp(t, { verifyTelegram });
  const parent = browser();
  assert.equal((await parent.post("auth/telegram", { telegram: { id: 7, hash: "forged", age: 1 } })).status, 401);
  const login = await parent.post("auth/telegram", { telegram: { id: 7, hash: "signed", age: 3600 } });
  assert.deepEqual(login.data.user, { uid: "telegram-7", isAnonymous: false });
  assert.equal((await parent.post("auth/confirm", { telegram: { id: 7, hash: "signed", age: 3600 } })).status, 401);
  assert.equal((await parent.post("auth/confirm", { telegram: { id: 8, hash: "signed", age: 5 } })).status, 401);
  assert.deepEqual((await parent.post("auth/confirm", { telegram: { id: 7, hash: "signed", age: 5 } })).data, { ok: true });
});

test("a family writes only its own child's leaderboard row", async t => {
  const dir = await mkdtemp(join(tmpdir(), "bookser-data-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const db = openDatabase(join(dir, "store.sqlite"));
  const tree = createStore(db);
  tree.commit(user, [], [{ kind: "set", path: profile, data: { name: "Test reader" } }]);
  const row = { name: "Test reader", avatar: "av:fox", coins: 10 };
  tree.commit(user, [], [{ kind: "set", path: "leaderboard/saved-profile", data: row }]);
  const visible = tree.document("other-family", "leaderboard/saved-profile").data;
  assert.equal(visible.coins, 10);
  assert.match(visible.name, /^Bookser · [0-9]{5}$/);
  assert.notEqual(visible.avatar, row.avatar);
  assert.deepEqual(tree.collection("other-family", {path:"leaderboard"})[0].data,visible);
  assert.equal(tree.collection("other-family", {path:"leaderboard",filters:[{field:"name",value:row.name}]}).length,0);
  assert.equal(tree.collection(user, {path:"leaderboard"})[0].data.name,row.name);
  assert.throws(() => tree.commit("other-family", [], [{ kind: "set", path: "leaderboard/saved-profile", data: { ...row, name: "Hacked" } }]),
    error => error.status === 403);
  assert.throws(() => tree.commit("other-family", [], [{ kind: "delete", path: "leaderboard/saved-profile" }]), error => error.status === 403);
  assert.throws(() => tree.commit(user, [], [{ kind: "set", path: "leaderboard/unknown-profile", data: row }]), error => error.status === 403);
  assert.equal(tree.document(user, "leaderboard/saved-profile").data.name, "Test reader");
  db.close();
});
