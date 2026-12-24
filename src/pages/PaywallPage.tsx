import { SUBSCRIPTION_COPY } from "@/lib/subscriptionCopy";
import { CREDITS_PATH } from "@/lib/bookCredits";
import { Link } from "wouter";
import { CLASS_ENTRY } from "@/lib/classEntry";
import { PARENT_COPY } from "@/lib/parentDashboardCopy";
import { useGuidePreferences } from "@/hooks/useGuidePreferences";
import { useEffect, useState } from "react";
import { ArrowLeft, BookOpen, Check, ChevronRight, LibraryBig, School } from "lucide-react";
import { ThemeToggle } from "@/components/ThemeToggle";
import { ParentGate } from "@/components/ParentGate";
import { DeleteAccountCard } from "@/components/DeleteAccountCard";
import { PRIVACY_URL, TERMS_URL } from "@/lib/legal";
import { useParentAccess } from "@/components/ParentAccess";
import type { LocalUser } from "@/hooks/useLocalAuth";
import { describeOffer, monthlyHint, perPeriod, planTitle, type Plan } from "@/lib/billing";
import {
  billingMessage, getSubscriptionStatus, loadCustomPaywall, preferredPaywall, presentNativePaywall,
  purchasePlan, restorePurchases,
  type CustomPaywallData, type SubscriptionStatus,
} from "@/lib/purchases";

/**
 * В версии с бесплатными сказками родитель попадает сюда после проверки кода.
 * Предложение открывается только по выбору взрослого. В остальных версиях
 * проверяем код здесь перед запуском магазина или восстановлением покупок.
 */

const FAMILY_MENU = {
  ru: { read: "Вернуться к сказкам", access: "Полная библиотека и восстановление доступа", offline: "Не удалось проверить доступ. Проверьте подключение к интернету." },
  kk: { read: "Ертегілерге оралу", access: "Толық кітапхана және қолжетімділікті қалпына келтіру", offline: "Қолжетімділікті тексеру мүмкін болмады. Интернет байланысын тексеріңіз." },
  en: { read: "Back to stories", access: "Explore the full library or restore access", offline: "We couldn’t check your access. Check your internet connection." },
};

interface Props {
  user: LocalUser;
  /** Магазин не ответил, а о подписке ничего не известно. */
  unreachable: boolean;
  onSubscribed: (status: SubscriptionStatus) => void;
  onRetry: () => void;
  onFree?: () => void;
  onClassroom?: () => void;
}

