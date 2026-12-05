import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createApp } from "../app.mjs";
import { createStore, openDatabase, RequestError } from "../store.mjs";

const web = "http://127.0.0.1:4173";
const iphone = "capacitor://localhost";
const year = 365 * 86400000;
const subscribed = () => ({
  entitlements: { bookser_pro: { expires_date: new Date(Date.now() + year).toISOString(), product_identifier: "yearly" } },
  subscriptions: { yearly: { store: "app_store", is_sandbox: true } },
});

async function start(t, billing) {
  const dir = await mkdtemp(join(tmpdir(), "bookser-iphone-"));
  const file = join(dir, "test.sqlite");
  const server = createApp({ file, origin: web, billing, verifyIdentity: async (token, googleOnly) => {
    if (token === "google-proof") return { uid: "google-family", isAnonymous: false };
    if (token === "other-google") return { uid: "other-family", isAnonymous: false };
    if (token === "guest-proof" && !googleOnly) return { uid: "old-guest", isAnonymous: true };
    throw new RequestError(401, "unauthenticated");
  } });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(async () => { await new Promise(resolve => server.close(resolve)); await rm(dir, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${server.address().port}`;
  async function request(route, { method = "POST", headers = {}, data } = {}) {
    const response = await fetch(base + (route.startsWith("/") ? route : "/api/bookser/" + route), {
      method, headers: { ...(data && { "Content-Type": "application/json" }), ...headers }, body: data && JSON.stringify(data),
    });
    return { status: response.status, headers: response.headers, data: await response.json().catch(() => null) };
  }
  function phone() {
    const self = {
      token: null,
      async call(route, data, origin = iphone) {
        const result = await request(route, { method: data ? "POST" : "GET", data,
          headers: { Origin: origin, ...(self.token && { Authorization: "Bearer " + self.token }) } });
        if (result.data?.token !== undefined) self.token = result.data.token || null;
        return result;
      },
    };
    return self;
  }
  function browser() {
    let cookie = "";
    return async (route, data) => {
      const result = await request(route, { data, headers: { Origin: web, Cookie: cookie } });
      const updated = result.headers.get("set-cookie");
      if (updated) cookie = updated.split(";")[0];
      return result;
    };
  }
  return { file, request, phone, browser };
}

const read = path => ({ kind: "read", path });
const set = (path, data) => ({ kind: "set", path, data });

test("the iPhone app signs in with a bearer key and never a cookie", async t => {
  const { request, phone } = await start(t);
  const preflight = await request("session", { method: "OPTIONS", headers: { Origin: iphone } });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("access-control-allow-origin"), iphone);
  assert.equal(preflight.headers.get("access-control-allow-credentials"), null);
  const app = phone();
  assert.equal((await app.call("session")).data.user, null);
  assert.equal((await app.call("store", read("users/anyone"))).status, 401);
  const guest = await app.call("auth/guest", {});
  assert.equal(guest.headers.get("set-cookie"), null);
  assert.match(app.token, /^[a-f0-9]{64}$/);
  const uid = guest.data.user.uid;
  assert.equal((await app.call("session")).data.user.uid, uid);
  assert.equal((await app.call("store", { kind: "commit", reads: [], writes: [set(`users/${uid}`, { parentPinHash: "a".repeat(64) })] })).status, 200);
  assert.deepEqual((await request("/internal/speech-session", { method: "GET", headers: { Authorization: "Bearer " + app.token } })).data, { uid });
  // Neither the key on another origin nor the key as a cookie opens a session.
  assert.equal((await app.call("store", read(`users/${uid}`), "https://elsewhere.example")).status, 403);
  assert.equal((await app.call("store", read(`users/${uid}`), web)).status, 401);
  const asCookie = await request("store", { data: read(`users/${uid}`), headers: { Origin: iphone, Cookie: "bookser-test=" + app.token } });
  assert.equal(asCookie.status, 401);
  await app.call("auth/logout", {});
  assert.equal(app.token, null);
});

test("a browser session never reveals its key", async t => {
  const { browser } = await start(t);
  const page = browser();
  assert.equal((await page("auth/guest", {})).data.token, undefined);
});

test("deleting an account erases that family and nothing else", async t => {
  const { file, phone, browser, request } = await start(t, { subscriber: async () => subscribed(), webhookAuth: "hook" });
  const app = phone(), other = phone();
  const uid = (await app.call("auth/guest", {})).data.user.uid;
  const neighbor = (await other.call("auth/guest", {})).data.user.uid;
  const book = owner => ({ ownerId: owner, isCustom: true, title: "Story", language: "ru", pages: ["Text"] });
  const profile = `users/${uid}/profiles/child`;
  const writes = [set(`users/${uid}`, { parentPinHash: "a".repeat(64) }), set(profile, { name: "Аня" }), set(profile + "/sessions/one", { wordsRead: 3 }),
    set(profile + "/openBooks/story", { sessionId: "one" }), set(`users/${uid}/rewards/prize`, { title: "Prize" }),
    set("books/mine", book(uid)), set("leaderboard/child", { name: "Аня", coins: 5 }),
    set("matches/shared", { players: [{ profileId: "child", name: "Аня", avatar: "fox" }, { profileId: "friend", name: "Боря", avatar: "bear" }] })];
  assert.equal((await app.call("store", { kind: "commit", reads: [], writes })).status, 200);
  await other.call("store", { kind: "commit", reads: [], writes: [set(`users/${neighbor}/profiles/friend`, { name: "Боря" }),
    set("books/theirs", book(neighbor)), set("leaderboard/friend", { name: "Боря", coins: 2 })] });
  assert.equal((await app.call("subscription/sync", {})).data.record.active, true);

  assert.equal((await app.call("account/delete", { uid: neighbor })).status, 409);
  assert.equal((await phone().call("account/delete", { uid })).status, 401);
  const deleted = await app.call("account/delete", { uid });
  assert.equal(deleted.status, 200);
  assert.equal(deleted.data.user, null);
  assert.equal(app.token, null);

  const db = openDatabase(file);
  t.after(() => db.close());
  assert.equal(db.prepare("SELECT count(*) AS n FROM documents WHERE owner=? OR path LIKE ?").get(uid, `%${uid}%`).n, 0);
  assert.equal(db.prepare("SELECT count(*) AS n FROM documents WHERE body LIKE '%Аня%'").get().n, 0);
  for (const table of ["browser_families", "subscriptions"]) assert.equal(db.prepare(`SELECT count(*) AS n FROM ${table} WHERE uid=?`).get(uid).n, 0);
  const match = createStore(db).document(neighbor, "matches/shared").data;
  assert.deepEqual(match.players.map(player => player.name), ["Игрок", "Боря"]);
  for (const path of [`users/${neighbor}/profiles/friend`, "books/theirs", "leaderboard/friend"]) {
    assert.notEqual((await other.call("store", read(path))).data.data, null);
  }
  // Apple keeps renewing the subscription. The event must not bring the family back.
  const event = await request("revenuecat", { data: { event: { type: "RENEWAL", app_user_id: uid } }, headers: { Authorization: "hook" } });
  assert.equal(event.status, 200);
  assert.equal(db.prepare("SELECT count(*) AS n FROM subscriptions WHERE uid=?").get(uid).n, 0);

  // A Google family proves its identity again. Other families in the browser stay signed in.
  const page = browser();
  await page("auth/exchange", { token: "guest-proof" });
  await page("auth/exchange", { token: "google-proof", google: true });
  for (const token of [undefined, "guest-proof", "other-google"]) {
    assert.equal((await page("account/delete", { uid: "google-family", token })).status, 401);
  }
  const rest = await page("account/delete", { uid: "google-family", token: "google-proof" });
  assert.deepEqual(rest.data, { user: { uid: "old-guest", isAnonymous: true }, families: [{ uid: "old-guest", isAnonymous: true }] });
  assert.equal((await page("store", read("users/old-guest"))).status, 200);
});

test("subscription status comes from RevenueCat and only its webhook can push it", async t => {
  let calls = 0;
  let state = subscribed();
  const { request, phone } = await start(t, { subscriber: async () => { calls++; return state; }, webhookAuth: "hook" });
  const app = phone();
  const uid = (await app.call("auth/guest", {})).data.user.uid;
  assert.equal((await app.call("subscription", {})).data.record, null);
  const push = (type, headers, extra = {}) => request("revenuecat", { data: { event: { type, app_user_id: uid, ...extra } }, headers });
  assert.equal((await push("INITIAL_PURCHASE", { Authorization: "wrong" })).status, 401);
  assert.equal((await push("INITIAL_PURCHASE", {})).status, 401);
  assert.equal((await push("INITIAL_PURCHASE", { Authorization: "hook", Origin: iphone })).status, 404);
  assert.equal((await push("TEST", { Authorization: "hook" })).status, 200);
  assert.equal(calls, 0);
  assert.equal((await push("INITIAL_PURCHASE", { Authorization: "hook" }, { aliases: ["$RCAnonymousID:1", "unknown-family"] })).status, 200);
  assert.equal(calls, 1);
  assert.equal((await app.call("subscription", {})).data.record.productId, "yearly");
  await app.call("subscription/sync", {});
  assert.equal(calls, 1, "a fresh copy is not requested again");
  state = { entitlements: {} };
  await push("EXPIRATION", { Authorization: "hook" });
  assert.equal((await app.call("subscription", {})).data.record.active, false);
  // The store has no path to this record.
  assert.equal((await app.call("store", { kind: "commit", reads: [], writes: [set("subscriptions/" + uid, { active: true })] })).status, 400);
});

test("the server works without RevenueCat secrets", async t => {
  const { request, phone } = await start(t);
  const app = phone();
  await app.call("auth/guest", {});
  assert.equal((await app.call("subscription", {})).data.record, null);
  assert.equal((await app.call("subscription/sync", {})).status, 503);
  assert.equal((await request("revenuecat", { data: { event: { type: "TEST" } }, headers: { Authorization: "" } })).status, 503);
});
