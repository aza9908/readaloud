import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { transform } from "esbuild";

const tick = () => new Promise(resolve => setImmediate(resolve));
const migration = "bookser.local-session-migrated";
const redirect = "bookser.google-redirect";
const main = "[DEFAULT]", other = "bookser-guest-old", helper = "bookser-google-sign-in";
const user = uid => ({ uid, getIdToken: async () => uid });
const modules = await Promise.all(["lib/firebase", "hooks/useLocalAuth"].map(async source =>
  (await transform(readFileSync(new URL("../src/" + source + ".ts", import.meta.url), "utf8"), {
    loader: "ts", format: "cjs", define: { "import.meta.env": JSON.stringify({
      VITE_FIREBASE_PROJECT_ID: "fixture", VITE_FIREBASE_AUTH_DOMAIN: "fixture.firebaseapp.com",
    }) },
  })).code));

function fixture({ active = null, guestResponse, result, signIn, telegramProof, accounts = {}, slots = [], native = false, legacy = false, migrated = false, returning = false, sameSite = false, direct = false, redirectFails } = {}) {
  const values = new Map([["bookser.family.slots", JSON.stringify(slots)]]);
  if (migrated) values.set(migration, "1");
  if (returning) values.set(redirect, returning === true ? "1" : returning);
  const storage = { getItem: k => values.get(k) ?? null, setItem: (k,v) => values.set(k,v), removeItem: k => values.delete(k) };
  const apps = [], auths = new Map(), warmed = [], calls = [];
  const popup = Promise.withResolvers(), session = Promise.withResolvers();
  const live = { user: active, families: active ? [active] : [] };
  let writing = false;
  function init(app, opts) {
    const slot = app.name;
    if (!auths.has(slot)) auths.set(slot, {
      opts, currentUser: accounts[slot]?.user ?? null,
      // Simulate iOS getAuth waiting for the remote iframe even on the first run.
      authStateReady() {
        calls.push("ready:" + slot);
        return opts ? accounts[slot]?.ready ?? Promise.resolve() : popup.promise;
      },
    });
    return auths.get(slot);
  }
  const deps = {
    "firebase/app": { getApps: () => apps, initializeApp(_, name) { const app = { name }; apps.push(app); return app; } },
    "firebase/auth": {
      browserPopupRedirectResolver: "resolver", indexedDBLocalPersistence: "db", inMemoryPersistence: "ram", browserLocalPersistence: "local", browserSessionPersistence: "session",
      initializeAuth: init, getAuth: app => init(app), GoogleAuthProvider: class { id = "google.com"; },
      getRedirectResult(auth) {
        assert.equal(auth, auths.get(helper));
        calls.push("redirect");
        return result ?? { user: user("parent"), providerId: "apple.com" };
      },
      signOut: async () => {},
      async signInWithRedirect(auth, provider) {
        assert.equal(auth, auths.get(helper));
        calls.push("leave:" + provider.id);
        if (redirectFails) throw Object.assign(new Error("not allowed"), { code: redirectFails });
        return new Promise(() => {}); // The page leaves.
      },
    },
    "firebase/firestore": { getFirestore: () => ({}) },
    "react": { useSyncExternalStore: (_,snapshot) => snapshot(), useEffect: fn => fn() },
    "./platform": { isNativeApp: native },
    "./localData": { LOCAL_DATA: true, LEGACY_HOST: legacy },
    "./useGuidePreferences": { useGuidePreferences: () => ({ language: "ru" }) },
    "@/lib/accessCopy": {
      AUTH_ERRORS: { nativeApple: { ru: "Apple failed" }, nativeGoogle: { ru: "Google failed" }, popup: { ru: "allow popups" }, restored: { ru: "retry" }, login: { ru: "login error" }, google: { ru: "google error" }, apple: { ru: "apple error" },
        appleDisabled: { ru: "apple is not switched on" }, disabled: { ru: "disabled" }, guest: { ru: "guest error" } },
      providerProblem: (code, provider) => code === "auth/popup-blocked" ? "popup" : code === "auth/operation-not-allowed" ? (provider === "apple" ? "appleDisabled" : "disabled") : code === "auth/popup-closed-by-user" ? null : provider,
    },
    "@/lib/parentSignIn": { telegramProof, firebaseSignIn: signIn, rememberProvider: (uid,name) => calls.push(uid + ":" + name),
      sameSiteAuth: () => sameSite, firebaseProvider: name => ({ id: name + ".com" }) },
    "@/lib/localData": {
      async localRequest(route, data) {
        if (route === "session") { calls.push(route); await session.promise; return live; }
        if (route === "auth/guest") {
          calls.push("guest");
          if (guestResponse) return guestResponse();
          const guest = { uid: "guest", isAnonymous: true };
          return { user: guest, families: [guest] };
        }
        if (route === "auth/telegram") {
          calls.push(route);
          assert.equal(data.telegram.id, 42);
          live.user = { uid: "telegram-42", isAnonymous: false };
          live.families.push(live.user);
          return { ...live };
        }
        assert.equal(route, "auth/exchange");
        assert.equal(writing, false, "an exchange rotates the cookie");
        writing = true;
        calls.push("exchange:" + data.token);
        await tick();
        writing = false;
        const next = { uid: data.token, isAnonymous: !data.account };
        live.families.push(next);
        if (data.activate !== false) live.user = next;
        return { ...live };
      },
    },
  };
  const load = code => {
    const module = { exports: {} };
    runInNewContext(code, {
      module, require: name => deps[name], AbortController, localStorage: storage, window: { location: { host: "bookser.example" }, localStorage: storage, sessionStorage: storage, setTimeout, clearTimeout },
      fetch: async (url, options) => { warmed.push(url); assert.equal(options.credentials, "omit"); },
      document: { querySelector: () => null, createElement: () => ({}), head: { append: tag => warmed.push(tag.href ?? tag.src) } },
    });
    return module.exports;
  };
  deps["./webIdentity"] = deps["@/lib/webIdentity"] = {
    directWebSignIn: direct, prepareGoogle: () => warmed.push("GIS"),
  };
  const firebase = deps["@/lib/firebase"] = load(modules[0]);
  deps["@/lib/platform"] = deps["./platform"];
  const view = load(modules[1]).useLocalAuth;
  return { firebase, view, warmed, calls, auths, values, popup, session };
}