export default function PaywallPage({ user, unreachable, onSubscribed, onRetry, onFree, onClassroom }: Props) {
  const { language } = useGuidePreferences();
  const c = SUBSCRIPTION_COPY[language];
  const parent = PARENT_COPY[language];
  const benefits = [
    { icon: "🎙️", title: c.voice, text: c.voiceText },
    { icon: "📚", title: c.books, text: c.booksText },
    { icon: "🏆", title: c.rewards, text: c.rewardsText },
    { icon: "📊", title: c.report, text: c.reportText },
  ];
  // Opening the parent area never selects an offer, even after a StoreKit outage.
  const [stage, setStage] = useState<"family" | "intro" | "subscribe" | "restore" | "busy" | "plans">(onFree ? "family" : "intro");
  const menu = FAMILY_MENU[language];
  /** Удаление аккаунта: без подписки в дашборд не попасть, поэтому оно и здесь. */
  const [deletion, setDeletion] = useState<"closed" | "gate" | "open">("closed");
  const { unlocked, captureApproval, lock } = useParentAccess();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [restoring, setRestoring] = useState(false);

  // Forget a previous selection on expiry. A new approval must not bring
  // back the last plan or an unfinished account deletion.
  useEffect(() => {
    if (unlocked) return;
    setStage(previous => onFree ? "family" : previous === "plans" ? "intro" : previous);
    setDeletion(previous => previous === "open" ? "closed" : previous);
  }, [unlocked, onFree]);

  /** После покупки ещё раз спрашиваем RevenueCat: пускаем только по его ответу. */
  const finish = async (status?: SubscriptionStatus) => {
    const s = status ?? (await getSubscriptionStatus(user.uid));
    if (s.active) {
      onSubscribed(s);
    } else {
      setStage("intro");
      setNotice(c.pending);
    }
  };

  const openPaywall = async () => {
    const approved = captureApproval();
    if (!approved()) { setStage("subscribe"); return; }
    setError("");
    setNotice("");
    setStage("busy");
    try {
      const mode = await preferredPaywall(user.uid, language);
      if (!approved()) { setStage("intro"); return; }
      if (mode === "custom") {
        setStage("plans");
        return;
      }
      const outcome = await presentNativePaywall(user.uid, language, approved);
      if (outcome === "purchased" || outcome === "restored") await finish();
      else if (outcome === "cancelled" || !approved()) setStage("intro");
      else setStage("plans"); // нативный пейвол не открылся — наш экран
    } catch (e) {
      setStage("intro");
      setError(billingMessage(e, language, c.openFailed));
    }
  };

  const restore = async () => {
    const approved = captureApproval();
    if (!approved()) { setStage("restore"); return; }
    if (stage === "restore") setStage("intro");
    setError("");
    setNotice("");
    setRestoring(true);
    try {
      const s = await restorePurchases(user.uid, approved);
      if (!s) return;
      if (s.active) onSubscribed(s);
      else setNotice(c.none);
    } catch (e) {
      setError(billingMessage(e, language, c.restoreFailed));
    } finally {
      setRestoring(false);
    }
  };

  if (stage === "plans" && unlocked) {
    return (
      <PlanPicker
        uid={user.uid}
        onBack={() => { if (!onFree) lock(); setStage("intro"); }}
        onPurchased={(s) => void finish(s)}
        onRestore={() => void restore()}
        restoring={restoring}
        restoreError={error}
        restoreNotice={notice}
      />
    );
  }

  const home = onFree && (stage === "family" || !unlocked);
  const busy = stage === "busy" || restoring;
  return (
    <div className="min-h-dvh flex flex-col" lang={language}>
      {/* Сетка, а не justify-between: логотип точно по центру. */}
      <header className="grid grid-cols-[1fr_auto_1fr] items-center px-5 py-4">
        {onFree && !home ? (
          <button type="button" aria-label={c.back} disabled={busy}
            className="w-11 h-11 grid place-items-center rounded-2xl bg-white/70 dark:bg-white/10 shadow-soft"
            onClick={() => { setStage("family"); setError(""); setNotice(""); }}>
            <ArrowLeft size={20} aria-hidden="true" />
          </button>
        ) : <span />}
        <span className="justify-self-center font-display font-extrabold text-xl text-ink dark:text-white">
          Book<span className="text-brand-500">ser</span>
        </span>
        <div className="justify-self-end">
          <ThemeToggle />
        </div>
      </header>

      <main className="flex-1 flex flex-col justify-center px-6 pb-8">
        <div className="w-full max-w-sm mx-auto animate-fade-up">
          {home ? <section className="grid gap-3 text-ink dark:text-white">
            <h1 className="mb-3 text-center font-display font-extrabold text-3xl">{parent.dashboard}</h1>
            <button type="button" className="btn-primary w-full flex items-center justify-center gap-2"
              onClick={() => { lock(); onFree(); }}>
              <BookOpen size={20} aria-hidden="true" />{menu.read}
            </button>
            {onClassroom && <button type="button" className="btn-ghost w-full flex items-center gap-3 text-left"
              onClick={() => { lock(); onClassroom(); }}>
              <School size={20} className="shrink-0" aria-hidden="true" />
              <span className="flex-1">{user.isAnonymous ? CLASS_ENTRY[language].student : CLASS_ENTRY[language].teacher}</span>
              <ChevronRight size={18} aria-hidden="true" />
            </button>}
            <button type="button" className="btn-ghost w-full flex items-center gap-3 text-left"
              disabled={!unlocked} onClick={() => { setDeletion("closed"); setStage("intro"); }}>
              <LibraryBig size={20} className="shrink-0" aria-hidden="true" />
              <span className="flex-1">{menu.access}</span>
              <ChevronRight size={18} aria-hidden="true" />
            </button>
            {unreachable && <div role="status" className="text-sm text-ink-soft text-center">
              {menu.offline} <button type="button" className="underline font-bold min-h-11" onClick={onRetry}>{c.retry}</button>
            </div>}
            <Link href={CREDITS_PATH} className="grid place-items-center min-h-11 text-sm underline">{parent.credits}</Link>
          </section> : <>
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-brand-500 mb-3">
              {import.meta.env.VITE_IOS_STOREKIT_MONTHLY === "1" ? "Bookser Pro" : c.title}
            </p>
            <h1 className="font-display font-extrabold text-[2.1rem] leading-[1.05] tracking-[-0.02em] text-ink dark:text-white">
              {c.headline}
            </h1>

            <ul className="mt-6 space-y-4">
              {benefits.map((b) => (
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
                {c.failed}{" "}
                <button className="font-bold text-brand-500" onClick={onRetry}>
                  {c.retry}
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
              <button className="btn-primary w-full" disabled={busy} onClick={() => void openPaywall()}>
                {stage === "busy" ? c.open : c.select}
              </button>
              <button className="btn-ghost w-full" disabled={busy} onClick={() => void restore()}>
                {restoring ? c.checking : c.restore}
              </button>
            </div>

            <p className="mt-5 text-xs text-ink-faint leading-relaxed text-center">
              {onFree ? c.approvalText : c.parent}
            </p>
          </>}
          {(!onFree || home) && (deletion === "open" && unlocked ? (
            <DeleteAccountCard user={user} />
          ) : (
            <button
              className="mt-2 w-full min-h-11 py-2 text-sm text-ink-faint underline"
              disabled={busy}
              onClick={() => setDeletion(unlocked ? "open" : "gate")}
            >
              {parent.deleteAccount}
            </button>
          ))}
        </div>
      </main>

      {deletion === "gate" && (
        <ParentGate
          purpose="delete"
          onUnlocked={() => setDeletion("open")}
          onCancel={() => setDeletion("closed")}
        />
      )}

      {(stage === "subscribe" || stage === "restore") && (
        <ParentGate
          purpose={stage}
          onUnlocked={() => void (stage === "restore" ? restore() : openPaywall())}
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
  const { language } = useGuidePreferences();
  const c = SUBSCRIPTION_COPY[language];
  const parent = PARENT_COPY[language];
  const [data, setData] = useState<CustomPaywallData | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [buying, setBuying] = useState(false);
  const approved = useParentAccess().captureApproval();

  useEffect(() => {
    let cancelled = false;
    loadCustomPaywall(uid, language)
      .then((d) => {
        if (cancelled) return;
        setData(d);
        setSelected(d.defaultPlanId);
      })
      .catch((e) => !cancelled && setError(billingMessage(e, language, c.loadFailed)));
    return () => {
      cancelled = true;
    };
  }, [uid, language]);

  const plan = data?.plans.find((p) => p.id === selected) ?? null;
  const offer = plan && data ? describeOffer(plan, data.trialEligibleIds.includes(plan.id), language) : null;

  const buy = async () => {
    if (!plan || buying || restoring || !approved()) return;
    setError("");
    setBuying(true);
    try {
      const result = await purchasePlan(uid, plan.id, approved);
      if (result.kind === "purchased") onPurchased(result.status);
    } catch (e) {
      setError(billingMessage(e, language, c.buyFailed));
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
            disabled={restoring || buying} onClick={onBack}
            aria-label={c.back}
          >
            <ArrowLeft className="w-5 h-5 text-ink dark:text-white" strokeWidth={2.4} />
          </button>
        </div>
        <h1 className="justify-self-center font-display font-extrabold text-lg text-ink dark:text-white">
          {import.meta.env.VITE_IOS_STOREKIT_MONTHLY === "1" ? "Bookser Pro" : c.choose}
        </h1>
        <span />
      </header>

      {!data && !error && <p className="text-center text-ink-faint text-sm mt-10">{c.loading}</p>}

      {data && (
        <div className="space-y-3" role="radiogroup" aria-label={c.plans}>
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
            <button className="btn-primary w-full" disabled={buying || restoring} onClick={() => void buy()}>
              {buying ? c.pay : offer.cta}
            </button>
            <p className="mt-3 text-[11px] leading-relaxed text-ink-faint text-center">
              {offer.terms} {plan?.period && c.terms}
            </p>
          </>
        )}
        <button
          className="mt-3 w-full text-sm font-bold text-brand-500 py-2 disabled:opacity-50"
          disabled={restoring || buying}
          onClick={onRestore}
        >
          {restoring ? c.checking : c.restore}
        </button>
        <p className="mt-1 text-[11px] text-center text-ink-faint space-x-3"
          onClickCapture={event => { if (!approved()) event.preventDefault(); }}>
          <a className="underline" href={TERMS_URL} target="_blank" rel="noreferrer">
            {parent.terms}
          </a>
          {PRIVACY_URL && (
            <a className="underline" href={PRIVACY_URL} target="_blank" rel="noreferrer">
              {parent.privacy}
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
  const { language } = useGuidePreferences();
  const { trialBadge } = describeOffer(plan, trialEligible, language);
  const detail = [
    monthlyHint(plan, language) ?? (plan.period ? perPeriod(plan.period, language) : SUBSCRIPTION_COPY[language].once),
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
            {planTitle(plan, language)}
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
