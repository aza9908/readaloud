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
 *   VITE_APPLE_WEB_SIGNIN=0  — disable Apple web. Otherwise check the Services ID on the live site
 *                              (VITE_APPLE_SIGN_IN=1 is the older name and still works)
 *   VITE_TELEGRAM_BOT_ID=123 — numeric id of the bot whose domain is set in BotFather
 * In the iPhone app «Войти через Apple» is always shown (App Store rule 4.8).
 *
 * On bookser.airl.kz the official Google and Apple SDKs open their own
 * account chooser. Firebase verifies the proof in the background. Only
 * legacy hosts use a Firebase popup. See docs/AUTH_DOMAIN.md.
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
import { accountChoice, appleProof, appleWebReady, directWebSignIn, googleAccessToken, prepareGoogle } from "./webIdentity";

export type AccountProvider = "google" | "apple" | "telegram";
export type TelegramProof = { id: number; first_name?: string; last_name?: string; username?: string; photo_url?: string; auth_date: number; hash: string };

export const appleWebFlag = import.meta.env.VITE_APPLE_WEB_SIGNIN || import.meta.env.VITE_APPLE_SIGN_IN;
export const APPLE_SIGN_IN = isNativeApp || (!directWebSignIn && appleWebFlag === "1");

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

/** Older deployments with a first-party Firebase auth helper support same-tab redirects. */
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
  const result = await accountChoice(provider === "apple"
    ? FirebaseAuthentication.signInWithApple({ skipNativeAuth: true, scopes: ["email", "name"] })
    : FirebaseAuthentication.signInWithGoogle({ skipNativeAuth: true }));
  const idToken = result.credential?.idToken;
  if (!idToken || (result.credential?.providerId && result.credential.providerId !== provider + ".com")
    || (provider === "apple" && !result.credential?.nonce)) {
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
  if (directWebSignIn) {
    if (provider === "apple") {
      return appleProof().then(proof => signInWithCredential(providerAuth, new OAuthProvider("apple.com").credential(proof)));
    }
    return googleAccessToken().then(token => signInWithCredential(providerAuth, GoogleAuthProvider.credential(null, token)));
  }
  return signInWithPopup(providerAuth, authProvider, browserPopupRedirectResolver);
}

/** Preload the single provider when the parent opens a confirmation step.
 * No popup and no token request until the actual confirmation tap. */
export function prepareParentProof(uid: string) {
  if (!directWebSignIn) return;
  const provider = providerFor(uid);
  if (provider === "apple") void appleWebReady();
  if (provider === "google") prepareGoogle();
}

/** A fresh Firebase sign-in in the helper app instance. Call `done()` once the token has been used. */
export async function firebaseProof(provider: "google" | "apple"): Promise<{ user: User; token: string; done: () => void }> {
  const providerAuth = googleSignInAuth();
  const { user } = await firebaseSignIn(providerAuth, provider, firebaseProvider(provider, true));
  const done = () => void signOut(providerAuth).catch(() => {});
  try { return { user, token: await user.getIdToken(), done }; }
  catch (error) { done(); throw error; }
}

type TelegramWidget = { Login: { auth: (options: { bot_id: number; lang?: string }, callback: (user: TelegramProof | false) => void) => void } };
let widget: Promise<TelegramWidget> | undefined;

function telegramWidget() {
  const api = (window as unknown as { Telegram?: TelegramWidget }).Telegram;
  return api?.Login?.auth ? api : undefined;
}

function loadTelegram(): Promise<TelegramWidget> {
  const ready = telegramWidget();
  if (ready) return Promise.resolve(ready);
  widget ??= new Promise<TelegramWidget>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://telegram.org/js/telegram-widget.js?22";
    script.async = true;
    const fail = () => {
      clearTimeout(timer);
      script.remove();
      reject(new Error("telegram-unavailable"));
    };
    const timer = setTimeout(fail, 12000);
    script.onload = () => {
      clearTimeout(timer);
      const loaded = telegramWidget();
      if (loaded) resolve(loaded); else fail();
    };
    script.onerror = fail;
    document.head.append(script);
  }).catch(error => {
    widget = undefined;
    throw error;
  });
  return widget;
}

/** Start loading on intent, so the tap can open Telegram synchronously on Safari. */
export function prepareTelegram() {
  if (!isNativeApp && TELEGRAM_BOT_ID) void loadTelegram().catch(() => {});
}

/** Opens Telegram's own confirmation window. Resolves null if the parent closes it. */
export async function telegramProof(): Promise<TelegramProof | null> {
  if (!TELEGRAM_BOT_ID || isNativeApp) throw new Error("telegram-unavailable");
  const telegram = telegramWidget() ?? await loadTelegram();
  let timer: ReturnType<typeof setTimeout>;
  return new Promise<TelegramProof | null>((resolve, reject) => {
    timer = setTimeout(() => reject(new Error("telegram-timeout")), 120000);
    telegram.Login.auth(
      { bot_id: TELEGRAM_BOT_ID, lang: document.documentElement.lang || "ru" },
      user => resolve(user || null),
    );
  }).finally(() => clearTimeout(timer));
}
