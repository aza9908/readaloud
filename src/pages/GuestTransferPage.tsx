import { useEffect, useRef, useState } from "react";
import { getAuth, signInWithCustomToken, type User } from "firebase/auth";
import { getFunctions, httpsCallable } from "firebase/functions";
import { app, familyApp, familySlots, rememberFamily, selectFamily } from "@/lib/firebase";
import { bookserOrigin, oldBookserHost, transferPath, readingReturnPath } from "@/lib/appAddress";
import { useGuidePreferences } from "@/hooks/useGuidePreferences";
import { transferLanguage, TRANSFER_COPY } from "@/lib/accessCopy";
import { BookserWordmark } from "@/components/ReadingWorld";

const pendingKey = "bookser.transfer.pending";
const legacyOrigin = "https://" + oldBookserHost;
const flags = new URLSearchParams(window.location.hash.slice(1));
const hex = (bytes: Uint8Array) => Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
const call = httpsCallable<Record<string, string>, { ticket?: string; token?: string; uid?: string }>(
  getFunctions(app, "europe-west1"), "transferBookserGuest");
export function stayOnLegacy(): boolean {
  try { return sessionStorage.getItem("bookser.stay") === "1"; } catch { return false; }
}

export function guestAlreadyMoved(uid: string | undefined) {
  try { return Boolean(uid && localStorage.getItem("bookser.guest.moved") === uid); } catch { return false; }
}

export default function GuestTransferPage({ user }: { user: Pick<User, "uid" | "isAnonymous"> | null }) {
  const legacy = window.location.origin === legacyOrigin;
  const { language: selected } = useGuidePreferences();
  const language = legacy ? transferLanguage(flags.get("ui"), selected) : selected;
  const c = TRANSFER_COPY[language];
  const [error, setError] = useState<"failed" | "start" | "denied" | null>(null);
  const [busy, setBusy] = useState(!legacy);
  const started = useRef(false);
  const next = readingReturnPath(flags.get("next") || new URLSearchParams(window.location.search).get("next"));
  const oldGuest = Boolean(user?.isAnonymous);
  useEffect(() => {
    if (legacy && flags.has("done")) {
      try {
        if (user && flags.get("done") === sessionStorage.getItem("bookser.guest.challenge")) {
          localStorage.setItem("bookser.guest.moved",user.uid);
          sessionStorage.removeItem("bookser.guest.challenge"); sessionStorage.removeItem("bookser.stay");
        }
      } catch { /* The imported session is already available on the destination. */ }
      window.location.replace(bookserOrigin + next);
      return;
    }
    if (legacy || started.current || window.location.origin !== bookserOrigin) return;
    started.current = true;
    void (async () => {
      const family = flags.get("family");
      if (family) {
        history.replaceState(null, "", transferPath + "?next=" + encodeURIComponent(next));
        // A bookmark can select only a family already authenticated in this browser.
        for (const slot of new Set([app.name, ...familySlots()])) {
          const savedAuth = getAuth(familyApp(slot));
          await savedAuth.authStateReady();
          if (savedAuth.currentUser?.uid === family) {
            selectFamily(slot);
            window.location.replace(bookserOrigin + next);
            return;
          }
        }
      }
      if (flags.has("ticket")) {
        const ticket = flags.get("ticket")!;
        history.replaceState(null, "", transferPath);
        const stored = JSON.parse(sessionStorage.getItem(pendingKey) || "null");
        sessionStorage.removeItem(pendingKey);
        if (!stored || stored.until < Date.now() || !/^[a-f0-9]{64}$/.test(stored.verifier)) throw new Error();
        const { data } = await call({ action: "redeem", ticket, verifier: stored.verifier });
        if (!data.uid || !data.token) throw new Error();
        if (user?.uid !== data.uid) {
          const slot = user || app.name !== "[DEFAULT]" ? "bookser-guest-" + data.uid : app.name;
          if (user) rememberFamily(app.name);
          const imported = await signInWithCustomToken(getAuth(familyApp(slot)), data.token);
          if (imported.user.uid !== data.uid) throw new Error();
          rememberFamily(slot);
          selectFamily(slot);
        }
        window.location.replace(legacyOrigin + transferPath + "#" + new URLSearchParams({ done: stored.challenge, next: readingReturnPath(stored.next), ui: language }));
      } else {
        const verifier = hex(crypto.getRandomValues(new Uint8Array(32)));
        const challenge = hex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
        sessionStorage.setItem(pendingKey, JSON.stringify({ verifier, challenge, next, until: Date.now() + 600000 }));
        window.location.replace(legacyOrigin + transferPath + "#" + new URLSearchParams({ challenge, next, ui: language }));
      }
    })().catch(() => { setError("failed"); setBusy(false); });
  }, [legacy, next, user, language]);

  async function approve() {
    const challenge = flags.get("challenge") || "";
    if (!oldGuest || !/^[a-f0-9]{64}$/.test(challenge)) { setError("start"); return; }
    setBusy(true); setError(null);
    try {
      sessionStorage.setItem("bookser.guest.challenge", challenge);
      const { data } = await call({ action: "issue", challenge });
      if (!data.ticket) throw new Error();
      window.location.replace(bookserOrigin + transferPath + "#ticket=" + encodeURIComponent(data.ticket));
    } catch { setError("denied"); setBusy(false); }
  }
  function leave() {
    if (legacy && oldGuest) {
      try { sessionStorage.setItem("bookser.stay", "1"); } catch { /* Storage may be unavailable. */ }
      window.location.replace(next);
    } else window.location.replace(bookserOrigin + next);
  }
  return <main lang={language} className="world-shell max-w-xl py-10 space-y-6">
    <BookserWordmark />
    <h1 className="text-3xl font-bold">{c.title}</h1>
    <div className="card p-5 space-y-4">
      <p role="status">{busy ? c.opening : legacy && oldGuest ? c.move : legacy ? c.noSession : ""}</p>
      {error && <p role="alert">{c[error]}</p>}
      {!busy && legacy && oldGuest && <button className="world-primary" onClick={approve}>{c.confirm}</button>}
      {!busy && !legacy && <a className="world-primary" href={transferPath + "?next=" + encodeURIComponent(next)}>{c.retry}</a>}
      {!busy && <button className="world-secondary" onClick={leave}>{legacy && oldGuest ? c.stay : c.back}</button>}
    </div>
  </main>;
}
