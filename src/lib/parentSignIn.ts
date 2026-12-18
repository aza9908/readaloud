/**
 * parentSignIn.ts — how a parent proves who they are: Google, Apple or Telegram.
 *
 * Google and Apple go through Firebase Auth in a separate app instance, and only the
 * ID token is sent to the Bookser server, which then issues its own cookie.
 * Telegram uses the official Login widget: Telegram signs the user's fields with the
 * bot token and the server checks that signature (server/telegram.mjs).
 *
 * Apple and Telegram stay hidden on the website until they are configured, so the site never
 * shows a button that cannot work:
 *   VITE_APPLE_WEB_SIGNIN=1  — force Apple web on. 0 disables it. By default, check web readiness
 *                              (VITE_APPLE_SIGN_IN=1 is the older name and still works)
 *   VITE_TELEGRAM_BOT_ID=123 — numeric id of the bot whose domain is set in BotFather
 * In the iPhone app «Войти через Apple» is always shown (App Store rule 4.8).
 *
 * Where Google and Apple open on the website depends on VITE_FIREBASE_AUTH_DOMAIN. With the
 * fallback (readai-4f87b.firebaseapp.com) the popup shows Firebase's own page and Google says
 * «to continue to readai-4f87b.firebaseapp.com». With bookser.airl.kz (nginx proxies /__/auth/
 * and /__/firebase/init.json to Firebase, deploy/bookser-firebase-auth.conf) the parent only
 * sees bookser.airl.kz, and the sign-in runs as a same-tab redirect: Safari and iOS WebKit
 * partition third-party storage, which breaks a redirect through another site but not
 * through our own. Switch-over and rollback: docs/AUTH_DOMAIN.md.
 *
 * Inside the iPhone app (Capacitor, page served from capacitor://localhost) neither
 * signInWithPopup nor signInWithRedirect works: WKWebView has no popup, Google refuses
 * its sign-in page in embedded web views, and the redirect never returns to a
 * capacitor:// origin. There the native sheets do the work through
 * @capacitor-firebase/authentication with `skipNativeAuth`: the plugin returns the
 * provider's ID token and nonce, and the Firebase JS SDK turns them into the same
 * Firebase user with signInWithCredential. The server sees no difference.
 * Requirements on the Apple side are listed in docs/APP_STORE.md (Sign in with Apple).
 */
import {
  browserPopupRedirectResolver, GoogleAuthProvider, OAuthProvider, signInWithCredential, signInWithPopup, signOut,
  type Auth, type AuthProvider, type User, type UserCredential,
} from "firebase/auth";
import { googleSignInAuth } from "./firebase";
import { isNativeApp } from "./platform";

export type AccountProvider = "google" | "apple" | "telegram";
export type TelegramProof = { id: number; first_name?: string; last_name?: string; username?: string; photo_url?: string; auth_date: number; hash: string };

export const appleWebFlag = import.meta.env.VITE_APPLE_WEB_SIGNIN || import.meta.env.VITE_APPLE_SIGN_IN;
export const APPLE_SIGN_IN = isNativeApp || appleWebFlag === "1";

/** iPhone, iPad (iPadOS reports «Macintosh» with touch) and Mac: «Войти через Apple» goes first there. */
export function appleDevice(): boolean {
  if (isNativeApp) return true;
  const nav = globalThis.navigator;
  if (!nav) return false;
  return /iPhone|iPad|iPod|Macintosh|Mac OS X/.test(nav.userAgent) || nav.platform === "MacIntel";
}

/** The sign-in buttons in the order Apple's and Google's guidelines expect on this device. */
export function providerOrder(apple = APPLE_SIGN_IN): ("apple" | "google")[] {
  if (!apple) return ["google"];
  return appleDevice() ? ["apple", "google"] : ["google", "apple"];
}

/** The Firebase auth helper is served from this very site (see the header): sign in by a same-tab redirect. */
export function sameSiteAuth(domain = import.meta.env.VITE_FIREBASE_AUTH_DOMAIN ?? "", host = globalThis.location?.host ?? ""): boolean {
  return !isNativeApp && !!domain && domain === host;
}
export const TELEGRAM_BOT_ID = /^\d+$/.test(import.meta.env.VITE_TELEGRAM_BOT_ID ?? "") ? Number(import.meta.env.VITE_TELEGRAM_BOT_ID) : 0;

const providerKey = (uid: string) => "bookser.provider." + uid;

