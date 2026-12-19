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
 *  - при смене экрана или уходе со страницы.
 * Логика сроков чистая и покрыта тестами в parentGate.ts.
 */
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useLocation } from "wouter";
import { getParentAccess, type ParentAccess } from "@/lib/firestore";
import {
  canUseApproval, gateStorageKey, initialGateState, isUnlockActive, parseGateState, unlockAfterHide, unlockAfterShow, unlockNow,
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
  /** Проверка перед системным окном, привязанная к текущему разрешению. */
  captureApproval: () => () => boolean;
  gate: GateState;
  setGate: (gate: GateState) => void;
}

const Context = createContext<ParentAccessValue | null>(null);

export function ParentAccessProvider({ uid, children }: { uid: string; children: ReactNode }) {
  const [access, setAccess] = useState<ParentAccess | null | undefined>(undefined);
  const [attempt, setAttempt] = useState(0);
  const [unlock, setUnlock] = useState<UnlockState | null>(null);
  const live = useRef<UnlockState | null>(null);
  const update = useCallback((next: UnlockState | null) => {
    live.current = next;
    setUnlock(next);
  }, []);
  const lock = useCallback(() => update(null), [update]);
  const captureApproval = useCallback(() => {
    const approved = live.current;
    return () => canUseApproval(approved, live.current, !document.hidden, Date.now());
  }, []);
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

  // Включает возврат на выбор профиля кнопкой браузера и восстановление из bfcache.
  useLayoutEffect(() => {
    lock();
    window.addEventListener("pagehide", lock);
    return () => {
      live.current = null;
      window.removeEventListener("pagehide", lock);
    };
  }, [location, uid, lock]);

  // Фон дольше минуты снимает разрешение: телефон могли отдать ребёнку.
  useEffect(() => {
    const onVisibility = () => {
      const at = Date.now();
      update(document.hidden ? unlockAfterHide(live.current, at) : unlockAfterShow(live.current, at));
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [update]);

  // Перерисовать ровно тогда, когда срок разрешения выйдет.
  useEffect(() => {
    if (!unlock) return;
    const ends = Math.min(unlock.unlockedAt + UNLOCK_TTL_MS, unlock.hiddenAt === null ? Infinity : unlock.hiddenAt + BACKGROUND_GRACE_MS + 1);
    const timer = window.setTimeout(() => {
      if (live.current === unlock) lock();
    }, Math.max(0, ends - Date.now()));
    return () => window.clearTimeout(timer);
  }, [unlock, lock]);

  const value = useMemo<ParentAccessValue>(() => ({
    uid,
    access,
    setAccess,
    reload: () => setAttempt(n => n + 1),
    unlocked: isUnlockActive(unlock, Date.now()),
    unlock: () => update(unlockNow(Date.now())),
    lock,
    captureApproval,
    gate,
    setGate,
  }), [uid, access, unlock, update, lock, captureApproval, gate, setGate]);

  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useParentAccess(): ParentAccessValue {
  const value = useContext(Context);
  if (!value) throw new Error("useParentAccess outside ParentAccessProvider");
  return value;
}
