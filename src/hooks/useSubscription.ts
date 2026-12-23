import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { localRequest } from "@/lib/localData";
import { decideAccess, isPilotActive, isRecordActive, SUBSCRIPTION_CACHE_KEY, type Access, type EntitlementRecord } from "@/lib/billing";
import { PILOT_UNTIL } from "@/lib/subscriptionOffer";
import { billingEnabled, getSubscriptionStatus, observeSubscriptionStatus, type SubscriptionStatus } from "@/lib/purchases";

/**
 * Доступ к полной библиотеке. В iOS с месячной подпиской App отдельно
 * открывает три бесплатные сказки. Решение о Pro — в decideAccess (billing.ts);
 * здесь только сбор трёх источников:
 *   1. RevenueCat (ответ App Store) — основной;
 *   2. запись на сервере Bookser от вебхука RevenueCat — её нельзя подделать
 *      с устройства и она спасает, если RevenueCat недоступен;
 *   3. последнее подтверждение на устройстве — чтобы подписчик не ждал
 *      проверки при каждом запуске и не упирался в пейвол без сети.
 */

/**
 * Дольше этого ответа RevenueCat не ждём: считаем, что магазин недоступен, и
 * показываем пейвол с «Повторить» (а подписчику с сохранённым подтверждением
 * открываем приложение). Без этого зависший запрос держал бы заставку вечно.
 */
const STORE_TIMEOUT_MS = 12_000;
const directApple = import.meta.env.VITE_IOS_STOREKIT_MONTHLY === "1";

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("store timeout")), ms);
    p.then(
      (v) => { clearTimeout(t); resolve(v); },
      (e) => { clearTimeout(t); reject(e); },
    );
  });
}

function readCache(uid: string): EntitlementRecord | null {
  try {
    const c = JSON.parse(localStorage.getItem(SUBSCRIPTION_CACHE_KEY) ?? "null");
    return c && c.uid === uid ? { active: c.active === true, expiresAt: c.expiresAt ?? null } : null;
  } catch {
    return null;
  }
}

function writeCache(uid: string, s: SubscriptionStatus) {
  if (directApple) return; // StoreKit maintains its own verified offline state.
  try {
    localStorage.setItem(SUBSCRIPTION_CACHE_KEY, JSON.stringify({ uid, active: s.active, expiresAt: s.expiresAt }));
  } catch {
    /* хранилище недоступно — просто будем проверять каждый раз */
  }
}

type StoreAnswer = "pending" | "active" | "inactive" | "error";

export function useSubscription(uid: string | null) {
  // Ответ магазина помним вместе с uid, к которому он относится: после смены
  // аккаунта старый ответ не должен ни на миг открыть приложение новому.
  const [answer, setAnswer] = useState<{ uid: string; store: StoreAnswer; status: SubscriptionStatus | null }>();
  const [server, setServer] = useState<{ uid: string; record: EntitlementRecord | null }>();
  const uidRef = useRef(uid);
  uidRef.current = uid;

  const check = useCallback(async (forUid: string) => {
    try {
      const status = await withTimeout(getSubscriptionStatus(forUid), STORE_TIMEOUT_MS);
      if (uidRef.current !== forUid) return;
      setAnswer({ uid: forUid, store: status.active ? "active" : "inactive", status });
      writeCache(forUid, status);
    } catch {
      if (uidRef.current === forUid) {
        setAnswer((a) => ({ uid: forUid, store: "error", status: a?.uid === forUid ? a.status : null }));
      }
    }
  }, []);

  useEffect(() => {
    if (billingEnabled && uid) void check(uid);
  }, [uid, check]);

  useEffect(() => {
    if (!billingEnabled || !uid) return;
    let disposed = false;
    let unsubscribe: (() => void) | undefined;
    void observeSubscriptionStatus(uid, (status) => {
      if (disposed || uidRef.current !== uid) return;
      setAnswer({ uid, store: status.active ? "active" : "inactive", status });
      writeCache(uid, status);
    }).then((stop) => {
      if (disposed) stop();
      else unsubscribe = stop;
    }).catch(() => undefined); // Foreground refresh still works if registration fails.
    return () => {
      disposed = true;
      unsubscribe?.();
    };
  }, [uid]);

  useEffect(() => {
    if (!billingEnabled || !uid || directApple) return;
    let disposed = false;
    // Нет сети или сервер ещё не обновлён — опираемся на RevenueCat.
    void localRequest<{ record: EntitlementRecord | null }>("subscription", {})
      .then(({ record }) => { if (!disposed) setServer({ uid, record }); })
      .catch(() => undefined);
    return () => { disposed = true; };
  }, [uid]);

  const cached = useMemo(() => (uid && !directApple ? readCache(uid) : null), [uid]);
  const store: StoreAnswer = answer?.uid === uid ? answer.store : "pending";
  const now = Date.now();
  const access: Access = !uid
    ? "open"
    : decideAccess({
        billingEnabled,
        store,
        serverActive: server?.uid === uid && isRecordActive(server.record, now),
        cachedActive: isRecordActive(cached, now),
        pilotActive: !directApple && isPilotActive(PILOT_UNTIL, now),
      });

  // Перепроверяем при возвращении в приложение:
  // покупку могли одобрить («Попросить купить») или сделать на другом iPhone.
  useEffect(() => {
    if (!billingEnabled || !uid) return;
    const onVisible = () => {
      if (document.visibilityState === "visible") void check(uid);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [uid, check]);

  // A long reading session can span a renewal or an expiration.
  useEffect(() => {
    const expiry = answer?.status?.expiresAt;
    if (!directApple || !uid || answer?.uid !== uid || !expiry || !answer.status?.active) return;
    const delay = Math.max(60000, Math.min(2147483647, expiry - Date.now() + 1500));
    const timer = setTimeout(() => { void check(uid); }, delay);
    return () => clearTimeout(timer);
  }, [uid, check, answer]);

  /** После покупки статус уже известен — открываем сразу, без повторного запроса. */
  const markSubscribed = useCallback((status: SubscriptionStatus) => {
    if (!uidRef.current) return;
    setAnswer({ uid: uidRef.current, store: status.active ? "active" : "inactive", status });
    writeCache(uidRef.current, status);
  }, []);

  const refresh = useCallback(() => {
    if (uidRef.current) void check(uidRef.current);
  }, [check]);

  return {
    access,
    status: answer?.uid === uid ? answer.status : null,
    refresh,
    markSubscribed,
  };
}
