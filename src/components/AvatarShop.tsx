/**
 * AvatarShop — витрина персонажей, которых ребёнок открывает за монеты.
 *
 * Монеты можно потратить двумя способами: здесь (сразу, внутри приложения)
 * или обменять у родителей на настоящий приз. Внутриигровая награда даёт
 * мгновенное подкрепление, родительская — крупную цель.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Coins, Check, Lock, LockOpen, X } from "lucide-react";
import {
  AVATARS, RARITY_COLOR, RARITY_LABEL, toAvatarValue, isAvatarId, fromAvatarValue,
  type AvatarDef, type Rarity,
} from "@/lib/avatars";
import { useFamilyReaders } from "@/components/FamilyReaders";
import { CompanionPicker } from "@/components/CompanionPicker";
import { ProfileAvatar } from "@/components/ProfileAvatar";
import { AvatarPortrait } from "@/components/AvatarPortrait";
import { purchaseAvatar, setProfileAvatar } from "@/lib/firestore";
import { useToast } from "@/components/Toast";
import { RewardSheet } from "@/components/RewardSheet";
import type { ChildProfile, Language } from "@/lib/types";
import { pulse } from "@/lib/motion";

const COPY = {
  ru: {
    tournament: "Только за победу в турнире",
    title: "Магазин героев", starters: "Стартовые герои", close: "Закрыть", saveError: "Не удалось сохранить выбор",
    sub: "Читай книги — открывай персонажей",
    yours: "У тебя",
    owned: "Открыт",
    equipped: "Надет",
    wear: "Надеть",
    buy: "Открыть",
    need: (n: number) => `Не хватает ${n}`,
    bought: "Новый герой открыт!",
    notEnough: "Пока не хватает монет",
    keepReading: "Дочитай ещё немного — и герой твой",
    equipped_toast: "Герой выбран",
    all: "Все", plush: "Плюшевые", girls: "Для девочек", boys: "Для мальчиков",
    hint: "Монеты можно потратить здесь или обменять у родителей на настоящий приз.",
  },
  kk: {
    tournament: "Тек турнир жеңімпаздарына",
    title: "Кейіпкерлер дүкені", starters: "Бастапқы кейіпкерлер", close: "Жабу", saveError: "Таңдауды сақтау мүмкін болмады",
    sub: "Кітап оқы — кейіпкер аш",
    yours: "Сенде",
    owned: "Ашылған",
    equipped: "Киілген",
    wear: "Кию",
    buy: "Ашу",
    need: (n: number) => `${n} жетпейді`,
    bought: "Жаңа кейіпкер ашылды!",
    notEnough: "Әзірге монета жетпейді",
    keepReading: "Тағы біраз оқы — кейіпкер сенікі болады",
    equipped_toast: "Кейіпкер таңдалды",
    all: "Барлығы", plush: "Жұмсақ ойыншықтар", girls: "Қыздарға", boys: "Ұлдарға",
    hint: "Монетаны осында жұмсауға немесе ата-анаңнан нағыз сыйлыққа айырбастауға болады.",
  },
  en: {
    tournament: "Win a tournament to unlock",
    title: "Hero shop", starters: "Starter companions", close: "Close", saveError: "Couldn’t save your selection",
    sub: "Read books — unlock characters",
    yours: "You have",
    owned: "Unlocked",
    equipped: "Worn",
    wear: "Wear",
    buy: "Unlock",
    need: (n: number) => `Need ${n} more`,
    bought: "New hero unlocked!",
    notEnough: "Not enough coins yet",
    keepReading: "Read a bit more and the hero is yours",
    equipped_toast: "Hero selected",
    all: "All", plush: "Plush", girls: "For girls", boys: "For boys",
    hint: "Coins can be spent here or exchanged with your parents for a real prize.",
  },
} as const;

const FILTERS = ["all", "plush", "girls", "boys"] as const;

interface Props {
  open: boolean;
  uid: string;
  profile: ChildProfile;
  language: Language;
  onClose: () => void;
  onChanged: (avatar: string, purchase?: { id: string; coins: number }) => void;
  /** On the «Герои» tab the shop is the page itself, not a sheet over the library. */
  inline?: boolean;
}

