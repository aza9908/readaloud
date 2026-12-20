import { getApps, initializeApp } from "firebase/app";
import {
  browserLocalPersistence, browserPopupRedirectResolver, browserSessionPersistence, getAuth, GoogleAuthProvider,
  indexedDBLocalPersistence, inMemoryPersistence, initializeAuth,
} from "firebase/auth";
import { getFirestore, initializeFirestore } from "firebase/firestore";
import { LEGACY_HOST, LOCAL_DATA } from "./localData";
import { isNativeApp } from "./platform";
import { directWebSignIn, prepareGoogle } from "./webIdentity";

const config = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

// Named Firebase apps have isolated Auth persistence, so importing a guest never signs out another family.
const defaultSlot = "[DEFAULT]";
const validSlot = (name: string) => name === defaultSlot || /^bookser-guest-[a-zA-Z0-9_-]{1,128}$/.test(name);
export function familySlots(): string[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem("bookser.family.slots") || "[]");
    return Array.isArray(stored) ? stored.filter((s): s is string => typeof s === "string" && validSlot(s)) : [];
  } catch { return []; }
}
export function selectFamily(slot: string) {
  if (!validSlot(slot)) throw new Error("Invalid family.");
  localStorage.setItem("bookser.family.active", slot);
}
export function rememberFamily(slot: string) {
  if (!validSlot(slot)) throw new Error("Invalid family.");
  localStorage.setItem("bookser.family.slots", JSON.stringify([...new Set([...familySlots(), slot])]));
}
export function familyApp(slot: string) {
  if (!validSlot(slot)) throw new Error("Invalid family.");
  return getApps().find(a => a.name === slot) ?? initializeApp(config, slot);
}
function activeSlot(): string {
  try { const slot = localStorage.getItem("bookser.family.active"); if (slot && validSlot(slot)) return slot; } catch { /* Private browsing. */ }
  return defaultSlot;
}
export const app = familyApp(activeSlot());
export const restoredKey = "bookser.local-session-migrated";
function hasMigrated() {
  try { return localStorage.getItem(restoredKey) === "1"; } catch { return false; }
}
// Safari and mobile getAuth() wait for the provider iframe before reading
// persisted users. A VPS family only needs persistence for one-time migration.
// Keep Firebase's full web storage hierarchy for older guest accounts.
export function familyAuth(slot: string) {
  const family = familyApp(slot);
  if (isNativeApp) return initializeAuth(family, { persistence: indexedDBLocalPersistence });
  if (!LOCAL_DATA || LEGACY_HOST || config.projectId === "demo-bookser") return getAuth(family);
  // After migration the server cookie is authoritative. Reopening a stale
  // Firebase identity would also start an unnecessary account refresh.
  if (hasMigrated()) return initializeAuth(family, { persistence: inMemoryPersistence });
  return initializeAuth(family, {
    persistence: [indexedDBLocalPersistence, browserLocalPersistence, browserSessionPersistence],
  });
}
export const auth = familyAuth(app.name);
// WebKit buffers the local emulator's open streams. Short polls deliver profile and bookmark updates during browser tests.
if (import.meta.env.VITE_FIREBASE_PROJECT_ID === "demo-bookser") {
  initializeFirestore(app, { experimentalForceLongPolling: true, experimentalLongPollingOptions: { timeoutSeconds: 5 } });
}
export const db = getFirestore(app);
export const googleProvider = new GoogleAuthProvider();

export function googleSignInAuth(returningFromRedirect = false) {
  const name = "bookser-google-sign-in";
  const existing = getApps().find(candidate => candidate.name === name);
  if (existing) return getAuth(existing);
  const helper = initializeApp(config, name);
  // Native sheets only need this temporary user until the server exchange.
  // The durable iOS session lives in Preferences, independent of WebKit's DB.
  if (isNativeApp) return initializeAuth(helper, { persistence: inMemoryPersistence });
  // The production site exchanges a fresh credential on this page. Only
  // a callback started by an older version needs session persistence.
  if (directWebSignIn) return initializeAuth(helper, {
    persistence: returningFromRedirect ? browserSessionPersistence : inMemoryPersistence,
  });
  // This temporary web identity only lives through the popup/redirect.
  // Its sign-in must not queue behind a blocked legacy IndexedDB upgrade.
  return initializeAuth(helper, {
    persistence: browserSessionPersistence, popupRedirectResolver: browserPopupRedirectResolver,
  });
}

let prepared = false;

// On desktop Firebase normally downloads the GAPI loader *after* the tap.
// Prepare its iframe library in the background before user activation can
// expire. Safari/mobile already do this during authStateReady. No sign-in,
// popup or OAuth state is created here. The SDK can still retry on failure.
function preparePopupLibrary() {
  const browser = window as Window & {
    gapi?: { load?: (module: string, callback: () => void) => void; iframes?: unknown };
  };
  if (browser.gapi?.iframes || config.authDomain === window.location.host) return;
  const src = "https://apis.google.com/js/api.js";
  const load = () => browser.gapi?.load?.("gapi.iframes", () => {});
  if (browser.gapi?.load) return load();
  if (document.querySelector('script[src^="' + src + '"]')) return;
  const script = document.createElement("script");
  script.src = src;
  script.async = true;
  script.onload = load;
  document.head.append(script);
}

/** Start the isolated Firebase helper when sign-in is offered. Opening
 * the popup still requires the parent's tap. The iOS app uses native sheets. */
export function prepareWebSignIn() {
  if (prepared || !config.authDomain || isNativeApp || !LOCAL_DATA || LEGACY_HOST || config.projectId === "demo-bookser") return;
  if (directWebSignIn) return prepareGoogle();
  try {
    const helper = googleSignInAuth();
    prepared = true;
    void helper.authStateReady().then(preparePopupLibrary).catch(() => { prepared = false; });
    // On desktop the SDK waits for the tap to start its helper. Reuse
    // connections to the provider and the Google API loader if possible.
    for (const host of [config.authDomain, "apis.google.com", "accounts.google.com", "identitytoolkit.googleapis.com"]) {
      if (!host) continue;
      const link = document.createElement("link");
      link.rel = "preconnect";
      link.href = "https://" + host;
      document.head.append(link);
    }
    // Only cache public static assets. The handler page itself must always
    // be requested by Firebase with the current one-time authorization state.
    if (config.authDomain === window.location.host) return; // the local proxy always sends no-store
    for (const asset of ["experiments.js", "handler.js"]) {
      void fetch("https://" + config.authDomain + "/__/auth/" + asset, {
        mode: "no-cors", credentials: "omit", referrerPolicy: "no-referrer",
      }).catch(() => {});
    }
  } catch { /* An optional warm-up must never block the guest or provider button. */ }
}