test("VPS session is ready even if the Google iframe never answers, and warm-up opens no popup", async () => {
  const f = fixture();
  f.view(); f.view(); // React StrictMode
  f.session.resolve();
  await tick();
  assert.equal(f.view().loading, false);
  assert.deepEqual(f.calls, ["ready:" + main, "session"]);
  assert.deepEqual([...f.auths.get(main).opts.persistence], ["db","local","session"]);
  assert.equal(f.values.get(migration), "1");
  assert.equal(f.auths.has(helper), false);
  f.firebase.prepareWebSignIn();
  f.firebase.prepareWebSignIn();
  assert.equal(f.auths.get(helper).opts.persistence, "session");
  assert.equal(f.auths.get(helper).opts.popupRedirectResolver, "resolver");
  await tick();
  assert.deepEqual(f.warmed, [
    "https://fixture.firebaseapp.com", "https://apis.google.com", "https://accounts.google.com", "https://identitytoolkit.googleapis.com",
    "https://fixture.firebaseapp.com/__/auth/experiments.js", "https://fixture.firebaseapp.com/__/auth/handler.js",
    "https://apis.google.com/js/api.js",
  ]);
  assert.equal(f.calls.filter(c => c === "ready:" + helper).length, 1);
  assert.equal(f.view().busy, false);
});

