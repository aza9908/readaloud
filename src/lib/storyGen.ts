import rawPlans from "./storyPlans.json";
import type { Language } from "./types";

export type TopicKey =
  | "animals" | "magic" | "adventure" | "funny" | "friendship" | "hero"
  | "nature" | "space" | "sea" | "school" | "sport" | "food" | "mystery" | "family";

export interface StoryPlan {
  id: string;
  topic: TopicKey;
  gender: "m" | "f";
  hints: string[];
  ru: string[];
  kk: string[];
  en: string[];
}

export const storyPlans = rawPlans as StoryPlan[];

const names = {
  ru: { m: ["Ерасыл", "Нурлан", "Тимур", "Санжар", "Данияр"], f: ["Динара", "Амина", "Алуа", "Мира", "Айсулу"] },
  kk: { m: ["Ерасыл", "Нұрлан", "Тимур", "Санжар", "Данияр"], f: ["Динара", "Әмина", "Алуа", "Мира", "Айсұлу"] },
  en: { m: ["Timur", "Sam", "Daniyar", "Arman", "Ben"], f: ["Dinara", "Amina", "Mira", "Alua", "Ada"] },
};

export function planNames(plan: StoryPlan, language: Language): string[] {
  return names[language][plan.gender];
}

export function tellPlan(plan: StoryPlan, language: Language, name: string): string[] {
  return plan[language].map(line => line.replace(/@/g, name));
}

const TOPIC_HINTS: Record<TopicKey, string[]> = {
  animals: ["животн", "звер", "лес", "жануар", "аң", "animal", "forest", "лис", "заяц", "кот", "собак", "динозавр", "dino"],
  magic: ["волшеб", "сказ", "маг", "дракон", "сиқыр", "ертег", "magic", "fairy", "dragon", "wizard", "принцесс", "princess"],
  adventure: ["приключ", "путешеств", "оқиға", "саяхат", "adventure", "travel", "journey", "гор", "карт", "пират", "pirate"],
  funny: ["смешн", "весел", "весёл", "хитрост", "күлкі", "қулық", "funny", "silly", "joke", "laugh"],
  friendship: ["дружб", "друз", "помощ", "достық", "көмек", "friend", "help", "together"],
  hero: ["герой", "батыр", "смелост", "ерлік", "hero", "brave", "courage", "knight", "рыцар"],
  nature: ["природ", "сад", "цвет", "дерев", "табиғат", "бақ", "nature", "garden", "tree", "flower"],
  space: ["космос", "звезд", "звёзд", "планет", "ракет", "ғарыш", "жұлдыз", "space", "star", "planet", "rocket"],
  sea: ["мор", "океан", "рыб", "вод", "теңіз", "балық", "sea", "ocean", "fish", "water", "кит", "whale"],
  school: ["школ", "класс", "учит", "урок", "мектеп", "сынып", "school", "class", "teacher", "lesson"],
  sport: ["спорт", "футбол", "бег", "игр", "sport", "football", "soccer", "run", "game", "medal"],
  food: ["еда", "готов", "торт", "пирог", "кухн", "тағам", "ас", "food", "cook", "cake", "kitchen", "bake"],
  mystery: ["тайн", "загадк", "детект", "құпия", "жұмбақ", "mystery", "secret", "detective", "puzzle"],
  family: ["сем", "мам", "пап", "брат", "сестр", "отбасы", "ана", "family", "mom", "dad", "brother", "sister"],
};

const tokens = (text: string) => text.toLowerCase().normalize("NFKC").match(/[\p{L}\p{N}]+/gu) ?? [];

function score(words: string[], hints: string[]): number {
  return hints.reduce((sum, hint) => sum + (words.some(word => word.startsWith(hint.trim())) ? hint.trim().length : 0), 0);
}

function best<T>(values: T[], weight: (value: T) => number): T[] {
  const scores = values.map(weight);
  const maximum = Math.max(0, ...scores);
  return maximum ? values.filter((_, i) => scores[i] === maximum) : [];
}

/** A child may ask for a subject in any of the three input languages. Names and grammar stay inside the edited story. */
export function generateStoryOffline(
  input: string | { topics?: string; prompt?: string },
  language: Language,
  age: number,
  seed = Date.now() ^ Math.floor(Math.random() * 1e9),
): { title: string; pages: string[]; topic: TopicKey } {
  const topics = tokens(typeof input === "string" ? input : input.topics ?? "");
  const prompt = tokens(typeof input === "string" ? input : input.prompt ?? "");
  const specific = best(storyPlans, plan => score(prompt, plan.hints));
  const preferredTopics = best(Object.keys(TOPIC_HINTS) as TopicKey[], key => score([...topics, ...prompt], TOPIC_HINTS[key]));
  const pool = specific.length ? specific : storyPlans.filter(plan => !preferredTopics.length || preferredTopics.includes(plan.topic));
  let state = seed >>> 0;
  function pick<T>(choices: T[]): T {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return choices[Math.floor(state / 4294967296 * choices.length)];
  }
  const plan = pick(pool);
  const [title, ...scenes] = tellPlan(plan, language, pick(planNames(plan, language)));
  const pageCount = Math.min(scenes.length, age <= 6 ? 4 : age <= 8 ? 5 : scenes.length);
  const pages = Array.from({ length: pageCount }, (_, page) =>
    scenes.slice(Math.ceil(page * scenes.length / pageCount), Math.ceil((page + 1) * scenes.length / pageCount)).join("\n\n"));
  return { title, pages, topic: plan.topic };
}
