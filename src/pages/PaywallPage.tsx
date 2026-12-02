import { useEffect, useState } from "react";
import type { User } from "firebase/auth";
import { ArrowLeft, Check } from "lucide-react";
import { ThemeToggle } from "@/components/ThemeToggle";
import { ParentGate } from "@/components/ParentGate";
import { DeleteAccountCard } from "@/components/DeleteAccountCard";
import { isUnlockFresh } from "@/lib/parentGate";
import { describeOffer, monthlyHint, perPeriod, planTitle, type Plan } from "@/lib/billing";
import {
  BillingError, getSubscriptionStatus, loadCustomPaywall, preferredPaywall, presentNativePaywall,
  purchasePlan, restorePurchases,
  type CustomPaywallData, type SubscriptionStatus,
} from "@/lib/purchases";

/**
 * Жёсткий пейвол iOS-приложения: без подписки дальше этого экрана не пройти.
 *
 * Путь: этот экран → родительский код → нативный пейвол RevenueCat (его вид,
 * тарифы и A/B-тесты настраиваются в панели RevenueCat) → системное окно
 * оплаты Apple. Если нативный пейвол не открылся или в метаданных offering
 * стоит "paywall": "custom", вместо него показывается наш экран тарифов —
 * он тоже платит через окно Apple.
 *
 * Код спрашиваем до пейвола, а не после: нативный пейвол закрывает собой
 * весь экран, и наш замок под ним был бы не виден. Так ребёнок не доходит до
 * покупки — этого же Apple требует от детских приложений. Внешние ссылки
 * (условия, политика) тоже только за кодом.
 */

/** Стандартное лицензионное соглашение Apple — годится как «Условия использования». */
const TERMS_URL =
  import.meta.env.VITE_TERMS_URL || "https://www.apple.com/legal/internet-services/itunes/dev/stdeula/";
const PRIVACY_URL = import.meta.env.VITE_PRIVACY_URL || "";

const BENEFITS = [
  { icon: "🎙️", title: "Слова загораются, пока ребёнок читает", text: "Приложение слышит голос и подсвечивает слово, которое он читает прямо сейчас." },
  { icon: "📚", title: "Сказки на трёх языках", text: "Русский, казахский и английский — и ваши собственные книги." },
  { icon: "🏆", title: "Монеты, герои и турниры", text: "Ребёнок копит на героев и на награды, которые назначаете вы." },
  { icon: "📊", title: "Отчёт для родителей", text: "Скорость чтения, трудные слова и прогресс за неделю." },
];

const errorText = (e: unknown, fallback: string) => (e instanceof BillingError ? e.message : fallback);

interface Props {
  user: User;
  /** Магазин не ответил, а о подписке ничего не известно. */
  unreachable: boolean;
  onSubscribed: (status: SubscriptionStatus) => void;
  onRetry: () => void;
}