test("parallel persistence reads preserve both guest families and the redirected parent", async () => {
  const a = Promise.withResolvers(), b = Promise.withResolvers();
  const f = fixture({ slots: [main,other,other], returning: true, accounts: {
    [main]: { user:user("one"), ready:a.promise }, [other]: { user:user("two"), ready:b.promise },
  } });
  f.view();
  assert.deepEqual(f.calls, ["ready:" + main, "ready:" + other, "session", "redirect"]);
  assert.ok(f.auths.has(helper));
  assert.equal(f.values.get(redirect), "1");
  f.session.resolve();
  await tick(); await tick();
  assert.equal(f.values.has(redirect), false);
  assert.equal(f.view().user.uid, "parent");
  assert.ok(f.calls.includes("parent:apple"));
  b.resolve(); a.resolve();
  await tick(); await tick(); await tick();
  assert.equal(f.view().loading, false);
  assert.equal(f.view().user.uid, "parent");
  assert.deepEqual(f.view().families.map(family => family.uid), ["parent","one","two"]);
  assert.equal(f.values.get(migration), "1");
});

test("one stale Firebase family does not discard a valid one or mark migration complete", async () => {
  const f = fixture({ slots:[other], accounts:{
    [main]: { ready:Promise.reject(new Error("offline")) }, [other]: { user:user("valid") },
  } });
  f.view(); f.session.resolve();
  await tick(); await tick();
  assert.equal(f.view().user.uid, "valid");
  assert.equal(f.view().loading, false);
  assert.equal(f.values.has(migration), false);
});

test("native iOS, migrated sessions and the legacy host do not warm a second provider on startup", async () => {
  for (const options of [{ native:true }, { migrated:true }]) {
    const f = fixture(options);
    f.view(); f.session.resolve(); await tick();
    assert.deepEqual(f.calls, ["session"]);
    if (options.native) {
      f.firebase.prepareWebSignIn();
      assert.equal(f.auths.get(main).opts.persistence,"db");
      assert.equal(f.auths.has(helper),false);
    } else assert.equal(f.auths.get(main).opts.persistence, "ram", "do not reopen migrated Firebase users");
  }
  const f = fixture({ legacy:true });
  f.firebase.prepareWebSignIn();
  assert.equal(f.auths.get(main).opts,undefined);
  assert.equal(f.auths.has(helper),false);
});

test("an authenticated family does not wait for legacy Firebase storage", async () => {
  const active = { uid: "active", isAnonymous: false };
  const pending = Promise.withResolvers();
  const f = fixture({ active, accounts: { [main]: { ready: pending.promise, user: user("archived") } } });
  f.view(); f.session.resolve();
  await tick();
  assert.equal(f.view().loading, false);
  assert.equal(f.view().user.uid, "active");
  assert.equal(f.values.has(migration), false);
  pending.resolve(); await tick(); await tick();
  assert.equal(f.view().user.uid, "active");
  assert.deepEqual(f.view().families.map(x => x.uid), ["active","archived"]);
});

test("late legacy reads cannot change a guest selected after startup or steal a provider login", async () => {
  for (const provider of ["guest", "google"]) {
    const pending = Promise.withResolvers(), proof = Promise.withResolvers();
    const f = fixture({ accounts: { [main]: { ready: pending.promise, user:user("old") } },
      signIn: () => proof.promise });
    await f.view().loginAsGuest();
    assert(!f.calls.includes("guest"), "wait for cookie validation before writing a guest");
    f.session.resolve(); await tick();
    const action = provider === "guest" ? f.view().loginAsGuest() : f.view().login("google");
    pending.resolve();
    await tick();
    proof.resolve({user: user("new")});
    await action;
    assert(!f.calls.includes("exchange:old"));
    assert.equal(f.view().user.uid, provider === "guest" ? "guest" : "new");
    assert.equal(f.view().loading, false);
  }
});

test("a failed redirect cannot reveal the previous family early or discard a verified session", async () => {
  const active = { uid: "existing", isAnonymous: false };
  const result = Promise.withResolvers();
  const f = fixture({ returning:true, active, result:result.promise });
  f.view(); f.session.resolve(); await tick();
  assert.equal(f.view().user, null);
  assert.equal(f.view().loading, true);
  result.reject(new Error("offline")); await tick();
  assert.equal(f.view().user.uid, "existing");
  assert.equal(f.view().loading, false);
  assert.equal(f.view().error, "login error");
  assert(!f.calls.some(c => c.startsWith("exchange:")));
});

