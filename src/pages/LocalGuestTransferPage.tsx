import { useEffect, useRef, useState } from "react";
import { auth } from "@/lib/firebase";
import { bookserOrigin, oldBookserHost, readingReturnPath, transferPath } from "@/lib/appAddress";
import { issueTransfer, LEGACY_HOST, localRequest } from "@/lib/localData";
import { BookserWordmark } from "@/components/ReadingWorld";

const oldOrigin = "https://" + oldBookserHost;
const pendingKey = "bookser.transfer.vps";
const hex = (bytes: Uint8Array) => Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
const proofPattern = /^[a-f0-9]{64}$/;

export default function LocalGuestTransferPage() {
  const [error, setError] = useState("");
  const started = useRef(false);
  const nextParam = new URLSearchParams(window.location.search).get("next");
  const flags = new URLSearchParams(window.location.hash.slice(1));
  const next = readingReturnPath(flags.get("next") || nextParam);
  const retry = transferPath + "?next=" + encodeURIComponent(next);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void (async () => {
      if (LEGACY_HOST) {
        const challenge = flags.get("challenge") || "";
        if (!proofPattern.test(challenge)) { window.location.replace(bookserOrigin + retry); return; }
        await auth.authStateReady();
        const user = auth.currentUser;
        if (!user) throw new Error("No legacy session");
        const { ticket } = await issueTransfer(await user.getIdToken(), challenge);
        window.location.replace(bookserOrigin + transferPath + "#" + new URLSearchParams({ ticket, next }));
        return;
      }

      const family = flags.get("family");
      if (family) {
        try {
          await localRequest("auth/select", { uid: family });
          window.location.replace(next);
          return;
        } catch { /* Start a new proof from the old site. */ }
      }
      const ticket = flags.get("ticket");
      if (ticket) {
        history.replaceState(null, "", retry);
        const pending = JSON.parse(sessionStorage.getItem(pendingKey) || "null");
        if (!pending || pending.until < Date.now() || !proofPattern.test(pending.verifier || "")) throw new Error("Missing transfer proof");
        await localRequest("transfer/redeem", { ticket, verifier: pending.verifier });
        sessionStorage.removeItem(pendingKey);
        window.location.replace(readingReturnPath(pending.next));
        return;
      }
      const verifier = hex(crypto.getRandomValues(new Uint8Array(32)));
      const challenge = hex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
      sessionStorage.setItem(pendingKey, JSON.stringify({ verifier, next, until: Date.now() + 600000 }));
      window.location.replace(oldOrigin + transferPath + "#" + new URLSearchParams({ challenge, next }));
    })().catch(() => setError("Откройте перенос в том же браузере, где дети читали раньше, чтобы восстановить прежнюю гостевую библиотеку."));
  }, [flags, next, retry]);

  return <main className="world-shell max-w-xl py-10 space-y-6">
    <BookserWordmark />
    <h1 className="text-3xl font-bold">Восстановление гостевой библиотеки</h1>
    <div className="card p-5 space-y-4">
      {error ? <>
        <p role="alert">{error}</p>
        <a className="world-primary" href={bookserOrigin + retry}>Повторить перенос</a>
        <a className="world-secondary" href={bookserOrigin + next}>Открыть Bookser</a>
      </> : <p role="status">Открываем ваши книги и закладки…</p>}
    </div>
  </main>;
}
