import { useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import type { CSSProperties } from "react";
import { BadgeCheck, Coins, Flame, Sparkle, Star } from "lucide-react";
import type { ComboStore } from "@/lib/readingCombo";
import type { Language } from "@/lib/types";

export interface CoinOrigin { left: number; top: number; dx: number; dy: number }

export function coinOrigins(indices: number[]): Record<number, CoinOrigin> {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return {};
  const wallet = document.querySelector("[data-coin-target]")?.getBoundingClientRect();
  if (!wallet) return {};
  return Object.fromEntries(indices.flatMap(index => {
    const rect = document.querySelector('[data-word-index="' + index + '"]')?.getBoundingClientRect();
    if (!rect || !rect.width) return [];
    const left = Math.max(18, Math.min(rect.left + rect.width / 2, window.innerWidth - 18));
    const top = Math.max(wallet.bottom + 18, Math.min(rect.top + rect.height / 2, window.innerHeight - 38));
    return [[index, { left, top, dx: wallet.left + wallet.width / 2 - left, dy: wallet.top + wallet.height / 2 - top }]];
  }));
}

const labels = {
  ru: { title: "Монеты за страницу", done: "Страница прочитана!", end: "Страница закончена", saving: "Собираем монеты…", count: "Слова на странице", earned: "В копилке", tip: "Монеты за верно прочитанные слова", streak: "Слов подряд без ошибки", stars: "Звёзды за страницу", best: "Лучшая серия" },
  kk: { title: "Беттегі тиындар", done: "Бетті оқып шықтың!", end: "Бет аяқталды", saving: "Тиындар жиналып жатыр…", count: "Беттегі сөздер", earned: "Қоржынға түсті", tip: "Дұрыс оқылған сөздер үшін тиын", streak: "Қатесіз қатарынан оқылған сөздер", stars: "Беттің жұлдыздары", best: "Ең ұзын қатар" },
  en: { title: "Page coins", done: "Page read!", end: "Page finished", saving: "Collecting coins…", count: "Words on this page", earned: "Added to your wallet", tip: "Earn coins for words you read correctly", streak: "Words in a row without a mistake", stars: "Page stars", best: "Best streak" },
};

const zero = () => 0;
const quiet = () => () => {};

/** Flame chip with the current streak. Re-renders on its own, never the page. */
function StreakChip({ combo, label }: { combo?: ComboStore; label: string }) {
  const value = useSyncExternalStore(combo?.subscribe ?? quiet, combo?.get ?? zero, zero);
  if (value < 2) return null;
  return <span className="reader-streak" key={value} title={label} aria-label={label + ": " + value}
    data-hot={value >= 10}><Flame size={13} strokeWidth={2.4} aria-hidden="true" />{value}</span>;
}

export function PageRewards({ language, subscribe, getVerified, wordCount, done, earned, saving, combo, stars = null }: {
  language: Language;
  subscribe: (listener: () => void) => () => void;
  getVerified: () => number;
  wordCount: number;
  done: boolean;
  earned: number;
  saving: boolean;
  combo?: ComboStore;
  stars?: number | null;
}) {
  const count = Math.min(wordCount, useSyncExternalStore(subscribe, getVerified, getVerified));
  const copy = labels[language];
  const completed = done && count === wordCount && wordCount > 0;
  return <section className="reader-page-rewards" lang={language} data-earned={earned > 0} data-done={done}>
    <span className="reader-reward-medal" aria-hidden="true">{completed ? <BadgeCheck size={23} /> : <Coins size={22} />}</span>
    <div className="reader-reward-content">
      <div className="reader-reward-line">
        <strong>{done ? completed ? copy.done : copy.end : copy.title}</strong>
        <span className="reader-reward-side">
          <StreakChip combo={combo} label={copy.streak} />
          <span className="reader-reward-count" aria-label={copy.count}>{count} / {wordCount}</span>
        </span>
      </div>
      <div className="reader-reward-meter" role="progressbar" aria-label={copy.count}
        aria-valuemin={0} aria-valuemax={Math.max(1, wordCount)} aria-valuenow={count}>
        <span style={{ width: `${wordCount ? count / wordCount * 100 : 0}%` }} />
      </div>
      {stars !== null && <p className="reader-page-stars" role="img" aria-label={copy.stars + ": " + stars + " / 3"}>
        {[0, 1, 2].map(i => <Star key={i} size={20} strokeWidth={2} aria-hidden="true" data-lit={i < stars}
          style={{ animationDelay: i * 140 + "ms" }} />)}
      </p>}
      {earned > 0 ? <p className="reader-coin-award" role="status"><Sparkle size={14} aria-hidden="true" />{copy.earned} +{earned}</p>
        : <p className="reader-reward-caption">{saving ? copy.saving : done ? null : copy.tip}</p>}
    </div>
  </section>;
}

export function PageCoins({ origins, event }: { origins: CoinOrigin[]; event: number }) {
  return origins.length > 0 ? createPortal(<div className="reader-coin-flight" aria-hidden="true" key={event}>
      {origins.map(({ left, top, dx, dy }, index) => <span key={index} style={{
        left, top, "--coin-x": dx + "px", "--coin-y": dy + "px",
        "--coin-delay": (index * 720 / Math.max(12, origins.length - 1)) + "ms",
      } as CSSProperties}><Sparkle size={15} strokeWidth={2.35} /></span>)}
    </div>, document.body) : null;
}

/**
 * A short burst of coins (under a second): at the wallet when a page pays out, or inline on the
 * finish sheet. `event` restarts it; reduced motion shows nothing, the sound and the number remain.
 */
export function CoinBurst({ event, inline = false }: { event: number; inline?: boolean }) {
  if (!event || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return null;
  const pieces = Array.from({ length: 9 }, (_, i) => {
    const angle = -Math.PI * (.14 + .72 * i / 8);
    const reach = 42 + (i % 3) * 13;
    return { dx: Math.cos(angle) * reach, dy: Math.sin(angle) * reach, delay: i * 18 };
  });
  const coins = pieces.map(({ dx, dy, delay }, i) => <span key={i} style={{
    "--burst-x": dx + "px", "--burst-y": dy + "px", "--burst-delay": delay + "ms",
  } as CSSProperties}><Sparkle size={12} strokeWidth={2.4} /></span>);
  if (inline) return <span className="coin-burst" data-inline aria-hidden="true" key={event}>{coins}</span>;
  const wallet = document.querySelector("[data-coin-target]")?.getBoundingClientRect();
  if (!wallet) return null;
  return createPortal(<div className="coin-burst" aria-hidden="true" key={event}
    style={{ left: wallet.left + wallet.width / 2, top: wallet.top + wallet.height / 2 }}>{coins}</div>, document.body);
}