test("alternate same-site deployments retain the legacy redirect", async () => {
  for (const provider of ["google", "apple"]) {
    const f = fixture({ sameSite: true, signIn: () => { throw new Error("no popup on the same-site flow"); } });
    f.view(); f.session.resolve(); await tick();
    void f.view().login(provider);
    await tick();
    assert.ok(f.calls.includes("leave:" + provider + ".com"));
    assert.equal(f.values.get(redirect), provider, "the provider is remembered for the way back");
    assert.equal(f.view().signingIn, true);
    assert.equal(f.view().busy, true);
  }
});

test("Apple not switched on: a clear sentence, no raw Firebase error, and the page can be used again", async () => {
  const f = fixture({ sameSite: true, redirectFails: "auth/operation-not-allowed" });
  f.view(); f.session.resolve(); await tick();
  await f.view().login("apple");
  assert.equal(f.view().error, "apple is not switched on");
  assert.equal(f.view().signingIn, false);
  assert.equal(f.view().busy, false);
  assert.equal(f.values.has(redirect), false);
});

test("the way back from an old Apple redirect holds the identity until the family is open", async () => {
  const result = Promise.withResolvers();
  const f = fixture({ returning: "apple", result: result.promise });
  f.view();
  assert.equal(f.view().signingIn, true);
  f.session.resolve(); await tick();
  result.resolve({ user: user("parent"), providerId: "apple.com" }); await tick(); await tick();
  assert.equal(f.view().user.uid, "parent");
  assert.equal(f.view().signingIn, false);
  assert.ok(f.calls.includes("parent:apple"));
});

test("a blocked third-party popup keeps the current family on this page and does not leave a redirect marker", async () => {
  for (const provider of ["apple", "google"]) {
    const active = { uid: "guest", isAnonymous: true };
    const f = fixture({ active, signIn: async () => { throw { code: "auth/popup-blocked" }; } });
    f.view(); f.session.resolve(); await tick();
    await f.view().login(provider);
    assert.equal(f.view().user.uid, "guest");
    assert.equal(f.view().busy, false);
    assert.equal(f.view().signingIn, false);
    assert.equal(f.view().error, "allow popups");
    assert(!f.values.has(redirect));
    assert(!f.calls.some(s => /^(exchange|leave):/.test(s)));
  }
});

test("native Apple and Google exchange exactly one Firebase proof and preserve the guest library", async () => {
  for (const provider of ["apple", "google"]) {
    const active = { uid: "guest", isAnonymous: true };
    const f = fixture({ active, native: true, signIn: async (_, name) => {
      assert.equal(name, provider);
      assert.equal(_.opts.persistence, "ram");
      return { user: user("parent") };
    } });
    f.view(); f.session.resolve(); await tick();
    await f.view().login(provider);
    assert.equal(f.view().user.uid, "parent");
    assert.deepEqual(f.view().families.map(family => family.uid), ["guest", "parent"]);
    assert.deepEqual(f.calls, ["session", "exchange:parent", "parent:" + provider]);
  }
});


test("a restored iPhone family can open Apple without logging out or leaving on cancel", async () => {
  const active = { uid: "current", isAnonymous: false };
  let attempts = 0;
  const f = fixture({ active, native: true, signIn: async (_auth, provider) => {
    assert.equal(provider, "apple");
    if (++attempts === 1) throw { code: 1001 };
    return { user: user("apple-family") };
  } });
  f.view(); f.session.resolve(); await tick();
  const visits = [];
  const open = () => visits.push(f.view().user.uid);
  await f.view().login("apple", open);
  assert.equal(f.view().user.uid, "current");
  assert.deepEqual(visits, []);
  const pending = f.view().login("apple", open);
  await f.view().login("apple", open);
  await pending;
  assert.equal(attempts, 2);
  assert.deepEqual(visits, ["apple-family"]);
  assert.deepEqual(f.view().families.map(f => f.uid), ["current", "apple-family"]);
});