export default function PaywallPage({ user, unreachable, onSubscribed, onRetry }: Props) {
  const [stage, setStage] = useState<"intro" | "gate" | "busy" | "plans">("intro");
  /** Удаление аккаунта: без подписки в дашборд не попасть, поэтому оно и здесь. */
  const [deletion, setDeletion] = useState<"closed" | "gate" | "open">("closed");
  const [unlockedAt, setUnlockedAt] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [restoring, setRestoring] = useState(false);

  /** После покупки ещё раз спрашиваем RevenueCat: пускаем только по его ответу. */
  const finish = async (status?: SubscriptionStatus) => {
    const s = status ?? (await getSubscriptionStatus(user.uid));
    if (s.active) {
      onSubscribed(s);
    } else {
      setStage("intro");
      setNotice("Оплата прошла, но доступ ещё не открылся. Нажмите «Восстановить покупки».");
    }
  };

  const openPaywall = async () => {
    setError("");
    setNotice("");
    setStage("busy");
    try {
      if ((await preferredPaywall(user.uid)) === "custom") {
        setStage("plans");
        return;
      }
      const outcome = await presentNativePaywall(user.uid);
      if (outcome === "purchased" || outcome === "restored") await finish();
      else if (outcome === "cancelled") setStage("intro");
      else setStage("plans"); // нативный пейвол не открылся — наш экран
    } catch (e) {
      setStage("intro");
      setError(errorText(e, "Не удалось открыть оплату. Попробуйте ещё раз."));
    }
  };

  const start = () => {
    if (isUnlockFresh(unlockedAt, Date.now())) void openPaywall();
    else setStage("gate");
  };

  const restore = async () => {
    setError("");
    setNotice("");
    setRestoring(true);
    try {
      const s = await restorePurchases(user.uid);
      if (s.active) onSubscribed(s);
      else setNotice("На этом Apple ID нет действующей подписки.");
    } catch (e) {
      setError(errorText(e, "Не удалось восстановить покупки. Попробуйте ещё раз."));
    } finally {
      setRestoring(false);
    }
  };

  if (stage === "plans") {
    return (
      <PlanPicker
        uid={user.uid}
        onBack={() => setStage("intro")}
        onPurchased={(s) => void finish(s)}
        onRestore={() => void restore()}
        restoring={restoring}
        restoreError={error}
        restoreNotice={notice}
      />
    );
  }

  return (
    <div className="min-h-dvh flex flex-col">
      {/* Сетка, а не justify-between: логотип точно по центру. */}
      <header className="grid grid-cols-[1fr_auto_1fr] items-center px-5 py-4">
        <span />
        <span className="justify-self-center font-display font-extrabold text-xl text-ink dark:text-white">
          Book<span className="text-brand-500">ser</span>
        </span>
        <div className="justify-self-end">
          <ThemeToggle />
        </div>
      </header>

      <main className="flex-1 flex flex-col justify-center px-6 pb-8">
        <div className="w-full max-w-sm mx-auto animate-fade-up">
          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-brand-500 mb-3">
            Подписка Bookser
          </p>
          <h1 className="font-display font-extrabold text-[2.1rem] leading-[1.05] tracking-[-0.02em] text-ink dark:text-white">
            Ребёнок читает вслух — приложение слушает
          </h1>

          <ul className="mt-6 space-y-4">
            {BENEFITS.map((b) => (
              <li key={b.title} className="flex gap-3 items-start">
                <span className="w-10 h-10 rounded-2xl bg-brand-500/10 grid place-items-center shrink-0 text-xl">
                  {b.icon}
                </span>
                <div className="min-w-0">
                  <p className="font-bold text-[15px] leading-snug text-ink dark:text-white">{b.title}</p>
                  <p className="text-sm leading-snug text-ink-faint">{b.text}</p>
                </div>
              </li>
            ))}
          </ul>

          {unreachable && (
            <div className="mt-6 rounded-2xl bg-amber-50 dark:bg-amber-500/10 px-4 py-3 text-sm text-ink-soft dark:text-ink-faint">
              Не удалось проверить подписку. Проверьте интернет.{" "}
              <button className="font-bold text-brand-500" onClick={onRetry}>
                Повторить
              </button>
            </div>
          )}
          {error && (
            <p className="mt-4 text-sm text-red-500 bg-red-50 dark:bg-red-500/10 rounded-2xl px-4 py-3">{error}</p>
          )}
          {notice && (
            <p className="mt-4 text-sm text-ink-soft dark:text-ink-faint bg-black/[0.03] dark:bg-white/5 rounded-2xl px-4 py-3">
              {notice}
            </p>
          )}

          <div className="mt-7 space-y-3">
            <button className="btn-primary w-full" disabled={stage === "busy"} onClick={start}>
              {stage === "busy" ? "Открываю тарифы…" : "Выбрать тариф"}
            </button>
            <button className="btn-ghost w-full" disabled={restoring} onClick={() => void restore()}>
              {restoring ? "Проверяю покупки…" : "Восстановить покупки"}
            </button>
          </div>

          <p className="mt-5 text-xs text-ink-faint leading-relaxed text-center">
            Подписку оформляет взрослый: перед оплатой спросим родительский код.
          </p>
          {deletion === "open" ? (
            <DeleteAccountCard user={user} />
          ) : (
            <button
              className="mt-2 w-full py-2 text-xs text-ink-faint underline"
              onClick={() => setDeletion(isUnlockFresh(unlockedAt, Date.now()) ? "open" : "gate")}
            >
              Удалить аккаунт
            </button>
          )}
        </div>
      </main>

      {deletion === "gate" && (
        <ParentGate
          uid={user.uid}
          purpose="Введите код, чтобы удалить аккаунт"
          onUnlocked={() => {
            setUnlockedAt(Date.now());
            setDeletion("open");
          }}
          onCancel={() => setDeletion("closed")}
        />
      )}

      {stage === "gate" && (
        <ParentGate
          uid={user.uid}
          purpose="Введите код, чтобы оформить подписку"
          onUnlocked={() => {
            setUnlockedAt(Date.now());
            void openPaywall();
          }}
          onCancel={() => setStage("intro")}
        />
      )}
    </div>
  );
}

/**
 * Наш экран тарифов — запасной к нативному пейволу RevenueCat. Тарифы, их
 * порядок и пробный период приходят из того же offering, поэтому A/B-тесты
 * работают и здесь. Пробный период показываем только тем, кому Apple его даст.
 */
