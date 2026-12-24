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

const compiled = await Promise.all(["lib/parentSignIn", "hooks/useAppleSignIn", "lib/webIdentity", "lib/accountDeletion"].map(async path =>
  (await transform(readFileSync(new URL("../src/" + path + ".ts", import.meta.url), "utf8"), {
    loader: "ts", format: "cjs", supported: { "dynamic-import": false },
    define: { "import.meta.env": JSON.stringify({ VITE_TELEGRAM_BOT_ID: "123", VITE_FIREBASE_AUTH_DOMAIN: "bookser.example", VITE_FIREBASE_API_KEY: "fixture", VITE_GOOGLE_WEB_CLIENT_ID: "test.apps.googleusercontent.com" }) },
  })).code));

function providers({ native = false, flag, authUri, credential, google, apple, document, window, firebase, onSheet } = {}) {
  const calls = [];
  let available;
  const deps = {
    "./platform": { isNativeApp: native }, "@/lib/platform": { isNativeApp: native },
    "./appAddress": { bookserOrigin: "https://bookser.example" },
    "@/lib/appAddress": { bookserOrigin: "https://bookser.example" },
    "./firebase": { googleSignInAuth: () => "helper" },
    react: { useState(v) { available = v; return [v, value => { available = value; }]; }, useEffect: fn => fn() },
    "@capacitor-firebase/authentication": { FirebaseAuthentication: {
      signInWithApple: async options => { calls.push({ ...options, scopes: [...options.scopes] }); return { credential: onSheet ? onSheet("apple") : credential }; },
      signInWithGoogle: async options => { calls.push({ ...options }); return { credential: onSheet ? onSheet("google") : credential }; },
    } },
    "firebase/auth": firebase ?? {
      GoogleAuthProvider: class {
        static credential(id, access) { return { id, access }; }
        setCustomParameters() {}
      },
      signOut: async value => { calls.push("out:" + value); },
      OAuthProvider: class {
        constructor(name) { assert.equal(name, "apple.com"); }
        addScope() {}
        setCustomParameters() {}
        credential(value) { return { ...value }; }
      },
      signInWithCredential: async (auth, proof) => { calls.push(proof); return { user: { uid: auth, getIdToken: async () => "firebase-proof" } }; },
    },
  };
  function load(code) {
    const module = { exports: {} };
    runInNewContext(code, {
      module, require: name => deps[name], location: { origin: "https://bookser.example" },
      crypto, TextEncoder, window, document: document ?? {documentElement:{lang:"ru"}}, google, AppleID: { auth: apple },
      AbortController, URL, setTimeout, clearTimeout, navigator: { userAgent: "iPhone" },
      async fetch(_, options) {
        calls.push({ body: JSON.parse(options.body), credentials: options.credentials });
        return { ok: !!authUri, json: async () => ({ authUri }) };
      },
    });
    return module.exports;
  }
  const identity = deps["./webIdentity"] = deps["@/lib/webIdentity"] = load(compiled[2]);
  const flow = load(compiled[0]);
  deps["@/lib/parentSignIn"] = { ...flow, appleWebFlag: flag };
  const { useAppleSignIn } = load(compiled[1]);
  return { calls, flow, identity, useAppleSignIn, available: () => available };
}

test("iPhone opens Apple before Google and passes its exact raw nonce to Firebase", async () => {
  const f = providers({ native: true, credential: { idToken: "id", nonce: "raw" } });
  f.useAppleSignIn();
  assert.equal(f.available(), true);
  assert.deepEqual([...f.flow.providerOrder()], ["apple", "google"]);
  await f.flow.firebaseSignIn("auth", "apple");
  assert.deepEqual(f.calls, [{ skipNativeAuth: true, scopes: ["email", "name"] }, { idToken: "id", rawNonce: "raw" }]);
  for (const credential of [{ idToken: "id" }, { nonce: "raw" }, { idToken: "id", nonce: "raw", providerId: "google.com" }]) {
    const broken = providers({ native: true, credential });
    await assert.rejects(broken.flow.firebaseSignIn("auth", "apple"), { code: "auth/no-credential" });
    assert.equal(broken.calls.length, 1);
  }
});

