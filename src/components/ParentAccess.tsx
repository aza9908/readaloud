/**
 * ParentAccess — одно разрешение родителя на всё приложение.
 *
 * Код, контрольный вопрос и счётчик неверных попыток живут здесь, а не в
 * отдельных экранах: дашборд, подписка и удаление аккаунта спрашивают один и
 * тот же замок, и ребёнок не обнулит паузу, закрыв окно кода.
 *
 * Разрешение снимается:
 *  - через 10 минут после ввода кода (UNLOCK_TTL_MS);
 *  - когда приложение пробыло в фоне дольше минуты (BACKGROUND_GRACE_MS);
 *  - когда открыт профиль ребёнка (библиотека или книга).
 * Логика сроков чистая и покрыта тестами в parentGate.ts.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useLocation } from "wouter";
import { getParentAccess, type ParentAccess } from "@/lib/firestore";
import {
  gateStorageKey, initialGateState, isUnlockActive, parseGateState, unlockAfterHide, unlockAfterShow, unlockNow,
  BACKGROUND_GRACE_MS, UNLOCK_TTL_MS, type GateState, type UnlockState,
} from "@/lib/parentGate";

interface ParentAccessValue {
  uid: string;
  /** undefined — ещё грузится, null — не удалось прочитать. */
  access: ParentAccess | null | undefined;
  setAccess: (access: ParentAccess) => void;
  reload: () => void;
  unlocked: boolean;
  unlock: () => void;
  lock: () => void;
  gate: GateState;
  setGate: (gate: GateState) => void;
}

const Context = createContext<ParentAccessValue | null>(null);

/** Пути ребёнка: стоит открыть полку или книгу, родительское разрешение снимается. */
const childPath = (path: string) => ["/library", "/read/", "/home", "/heroes", "/progress"].some(prefix => path.startsWith(prefix));

export function ParentAccessProvider({ uid, children }: { uid: string; children: ReactNode }) {
  const [access, setAccess] = useState<ParentAccess | null | undefined>(undefined);
  const [attempt, setAttempt] = useState(0);
  const [unlock, setUnlock] = useState<UnlockState | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [gate, setGateState] = useState<GateState>(() => {
    try { return parseGateState(localStorage.getItem(gateStorageKey(uid)), Date.now()); } catch { return initialGateState(); }
  });
  const [location] = useLocation();

  useEffect(() => {
    let active = true;
    setAccess(undefined);
    getParentAccess(uid).then(value => { if (active) setAccess(value); }, () => { if (active) setAccess(null); });
    return () => { active = false; };
  }, [uid, attempt]);

  const setGate = useCallback((next: GateState) => {
    setGateState(next);
    try { localStorage.setItem(gateStorageKey(uid), JSON.stringify(next)); } catch { /* Приватное окно: пауза живёт до перезагрузки. */ }
  }, [uid]);

  // Открыли полку или книгу ребёнка — родительский режим закрыт.
  useEffect(() => { if (childPath(location)) setUnlock(null); }, [location]);

  // Фон дольше минуты снимает разрешение: телефон могли отдать ребёнку.
  useEffect(() => {
    const onVisibility = () => {
      const at = Date.now();
      setNow(at);
      setUnlock(state => document.visibilityState === "hidden" ? unlockAfterHide(state, at) : unlockAfterShow(state, at));
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  // Перерисовать ровно тогда, когда срок разрешения выйдет.
  useEffect(() => {
    if (!unlock) return;
    const ends = Math.min(unlock.unlockedAt + UNLOCK_TTL_MS, unlock.hiddenAt === null ? Infinity : unlock.hiddenAt + BACKGROUND_GRACE_MS + 1);
    const timer = window.setTimeout(() => setNow(Date.now()), Math.max(0, ends - Date.now()) + 50);
    return () => window.clearTimeout(timer);
  }, [unlock, now]);

  const value = useMemo<ParentAccessValue>(() => ({
    uid,
    access,
    setAccess,
    reload: () => setAttempt(n => n + 1),
    unlocked: isUnlockActive(unlock, Math.max(now, Date.now())),
    unlock: () => { const at = Date.now(); setNow(at); setUnlock(unlockNow(at)); },
    lock: () => setUnlock(null),
    gate,
    setGate,
  }), [uid, access, unlock, now, gate, setGate]);

  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useParentAccess(): ParentAccessValue {
  const value = useContext(Context);
  if (!value) throw new Error("useParentAccess outside ParentAccessProvider");
  return value;
}