function PlanPicker({
  uid, onBack, onPurchased, onRestore, restoring, restoreError, restoreNotice,
}: {
  uid: string;
  onBack: () => void;
  onPurchased: (s: SubscriptionStatus) => void;
  onRestore: () => void;
  restoring: boolean;
  /** Итог «Восстановить покупки»: без него кнопка здесь молчала бы. */
  restoreError: string;
  restoreNotice: string;
}) {
  const [data, setData] = useState<CustomPaywallData | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [buying, setBuying] = useState(false);

  useEffect(() => {
    let cancelled = false;
    loadCustomPaywall(uid)
      .then((d) => {
        if (cancelled) return;
        setData(d);
        setSelected(d.defaultPlanId);
      })
      .catch((e) => !cancelled && setError(errorText(e, "Не удалось загрузить тарифы.")));
    return () => {
      cancelled = true;
    };
  }, [uid]);

  const plan = data?.plans.find((p) => p.id === selected) ?? null;
  const offer = plan && data ? describeOffer(plan, data.trialEligibleIds.includes(plan.id)) : null;

  const buy = async () => {
    if (!plan) return;
    setError("");
    setBuying(true);
    try {
      const result = await purchasePlan(uid, plan.id);
      if (result.kind === "purchased") onPurchased(result.status);
    } catch (e) {
      setError(errorText(e, "Не удалось оформить подписку. Попробуйте ещё раз."));
    } finally {
      setBuying(false);
    }
  };

  return (
    <div className="min-h-dvh px-5 py-4 max-w-sm mx-auto flex flex-col">
      <header className="grid grid-cols-[1fr_auto_1fr] items-center mb-6 gap-2">
        <div className="justify-self-start">
          <button
            className="w-10 h-10 rounded-2xl bg-white/70 dark:bg-white/10 shadow-soft grid place-items-center"
            onClick={onBack}
            aria-label="Назад"
          >
            <ArrowLeft className="w-5 h-5 text-ink dark:text-white" strokeWidth={2.4} />
          </button>
        </div>
        <h1 className="justify-self-center font-display font-extrabold text-lg text-ink dark:text-white">
          Выберите тариф
        </h1>
        <span />
      </header>

      {!data && !error && <p className="text-center text-ink-faint text-sm mt-10">Загружаю тарифы…</p>}

      {data && (
        <div className="space-y-3" role="radiogroup" aria-label="Тарифы">
          {data.plans.map((p) => (
            <PlanCard
              key={p.id}
              plan={p}
              selected={p.id === selected}
              trialEligible={data.trialEligibleIds.includes(p.id)}
              onSelect={() => setSelected(p.id)}
            />
          ))}
        </div>
      )}

      {(error || restoreError) && (
        <p className="mt-4 text-sm text-red-500 bg-red-50 dark:bg-red-500/10 rounded-2xl px-4 py-3">
          {error || restoreError}
        </p>
      )}
      {restoreNotice && (
        <p className="mt-4 text-sm text-ink-soft dark:text-ink-faint bg-black/[0.03] dark:bg-white/5 rounded-2xl px-4 py-3">
          {restoreNotice}
        </p>
      )}

      <div className="mt-auto pt-6">
        {offer && (
          <>
            <button className="btn-primary w-full" disabled={buying} onClick={() => void buy()}>
              {buying ? "Открываю оплату…" : offer.cta}
            </button>
            <p className="mt-3 text-[11px] leading-relaxed text-ink-faint text-center">
              {offer.terms} Оплата спишется с Apple ID после подтверждения. Чтобы подписка не
              продлилась, отмените её минимум за сутки до конца периода в настройках Apple ID.
            </p>
          </>
        )}
        <button
          className="mt-3 w-full text-sm font-bold text-brand-500 py-2 disabled:opacity-50"
          disabled={restoring}
          onClick={onRestore}
        >
          {restoring ? "Проверяю покупки…" : "Восстановить покупки"}
        </button>
        <p className="mt-1 text-[11px] text-center text-ink-faint space-x-3">
          <a className="underline" href={TERMS_URL} target="_blank" rel="noreferrer">
            Условия использования
          </a>
          {PRIVACY_URL && (
            <a className="underline" href={PRIVACY_URL} target="_blank" rel="noreferrer">
              Политика конфиденциальности
            </a>
          )}
        </p>
      </div>
    </div>
  );
}

function PlanCard({
  plan, selected, trialEligible, onSelect,
}: {
  plan: Plan;
  selected: boolean;
  trialEligible: boolean;
  onSelect: () => void;
}) {
  const { trialBadge } = describeOffer(plan, trialEligible);
  const detail = [
    monthlyHint(plan) ?? (plan.period ? perPeriod(plan.period) : "разовый платёж"),
    trialBadge,
  ].filter(Boolean).join(" · ");

  return (
    <button
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className={`w-full text-left rounded-2xl p-4 border-2 transition-colors ${
        selected
          ? "border-brand-500 bg-brand-500/[0.06]"
          : "border-black/[0.06] dark:border-white/10 bg-white dark:bg-[#1C1828]"
      }`}
    >
      <div className="flex items-center gap-3">
        <span
          className={`w-6 h-6 rounded-full grid place-items-center shrink-0 border-2 ${
            selected ? "bg-brand-500 border-brand-500" : "border-black/15 dark:border-white/20"
          }`}
        >
          {selected && <Check className="w-3.5 h-3.5 text-white" strokeWidth={3} />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-display font-extrabold text-lg leading-tight text-ink dark:text-white flex items-center gap-2">
            {planTitle(plan)}
            {plan.savingsPercent > 0 && (
              <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-500 text-white">
                −{plan.savingsPercent}%
              </span>
            )}
          </p>
          <p className="text-sm text-ink-faint">{detail}</p>
        </div>
        <p className="font-display font-extrabold text-ink dark:text-white shrink-0">{plan.formattedPrice}</p>
      </div>
    </button>
  );
}