test("Apple web readiness requires an actual Services ID and the configured return URL", async () => {
  const callback = "https://bookser.example/__/auth/handler";
  const good = "https://appleid.apple.com/auth/authorize?client_id=kz.bookser.web&redirect_uri=" + encodeURIComponent(callback);
  for (const authUri of [undefined, "broken", good.replace(".web", ".app"), good.replace("bookser.example", "other"),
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

test("GIS asks for identity scopes only, authenticates through Firebase once, and works for a fresh proof", async () => {
  const requests = [];
  const google = { accounts: { oauth2: { initTokenClient(options) {
    requests.push(options);
    return { requestAccessToken() { options.callback({ access_token: "access" }); } };
  } } } };
  const f = providers({ google });
  const signIn = f.flow.firebaseSignIn("auth", "google");
  assert.equal(requests.length, 1, "the provider opens during click activation");
  await signIn;
  const { token, done } = await f.flow.firebaseProof("google");
  assert.equal(token, "firebase-proof");
  done();
  assert.equal(requests.length, 2);
  for (const req of requests) {
    assert.equal(req.client_id, "test.apps.googleusercontent.com");
    assert.equal(req.scope, "openid email profile");
    assert.equal(req.prompt, "select_account");
    assert.equal(req.include_granted_scopes, false);
  }
  assert.deepEqual(f.calls, [{ id: null, access: "access" }, { id: null, access: "access" }, "out:helper"]);
});

test("closed, blocked and denied Google sign-ins never authenticate the family", async () => {
  for (const [kind, error] of [
    ["popup_closed", "popup-closed-by-user"], ["popup_failed_to_open", "popup-blocked"],
    ["access_denied", "user-cancelled"], ["no_token", "no-credential"],
  ]) {
    const f = providers({ google: { accounts: { oauth2: { initTokenClient(options) {
      return { requestAccessToken() {
        if (kind.startsWith("popup")) options.error_callback({ type:kind });
        else options.callback({ error: kind });
        options.callback({ access_token: "late" });
      } };
    } } } } });
    await assert.rejects(f.flow.firebaseSignIn("auth", "google"), { code:"auth/" + error });
    assert.equal(f.calls.length, 0);
  }
});

test("failed GIS script loads are deduplicated and retryable", async () => {
  let scripts = 0;
  const f = providers({ document: {
    createElement: () => ({ remove() {} }),
    head: { append(script) {
      assert.equal(script.src, "https://accounts.google.com/gsi/client");
      scripts++;
      queueMicrotask(() => script.onerror());
    } },
  } });
  f.identity.prepareGoogle();
  f.identity.prepareGoogle();
  await assert.rejects(f.flow.firebaseSignIn("auth", "google"), { code: "auth/network-request-failed" });
  assert.equal(scripts, 1);
  await assert.rejects(f.flow.firebaseSignIn("auth", "google"), { code: "auth/network-request-failed" });
  assert.equal(scripts, 2);
});

test("Apple web validates state and supplies the unhashed nonce only to Firebase", async () => {
  const callback = "https://bookser.example/__/auth/handler";
  const authUri = "https://appleid.apple.com/auth/authorize?client_id=kz.bookser.web&redirect_uri=" + encodeURIComponent(callback);
  const requests = [];
  let wrongState = false;
  const apple = {
    init(options) { requests.push(options); },
    async signIn() { return { authorization: { state: wrongState ? "old" : requests.at(-1).state, id_token:"signed" } }; },
  };
  const f = providers({ authUri, apple });
  await f.flow.firebaseSignIn("auth", "apple");
  assert.equal(f.calls[1].idToken, "signed");
  const nonce = Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(f.calls[1].rawNonce))).toString("hex");
  assert.equal(requests[0].nonce,nonce);
  assert.equal(requests[0].usePopup,true);
  assert.equal(requests[0].clientId,"kz.bookser.web");
  assert.equal(requests[0].redirectURI,callback);
  wrongState = true;
  await assert.rejects(f.flow.firebaseSignIn("auth", "apple"), { code:"auth/no-credential" });
  assert.notEqual(requests[0].nonce,requests[1].nonce);
  assert.notEqual(requests[0].state,requests[1].state);
  assert.equal(f.calls.length,2);
});

test("iOS reauthentication always uses a new native proof and clears the temporary user", async () => {
  let attempt = 0;
  const f = providers({ native: true, onSheet: provider => {
    attempt++;
    return { idToken: provider + attempt, providerId: provider + ".com", nonce: "nonce" + attempt, accessToken: "opaque" };
  } });
  for (const name of ["apple", "apple", "google"]) {
    const result = await f.flow.firebaseProof(name);
    assert.equal(result.token, "firebase-proof");
    result.done();
  }
  assert.deepEqual(f.calls, [
    { skipNativeAuth:true, scopes:["email", "name"] }, { idToken:"apple1",rawNonce:"nonce1" }, "out:helper",
    { skipNativeAuth:true, scopes:["email", "name"] }, { idToken:"apple2",rawNonce:"nonce2" }, "out:helper",
    { skipNativeAuth:true }, { id:"google3",access:"opaque" }, "out:helper",
  ]);
});

function deletion({ ios = true, provider = "apple", uid = "parent", fail = "", code = "apple-code" } = {}) {
  const calls = [];
  const step = name => { calls.push(name); if (name === fail) throw new Error(name); };
  const user = { uid, getIdToken: async () => "firebase-proof" };
  const auth = { currentUser: user };
  const proof = input => {
    assert.deepEqual({ ...input }, { token: "firebase-proof" }, "only the Firebase proof goes to Bookser");
  };
  const deps = {
    "./platform": { isIOSApp: ios, isNativeApp: ios },
    "./firebase": { googleSignInAuth: () => auth },
    "./webIdentity": { directWebSignIn: !ios, accountChoice: work => work },
    "@capacitor-firebase/authentication": { FirebaseAuthentication: {
      signInWithApple: async options => {
        assert.equal(options.skipNativeAuth, false);
        step("apple");
        return { user, credential: { providerId: "apple.com", authorizationCode: code, idToken: "never-revoke-id" } };
      },
      getCurrentUser: async () => ({ user: fail === "switched" && calls.includes("confirm") ? { uid: "other" } : user }),
      getIdToken: async () => ({ token: "firebase-proof" }),
      revokeAccessToken: async ({ token }) => { assert.equal(token, "apple-code"); step("revoke"); },
      deleteUser: async () => step("identity"),
      signOut: async () => step("out"),
      signInWithGoogle: async () => ({ credential: { idToken: "google-id" } }),
    } },
    "firebase/auth": {
      GoogleAuthProvider: class { setCustomParameters() {} static credential() { return {}; } },
      OAuthProvider: class {
        addScope() {} setCustomParameters() {}
        static credentialFromResult() { return { accessToken: code }; }
      },
      signInWithPopup: async () => { step("web"); return { user, providerId: "apple.com" }; },
      signInWithCredential: async () => { step("google"); return { user }; },
      revokeAccessToken: async (helper, token) => { assert.equal(helper, auth); assert.equal(token, "web-access"); step("revoke"); },
      deleteUser: async target => { assert.equal(target, user); step("identity"); },
      signOut: async () => step("out"),
    },
    "./billing": { SUBSCRIPTION_CACHE_KEY: "cache" },
    "./localData": { LOCAL_DATA: true, localRequest: async (path, body) => {
      assert.equal(path, "auth/confirm"); proof(body); step("confirm");
    } },
    "@/hooks/useLocalAuth": { finishAccountDeletion: async (target, body) => {
      assert.equal(target, "parent"); if (body) proof(body); step("family");
    } },
  };
  function load(code) {
    const module = { exports: {} };
    runInNewContext(code, {
      module, require: name => deps[name], document: { documentElement: { lang: "ru" } },
      localStorage: { getItem: () => provider, removeItem: () => step("cache") },
    });
    return module.exports;
  }
  deps["./parentSignIn"] = load(compiled[0]);
  const { deleteAccount, IncompleteAccountDeletion } = load(compiled[3]);
  return { calls, run: () => deleteAccount({ uid: "parent", isAnonymous: provider === "guest" }), IncompleteAccountDeletion };
}

test("deletion revokes only the fresh Apple grant on the correct platform before erasing this family", async () => {
  for (const [options, expected] of [
    [{}, ["apple", "confirm", "revoke", "family", "cache", "identity", "out"]],
    [{ ios: false, code: "web-access" }, ["web", "confirm", "revoke", "family", "cache", "identity", "out"]],
    [{ provider: "google" }, ["google", "family", "cache", "identity", "out"]],
    [{ provider: "guest" }, ["family", "cache"]],
  ]) {
    const f = deletion(options);
    await f.run();
    assert.deepEqual(f.calls, expected);
  }
});

test("cancelled, mismatched and stale proofs never erase another account or revoke its grant", async () => {
  for (const options of [{ fail: "apple" }, { code: "" }, { ios: false, code: "" }, { uid: "other" },
    { provider: "google", uid: "other" }, { fail: "switched" }, { fail: "confirm" }]) {
    const f = deletion(options);
    await assert.rejects(f.run());
    assert.equal(f.calls.some(step => ["family", "cache", "identity", "revoke"].includes(step)), false);
    if (options.fail !== "apple") assert.equal(f.calls.at(-1), "out");
  }
});

test("Apple, server and Firebase failures are reported separately and temporary identities are cleared", async () => {
  for (const fail of ["revoke", "family", "identity"]) {
    const f = deletion({ fail });
    await assert.rejects(f.run(), fail === "identity" ? f.IncompleteAccountDeletion : { message: fail });
    assert.equal(f.calls.at(-1), "out");
    assert.equal(f.calls.includes("identity"), fail === "identity");
    assert.equal(f.calls.includes("family"), fail !== "revoke");
  }
});

// The production Firebase SDK is exercised with fake identity responses. The
// fetch shim goes in before the first require because the Node SDK caches it.
import { createRequire } from "node:module";
const nodeRequire = createRequire(import.meta.url);
test("iPhone credentials use the Firebase IDP API and preserve the raw nonce through the SDK", async () => {
  const original = globalThis.fetch;
  const requests = [];
  globalThis.fetch = async (url, options) => {
    const { origin, pathname } = new URL(url);
    assert.equal(origin, "https://identitytoolkit.googleapis.com");
    if (pathname === "/v1/accounts:lookup") return Response.json({ users:[{ localId: "parent" }] });
    assert.equal(pathname, "/v1/accounts:signInWithIdp");
    requests.push(Object.fromEntries(new URLSearchParams(JSON.parse(options.body).postBody)));
    return Response.json({ localId:"parent", idToken:"firebase-proof", refreshToken:"refresh", expiresIn:"3600" });
  };
  try {
    const { initializeApp, deleteApp } = nodeRequire("firebase/app");
    const firebase = nodeRequire("firebase/auth");
    const app = initializeApp({ projectId:"fixture", apiKey:"test", authDomain:"bookser.example" }, "native-test");
    try {
      const auth = firebase.initializeAuth(app, { persistence: firebase.inMemoryPersistence });
      const f = providers({ native:true, firebase, onSheet: name => name === "apple"
        ? { providerId: "apple.com", idToken:"from-apple", nonce:"apple-nonce", authorizationCode:"private-code" }
        : { providerId: "google.com", idToken:"from-google", accessToken:"google-token" } });
      for (const name of ["apple","google"]) {
        const result = await f.flow.firebaseSignIn(auth, name);
        assert.equal(result.user.uid,"parent");
        assert.equal(await result.user.getIdToken(),"firebase-proof");
        await firebase.signOut(auth);
      }
      assert.deepEqual(requests, [
        { id_token: "from-apple", providerId:"apple.com", nonce:"apple-nonce" },
        { id_token: "from-google", access_token:"google-token", providerId:"google.com" },
      ]);
    } finally { await deleteApp(app); }
  } finally { globalThis.fetch = original; }
});

import { renderToStaticMarkup } from "react-dom/server";
import { createElement, useEffect } from "react";
import { PROFILE_COPY } from "../src/lib/profileCopy.ts";
import { FREE_COPY } from "../src/lib/freeReading.ts";
import { CLASS_ENTRY } from "../src/lib/classEntry.ts";
import { GUIDE_SETTINGS_COPY } from "../src/lib/readerCopy.ts";
import { LANGUAGES } from "../src/lib/types.ts";

test("fallback account landing retains intro and provider order for deep links and web", async () => {
  const [buttons, welcome] = await Promise.all(["components/ProviderButtons", "pages/LandingPage"].map(async path =>
    (await transform(readFileSync(new URL("../src/" + path + ".tsx", import.meta.url), "utf8"), {
      loader: "tsx", format: "cjs", jsx: "automatic", define: { "import.meta.env.VITE_IOS_STOREKIT_MONTHLY": '"1"' },
    })).code));
  for (const language of ["ru", "kk", "en"]) for (const native of [true, false]) {
    const account = providers({ native });
    const blank = () => null;
    const deps = {
      react: { ...nodeRequire("react"), useLayoutEffect: useEffect },
      "react/jsx-runtime": nodeRequire("react/jsx-runtime"), "lucide-react": nodeRequire("lucide-react"),
      wouter: { useLocation: () => ["/", () => {}] },
      "@/lib/freeReading": { FREE_COPY }, "@/lib/classEntry": { CLASS_ENTRY },
      "@/shyrak/state": { isFrontDoor: () => false },
      "@/lib/platform": { isNativeApp:native, isIOSApp:native }, "@/lib/appAddress": { bookserOrigin:"https://bookser.example" },
      "@/lib/landingCopy": { LANDING: { [language]: { meet: "Bookser" } } },
      "@/components/LandingHero": { LandingHero:blank, LandingMore:blank },
      "@/lib/parentSignIn": account.flow, "@/lib/webIdentity": account.identity,
      "@/lib/profileCopy": { PROFILE_COPY }, "@/lib/readerCopy": { GUIDE_SETTINGS_COPY }, "@/lib/types": { LANGUAGES },
      "@/hooks/useAppleSignIn": account, "@/hooks/useGuideVoice": { useGuideVoice: () => ({}) },
      "@/components/GuidePreferences": { GuideSettingsButton:blank, useGuidePreferences: () => ({ language }) },
      "@/components/ReadingWorld": { BookserWordmark:blank }, "@/components/ThemeToggle": { ThemeToggle:blank },
      "@/components/ShyraqAvatar": { ShyraqAvatar:blank },
    };
    function load(code) {
      const module = { exports:{} };
      runInNewContext(code, { module, require: name => deps[name], window:{location:{origin:"capacitor://localhost"}} });
      return module.exports;
    }
    deps["@/components/ProviderButtons"] = load(buttons);
    const Page = load(welcome).default;
    const html = renderToStaticMarkup(createElement(Page,{ auth:{ loading:false, busy:false, signingIn:false } }));
    assert.match(html,/data-step="sign-in"/);
    assert.match(html,/guide-welcome-buttons sign-in-stack[^>]*><button type="button" class="sign-in-provider guide-replay"/);
    assert.equal(html.match(/guide-replay/g)?.length, 1);
    assert.ok(html.includes({ ru: "Послушать интро", kk: "Кіріспені тыңдау", en: "Listen to the intro" }[language]));
    assert.ok(html.includes(PROFILE_COPY[language].google));
    if (native) {
      assert.match(html,/guide-replay.*sign-in-apple[^>]*data-primary.*sign-in-google.*world-primary/s);
      assert.ok(html.includes(PROFILE_COPY[language].apple));
      assert.ok(html.includes(FREE_COPY[language].welcome));
      assert.ok(html.includes(CLASS_ENTRY[language].student));
      assert.doesNotMatch(html, /Bookser Pro|тариф|жазылым|subscription|₸/i);
      for (const opt of LANGUAGES) assert.ok(html.includes(opt.label));
      assert.doesNotMatch(html,/apple-app-hint/);
    } else {
      assert.match(html,/guide-replay.*world-primary[^>]*data-primary.*sign-in-telegram.*sign-in-guest/s);
    }
    assert.doesNotMatch(html,/sign-in-progress|shyraq-listen-hero|disabled=""/);
    const restoring = renderToStaticMarkup(createElement(Page,{ auth:{ loading:true, busy:false, providerBusy:false } }));
    if (native) {
      assert.doesNotMatch(restoring,/sign-in-(apple|google)[^>]*disabled/);
      assert.match(restoring,/world-primary[^>]*disabled/);
    } else {
      assert.doesNotMatch(restoring,/world-primary[^>]*disabled/);
      assert.match(restoring,/sign-in-guest[^>]*disabled/);
      assert.match(restoring,/sign-in-telegram[^>]*disabled/);
    }
    const pending = renderToStaticMarkup(createElement(Page,{ auth:{ loading:false, busy:true, signingIn:true } }));
    assert.doesNotMatch(pending,/sign-in-progress/);
    assert.match(pending,/guide-replay[^>]*disabled/);
    if (native) assert.match(pending,/sign-in-apple[^>]*disabled/);
  }
});

test("iPhone account switching is visible in Family only after the parent gate, even with a restored account", async () => {
  const [buttons, dashboard] = await Promise.all(["components/ProviderButtons", "pages/DashboardPage"].map(async path =>
    (await transform(readFileSync(new URL("../src/" + path + ".tsx", import.meta.url), "utf8"), {
      loader: "tsx", format: "cjs", jsx: "automatic",
    })).code));
  const blank = () => null;
  const native = providers({ native: true });
  for (const language of ["ru", "kk", "en"]) {
    const auth = { user: { uid: "restored", isAnonymous: false }, families: [], busy: false };
    const parent = { unlocked: false };
    const platform = { isIOSApp: true };
    const deps = {
      react: nodeRequire("react"), "react/jsx-runtime": nodeRequire("react/jsx-runtime"),
      "lucide-react": nodeRequire("lucide-react"), wouter: { useLocation: () => ["/dashboard", blank] },
      "@/lib/platform": platform, "@/lib/profileCopy": { PROFILE_COPY }, "@/lib/legal": {},
      "@/lib/parentSignIn": native.flow, "@/lib/webIdentity": native.identity,
      "@/lib/parentDashboardCopy": { PARENT_COPY: { [language]: {} } },
      "@/lib/childCopy": { LIBRARY_COPY: { [language]: {} } },
      "@/hooks/useGuidePreferences": { useGuidePreferences: () => ({ language }) },
      "@/hooks/useAuth": { useAuth: () => auth },
      "@/components/FamilyReaders": { useFamilyReaders: () => ({ profiles: [] }) },
      "@/components/ParentAccess": { useParentAccess: () => parent },
      "@/components/ParentGate": { ParentGate: blank },
      "@/components/RoomControls": { SectionHeader: blank },
      "@/components/DeleteAccountCard": { DeleteAccountCard: blank },
    };
    function load(code) {
      const module = { exports: {} };
      runInNewContext(code, { module, require: name => deps[name], location: { search: "" }, URLSearchParams });
      return module.exports;
    }
    deps["@/components/ProviderButtons"] = load(buttons);
    const Page = load(dashboard).default;
    const view = () => renderToStaticMarkup(createElement(Page));
    assert.doesNotMatch(view(), /sign-in-apple/);
    parent.unlocked = true;
    assert.match(view(), /sign-in-apple.*sign-in-google/s);
    assert.ok(view().includes(PROFILE_COPY[language].apple));
    auth.user.isAnonymous = true;
    assert.match(view(), /sign-in-apple/);
    platform.isIOSApp = false;
    assert.doesNotMatch(view(), /sign-in-apple/);
  }
});

test("guest profiles and the entry chooser show the configured Telegram login on the web only", async () => {
  const { code } = await transform(readFileSync(new URL("../src/components/ProviderButtons.tsx", import.meta.url), "utf8"), {
    loader: "tsx", format: "cjs", jsx: "automatic",
  });
  const platform = { isNativeApp: false };
  const account = providers();
  const config = { ...account.flow };
  const deps = {
    "react/jsx-runtime": nodeRequire("react/jsx-runtime"), "@/lib/platform": platform,
    "@/lib/parentSignIn": config, "@/lib/webIdentity": account.identity, "@/lib/profileCopy": { PROFILE_COPY },
  };
  const module = { exports: {} };
  runInNewContext(code, { module, require: name => deps[name] });
  const { GuestSignIn, TelegramButton } = module.exports;
  for (const [language, label] of Object.entries({ ru:"Войти через Telegram", kk:"Telegram арқылы кіру", en:"Sign in with Telegram" })) {
    const calls = [];
    const props = { language, busy: false, apple: false, login: async provider => { calls.push(provider); } };
    const view = overrides => renderToStaticMarkup(createElement(GuestSignIn, { ...props, ...overrides }));
    assert.match(view(), /sign-in-google.*sign-in-telegram.*apple-app-hint/s);
    assert.ok(view({ entry: true }).includes(label));
    assert.match(view({ busy: true }), /sign-in-telegram[^>]*disabled/);
    TelegramButton(props).props.onClick();
    assert.deepEqual(calls, ["telegram"]);
    platform.isNativeApp = true;
    assert.doesNotMatch(view({ apple: true }), /sign-in-telegram/);
    platform.isNativeApp = false;
    config.TELEGRAM_BOT_ID = 0;
    assert.doesNotMatch(view(), /sign-in-telegram/);
    config.TELEGRAM_BOT_ID = 123;
  }
});

test("Telegram retries a failed widget, uses the page language and ignores cancellation", async () => {
  const window = {};
  const scripts = [];
  const document = { documentElement: { lang: "kk" }, createElement: () => ({ remove() {} }), head: { append: script => scripts.push(script) } };
  const { flow } = providers({ window, document });
  const first = flow.telegramProof();
  scripts[0].onerror();
  await assert.rejects(first, /unavailable/);
  flow.prepareTelegram();
  flow.prepareTelegram();
  assert.equal(scripts.length, 2);
  let confirm;
  window.Telegram = { Login: { auth(options, callback) {
    assert.deepEqual({ ...options }, { bot_id: 123, lang: "kk" });
    confirm = callback;
  } } };
  scripts[1].onload();
  const cancelled = flow.telegramProof();
  confirm(false);
  assert.equal(await cancelled, null);
  const success = flow.telegramProof();
  confirm({ id: 42 });
  assert.equal((await success).id, 42);
});

import { beginReview, endReview, reviewPermits, reviewSession } from "../src/lib/reviewSession.ts";

test("iOS permits only catalogue access after parent approval, never private content, including after an account switch", () => {
  const routes = ["shyraq/chat", "retell/material", "retell/questions", "retell/evaluate", "retell/check", "books/ocr", "books/cover", "books/proofread"];
  for (const route of routes) {
    const before = reviewSession();
    assert.equal(reviewPermits(true, route, before), false);
    const first = beginReview();
    assert.equal(reviewPermits(true, route, before), false);
    assert.equal(reviewPermits(true, route, first), route === "retell/material");
    const second = beginReview();
    endReview(first);
    assert.equal(reviewPermits(true, route, first), false);
    assert.equal(reviewPermits(true, route, second), route === "retell/material");
    endReview(second);
    assert.equal(reviewPermits(true, route, second), false);
    assert.equal(reviewPermits(false, route, undefined), true);
  }
  assert.equal(reviewPermits(true, "auth/confirm", undefined), true);
  assert.equal(reviewPermits(true, "store", undefined), true);
});
