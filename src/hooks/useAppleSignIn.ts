import { useEffect, useState } from "react";
import { bookserOrigin } from "@/lib/appAddress";
import { isNativeApp } from "@/lib/platform";
import { APPLE_SIGN_IN, appleWebFlag } from "@/lib/parentSignIn";

// Probe only on the public sign-in screen. Never send a user's identity, navigate to
// the returned URL, or store its state/session. The Firebase SDK owns the real login.
async function appleWebReady(): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);
  try {
    const continueUri = "https://" + import.meta.env.VITE_FIREBASE_AUTH_DOMAIN + "/__/auth/handler";
    const response = await fetch("https://identitytoolkit.googleapis.com/v1/accounts:createAuthUri?key=" +
      encodeURIComponent(import.meta.env.VITE_FIREBASE_API_KEY), {
      method: "POST", headers: { "Content-Type": "application/json" }, credentials: "omit",
      body: JSON.stringify({ providerId: "apple.com", continueUri, oauthScope: "name email" }),
      cache: "no-store", signal: controller.signal,
    });
    if (!response.ok) return false;
    const url = new URL((await response.json()).authUri);
    const service = url.searchParams.get("client_id");
    return url.origin === "https://appleid.apple.com" && url.pathname === "/auth/authorize"
      && !!service && service !== "kz.bookser.app" && url.searchParams.get("redirect_uri") === continueUri;
  } catch { return false; }
  finally { clearTimeout(timer); }
}

let check: { expires: number; ready: Promise<boolean> } | undefined;
export function useAppleSignIn(offered = true) {
  const [available, setAvailable] = useState(APPLE_SIGN_IN);
  useEffect(() => {
    if (isNativeApp || !offered || appleWebFlag || location.origin !== bookserOrigin) return;
    let active = true;
    if (!check || check.expires <= Date.now()) {
      check = { expires: Date.now() + 300_000, ready: appleWebReady() };
    }
    void check.ready.then(ready => { if (active) setAvailable(ready); });
    return () => { active = false; };
  }, [offered]);
  return available;
}
