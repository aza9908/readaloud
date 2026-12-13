/**
 * One celebratory sheet for every reward outside the reading screen: coins earned since the last
 * visit, a finished book, a new badge, a hero unlocked in the shop. Shyraq celebrates above a big
 * number, coins rain down, the coin sound plays once (silent when effects are off) and the phone
 * gives one success buzz where it can. With reduced motion the coins stay still.
 */
import { useEffect, useState, type ReactNode } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { playEffect } from "@/lib/tapSound";
import { successFeedback } from "@/lib/haptics";
import { useGuidePreferences } from "./GuidePreferences";
import { ShyraqAvatar } from "./ShyraqAvatar";
import { BookserIcon } from "./BookserIcon";
import { rewardMoment, seenKey, type SeenState, type RewardMoment } from "@/lib/childHome";
import { BADGE_COPY, BADGE_ICON, REWARD } from "@/lib/childCopy";
import type { Language } from "@/lib/types";

export interface Reward {
  /** Big line under Shyraq: "+50" or a badge title. */
  amount?: string;
  /** What the number counts: coins show the coin miniature next to it. */
  unit?: "coins";
  title: string;
  text?: string;
  /** Picture instead of Shyraq's sun (a badge, a hero). */
  art?: ReactNode;
}

const COPY = {
  ru: { ok: "Ура!", close: "Закрыть" },
  kk: { ok: "Жасасын!", close: "Жабу" },
  en: { ok: "Yay!", close: "Close" },
};
const quiet = () => () => {};
// Twelve coins with fixed lanes and delays: the same rain every time, nothing random per render.
const RAIN = Array.from({ length: 12 }, (_, i) => ({ left: 6 + ((i * 37) % 88), delay: (i % 6) * 90 + Math.floor(i / 6) * 260, size: 22 + (i % 3) * 6 }));

export function RewardSheet({ reward, onClose }: { reward: Reward | null; onClose: () => void }) {
  const { language } = useGuidePreferences();
  const c = COPY[language] ?? COPY.ru;
  const open = !!reward;
  useEffect(() => {
    if (!open) return;
    playEffect("coins");
    successFeedback();
  }, [open]);
  return <Dialog.Root open={open} onOpenChange={open => { if (!open) onClose(); }}>
    <Dialog.Portal>
      <Dialog.Overlay className="room-scrim reward-scrim" />
      {reward && <Dialog.Content className="room-sheet reward-sheet" aria-describedby={reward.text ? "reward-text" : undefined}>
        <div className="reward-rain" aria-hidden="true">
          {RAIN.map((coin, i) => <span key={i} style={{ left: `${coin.left}%`, animationDelay: `${coin.delay}ms`, width: coin.size, height: coin.size }} />)}
        </div>
        <Dialog.Close className="round-control reward-close" aria-label={c.close}><X size={18} aria-hidden="true" /></Dialog.Close>
        <div className="reward-art" aria-hidden="true">
          {reward.art ?? <ShyraqAvatar subscribeVoiceLevel={quiet} playing={false} mood="celebrate" />}
        </div>
        {reward.amount && <p className="reward-amount">
          {reward.unit === "coins" && <BookserIcon value="coins" size={44} />}<span>{reward.amount}</span>
        </p>}
        <Dialog.Title className="reward-title">{reward.title}</Dialog.Title>
        {reward.text && <p id="reward-text" className="reward-text">{reward.text}</p>}
        <Dialog.Close asChild><button className="world-primary reward-ok">{c.ok}</button></Dialog.Close>
      </Dialog.Content>}
    </Dialog.Portal>
  </Dialog.Root>;
}

/**
 * The reward moment for a reader coming back to the shell (home or progress): compares what the
 * reader has now with what this device saw last time, celebrates the biggest news once, and
 * remembers the new state. The first visit only remembers.
 */
export function useRewardMoment(profile: { id: string; coins?: number; booksCompleted?: number } | null,
  achievements: { id: string }[] | null, language: Language): [Reward | null, () => void] {
  const [moment, setMoment] = useState<RewardMoment | null>(null);
  const key = profile ? seenKey(profile.id) : null;
  const coins = profile?.coins ?? 0, books = profile?.booksCompleted ?? 0;
  const badges = achievements?.map(a => a.id).sort().join(",");
  useEffect(() => {
    if (!key || badges === undefined) return;
    const now: SeenState = { coins, books, badges: badges ? badges.split(",") : [] };
    let seen: SeenState | null = null;
    try { seen = JSON.parse(localStorage.getItem(key) || "null"); } catch { /* Start over. */ }
    try { localStorage.setItem(key, JSON.stringify(now)); } catch { /* Celebrate this time only. */ }
    const next = rewardMoment(seen, now);
    if (next) setMoment(next);
  }, [key, coins, books, badges]);
  // Keep the event, not its translated text. A language change while the
  // sheet is visible should translate it without replaying the celebration.
  const close = () => setMoment(null);
  if (!moment) return [null, close];
  const c = REWARD[language];
  if (moment.kind === "book") return [{ title: c.book, text: c.bookText, amount: moment.coins ? `+${moment.coins}` : undefined, unit: "coins" }, close];
  if (moment.kind === "coins") return [{ title: c.coins, text: c.coinsText, amount: `+${moment.coins}`, unit: "coins" }, close];
  const copy = BADGE_COPY[moment.id]?.[language];
  return [{ title: c.badge, amount: copy?.title, text: copy?.goal,
    art: <span className="reward-badge"><BookserIcon value={BADGE_ICON[moment.id] ?? "star"} size={96} /></span> }, close];
}