/** Remembers which button a family used, so a later confirmation asks for the same account. */
export function rememberProvider(uid: string, provider: AccountProvider) {
  try { localStorage.setItem(providerKey(uid), provider); } catch { /* A private window still signs in. */ }
}

export function providerFor(uid: string): AccountProvider {
  if (uid.startsWith("telegram-")) return "telegram";
  try { if (localStorage.getItem(providerKey(uid)) === "apple") return "apple"; } catch { /* Fall back to Google. */ }
  return "google";
}

export function firebaseProvider(provider: "google" | "apple", chooseAccount = false) {
  if (provider === "apple") {
    const apple = new OAuthProvider("apple.com");
    apple.addScope("email");
    apple.addScope("name");
    apple.setCustomParameters({ locale: document.documentElement.lang || "ru" });
    return apple;
  }
  const google = new GoogleAuthProvider();
  if (chooseAccount) google.setCustomParameters({ prompt: "select_account" });
  return google;
}

/** Native Apple / Google sheet → Firebase credential → Firebase user in `providerAuth`. iPhone app only. */
async function nativeSignIn(providerAuth: Auth, provider: "google" | "apple"): Promise<UserCredential> {
  // Loaded only in the app: the web bundle never needs the plugin.
  const { FirebaseAuthentication } = await import("@capacitor-firebase/authentication");
  const result = provider === "apple"
    ? await FirebaseAuthentication.signInWithApple({ skipNativeAuth: true, scopes: ["email", "name"] })
    : await FirebaseAuthentication.signInWithGoogle({ skipNativeAuth: true });
  const idToken = result.credential?.idToken;
  if (!idToken || (provider === "apple" && !result.credential?.nonce)) {
    throw Object.assign(new Error("native-sign-in-no-credential"), { code: "auth/no-credential" });
  }
  const credential = provider === "apple"
    ? new OAuthProvider("apple.com").credential({ idToken, rawNonce: result.credential?.nonce })
    : GoogleAuthProvider.credential(idToken, result.credential?.accessToken);
  return signInWithCredential(providerAuth, credential);
}

/**
 * One sign-in in the helper app instance, whichever way works where we run: the browser
 * popup on the website, the native sheet in the iPhone app. Throws Firebase-style errors
 * (`code`), so callers keep one error path.
 */
export function firebaseSignIn(providerAuth: Auth, provider: "google" | "apple", authProvider: AuthProvider): Promise<UserCredential> {
  if (isNativeApp) return nativeSignIn(providerAuth, provider);
  return signInWithPopup(providerAuth, authProvider, browserPopupRedirectResolver);
}

/** A fresh Firebase sign-in in the helper app instance. Call `done()` once the token has been used. */
export async function firebaseProof(provider: "google" | "apple"): Promise<{ user: User; token: string; done: () => void }> {
  const providerAuth = googleSignInAuth();
  const { user } = await firebaseSignIn(providerAuth, provider, firebaseProvider(provider, true));
  return { user, token: await user.getIdToken(), done: () => void signOut(providerAuth).catch(() => {}) };
}

type TelegramWidget = { Login: { auth: (options: { bot_id: number; request_access?: string; lang?: string }, callback: (user: TelegramProof | false) => void) => void } };
let widget: Promise<TelegramWidget> | undefined;

function loadTelegram(): Promise<TelegramWidget> {
  const ready = (window as unknown as { Telegram?: TelegramWidget }).Telegram;
  if (ready?.Login) return Promise.resolve(ready);
  widget ??= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://telegram.org/js/telegram-widget.js?22";
    script.async = true;
    script.onload = () => {
      const loaded = (window as unknown as { Telegram?: TelegramWidget }).Telegram;
      if (loaded?.Login) resolve(loaded); else reject(new Error("telegram-unavailable"));
    };
    script.onerror = () => { widget = undefined; reject(new Error("telegram-unavailable")); };
    document.head.append(script);
  });
  return widget;
}

/** Opens Telegram's own confirmation window. Resolves null if the parent closes it. */
export async function telegramProof(): Promise<TelegramProof | null> {
  if (!TELEGRAM_BOT_ID) throw new Error("telegram-unavailable");
  const telegram = await loadTelegram();
  return new Promise(resolve => telegram.Login.auth(
    { bot_id: TELEGRAM_BOT_ID, request_access: "write", lang: document.documentElement.lang || "ru" },
    user => resolve(user || null),
  ));
}
