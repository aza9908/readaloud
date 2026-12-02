import { useEffect, useSyncExternalStore } from "react";
import { browserPopupRedirectResolver, getAuth, getRedirectResult, signInWithPopup, signInWithRedirect, signOut } from "firebase/auth";
import { app, auth, familyApp, familySlots, googleProvider, googleSignInAuth } from "@/lib/firebase";
import { localRequest } from "@/lib/localData";
import { isNativeApp } from "@/lib/platform";

export type LocalUser = { uid: string; isAnonymous: boolean };
export type LocalSession = { user: LocalUser | null; families: LocalUser[] };
type AuthView = LocalSession & { loading: boolean; busy: boolean; error: string | null };
const restoredKey = "bookser.local-session-migrated";
const redirectKey = "bookser.google-redirect";
let state: AuthView = { user: null, families: [], loading: true, busy: false, error: null };
let initial: Promise<void> | undefined;
const subscribers = new Set<() => void>();
const snapshot = () => state;
function subscribe(listener: () => void) { subscribers.add(listener); return () => { subscribers.delete(listener); }; }
function update(changes: Partial<AuthView>) {
  state = { ...state, ...changes };
  subscribers.forEach(listener => listener());
}

function storageGet(storage: "localStorage" | "sessionStorage", key: string) {
  try { return window[storage].getItem(key); } catch { return null; }
}
function storageSet(storage: "localStorage" | "sessionStorage", key: string, value: string | null) {
  try { if (value === null) window[storage].removeItem(key); else window[storage].setItem(key, value); }
  catch { /* The VPS cookie still controls the signed-in session. */ }
}

async function restoreFamilies(session: LocalSession) {
  // The iPhone app never had a Firebase session to bring over.
  if (isNativeApp || storageGet("localStorage", restoredKey)) return session;
  const slots = new Set([app.name, ...familySlots()]);
  for (const slot of slots) {
    const previous = slot === app.name ? auth : getAuth(familyApp(slot));
    await previous.authStateReady();
    const user = previous.currentUser;
    if (!user || session.families.some(family => family.uid === user.uid)) continue;
    session = await localRequest<LocalSession>("auth/exchange", { token: await user.getIdToken(), activate: !session.user });
  }
  storageSet("localStorage", restoredKey, "1");
  return session;
}

async function boot() {
  try {
    let session = await localRequest<LocalSession>("session");
    update(session);
    // Migrate persisted guest accounts before handling a new Google sign-in.
    session = await restoreFamilies(session);
    if (!isNativeApp && storageGet("sessionStorage", redirectKey)) {
      storageSet("sessionStorage", redirectKey, null);
      const providerAuth = googleSignInAuth();
      const result = await getRedirectResult(providerAuth);
      if (result) {
        session = await localRequest<LocalSession>("auth/exchange", { token: await result.user.getIdToken(), google: true });
        void signOut(providerAuth).catch(() => {});
      }
    }
    update(session);
  } catch {
    update({ error: "Не удалось открыть сохранённую сессию Bookser. Обновите страницу и попробуйте ещё раз." });
  } finally { update({ loading: false }); }
}

async function login() {
  update({ error: null, busy: true });
  const providerAuth = googleSignInAuth();
  try {
    const result = await signInWithPopup(providerAuth, googleProvider, browserPopupRedirectResolver);
    update(await localRequest<LocalSession>("auth/exchange", { token: await result.user.getIdToken(), google: true }));
    void signOut(providerAuth).catch(() => {});
  } catch (error) {
    const code = (error as { code?: string }).code;
    if (code === "auth/popup-blocked" || code === "auth/operation-not-supported-in-this-environment") {
      try {
        storageSet("sessionStorage", redirectKey, "1");
        await signInWithRedirect(providerAuth, googleProvider);
        return;
      } catch { storageSet("sessionStorage", redirectKey, null); }
    }
    if (code !== "auth/popup-closed-by-user" && code !== "auth/cancelled-popup-request") {
      update({ error: "Не удалось войти через Google. Повторите попытку в Safari или Chrome." });
    }
  } finally { update({ busy: false }); }
}

async function loginAsGuest() {
  update({ error: null, busy: true });
  try { update(await localRequest<LocalSession>("auth/guest", {})); }
  catch { update({ error: "Не удалось открыть гостевую библиотеку. Попробуйте ещё раз." }); }
  finally { update({ busy: false }); }
}

async function logout() {
  try {
    update(await localRequest<LocalSession>("auth/logout", {}));
    storageSet("localStorage", restoredKey, "1");
  } catch { update({ error: "Не удалось завершить сессию. Попробуйте ещё раз." }); }
}

/** The server erases the family and returns whichever one stays open in this browser. */
export async function finishAccountDeletion(uid: string, token?: string) {
  const session = await localRequest<LocalSession>("account/delete", { uid, token });
  // Otherwise the next start would exchange an old Firebase guest for the same, now empty, family.
  storageSet("localStorage", restoredKey, "1");
  update(session);
}

export function currentLocalUser() { return state.user; }
export async function chooseLocalFamily(uid: string) {
  update(await localRequest<LocalSession>("auth/select", { uid }));
}

export function useLocalAuth() {
  const current = useSyncExternalStore(subscribe, snapshot);
  useEffect(() => { initial ??= boot(); }, []);
  return { ...current, login, loginAsGuest, logout };
}
