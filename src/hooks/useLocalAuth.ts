import { useEffect, useSyncExternalStore } from "react";
import { browserPopupRedirectResolver, getRedirectResult, signInWithRedirect, signOut } from "firebase/auth";
import { app, auth, familyAuth, familySlots, googleProvider, googleSignInAuth, restoredKey } from "@/lib/firebase";
import { localRequest } from "@/lib/localData";
import { AUTH_ERRORS, providerProblem, type AuthProblem } from "@/lib/accessCopy";
import { useGuidePreferences } from "./useGuidePreferences";
import { isNativeApp } from "@/lib/platform";
import { directWebSignIn } from "@/lib/webIdentity";
import { firebaseProvider, firebaseSignIn, rememberProvider, sameSiteAuth, telegramProof, type AccountProvider } from "@/lib/parentSignIn";

export type LocalUser = { uid: string; isAnonymous: boolean };
export type LocalSession = { user: LocalUser | null; families: LocalUser[] };
/** Keep account actions exclusive until the server confirms the family. */
type AuthView = LocalSession & { loading: boolean; busy: boolean; signingIn: boolean; error: AuthProblem | null };
const redirectKey = "bookser.google-redirect";
let state: AuthView = { user: null, families: [], loading: true, busy: false, signingIn: false, error: null };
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

function previousFamilies() {
  if (isNativeApp || storageGet("localStorage", restoredKey) === "1") return;
  const slots = new Set([app.name, ...familySlots()]);
  // The local persistence checks are independent. Cookie-changing exchanges
  // below are deliberately sequential because each grant rotates the key.
  return Promise.allSettled([...slots].map(async slot => {
    const previous = slot === app.name ? auth : familyAuth(slot);
    await previous.authStateReady();
    return previous.currentUser;
  }));
}

// Reading old Firebase slots can take indefinitely on WebKit. A confirmed
// session never depends on that read. An explicit account action wins over
// a late import, and only the current write can rotate the cookie at a time.
let manualAction = false;
let importWrite: Promise<LocalSession> | undefined;

async function changeSession(route: string, data: unknown) {
  manualAction = true;
  if (importWrite) await importWrite.catch(() => {});
  return localRequest<LocalSession>(route, data);
}

async function importPrevious(previous: NonNullable<ReturnType<typeof previousFamilies>>, session: LocalSession) {
  let complete = true;
  for (const result of await previous) {
    if (manualAction) return;
    if (result.status === "rejected") { complete = false; continue; }
    const user = result.value;
    if (!user || session.families.some(family => family.uid === user.uid)) continue;
    try {
      const token = await user.getIdToken();
      if (manualAction) return;
      importWrite = localRequest<LocalSession>("auth/exchange", { token, activate: !session.user });
      session = await importWrite;
      if (!manualAction) update(session);
    } catch { complete = false; }
    finally { importWrite = undefined; }
  }
  if (manualAction) return;
  if (complete) storageSet("localStorage", restoredKey, "1");
  else if (!session.user) update({ error: "restored" });
}

// Bound reads only. An abandoned read cannot later commit an auth exchange.
function readWithTimeout<T>(start: (signal: AbortSignal) => Promise<T>) {
  const controller = new AbortController();
  let timer: number;
  const expiry = new Promise<never>((_, reject) => {
    timer = window.setTimeout(() => {
      controller.abort();
      reject(new Error("Session lookup timed out"));
    }, 12000);
  });
  return Promise.race([start(controller.signal), expiry]).finally(() => window.clearTimeout(timer));
}

// A direct account picker can open during the initial session read. Keep
// the confirmed family private until the picker closes or the exchange wins.
let heldSession: LocalSession | undefined;
function providerBusy(view: AuthView) {
  return view.busy || view.signingIn || (view.loading && !directWebSignIn && !isNativeApp);
}

async function boot() {
  try {
    const previous = previousFamilies();
    // The value is the provider the parent chose ("1" from older builds means Google).
    const pending = isNativeApp ? null : storageGet("sessionStorage", redirectKey);
    const providerAuth = pending ? googleSignInAuth(true) : null;
    if (providerAuth) update({ signingIn: true });
    // Fetch the two independent proofs in parallel. Neither can rotate the
    // family until the initial cookie refresh has completed.
    const [restored, redirect] = await Promise.allSettled([
      readWithTimeout(signal => localRequest<LocalSession>("session", undefined, signal)),
      providerAuth ? readWithTimeout(async signal => {
        const result = await getRedirectResult(providerAuth, browserPopupRedirectResolver);
        if (!result || signal.aborted) return null;
        try { return { token: await result.user.getIdToken(), providerId: result.providerId }; }
        finally {
          // A late callback must not clear a newer account picker.
          if (!signal.aborted) void signOut(providerAuth).catch(() => {});
        }
      }) : null,
    ]);
    if (providerAuth) storageSet("sessionStorage", redirectKey, null);
    if (restored.status === "rejected") throw restored.reason;
    let session = restored.value;
    if (redirect.status === "rejected") {
      const provider = pending === "apple" ? "apple" : "google";
      const problem = providerProblem(redirect.reason?.code ?? "", provider);
      update({ ...session, loading: false, signingIn: false, error: problem === provider ? "login" : problem });
      return;
    }
    if (redirect.value) {
      session = await localRequest<LocalSession>("auth/exchange", { token: redirect.value.token, google: true, account: true });
      if (session.user) rememberProvider(session.user.uid, redirect.value.providerId === "apple.com" ? "apple" : "google");
    }
    if (state.busy) {
      heldSession = session;
      update({ loading: false });
      return;
    }
    // Publish the final identity once, even when redirecting from a guest.
    update({ ...session, loading: false, signingIn: false });
    if (previous) await importPrevious(previous, session);
  } catch {
    update({ loading: false, signingIn: state.busy, error: "restored" });
  }
}

