import type { Language } from "@/lib/types";
import { levelSpan, WORDS_PER_XP, LEVEL_BONUS_COINS } from "./progress";

type Slot = "charm" | "glow";
export const levelNotice = {
  ru: (level: number, coins: number) => ({
    title: "Уровень " + level + " · +" + coins + " монет",
    description: "Нажми на уровень на главной и посмотри подарки.",
  }),
  kk: (level: number, coins: number) => ({
    title: level + "-деңгей · +" + coins + " тиын",
    description: "Сыйлықтарды көру үшін басты беттегі деңгейіңді бас.",
  }),
  en: (level: number, coins: number) => ({
    title: "Level " + level + " · +" + coins + " coins",
    description: "Tap your level on Home to see your gifts.",
  }),
};
export const gifts = [
  { level: 2, slot: "charm", id: "bow", ru: "Огненный бант", kk: "От бантигі", en: "Flame bow" },
  { level: 3, slot: "glow", id: "stars", ru: "Звёзды", kk: "Жұлдыздар", en: "Stars" },
  { level: 4, slot: "charm", id: "comet", ru: "Комета", kk: "Құйрықты жұлдыз", en: "Comet" },
  { level: 5, slot: "glow", id: "aurora", ru: "Полярное сияние", kk: "Шұғыла", en: "Aurora" },
  { level: 6, slot: "charm", id: "scarf", ru: "Лента света", kk: "Нұр таспасы", en: "Light ribbon" },
  { level: 7, slot: "glow", id: "snow", ru: "Снегопад", kk: "Ұлпа қар", en: "Snowfall" },
  { level: 8, slot: "charm", id: "wings", ru: "Крылья света", kk: "Нұр қанаты", en: "Light wings" },
  { level: 9, slot: "glow", id: "blossom", ru: "Лепестки", kk: "Күлтелер", en: "Petals" },
  { level: 10, slot: "charm", id: "wreath", ru: "Листья солнца", kk: "Күн жапырағы", en: "Sun leaves" },
  { level: 11, slot: "glow", id: "notes", ru: "Мелодия", kk: "Әуен", en: "Melody" },
  { level: 12, slot: "glow", id: "rainbow", ru: "Радуга", kk: "Кемпірқосақ", en: "Rainbow" },
  { level: 13, slot: "charm", id: "wisps", ru: "Огоньки", kk: "От ұшқыны", en: "Little flames" },
  { level: 14, slot: "glow", id: "fireflies", ru: "Светлячки", kk: "Шамдар", en: "Fireflies" },
  { level: 15, slot: "charm", id: "crescent", ru: "Месяц", kk: "Ай орағы", en: "Crescent" },
  { level: 17, slot: "glow", id: "leaves", ru: "Листопад", kk: "Алтын күз", en: "Autumn" },
  { level: 19, slot: "charm", id: "polaris", ru: "Полярная звезда", kk: "Темірқазық", en: "North Star" },
  { level: 21, slot: "glow", id: "butterflies", ru: "Бабочки", kk: "Көбелектер", en: "Butterflies" },
  { level: 23, slot: "charm", id: "lotus", ru: "Огнецвет", kk: "От гүлі", en: "Fire bloom" },
  { level: 25, slot: "glow", id: "meteor", ru: "Звездопад", kk: "Аққан жұлдыз", en: "Meteors" },
  { level: 27, slot: "charm", id: "orbit", ru: "Созвездие", kk: "Шоқжұлдыз", en: "Star trail" },
  { level: 30, slot: "glow", id: "planets", ru: "Планеты", kk: "Ғаламшарлар", en: "Planets" },
  { level: 33, slot: "charm", id: "cosmos", ru: "Хвосты комет", kk: "Қос комета", en: "Twin comets" },
  { level: 36, slot: "glow", id: "phoenix", ru: "Феникс", kk: "Самұрық", en: "Phoenix" },
  { level: 40, slot: "charm", id: "dragon", ru: "Крылья дракона", kk: "Айдаһар қанаты", en: "Dragon wings" },
  { level: 45, slot: "glow", id: "galaxy", ru: "Галактика", kk: "Құс жолы", en: "Galaxy" },
  { level: 50, slot: "charm", id: "crown", ru: "Корона солнца", kk: "Күн тәжі", en: "Sun crown" },
] as const;
export const giftTier = (level: number) => level >= 33 ? 3 : level >= 21 ? 2 : level >= 12 ? 1 : 0;
export const tierNames = {
  ru: ["Первые подарки", "Редкие", "Волшебные", "Легендарные"],
  kk: ["Алғашқы сыйлықтар", "Сирек", "Сиқырлы", "Аңызға айналған"],
  en: ["First gifts", "Rare", "Magical", "Legendary"],
} as const;
export type Gift = typeof gifts[number];
export type Outfit = { [S in Slot]?: Extract<Gift, { slot: S }>["id"] };
export const outfitKey = (profileId: string) => "bookser.shyrak.outfit." + profileId;

