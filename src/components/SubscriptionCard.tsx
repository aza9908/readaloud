import { SUBSCRIPTION_COPY } from "@/lib/subscriptionCopy";
import { useGuidePreferences } from "@/hooks/useGuidePreferences";
import { useEffect, useState } from "react";
import { describeSubscriptionCard } from "@/lib/billing";
import {
  billingEnabled, getSubscriptionStatus, observeSubscriptionStatus, openManageSubscription, presentNativePaywall,
  type SubscriptionStatus,
} from "@/lib/purchases";
import { isIOSApp } from "@/lib/platform";
import { PILOT_UNTIL, SUBSCRIBE_URL, SUBSCRIPTION_PRICE_KZT } from "@/lib/subscriptionOffer";

/**
 * Подписка в родительском кабинете. Карточка видна ВСЕГДА: и на сайте, и в
 * приложении до настройки RevenueCat — родитель должен видеть тариф, цену и
 * статус («Пилот: бесплатно до …»), иначе оплаты «не видно».
 *
 * Кнопка: в iOS — пейвол RevenueCat (оплата через Apple) или нативный экран
 * управления подпиской (отмена, смена тарифа, возврат); отмена должна быть под
 * рукой и по правилам Apple, и по-честному. На сайте — объяснение, как
 * оформить, и ссылка, если задана. Из приложения внешних ссылок на оплату нет
 * (правило 3.1.1). Кабинет уже за родительским кодом, так что до покупки
 * ребёнок не доходит.
 */
export function SubscriptionCard({ uid }: { uid: string }) {
  const { language } = useGuidePreferences();
  const c = SUBSCRIPTION_COPY[language];
  const hasConfiguredPrice = Number(import.meta.env.VITE_SUBSCRIPTION_PRICE_KZT) > 0;
  const [status, setStatus] = useState<SubscriptionStatus | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [howto, setHowto] = useState(false);
  const [unavailable, setUnavailable] = useState(false);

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

  const card = describeSubscriptionCard({
    platform: isIOSApp ? "ios" : "web",
    billingEnabled,
    status,
    storeFailed: failed,
    pilotUntil: PILOT_UNTIL,
    priceKzt: SUBSCRIPTION_PRICE_KZT,
    now: Date.now(),
  }, language);

  const refresh = () => getSubscriptionStatus(uid)
    .then((next) => { setStatus(next); setFailed(false); })
    .catch(() => setFailed(true));

  const act = async () => {
    setUnavailable(false);
    if (card.action === "web-howto") { setHowto((v) => !v); return; }
    setBusy(true);
    try {
      if (card.action === "manage") {
        await openManageSubscription(uid, language);
        await refresh();
      } else if (card.action === "subscribe") {
        if (failed && !status) { await refresh(); return; }
        const outcome = await presentNativePaywall(uid, language);
        if (outcome === "purchased" || outcome === "restored") await refresh();
        else if (outcome === "failed") setUnavailable(true);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card p-4 mt-4" data-subscription-card>
      <p className="font-display font-bold text-ink dark:text-white mb-1">💳 {c.subscription}</p>
      <p className="text-sm text-ink dark:text-white">
        <span className="font-bold">{card.plan}</span>{hasConfiguredPrice && !status?.active && <> · {card.price}</>}
      </p>
      <p className="text-sm text-ink-soft dark:text-ink-faint mt-1">{card.status}</p>
      {status?.billingIssue && (
        <p className="text-sm text-red-500 mt-1">
          {c.issue}
        </p>
      )}
      {unavailable && <p className="text-sm text-red-500 mt-1">{c.openFailed}</p>}
      {card.actionLabel && (
        <button className="btn-ghost w-full mt-3 !py-2 text-sm" disabled={busy} onClick={() => void act()}
          aria-expanded={card.action === "web-howto" ? howto : undefined}>
          {busy ? c.busy : card.actionLabel}
        </button>
      )}
      {howto && card.action === "web-howto" && (
        <div className="text-sm text-ink-soft dark:text-ink-faint mt-3 space-y-1">
          <p>{c.how}</p>
          <p>{c.same}</p>
          {SUBSCRIBE_URL && (
            <a className="font-bold text-brand-500 underline" href={SUBSCRIBE_URL} target="_blank" rel="noreferrer">
              {c.more}
            </a>
          )}
        </div>
      )}
    </div>
  );
}
