import { useEffect, useState } from "react";
import {
  billingEnabled, getSubscriptionStatus, observeSubscriptionStatus, openManageSubscription, type SubscriptionStatus,
} from "@/lib/purchases";

/**
 * Подписка в родительском дашборде: до какого числа действует, продлится ли,
 * и кнопка управления (нативный экран RevenueCat: отмена, смена тарифа,
 * возврат). Отмена должна быть под рукой — прятать её нельзя ни по правилам
 * Apple, ни по-честному.
 */
export function SubscriptionCard({ uid }: { uid: string }) {
  const [status, setStatus] = useState<SubscriptionStatus | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!billingEnabled) return;
    let disposed = false;
    let unsubscribe: (() => void) | undefined;
    const update = (next: SubscriptionStatus) => {
      if (!disposed) {
        setStatus(next);
        setFailed(false);
      }
    };
    getSubscriptionStatus(uid).then(update).catch(() => !disposed && setFailed(true));
    void observeSubscriptionStatus(uid, update).then((stop) => {
      if (disposed) stop();
      else unsubscribe = stop;
    }).catch(() => undefined);
    return () => {
      disposed = true;
      unsubscribe?.();
    };
  }, [uid]);

  // В браузере подписки нет — и карточки тоже.
  if (!billingEnabled) return null;

  const until = status?.expiresAt
    ? new Date(status.expiresAt).toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric" })
    : null;
  const line = failed
    ? "Не удалось проверить подписку"
    : !status
      ? "Проверяю подписку…"
      : !status.active
        ? "Подписка не активна"
        : !until
          ? "Бессрочный доступ"
          : status.isTrial
            ? `Пробный период до ${until}`
            : status.willRenew
              ? `Продлится ${until}`
              : `Действует до ${until}, не продлится`;

  return (
    <div className="card p-4 mt-4">
      <p className="font-display font-bold text-ink dark:text-white mb-1">💳 Подписка</p>
      <p className="text-sm text-ink-soft dark:text-ink-faint">{line}</p>
      {status?.billingIssue && (
        <p className="text-sm text-red-500 mt-1">
          Apple не смог списать оплату — проверьте способ оплаты в настройках Apple ID.
        </p>
      )}
      <button
        className="btn-ghost w-full mt-3 !py-2 text-sm"
        onClick={() => {
          void openManageSubscription(uid)
            .then(() => getSubscriptionStatus(uid))
            .then((next) => { setStatus(next); setFailed(false); })
            .catch(() => setFailed(true));
        }}
      >
        Управлять подпиской
      </button>
    </div>
  );
}