export function AvatarShop({ open, uid, profile, language, onClose, onChanged, inline = false }: Props) {
  const c = COPY[language] ?? COPY.ru;
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>("all");
  const [coins, setCoins] = useState(profile.coins ?? 0);
  const [owned, setOwned] = useState<string[]>(profile.unlockedAvatars ?? []);
  const { portrait, otherAnimals } = useFamilyReaders();
  const [choice, setEquipped] = useState<string | null>(null);
  const [unlocked, setUnlocked] = useState<AvatarDef | null>(null);
  /** The hero bought a moment ago: its card pulses, the padlock opens and the portrait is unmasked. */
  const [fresh, setFresh] = useState<string | null>(null);
  const owner = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!fresh) return;
    const t = window.setTimeout(() => setFresh(null), 1400);
    return () => window.clearTimeout(t);
  }, [fresh]);
  const equipped = portrait(profile.id, choice ?? profile.avatar);

  const list = useMemo(() => {
    /**
     * Турнирные герои в продажу не попадают: их нельзя купить, только
     * выиграть. Уже открытые показываем — ребёнок должен видеть свой трофей
     * в коллекции.
     */
    const sellable = AVATARS.filter((a) => !a.tournamentOnly || owned.includes(a.id));
    const arr = sellable.filter((a) => {
      if (filter === "plush") return a.collection === "plush";
      return filter === "all" || a.appeal === filter || a.appeal === "neutral";
    });
    // Доступные к покупке — выше, чтобы цель была видна сразу.
    const order: Record<Rarity, number> = { common: 0, rare: 1, legendary: 2, mythic: 3 };
    return [...arr].sort((a, b) => {
      const ao = owned.includes(a.id) ? 1 : 0;
      const bo = owned.includes(b.id) ? 1 : 0;
      if (ao !== bo) return ao - bo;
      return order[a.rarity] - order[b.rarity] || a.price - b.price;
    });
  }, [filter, owned]);

  if (!open) return null;

  const buy = async (def: AvatarDef) => {
    if (busy) return;
    setBusy(def.id);
    try {
      const res = await purchaseAvatar(uid, profile.id, def.id, def.price);
      if (res.ok) {
        setCoins(res.coinsLeft);
        setOwned((o) => [...o, def.id]);
        await setProfileAvatar(uid, profile.id, toAvatarValue(def.id));
        setEquipped(toAvatarValue(def.id));
        setUnlocked(def);
        setFresh(def.id);
        onChanged(toAvatarValue(def.id), { id: def.id, coins: res.coinsLeft });
      } else if (res.reason === "not_enough") {
        toast({ icon: "🪙", title: c.notEnough, description: c.keepReading });
        if (res.coinsLeft !== undefined) setCoins(res.coinsLeft);
      }
    } finally {
      setBusy(null);
    }
  };

  const wear = async (value: string) => {
    if (busy || value === equipped) return;
    setBusy(value);
    try {
      await setProfileAvatar(uid, profile.id, value);
      setEquipped(value);
      pulse(owner.current);
      toast({ icon: "✨", title: c.equipped_toast });
      onChanged(value);
    } catch {
      toast({ icon: "⚠️", title: c.saveError });
    } finally {
      setBusy(null);
    }
  };

  const celebration = <RewardSheet onClose={() => setUnlocked(null)} reward={unlocked && {
    title: c.bought, text: unlocked.name[language] ?? unlocked.name.ru, unit: "coins", amount: `−${unlocked.price}`,
    art: <span className="reward-badge"><AvatarPortrait def={unlocked} size={120} language={language} /></span> }} />;
  const body = <>
          <div className="hero-owner" ref={owner}>
            <ProfileAvatar value={equipped} size={64} language={language} />
            <strong>{profile.name}</strong>
            <span className="coin-pill" data-pulse={fresh ? true : undefined}><Coins size={18} strokeWidth={2.4} aria-hidden="true" /><span>{coins}</span></span>
          </div>
          <fieldset className="starter-display">
            <legend>{c.starters}</legend>
            <CompanionPicker value={equipped} taken={otherAnimals(profile.id)} onSelect={v => void wear(v)} language={language} disabled={!!busy} />
          </fieldset>
          <div className="hero-filters">
            {FILTERS.map((f) => (
              <button
                key={f}
                aria-pressed={filter === f}
                onClick={() => setFilter(f)}
                className={`chip ${filter === f ? "chip-on" : "chip-off"}`}
              >
                {c[f]}
              </button>
            ))}
          </div>

          <div className="shop-collection">
            {list.map((def) => {
              const isOwned = owned.includes(def.id);
              const isOn = isAvatarId(equipped) && fromAvatarValue(equipped) === def.id;
              const affordable = coins >= def.price;
              const short = def.price - coins;
              return (
                <div key={def.id} className="hero-card" data-on={isOn || undefined} data-owned={isOwned || undefined} data-fresh={fresh === def.id || undefined}>
                  <AvatarPortrait def={def} size={78} locked={!isOwned} language={language} />
                  {fresh === def.id && <span className="hero-unlock" aria-hidden="true"><LockOpen size={22} strokeWidth={2.6} /></span>}
                  <p className="hero-name">{def.name[language] ?? def.name.ru}</p>
                  <span className="hero-rarity" data-rarity={def.rarity} style={{ color: RARITY_COLOR[def.rarity] }}>
                    {RARITY_LABEL[def.rarity][language] ?? RARITY_LABEL[def.rarity].ru}
                  </span>
                  {def.tournamentOnly && !isOwned ? (
                    <span className="hero-note">{c.tournament}</span>
                  ) : isOwned ? (
                    isOn ? (
                      <span className="hero-worn"><Check size={16} strokeWidth={3} aria-hidden="true" /> {c.equipped}</span>
                    ) : (
                      <button className="hero-action" disabled={!!busy} onClick={() => void wear(toAvatarValue(def.id))}>{c.wear}</button>
                    )
                  ) : (
                    <>
                      <span className="hero-price"><Coins size={16} strokeWidth={2.4} aria-hidden="true" /> {def.price}</span>
                      <button className="hero-action" data-buy={affordable || undefined} disabled={!!busy} onClick={() => void buy(def)}>
                        {affordable ? c.buy : <><Lock size={14} strokeWidth={2.6} aria-hidden="true" /> {c.need(short)}</>}
                      </button>
                      {!affordable && <span className="kid-meter hero-meter" aria-hidden="true"><i style={{ width: `${Math.min(100, (coins / def.price) * 100)}%` }} /></span>}
                    </>
                  )}
                </div>
              );
            })}
          </div>

          <p className="hero-hint">{c.hint}</p>
  </>;
  if (inline) return <section className="hero-shop-inline" aria-labelledby="hero-shop-title">
    <h2 id="hero-shop-title" className="section-title">{c.title}</h2>
    {body}
    {celebration}
  </section>;

  return (
    <Dialog.Root open={open} onOpenChange={next => { if (!next) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="room-scrim" />
        <Dialog.Content lang={language} className="room-sheet hero-shop" aria-describedby={undefined}>
          <div className="sheet-heading">
            <Dialog.Title>{c.title}</Dialog.Title>
            <Dialog.Close className="round-control" aria-label={c.close}><X size={18} /></Dialog.Close>
          </div>
          {body}
          {celebration}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
