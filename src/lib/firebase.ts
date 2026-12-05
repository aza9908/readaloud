import { getApps, initializeApp } from "firebase/app";
import { getAuth, GoogleAuthProvider, indexedDBLocalPersistence, initializeAuth } from "firebase/auth";
import { getFirestore, initializeFirestore } from "firebase/firestore";
import { isNativeApp } from "./platform";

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
// getAuth() loads the popup helper in an iframe, which never opens under capacitor://.
export const auth = isNativeApp ? initializeAuth(app, { persistence: indexedDBLocalPersistence }) : getAuth(app);
// WebKit buffers the local emulator's open streams. Short polls deliver profile and bookmark updates during browser tests.
if (import.meta.env.VITE_FIREBASE_PROJECT_ID === "demo-bookser") {
  initializeFirestore(app, { experimentalForceLongPolling: true, experimentalLongPollingOptions: { timeoutSeconds: 5 } });
}
export const db = getFirestore(app);
export const googleProvider = new GoogleAuthProvider();

export function googleSignInAuth() {
  const name = "bookser-google-sign-in";
  const existing = getApps().find(candidate => candidate.name === name);
  if (existing) return getAuth(existing);
  const helper = initializeApp(config, name);
  // Same reason as above: under capacitor:// the popup helper iframe never loads, and the
  // helper app only ever holds a token for a moment (see parentSignIn.ts).
  return isNativeApp ? initializeAuth(helper, { persistence: indexedDBLocalPersistence }) : getAuth(helper);
}