const failure: Record<AccountProvider, AuthProblem> = isNativeApp
  ? { google: "nativeGoogle", apple: "nativeApple", telegram: "telegramWeb" }
  : { google: "google", apple: "apple", telegram: "telegram" };

async function login(provider: AccountProvider = "google", onAccountOpened?: () => void) {
  initial ??= boot();
  if (providerBusy(state) || (state.loading && provider === "telegram")) return;
  const restoring = state.loading;
  manualAction = true;
  update({ error: null, busy: true });
  if (provider === "telegram") {
    try {
      const proof = await telegramProof();
      if (!proof) return;
      const session = await changeSession("auth/telegram", { telegram: proof });
      update(session);
      if (session.user && !session.user.isAnonymous) onAccountOpened?.();
    } catch { update({ error: failure.telegram }); }
    finally { update({ busy: false }); }
    return;
  }
  const authProvider = provider === "apple" ? firebaseProvider("apple") : googleProvider;
  update({ signingIn: true });
  // Alternate hosts can still run the legacy same-site flow.
  if (!directWebSignIn && sameSiteAuth()) {
    try {
      storageSet("sessionStorage", redirectKey, provider);
      await signInWithRedirect(googleSignInAuth(), authProvider);
      return; // The page is leaving.
    } catch (error) {
      storageSet("sessionStorage", redirectKey, null);
      const problem = providerProblem((error as { code?: string }).code ?? "", provider);
      update({ busy: false, signingIn: false, error: problem });
      return;
    }
  }
  try {
    const providerAuth = googleSignInAuth();
    // In the iPhone app this is the native Apple / Google sheet; on the website, the popup.
    const result = await firebaseSignIn(providerAuth, provider, authProvider);
    try {
      const token = await readWithTimeout(async () => result.user.getIdToken());
      if (restoring) {
        await initial;
        if (!heldSession) throw new Error("Session lookup failed");
        // An exchange can rotate the cookie. Never restore a snapshot taken
        // before that write, even if the response is lost.
        heldSession = undefined;
      }
      const session = await changeSession("auth/exchange", { token, google: true, account: true });
      if (session.user) rememberProvider(session.user.uid, provider);
      update(session);
      // Return to the reader picker only once the new family session is active.
      if (session.user && !session.user.isAnonymous) onAccountOpened?.();
    } finally { void signOut(providerAuth).catch(() => {}); }
  } catch (error) {
    const code = String((error as { code?: unknown })?.code ?? "");
    // With a third-party authDomain a redirect would strand Safari on the
    // helper page. Keep the family here and let them allow the popup and retry.
    // The native sheet reports a parent who changed their mind as a plain error with code 1001 (Apple) or "canceled".
    const message = String((error as { message?: string })?.message ?? "");
    const cancelled = code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request"
      || code === "auth/user-cancelled" || code === "auth/redirect-cancelled-by-user"
      || /cancel/i.test(message) || (isNativeApp && (code === "1001" || code === "-5"
        || /\b1001\b|отмен(?:ил|ен|ён|а)|бас тарт/i.test(message)));
    // A provider that is not switched on gets its own sentence, never the raw Firebase error.
    const known = code && !isNativeApp ? providerProblem(code, provider) : null;
    if (!cancelled) update({ error: known && known !== provider ? known : failure[provider] });
  } finally {
    const verified = heldSession;
    heldSession = undefined;
    update({ ...verified, busy: false, signingIn: false });
  }
}

async function loginAsGuest(onGuestOpened?: () => void) {
  if (state.loading || state.busy) return;
  update({ error: null, busy: true });
  try {
    const session = await changeSession("auth/guest", {});
    if (!session.user) { update({ error: "guest" }); return; }
    update(session);
    // A concurrent sign-in can return an existing family instead. Never route it as a student.
    if (session.user.isAnonymous) onGuestOpened?.();
  } catch { update({ error: "guest" }); }
  finally { update({ busy: false }); }
}

async function logout() {
  try {
    update(await changeSession("auth/logout", {}));
    storageSet("localStorage", restoredKey, "1");
  } catch { update({ error: "logout" }); }
}

/** The server erases the family and returns whichever one stays open in this browser. */
export async function finishAccountDeletion(uid: string, proof?: { token?: string; telegram?: unknown }) {
  const session = await changeSession("account/delete", { uid, ...proof });
  // Otherwise the next start would exchange an old Firebase guest for the same, now empty, family.
  storageSet("localStorage", restoredKey, "1");
  update(session);
}

export function currentLocalUser() { return state.user; }
export async function chooseLocalFamily(uid: string) {
  update(await changeSession("auth/select", { uid }));
}

export function useLocalAuth() {
  const { language } = useGuidePreferences();
  const current = useSyncExternalStore(subscribe, snapshot);
  useEffect(() => { initial ??= boot(); }, []);
  const error = current.error ? AUTH_ERRORS[current.error][language] : null;
  return { ...current, providerBusy: providerBusy(current), error, login, loginAsGuest, logout };
}
