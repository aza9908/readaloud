/**
 * parentSignIn.ts — how a parent proves who they are: Google, Apple or Telegram.
 *
 * Google and Apple go through Firebase Auth in a separate app instance, and only the
 * ID token is sent to the Bookser server, which then issues its own cookie.
 * Telegram uses the official Login widget: Telegram signs the user's fields with the
 * bot token and the server checks that signature (server/telegram.mjs).
 *
 * Apple and Telegram stay hidden until they are configured, so the site never shows
 * a button that cannot work:
 *   VITE_APPLE_SIGN_IN=1     — Apple provider enabled in Firebase Auth
 *   VITE_TELEGRAM_BOT_ID=123 — numeric id of the bot whose domain is set in BotFather
 */
import { browserPopupRedirectResolver, GoogleAuthProvider, OAuthProvider, signInWithPopup, signOut, type User } from "firebase/auth";
import { googleSignInAuth } from "./firebase";

export type AccountProvider = "google" | "apple" | "telegram";
export type TelegramProof = { id: number; first_name?: string; last_name?: string; username?: string; photo_url?: string; auth_date: number; hash: string };

export const APPLE_SIGN_IN = import.meta.env.VITE_APPLE_SIGN_IN === "1";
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

/** A fresh Firebase sign-in in the helper app instance. Call `done()` once the token has been used. */
export async function firebaseProof(provider: "google" | "apple"): Promise<{ user: User; token: string; done: () => void }> {
  const providerAuth = googleSignInAuth();
  const { user } = await signInWithPopup(providerAuth, firebaseProvider(provider, true), browserPopupRedirectResolver);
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
