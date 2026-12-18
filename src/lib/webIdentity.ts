import { bookserOrigin } from "./appAddress";
import { isNativeApp } from "./platform";

// Only the registered HTTPS origin can use these browser clients. Capacitor
// must always use native sheets, including on a device opening a web link.
export const directWebSignIn = !isNativeApp && globalThis.location?.origin === bookserOrigin;
const googleClient = import.meta.env.VITE_GOOGLE_WEB_CLIENT_ID;
const googleScript = "https://accounts.google.com/gsi/client";
const appleScript = "https://appleid.cdn-apple.com/appleauth/static/jsapi/appleid/1/en_US/appleid.auth.js";
const appleCallback = bookserOrigin + "/__/auth/handler";

type GoogleAccounts = {
  initTokenClient(options: {
    client_id: string; scope: string; prompt: string; include_granted_scopes: boolean;
    callback: (response: { access_token?: string; error?: string }) => void;
    error_callback: (error: { type: string }) => void;
  }): { requestAccessToken(): void };
};
type AppleAuth = {
  init(options: {
    clientId: string; scope: string; redirectURI: string; state: string; nonce: string; usePopup: true;
  }): void;
  signIn(): Promise<{ authorization?: { state?: string; id_token?: string } }>;
};
const api = globalThis as typeof globalThis & {
  google?: { accounts?: { oauth2?: GoogleAccounts } };
  AppleID?: { auth?: AppleAuth };
};
const googleApi = () => api.google?.accounts?.oauth2;
const appleApi = () => api.AppleID?.auth;

function problem(code: string) { return Object.assign(new Error(code), { code: "auth/" + code }); }

// Warm only the public SDK, never ask for an identity until the parent taps.
// A blocked request must leave the guest button working and allow retry.
function loader<T>(url: string, read: () => T | undefined) {
  let pending: Promise<T> | undefined;
  return () => {
    const ready = read();
    if (ready) return Promise.resolve(ready);
    return pending ??= new Promise<T>((resolve, reject) => {
      const script = document.createElement("script");
      const fail = () => {
        clearTimeout(timer);
        script.onload = script.onerror = null;
        script.remove();
        reject(problem("network-request-failed"));
      };
      const timer = setTimeout(fail, 10000);
      script.src = url;
      script.async = true;
      script.referrerPolicy = "strict-origin";
      script.onerror = fail;
      script.onload = () => {
        clearTimeout(timer);
        const sdk = read();
        if (sdk) resolve(sdk); else fail();
      };
      document.head.append(script);
    }).finally(() => { pending = undefined; });
  };
}
const loadGoogle = loader(googleScript, googleApi);
const loadApple = loader(appleScript, appleApi);
export function prepareGoogle() {
  if (directWebSignIn && googleClient) void loadGoogle().catch(() => {});
}

// Limit the wait for a popup whose callback gets lost on mobile. Late
// callbacks can only settle an expired promise, never exchange credentials.
export function accountChoice<T>(work: Promise<T>) {
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(problem("network-request-failed")), 180000);
  });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
}

export async function googleAccessToken() {
  if (!directWebSignIn || !googleClient) throw problem("operation-not-allowed");
  const google = googleApi() ?? await loadGoogle();
  // Open synchronously on the click when the SDK is ready, especially on
  // Safari. GIS owns the popup and validates the response. No custom message
  // listener, token in a URL, storage, or access to unrelated Google APIs.
  return accountChoice(new Promise<string>((resolve, reject) => {
    const client = google.initTokenClient({
      client_id: googleClient, scope: "openid email profile", include_granted_scopes: false, prompt: "select_account",
      callback: response => {
        if (response.error === "access_denied") reject(problem("user-cancelled"));
        else if (response.error || !response.access_token) reject(problem("no-credential"));
        else resolve(response.access_token);
      },
      error_callback: ({ type }) => reject(problem(type === "popup_closed" ? "popup-closed-by-user"
        : type === "popup_failed_to_open" ? "popup-blocked" : "network-request-failed")),
    });
    client.requestAccessToken();
  }));
}

// Read the public Services ID from Firebase. Never navigate to this probe,
// use its state, or treat the iOS bundle ID as a web client.
async function discoverAppleClient(): Promise<string | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);
  try {
    const response = await fetch("https://identitytoolkit.googleapis.com/v1/accounts:createAuthUri?key=" +
      encodeURIComponent(import.meta.env.VITE_FIREBASE_API_KEY), {
      method: "POST", headers: { "Content-Type": "application/json" }, credentials: "omit",
      body: JSON.stringify({ providerId: "apple.com", continueUri: appleCallback, oauthScope: "name email" }),
      cache: "no-store", signal: controller.signal,
    });
    if (!response.ok) return null;
    const url = new URL((await response.json()).authUri);
    const service = url.searchParams.get("client_id");
    return url.origin === "https://appleid.apple.com" && url.pathname === "/auth/authorize"
      && service && service !== "kz.bookser.app" && url.searchParams.get("redirect_uri") === appleCallback
      ? service : null;
  } catch { return null; }
  finally { clearTimeout(timer); }
}

let check: { expires: number; client: Promise<string | null> } | undefined;
export async function appleWebReady() {
  if (!directWebSignIn) return false;
  if (!check || check.expires <= Date.now()) {
    check = { expires: Date.now() + 300000, client: discoverAppleClient() };
  }
  const client = await check.client;
  if (client) void loadApple().catch(() => {});
  return !!client;
}

const hex = (value: Uint8Array) => Array.from(value, byte => byte.toString(16).padStart(2, "0")).join("");
const random = () => hex(crypto.getRandomValues(new Uint8Array(32)));

export async function appleProof() {
  if (!await appleWebReady()) throw problem("operation-not-allowed");
  const clientId = await check?.client;
  if (!clientId) throw problem("operation-not-allowed");
  const apple = appleApi() ?? await loadApple();
  const state = random(), rawNonce = random();
  const nonce = hex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(rawNonce))));
  apple.init({ clientId, scope: "name email", redirectURI: appleCallback, state, nonce, usePopup: true });
  const result = await accountChoice(apple.signIn()).catch((error: { error?: string }) => {
    if (error?.error === "popup_closed_by_user" || error?.error === "user_cancelled_authorize") throw problem("user-cancelled");
    if (error?.error === "popup_blocked_by_browser") throw problem("popup-blocked");
    throw error;
  });
  const proof = result?.authorization;
  if (!proof?.id_token || proof.state !== state) throw problem("no-credential");
  return { idToken: proof.id_token, rawNonce };
}
