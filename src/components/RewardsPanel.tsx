import { BookserIcon } from "./BookserIcon";
/**
 * RewardsPanel — explains what the coins are for.
 *
 * The exchange is deliberately framed as parent-mediated ("договорись с
 * родителями"): the app itself does not pay out, so promising money directly
 * to a child would be misleading. The parent sets the rate and the prize.
 */

import { Gift, HandCoins } from "lucide-react";
import type { Language } from "@/lib/types";

const COPY = {
  ru: {
    title: "Зачем нужны монеты",
    lead: "За верно прочитанные слова на новой странице ты получаешь монеты. За дочитанную книгу положен бонус.",
    exchange: "Монеты можно потратить двумя способами",
    detail: "Открывай новых героев в магазине или копи на приз, о котором вы договорились с родителями. Например, на поход в кино или новую книгу.",
    parentNote: "Родители сами назначают цену приза в монетах и подтверждают выдачу. Обменять монеты на деньги в приложении нельзя.",
    rates: [
      { coins: 100, label: "маленький приз" },
      { coins: 500, label: "поход куда-нибудь" },
      { coins: 1000, label: "большая награда" },
    ],
    have: "У тебя сейчас",
  },
  kk: {
    title: "Монеталар не үшін керек",
    lead: "Жаңа бетте дұрыс оқыған сөздерің үшін монета аласың. Кітапты аяқтасаң, тағы сыйақы қосылады.",
    exchange: "Монетаны екі жолмен жұмсауға болады",
    detail: "Дүкеннен жаңа кейіпкер аш немесе ата-анаңмен келіскен сыйлыққа монета жина. Мысалы, киноға баруға немесе жаңа кітап алуға болады.",
    parentNote: "Сыйлыққа қанша монета керегін ата-анаң белгілейді және оны бергенін растайды. Қосымшада монетаны ақшаға айырбастауға болмайды.",
    rates: [
      { coins: 100, label: "кішкентай сыйлық" },
      { coins: 500, label: "бір жерге бару" },
      { coins: 1000, label: "үлкен сыйлық" },
    ],
    have: "Сенде қазір",
  },
  en: {
    title: "What the coins are for",
    lead: "You earn coins for words you read correctly on a new page. Finish a book to get a bonus.",
    exchange: "Coins can be spent in two ways",
    detail: "Unlock a new hero in the shop or save up for a prize you choose with your parents, like a trip to the movies or a new book.",
    parentNote: "Your parents set each prize’s price in coins and confirm when you get it. You can’t exchange coins for money in the app.",
    rates: [
      { coins: 100, label: "a small prize" },
      { coins: 500, label: "a day out" },
      { coins: 1000, label: "a big reward" },
    ],
    have: "You have",
  },
} as const;

export function RewardsPanel({
  language,
  coins,
}: {
  language: Language;
  coins: number;
}) {
  const c = COPY[language] ?? COPY.ru;

  return (
    <div className="rounded-3xl border-2 border-amber-400/30 bg-gradient-to-br from-amber-50 to-yellow-50 dark:from-amber-500/10 dark:to-yellow-500/5 p-4 space-y-3">
      <div className="flex items-start gap-3">
        <span className="w-11 h-11 rounded-2xl bg-amber-400/20 grid place-items-center shrink-0">
          <BookserIcon value="coins" size={35} />
        </span>
        <div className="min-w-0">
          <p className="font-display font-bold text-ink dark:text-white leading-tight">
            {c.title}
          </p>
          <p className="text-sm text-ink-soft dark:text-ink-faint mt-0.5">{c.lead}</p>
        </div>
      </div>

      <div className="rounded-2xl bg-white/70 dark:bg-white/5 p-3">
        <p className="flex items-center gap-2 font-bold text-amber-700 dark:text-amber-400">
          <Gift className="w-4 h-4 shrink-0" strokeWidth={2.4} />
          {c.exchange}
        </p>
        <p className="text-sm text-ink-soft dark:text-ink-faint mt-1.5 leading-relaxed">
          {c.detail}
        </p>
      </div>

      <div className="grid grid-cols-3 gap-2">
        {c.rates.map((r) => (
          <div
            key={r.coins}
            className={`rounded-2xl p-2.5 text-center transition-colors ${
              coins >= r.coins
                ? "bg-amber-400/25 border border-amber-400/50"
                : "bg-black/[0.03] dark:bg-white/5"
            }`}
          >
            <p className="font-display font-extrabold text-ink dark:text-white">
              {r.coins}
            </p>
            <p className="text-[11px] text-ink-faint leading-tight">{r.label}</p>
          </div>
        ))}
      </div>

      <div className="flex items-center justify-between rounded-2xl bg-white/70 dark:bg-white/5 px-3 py-2">
        <span className="text-sm font-bold text-ink-soft dark:text-ink-faint">{c.have}</span>
        <span className="flex items-center gap-1.5 font-display font-extrabold text-lg text-amber-600 dark:text-amber-400">
          <HandCoins className="w-5 h-5" strokeWidth={2.2} />
          {coins}
        </span>
      </div>

      <p className="text-[11px] text-ink-faint leading-relaxed">{c.parentNote}</p>
    </div>
  );
}