test("production uses direct Google and Apple credentials without a Firebase popup, redirect or helper iframe", async () => {
  for (const provider of ["apple", "google"]) {
    const guest = { uid: "guest", isAnonymous: true };
    const f = fixture({ active: guest, sameSite: true, direct: true, migrated: true,
      signIn: async (auth, name) => {
        assert.equal(name, provider);
        assert.equal(auth.opts.popupRedirectResolver, undefined);
        assert.equal(auth.opts.persistence, "ram");
        return { user: user("parent") };
      },
    });
    f.view(); f.session.resolve(); await tick();
    f.firebase.prepareWebSignIn();
    assert.deepEqual(f.warmed, ["GIS"]);
    assert.equal(f.auths.has(helper), false);
    await f.view().login(provider);
    assert.deepEqual(f.calls, ["session", "exchange:parent", "parent:" + provider]);
    assert.equal(f.values.has(redirect), false);
    assert.equal(f.view().signingIn, false);
    assert.equal(f.view().user.uid, "parent");
    assert.deepEqual(f.view().families.map(x => x.uid), ["guest", "parent"]);
  }
});

test("direct pickers start on the tap, while the initial read and proof can finish in either order", async () => {
  for (const native of [true, false]) for (const provider of ["google", "apple"]) for (const readFirst of [true, false]) {
    const proof = Promise.withResolvers(), actions = [];
    const f = fixture({ active: { uid: "previous", isAnonymous: false }, migrated: true, native, direct: !native,
      signIn: (_auth, name) => { actions.push(name); return proof.promise; } });
    f.view();
    assert.equal(f.view().providerBusy, false);
    const login = f.view().login(provider);
    assert.deepEqual(actions, [provider], "the account picker runs in the tap handler");
    assert.equal(f.view().providerBusy, true);
    await f.view().login(provider);
    await f.view().loginAsGuest();
    assert.equal(actions.length, 1);
    const choose = () => proof.resolve({ user: user("chosen") });
    if (readFirst) f.session.resolve(); else choose();
    await tick();
    assert.equal(f.view().user, null);
    assert.equal(f.view().families.length, 0);
    assert.deepEqual(f.calls, ["session"], "no guest creation or overlapping token writes");
    if (readFirst) choose(); else f.session.resolve();
    await login;
    assert.deepEqual(f.calls, ["session", "exchange:chosen", "chosen:" + provider]);
    assert.equal(f.view().user.uid, "chosen");
    assert.equal(f.view().providerBusy, false);
  }
});

test("cancelling during restore only reveals a family after server confirmation", async () => {
  for (const readFirst of [false, true]) {
    const choice = Promise.withResolvers();
    const f = fixture({ active: { uid: "verified", isAnonymous: true }, direct: true, migrated: true,
      signIn: () => choice.promise });
    const login = f.view().login("google");
    if (readFirst) { f.session.resolve(); await tick(); }
    assert.equal(f.view().user, null);
    choice.reject({ code: "auth/user-cancelled" });
    await login;
    if (!readFirst) {
      assert.equal(f.view().user, null);
      assert.equal(f.view().loading, true);
      f.session.resolve(); await tick();
    }
    assert.deepEqual(f.calls, ["session"]);
    assert.equal(f.view().user.uid, "verified");
    assert.equal(f.view().providerBusy, false);
  }
});

test("a failed initial lookup cannot authorize or exchange a concurrent proof and retry remains available", async () => {
  const f = fixture({ direct: true, migrated: true, signIn: async () => ({ user: user("parent") }) });
  const login = f.view().login("google");
  f.session.reject(new Error("offline"));
  await login;
  assert.equal(f.view().user, null);
  assert.equal(f.view().providerBusy, false);
  assert.deepEqual(f.calls, ["session"]);
  await f.view().login("google");
  assert.equal(f.view().user.uid, "parent");
});

test("an older redirect gets a head start, but the server read still precedes every exchange", async () => {
  const f = fixture({ direct: true, migrated: true, returning: "google", result: { user: user("new"), providerId: "google.com" } });
  f.view(); await tick();
  assert.equal(f.view().providerBusy, true);
  assert.equal(f.auths.get(helper).opts.persistence, "session");
  await f.view().login("apple");
  assert.deepEqual(f.calls, ["session", "redirect"]);
  assert.equal(f.view().user, null);
  f.session.resolve(); await tick(); await tick();
  assert.deepEqual(f.calls, ["session", "redirect", "exchange:new", "new:google"]);
  assert.equal(f.view().user.uid, "new");
});

