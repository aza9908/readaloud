import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { isUnlockActive, unlockNow, unlockAfterHide, unlockAfterShow, UNLOCK_TTL_MS } from "@/lib/parentGate";
import { ParentGate } from "./ParentGate";

type Approval = () => boolean;

/** One approval per mounted action. Neither operation unlocks the dashboard.
 * A new PIN after timeout keeps the draft but invalidates every pending callback. */
export function ParentAction({ purpose, onCancel, children }: {
  purpose: "upload" | "share"; onCancel: () => void; children: (approved: Approval) => ReactNode;
}) {
  const [approved, setApproved] = useState<Approval | null>(null);
  const [locked, setLocked] = useState(true);
  const live = useRef<Approval | null>(null);
  const session = useRef<ReturnType<typeof unlockNow> | null>(null);

  function unlock() {
    if (document.hidden) return;
    session.current = unlockNow(Date.now());
    const check = (): boolean => live.current === check && !document.hidden && isUnlockActive(session.current, Date.now());
    live.current = check;
    setApproved(() => check);
    setLocked(false);
  }

  useLayoutEffect(() => {
    if (!approved || locked || !session.current) return;
    live.current = approved;
    function expire() {
      live.current = null;
      setLocked(true);
    }
    function visibility() {
      const now = Date.now();
      session.current = document.hidden ? unlockAfterHide(session.current, now) : unlockAfterShow(session.current, now);
      if (!session.current) expire();
    }
    const timer = setTimeout(expire, Math.max(0, session.current.unlockedAt + UNLOCK_TTL_MS - Date.now()));
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("pagehide", expire);
    return () => {
      live.current = null;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("pagehide", expire);
    };
  }, [approved, locked]);

  return <>
    {approved && children(approved)}
    {locked && <ParentGate purpose={purpose} onCancel={onCancel} onUnlocked={unlock} />}
  </>;
}
