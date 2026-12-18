import { useEffect, useState } from "react";
import {
  browserPopupRedirectResolver,
  getRedirectResult,
  onAuthStateChanged,
  signInAnonymously,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from "firebase/auth";
import { auth, googleProvider } from "@/lib/firebase";
import { LEGACY_HOST, LOCAL_DATA } from "@/lib/localData";
import { firebaseProvider, sameSiteAuth, type AccountProvider } from "@/lib/parentSignIn";
import { useLocalAuth } from "./useLocalAuth";
import { AUTH_ERRORS, authProblem, type AuthProblem } from "@/lib/accessCopy";
import { useGuidePreferences } from "./useGuidePreferences";

function useFirebaseAuth() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const { language } = useGuidePreferences();
  const [problem, setError] = useState<AuthProblem | null>(null);
  const error = problem ? AUTH_ERRORS[problem][language] : null;

  useEffect(() => {
    // CRITICAL: without this, the signInWithRedirect flow silently does nothing
    // when the user comes back to the page. This was a real bug.
    getRedirectResult(auth).catch((e: { code?: string }) => {
      const msg = authProblem(e?.code ?? "");
      if (msg) setError(msg);
    });

    return onAuthStateChanged(auth, (u) => {
      setUser(u);
      setLoading(false);
    });
  }, []);

  const login = async (provider: AccountProvider = "google") => {
    setError(null);
    if (provider === "telegram") { setError("telegramWeb"); return; }
    const authProvider = provider === "apple" ? firebaseProvider("apple") : googleProvider;
    setBusy(true);
    try {
      // Popup first — best UX on desktop.
      await signInWithPopup(auth, authProvider, browserPopupRedirectResolver);
    } catch (e) {
      const code = (e as { code?: string })?.code ?? "";
      // On a separate Firebase origin the callback cannot reliably restore
      // the parent’s session. Never leave this page on cancellation.
      if (sameSiteAuth() && (code === "auth/popup-blocked" || code === "auth/operation-not-supported-in-this-environment")) {
        try {
          await signInWithRedirect(auth, authProvider);
          return; // page navigates away
        } catch (e2) {
          const msg = authProblem((e2 as { code?: string })?.code ?? "");
          if (msg) setError(msg);
        }
      } else {
        const msg = authProblem(code);
        if (msg) setError(msg);
      }
    } finally {
      setBusy(false);
    }
  };

  /** Guest mode — real uid, works without domain whitelisting. */
  const loginAsGuest = async () => {
    setError(null);
    setBusy(true);
    try {
      await signInAnonymously(auth);
    } catch (e) {
      const code = (e as { code?: string })?.code ?? "";
      setError(authProblem(code, true));
    } finally {
      setBusy(false);
    }
  };

  const logout = () => signOut(auth);

  return { user, loading, busy, signingIn: busy, error, login, loginAsGuest, logout };
}

export const useAuth = LOCAL_DATA && !LEGACY_HOST ? useLocalAuth : useFirebaseAuth;
