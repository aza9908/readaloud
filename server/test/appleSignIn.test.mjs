import assert from "node:assert/strict";
import { ServerResponse } from "node:http";
import { Readable } from "node:stream";
import test from "node:test";
import { createApp, firebaseIdentity } from "../app.mjs";

const iphone = "capacitor://localhost";
const family = { uid: "apple-family", isAnonymous: false };
const signIn = { token: "firebase-apple", google: true, account: true };

function fixture(t) {
  // Only the Firebase Admin token verifier is stubbed. Apple may omit email and name on later logins.
  const apple = { uid: family.uid, auth_time: Math.floor(Date.now() / 1000),
    firebase: { sign_in_provider: "apple.com" } };
  const claims = new Map([
    [signIn.token, apple],
    ["other-family", { ...apple, uid: "other-family" }],
    ["old-login", { ...apple, auth_time: apple.auth_time - 600 }],
    ["anonymous", { ...apple, firebase: { sign_in_provider: "anonymous", identities: { "apple.com": ["linked"] } } }],
  ]);
  const verifyIdentity = firebaseIdentity({
    async verifyIdToken(token) {
      if (!claims.has(token)) throw Object.assign(new Error("Invalid token"), { code: "auth/invalid-id-token" });
      return claims.get(token);
    },
  });
  const server = createApp({ file: ":memory:", verifyIdentity });
  t.after(() => server.emit("close"));

  // Run the real request handler and SQLite sessions in process, without opening a network port.
  const [handle] = server.listeners("request");
  return async (route, body, bearer, origin = iphone) => {
    const req = Object.assign(Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []), {
      url: "/api/bookser/" + route, method: body ? "POST" : "GET",
      headers: { origin, "content-type": "application/json", ...(bearer && { authorization: "Bearer " + bearer }) },
    });
    const res = new ServerResponse(req);
    let data;
    res.end = value => { data = JSON.parse(value); res.emit("close"); };
    await handle(req, res);
    return { status: res.statusCode, headers: res.getHeaders(), data };
  };
}

test("an iPhone exchanges a Firebase Apple login without email for a usable parent session", async t => {
  const call = fixture(t);
  const login = await call("auth/exchange", signIn);
  assert.equal(login.status, 200);
  assert.equal(login.headers["access-control-allow-origin"], iphone);
  assert.equal(login.headers["set-cookie"], undefined);
  assert.deepEqual(login.data.user, family);
  const bearer = login.data.token;
  assert.match(bearer, /^[a-f0-9]{64}$/);
  assert.deepEqual((await call("session", undefined, bearer)).data, { user: family, families: [family] });
  assert.equal((await call("store", { kind: "read", path: "users/" + family.uid }, bearer)).status, 200);
  assert.deepEqual((await call("auth/confirm", { token: signIn.token }, bearer)).data, { ok: true });
});

test("connecting Apple rotates the iPhone key and retains the guest library", async t => {
  const call = fixture(t);
  const guest = (await call("auth/guest", {})).data;
  const login = (await call("auth/exchange", signIn, guest.token)).data;
  assert.notEqual(login.token, guest.token);
  assert.equal((await call("session", undefined, guest.token)).data.user, null);
  assert.deepEqual((await call("session", undefined, login.token)).data, { user: family, families: [guest.user, family] });
  assert.deepEqual((await call("auth/select", { uid: guest.user.uid }, login.token)).data.user, guest.user);
});

test("iPhone login and confirmation require a fresh verified account and confirmation checks the active family", async t => {
  const call = fixture(t);
  assert.equal((await call("auth/exchange", signIn, undefined, "https://elsewhere.example")).status, 403);
  const bearer = (await call("auth/exchange", signIn)).data.token;
  for (const token of ["raw-apple-token", "old-login", "anonymous"]) {
    const failed = await call("auth/exchange", { ...signIn, token }, bearer);
    assert.equal(failed.status, 401);
    assert.equal(failed.data.token, undefined);
    assert.equal((await call("auth/confirm", { token }, bearer)).status, 401);
  }
  assert.equal((await call("auth/confirm", { token: "other-family" }, bearer)).status, 401);
  assert.deepEqual((await call("session", undefined, bearer)).data.user, family);
});
