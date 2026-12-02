import { useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import type { CSSProperties } from "react";
import { BadgeCheck, Coins, Sparkle } from "lucide-react";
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
  ru: { title: "Монеты за страницу", done: "Страница прочитана!", end: "Страница закончена", saving: "Собираем монеты…", count: "Слова на странице", earned: "В копилке", tip: "Монеты за верно прочитанные слова" },
  kk: { title: "Беттегі тиындар", done: "Бетті оқып шықтың!", end: "Бет аяқталды", saving: "Тиындар жиналып жатыр…", count: "Беттегі сөздер", earned: "Қоржынға түсті", tip: "Дұрыс оқылған сөздер үшін тиын" },
  en: { title: "Page coins", done: "Page read!", end: "Page finished", saving: "Collecting coins…", count: "Words on this page", earned: "Added to your wallet", tip: "Earn coins for words you read correctly" },
};

export function PageRewards({ language, subscribe, getVerified, wordCount, done, earned, saving }: {
  language: Language;
  subscribe: (listener: () => void) => () => void;
  getVerified: () => number;
  wordCount: number;
  done: boolean;
  earned: number;
  saving: boolean;
}) {
  const count = Math.min(wordCount, useSyncExternalStore(subscribe, getVerified, getVerified));
  const copy = labels[language];
  const completed = done && count === wordCount && wordCount > 0;
  return <section className="reader-page-rewards" lang={language} data-earned={earned > 0} data-done={done}>
    <span className="reader-reward-medal" aria-hidden="true">{completed ? <BadgeCheck size={23} /> : <Coins size={22} />}</span>
    <div className="reader-reward-content">
      <div className="reader-reward-line">
        <strong>{done ? completed ? copy.done : copy.end : copy.title}</strong>
        <span className="reader-reward-count" aria-label={copy.count}>{count} / {wordCount}</span>
      </div>
      <div className="reader-reward-meter" role="progressbar" aria-label={copy.count}
        aria-valuemin={0} aria-valuemax={Math.max(1, wordCount)} aria-valuenow={count}>
        <span style={{ width: `${wordCount ? count / wordCount * 100 : 0}%` }} />
      </div>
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