export const giftCopy: Record<Language, {
  title: string; newGift: string; charm: string; glow: string; clear: string; apply: string;
  experience: string; next: string; preview: string; all: string;
}> = {
  ru: {
    title: "Подарки для Bookser", newGift: "Открыты новые подарки", charm: "Украшения", glow: "Сияние",
    clear: "Снять", apply: "Готово", next: "Дальше", preview: "Примерка", all: "Все подарки открыты!",
    experience: `Каждые ${WORDS_PER_XP} прочитанных слов дают 1 XP. За новый уровень ты получаешь ${LEVEL_BONUS_COINS} монет.`,
  },
  kk: {
    title: "Bookser-ге сыйлықтар", newGift: "Жаңа сыйлықтар ашылды", charm: "Әшекейлер", glow: "Жарқыл",
    clear: "Шешу", apply: "Дайын", next: "Келесі", preview: "Киіп көру", all: "Барлық сыйлық ашылды!",
    experience: `Әр ${WORDS_PER_XP} сөзді оқыған сайын 1 XP аласың. Әр жаңа деңгейге ${LEVEL_BONUS_COINS} тиын беріледі.`,
  },
  en: {
    title: "Gifts for Bookser", newGift: "New gifts unlocked", charm: "Accessories", glow: "Glow",
    clear: "Remove", apply: "Done", next: "Up next", preview: "Try it on", all: "All gifts unlocked!",
    experience: `Read ${WORDS_PER_XP} words to earn 1 XP. Each new level earns you ${LEVEL_BONUS_COINS} coins.`,
  },
};

// A cosmetic preference can never grant ownership or change a balance.
// Validate the slot as well as the level when restoring an older device.
export function wearable(candidate: unknown, level: number): Outfit {
  const result: Outfit = {};
  if (!candidate || typeof candidate !== "object") return result;
  for (const { slot, id, level: required } of gifts) {
    if (level >= required && (candidate as Outfit)[slot] === id) {
      if (slot === "charm") result.charm = id;
      else result.glow = id;
    }
  }
  return result;
}

// Translate the first collection on read. Keep the same XP gate for each slot.
const oldCharms = new Map<string, NonNullable<Outfit["charm"]>>([
  ["cat", "wisps"], ["headphones", "crescent"], ["pirate", "polaris"],
  ["dino", "lotus"], ["wizard", "orbit"],
]);
export function loadWardrobe(profileId: string, level: number) {
  try {
    const stored = JSON.parse(localStorage.getItem(outfitKey(profileId)) ?? "{}");
    if (typeof stored?.charm === "string") stored.charm = oldCharms.get(stored.charm) ?? stored.charm;
    return {
      outfit: wearable(stored, level),
      seen: Number.isInteger(stored?.seen) && stored.seen > 0 ? Math.min(level, stored.seen) : 1,
    };
  } catch { return { outfit: {}, seen: 1 }; }
}

export function saveWardrobe(profileId: string, level: number, outfit: Outfit) {
  const data = { ...wearable(outfit, level), seen: level };
  try { localStorage.setItem(outfitKey(profileId), JSON.stringify(data)); } catch { /* Works for this visit. */ }
}

export function xpNeeded(level: number, xp: number) {
  let total = 0;
  for (let n = 1; n < level; n++) total += levelSpan(n);
  return Math.max(0, total - xp);
}