test("a cancelled direct sign-in never exchanges a proof or falls back to the Firebase loading page", async () => {
  const f = fixture({ direct:true, sameSite:true, migrated:true, signIn: async () => { throw { code:"auth/user-cancelled" }; } });
  f.view(); f.session.resolve(); await tick();
  await f.view().login("google");
  assert.deepEqual(f.calls, ["session"]);
  assert.equal(f.view().busy, false);
  assert.equal(f.view().error, null);
  assert.equal(f.values.has(redirect), false);
});

test("native cancel and failed verification preserve the guest and unlock retry", async () => {
  for (const [provider, reason, expected] of [
    ["apple", { code: 1001 }, null], ["apple", { message: "Невозможно завершить операцию. (Ошибка 1001.)" }, null],
    ["apple", { code: "auth/missing-or-invalid-nonce" }, "Apple failed"],
    ["google", { message: "The user canceled the sign-in flow." }, null],
    ["google", { message: "Кіруден бас тартылды" }, null],
    ["google", { code: "auth/invalid-credential" }, "Google failed"],
  ]) {
    const active = { uid: "guest", isAnonymous: true };
    let attempts = 0;
    const f = fixture({ active, native: true, signIn: async () => {
      if (++attempts === 1) throw reason;
      return { user: user("parent") };
    } });
    f.view(); f.session.resolve(); await tick();
    await f.view().login(provider);
    assert.deepEqual(f.calls, ["session"]);
    assert.equal(f.view().user.uid, "guest");
    assert.equal(f.view().error, expected);
    assert.equal(f.view().busy, false);
    assert.equal(f.view().signingIn, false);
    await f.view().login(provider);
    assert.deepEqual(f.calls, ["session", "exchange:parent", "parent:" + provider]);
    assert.equal(f.view().user.uid, "parent");
    assert.equal(f.view().error, null);
  }
});

test("Telegram cancellation leaves the guest library active and confirmation opens the family only once", async () => {
  const active = { uid: "guest", isAnonymous: true };
  let proof = null;
  const f = fixture({ active, direct: true, migrated: true, telegramProof: async () => proof });
  f.view(); f.session.resolve(); await tick();
  const opened = [];
  const open = () => opened.push(f.view().user.uid);
  await f.view().login("telegram", open);
  assert.equal(f.view().user.uid, "guest");
  assert.deepEqual(opened, []);
  proof = { id: 42 };
  await Promise.all([f.view().login("telegram", open), f.view().login("telegram", open)]);
  assert.deepEqual(opened, ["telegram-42"]);
  assert.deepEqual(f.view().families.map(f => f.uid), ["guest", "telegram-42"]);
  assert.equal(f.view().busy, false);
  assert.equal(f.calls.filter(route => route === "auth/telegram").length, 1);
});

test("student and story routes wait for a confirmed guest and never survive a failed attempt", async () => {
  const destinations = [];
  let fail = true;
  const f = fixture({native: true, guestResponse: () => {
    if (fail) throw Error("offline");
    return {user:{uid:"reader", isAnonymous:true}, families:[]};
  }});
  const student = () => destinations.push("class");
  await f.view().loginAsGuest(student);
  f.session.resolve(); await tick();
  await f.view().loginAsGuest(student);
  assert.equal(f.view().error, "guest error");
  assert.deepEqual(destinations, []);
  fail = false;
  await f.view().loginAsGuest(() => destinations.push("home"));
  assert.deepEqual(destinations, ["home"]);
  const adult = fixture({native:true, guestResponse:() => ({user:{uid:"adult",isAnonymous:false}, families:[]})});
  adult.view(); adult.session.resolve(); await tick();
  await adult.view().loginAsGuest(student);
  assert.equal(adult.view().user.uid, "adult");
  assert.deepEqual(destinations, ["home"]);
});
