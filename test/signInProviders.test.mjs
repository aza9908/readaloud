// Google / Apple sign-in errors reach the parent as sentences in three languages, never as raw Firebase codes.
import assert from "node:assert/strict";
import { test } from "node:test";
import { AUTH_ERRORS, providerProblem } from "../src/lib/accessCopy.ts";

test("a provider that is not switched on is named, a cancel says nothing", () => {
  assert.equal(providerProblem("auth/operation-not-allowed", "apple"), "appleDisabled");
  assert.equal(providerProblem("auth/invalid-oauth-client-id", "apple"), "appleDisabled");
  assert.equal(providerProblem("auth/operation-not-allowed", "google"), "disabled");
  assert.equal(providerProblem("auth/unauthorized-domain", "google"), "domain");
  assert.equal(providerProblem("auth/network-request-failed", "apple"), "network");
  assert.equal(providerProblem("auth/popup-closed-by-user", "google"), null);
  assert.equal(providerProblem("auth/redirect-cancelled-by-user", "apple"), null);
  assert.equal(providerProblem("auth/internal-error", "apple"), "apple");
});

test("every sign-in sentence exists in Russian, Kazakh and English and hides Firebase", () => {
  for (const [key, copy] of Object.entries(AUTH_ERRORS)) for (const language of ["ru", "kk", "en"]) {
    assert.ok(copy[language]?.length > 10, `${key}.${language}`);
    assert.doesNotMatch(copy[language], /firebase|auth\//i, `${key}.${language}`);
  }
});

test("a blocked popup explains how to retry without leaving Bookser", () => {
  for (const code of ["auth/popup-blocked", "auth/operation-not-supported-in-this-environment"]) {
    for (const provider of ["google", "apple"]) assert.equal(providerProblem(code, provider), "popup");
  }
});

// Exercise the actual hooks and native bridge without a network, Apple ID, or Firebase account.
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { transform } from "esbuild";

const compiled = await Promise.all(["lib/parentSignIn", "hooks/useAppleSignIn"].map(async path =>
  (await transform(readFileSync(new URL("../src/" + path + ".ts", import.meta.url), "utf8"), {
    loader: "ts", format: "cjs", supported: { "dynamic-import": false },
    define: { "import.meta.env": JSON.stringify({ VITE_FIREBASE_AUTH_DOMAIN: "fixture.firebaseapp.com", VITE_FIREBASE_API_KEY: "fixture" }) },
  })).code));

function providers({ native = false, flag, authUri, credential } = {}) {
  const calls = [];
  let available;
  const deps = {
    "./platform": { isNativeApp: native }, "@/lib/platform": { isNativeApp: native },
    "@/lib/appAddress": { bookserOrigin: "https://bookser.example" },
    react: { useState(v) { available = v; return [v, value => { available = value; }]; }, useEffect: fn => fn() },
    "@capacitor-firebase/authentication": { FirebaseAuthentication: {
      signInWithApple: async options => { calls.push({ ...options, scopes: [...options.scopes] }); return { credential }; },
    } },
    "firebase/auth": {
      OAuthProvider: class {
        constructor(name) { assert.equal(name, "apple.com"); }
        credential(value) { return { ...value }; }
      },
      signInWithCredential: async (auth, proof) => { calls.push(proof); return { user: auth }; },
    },
  };
  function load(code) {
    const module = { exports: {} };
    runInNewContext(code, {
      module, require: name => deps[name], location: { origin: "https://bookser.example" },
      AbortController, URL, setTimeout, clearTimeout, navigator: { userAgent: "iPhone" },
      async fetch(_, options) {
        calls.push({ body: JSON.parse(options.body), credentials: options.credentials });
        return { ok: !!authUri, json: async () => ({ authUri }) };
      },
    });
    return module.exports;
  }
  const flow = load(compiled[0]);
  deps["@/lib/parentSignIn"] = { ...flow, appleWebFlag: flag };
  const { useAppleSignIn } = load(compiled[1]);
  return { calls, flow, useAppleSignIn, available: () => available };
}

test("iPhone opens Apple before Google and passes its exact raw nonce to Firebase", async () => {
  const f = providers({ native: true, credential: { idToken: "id", nonce: "raw" } });
  f.useAppleSignIn();
  assert.equal(f.available(), true);
  assert.deepEqual([...f.flow.providerOrder()], ["apple", "google"]);
  await f.flow.firebaseSignIn("auth", "apple");
  assert.deepEqual(f.calls, [{ skipNativeAuth: true, scopes: ["email", "name"] }, { idToken: "id", rawNonce: "raw" }]);
  for (const credential of [{ idToken: "id" }, { nonce: "raw" }]) {
    const broken = providers({ native: true, credential });
    await assert.rejects(broken.flow.firebaseSignIn("auth", "apple"), { code: "auth/no-credential" });
    assert.equal(broken.calls.length, 1);
  }
});

test("Apple web readiness requires an actual Services ID and the configured return URL", async () => {
  const callback = "https://fixture.firebaseapp.com/__/auth/handler";
  const good = "https://appleid.apple.com/auth/authorize?client_id=kz.bookser.web&redirect_uri=" + encodeURIComponent(callback);
  for (const authUri of [undefined, "broken", good.replace(".web", ".app"), good.replace("fixture", "other"),
    good.replace("apple.com", "apple.com.invalid"), good]) {
    const f = providers({ authUri });
    f.useAppleSignIn(); f.useAppleSignIn();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(f.available(), authUri === good);
    assert.deepEqual(f.calls, [{
      body: { providerId: "apple.com", continueUri: callback, oauthScope: "name email" }, credentials: "omit",
    }]);
  }
  const disabled = providers({ authUri: good, flag: "0" });
  disabled.useAppleSignIn();
  assert.equal(disabled.calls.length, 0);
  assert.equal(disabled.available(), false);
});
