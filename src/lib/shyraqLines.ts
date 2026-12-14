/**
 * shyraqLines.ts — what Shyraq says aloud while a child reads, in all three languages.
 *
 * Phrases are short on purpose: while Shyraq talks the microphone pauses, so a long
 * speech would steal reading time. Each list has several variants and the choice is
 * deterministic (seeded by the word index), so the text on screen and the voice match,
 * and the same word does not always get the same phrase.
 */
import type { Language } from "./types";
import { coinUnitEn } from "./coins";

type Lines = Record<Language, string[]>;

/** Coach the child with a distinct tone, keeping story words and syllable playback neutral. */
export function coachLine(language: Language, text: string, tone: "welcome" | "prompt" | "reward" | "retry") {
  if (language !== "kk") return { language, text };
  const mood = tone === "retry" ? "gentle" : tone === "reward" ? "proud" :
    tone === "welcome" || text.includes("!") ? "cheerful" : text.includes("?") ? "curious" : "gentle";
  return { language, text, mood } as const;
}

/** Second miss on the same word: a calm "try again" before Shyraq says the word slowly. */
export const TRY_AGAIN: Lines = {
  ru: ["Попробуй ещё раз! Послушай, как звучит это слово.", "Почти получилось! Давай ещё разок, вот так:", "Ничего страшного, послушай и повтори:"],
  kk: ["Тағы бір рет байқап көр! Бұл сөз былай айтылады:", "Сәл қалды! Тағы бір рет, былай:", "Ештеңе етпейді, тыңда да қайтала:"],
  en: ["Try once more! Listen to how this word sounds.", "So close! One more time, like this:", "That's okay, listen and say it with me:"],
};

/** Third miss and beyond: never scold, keep the child going. */
export const DONT_GIVE_UP: Lines = {
  ru: ["Не сдавайся! Трудные слова делают тебя сильнее. Скажи вместе со мной:", "Ты справишься! Давай медленно, по слогам:", "Я в тебя верю! Ещё одна попытка:"],
  kk: ["Берілме! Қиын сөздер сені күшті етеді. Менімен бірге айт:", "Сен істей аласың! Баяу, буынға бөліп айтайық:", "Мен саған сенемін! Тағы бір рет:"],
  en: ["Don't give up! Tricky words make you stronger. Say it with me:", "You can do it! Let's go slowly, part by part:", "I believe in you! One more try:"],
};

/** Streak milestones: words in a row without a mistake. */
export function streakLine(language: Language, words: number): string {
  const lines: Lines = words >= 20 ? {
    ru: [`${words} слов подряд без ошибки! Ты горишь ярче меня!`, `Ух ты, ${words} слов подряд! Ты настоящий чемпион чтения!`],
    kk: [`Қатесіз ${words} сөз! Сен менен де жарқырап тұрсың!`, `Мәссаған, қатарынан ${words} сөз! Сен нағыз оқу чемпионысың!`],
    en: [`${words} words without a mistake! You shine brighter than me!`, `Wow, ${words} words in a row! You're a reading champion!`],
  } : words >= 10 ? {
    ru: [`${words} слов подряд! Отлично читаешь!`, `Здорово! Уже ${words} слов без ошибки!`],
    kk: [`Қатарынан ${words} сөз! Керемет оқисың!`, `Тамаша! Қатесіз ${words} сөз!`],
    en: [`${words} words in a row! Great reading!`, `Brilliant! ${words} words with no mistakes!`],
  } : {
    ru: [`${words} слов подряд! Так держать!`],
    kk: [`Қатарынан ${words} сөз! Жарайсың!`],
    en: [`${words} words in a row! Keep going!`],
  };
  return pick(lines[language], words);
}

export function pick(list: string[], seed: number): string {
  return list[Math.abs(Math.trunc(seed)) % list.length];
}

/** The phrase for a word the child is stuck on, by how many times they tried. */
export function stuckLine(language: Language, attempts: number, wordIndex: number): string {
  return pick((attempts >= 3 ? DONT_GIVE_UP : TRY_AGAIN)[language], wordIndex + attempts);
}

/** Shyraq opens the warm-up himself, before any reading: what it is and how it goes, in one line. */
export const WARMUP_INTRO: Record<Language, string> = {
  ru: "Перед сказкой разогреем язычок: три трудных слова, я скажу, ты повторишь.",
  kk: "Алдымен үш қиын сөзді бірге айтып көрейік! Мен айтамын, сен қайталайсың.",
  en: "Before the story, let's warm up: three tricky words. I say it, you repeat.",
};

/** The visible "why" under the warm-up explanation. */
export const WARMUP_WHY: Record<Language, { label: string; text: string }> = {
  ru: { label: "Зачем?", text: "Потом в сказке эти слова прочитаются легко." },
  kk: { label: "Не үшін?", text: "Сонда ертегіде бұл сөздерді оңай оқисың." },
  en: { label: "Why?", text: "Then these words are easy when you meet them in the story." },
};

/**
 * A number with the Kazakh possessive ending, as in «3 сөздің 1-і» (бірі), «2-сі» (екісі),
 * «6-сы» (алтысы): the ending follows the last number word, not one fixed «-сі».
 */
export function kkPossessive(n: number) {
  const units = ["", "і", "сі", "і", "і", "і", "сы", "сі", "і", "ы"];
  const tens = ["", "ы", "сы", "ы", "ы", "і", "ы", "і", "і", "ы"];
  const value = Math.abs(Math.trunc(n));
  const ending = value % 10 ? units[value % 10] : value % 100 ? tens[(value % 100) / 10] : value % 1000 ? "і" : "ы";
  return `${n}-${ending}`;
}

/** Warm-up progress and the skip that is always on screen. */
export const WARMUP_STEP: Record<Language, (word: number, total: number) => string> = {
  ru: (word, total) => `Слово ${word} из ${total}`,
  kk: (word, total) => `${total} сөздің ${kkPossessive(word)}`,
  en: (word, total) => `Word ${word} of ${total}`,
};
export const WARMUP_SKIP: Record<Language, string> = { ru: "Пропустить", kk: "Өткізу", en: "Skip" };

/** After Shyraq says a word: the child's turn. */
export const YOUR_TURN: Record<Language, string> = {
  ru: "Теперь ты!",
  kk: "Енді сен!",
  en: "Your turn!",
};

/**
 * Shyraq's words cut into short phrases, so his speech bubble shows one thought at a time.
 * `from` lets several texts share one running word index (karaoke across parts).
 */
export function bubblePhrases(text: string, from = 0) {
  const phrases: { word: string; index: number }[][] = [];
  let current: { word: string; index: number }[] = [];
  text.split(/\s+/).filter(Boolean).forEach((word, offset) => {
    current.push({ word, index: from + offset });
    if (/[.!?…]["»”]?$/u.test(word) && current.length >= 4) { phrases.push(current); current = []; }
  });
  if (current.length) {
    if (phrases.length && current.length < 3) phrases[phrases.length - 1].push(...current);
    else phrases.push(current);
  }
  return phrases;
}

// ───────────── First run: who Shyraq is, what tiyn are, Mission 1 ─────────────

function tiynRu(n: number) {
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return "тиын";
  if (m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20)) return "тиына";
  return "тиынов";
}
function daysRu(n: number) {
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return "день";
  if (m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20)) return "дня";
  return "дней";
}

/** The two lines Shyraq says to a new reader, each short enough for the speech cache. */
export const FIRST_RUN: Record<Language, { hello: string; tiyn: string; opening: string; title: string; next: string; open: string; skip: string}> = {
  ru: {
    hello: "Привет! Я Bookser, огонёк, который помогает читать вслух.",
    tiyn: "За каждую прочитанную страницу ты получаешь тиыны. На них можно взять героев и награды от родителей.",
    opening: "Открываю твою первую сказку…",
    title: "Знакомство с Bookser", next: "Дальше", open: "Открыть сказку", skip: "Пропустить",
  },
  kk: {
    hello: "Сәлем! Менің атым Bookser. Ертегіні бірге оқимыз ба?",
    tiyn: "Жаңа бетті оқыған сайын тиын аласың. Тиын жинап, жаңа кейіпкер ашуға немесе сыйлық алуға болады!",
    opening: "Алғашқы ертегіңді ашып жатырмын…",
    title: "Bookser-мен танысу", next: "Әрі қарай", open: "Ертегіні ашу", skip: "Өткізу",
  },
  en: {
    hello: "Hi! I'm Bookser, a little flame who helps you read aloud.",
    tiyn: "You earn coins for every new page you read. Spend them on heroes or rewards from your parents.",
    opening: "Opening your first story…",
    title: "Meet Bookser", next: "Next", open: "Open the story", skip: "Skip",
  },
};

export const MISSION: Record<Language, { chip: (coins: number) => string; done: (coins: number) => string; finished: string; card: string }> = {
  ru: {
    chip: coins => `Миссия 1: прочитай первую страницу и получи ${coins} ${tiynRu(coins)}`,
    done: coins => `Миссия 1 выполнена! +${coins} ${tiynRu(coins)}`,
    finished: "Миссия 1 выполнена", card: "Продолжить миссию",
  },
  kk: {
    chip: coins => `1-миссия: алғашқы бетті оқы да, ${coins} тиын ал`,
    done: coins => `1-миссия орындалды! +${coins} тиын`,
    finished: "1-миссия орындалды", card: "Миссияны жалғастыру",
  },
  en: {
    chip: coins => `Mission 1: read the first page and earn ${coins} ${coinUnitEn(coins)}`,
    done: coins => `Mission 1 complete! +${coins} ${coinUnitEn(coins)}`,
    finished: "Mission 1 complete", card: "Continue the mission",
  },
};

/** The one-time bubble at the wallet after the first page pays. */
export const WALLET: Record<Language, { line: string; show: string; ok: string }> = {
  ru: { line: "Это тиыны. Их можно потратить в магазине героев или на награды от мамы и папы.", show: "Покажи", ok: "Понятно" },
  kk: { line: "Міне, сенің тиындарың! Оларды жинап, жаңа кейіпкер аш немесе ата-анаңмен бірге сыйлық таңда.", show: "Көрсет", ok: "Түсінікті" },
  en: { line: "Here are your coins! Save up for a hero or a reward from your parents.", show: "Show me", ok: "Got it" },
};

/**
 * A book title Shyraq can say inside a short line, or "" when it is too long. It used to be cut at 48
 * characters, so he stopped in the middle of a word ("Продолжим «Длинное назва»?"); a long title is
 * now left out of the line instead (the cover is on screen anyway).
 */
export const SPOKEN_TITLE_CHARS = 32;
export function spokenTitle(title: string | undefined, limit = SPOKEN_TITLE_CHARS) {
  const clean = String(title ?? "").replace(/\s+/gu, " ").trim();
  return clean.length <= limit ? clean : "";
}

export type IdleContext =
  | { screen: "library"; mission: boolean; streak: number; resumeTitle?: string; suggestTitle?: string }
  | { screen: "profiles"; readers: number };

/**
 * What Shyraq says by himself after a quiet moment: one short line that fits the screen.
 * Library: the mission first, then a bookmark, then the streak, then a book to try.
 */
export function idleLine(context: IdleContext, language: Language): string {
  if (context.screen === "profiles") {
    if (context.readers === 0) return {
      ru: "Добавь профиль, и я покажу первую сказку.",
      kk: "Профиль қос, мен алғашқы ертегіні көрсетемін.",
      en: "Add a profile and I'll show you the first story.",
    }[language];
    return {
      ru: "Нажми на свою карточку, и пойдём читать!",
      kk: "Өз карточкаңды бас та, оқуға кеттік!",
      en: "Tap your card and let's go read!",
    }[language];
  }
  if (context.mission) return {
    ru: "Твоя миссия ждёт! Нажми на первую книгу.",
    kk: "Миссияң күтіп тұр! Бірінші кітапты бас.",
    en: "Your mission is waiting! Tap the first book.",
  }[language];
  const resume = spokenTitle(context.resumeTitle);
  if (context.resumeTitle) return resume ? {
    ru: `Продолжим «${resume}»? Закладка уже на месте.`,
    kk: `«${resume}» жалғастырайық па? Бетбелгі орнында.`,
    en: `Shall we go on with "${resume}"? Your bookmark is ready.`,
  }[language] : {
    ru: "Продолжим чтение? Закладка уже на месте.",
    kk: "Оқуды жалғастырайық па? Бетбелгі орнында.",
    en: "Shall we go on reading? Your bookmark is ready.",
  }[language];
  if (context.streak >= 2) return {
    ru: `Уже ${context.streak} ${daysRu(context.streak)} подряд с книгой! Почитаем и сегодня?`,
    kk: `Қатарынан ${context.streak} күн кітаппен! Бүгін де оқимыз ба?`,
    en: `${context.streak} days in a row with a book! Shall we read today too?`,
  }[language];
  const suggest = spokenTitle(context.suggestTitle);
  if (context.suggestTitle) return suggest ? {
    ru: `Смотри, «${suggest}»! Нажми «Читать», и начнём.`,
    kk: `Қара, «${suggest}»! «Оқу» батырмасын бас та, бастаймыз.`,
    en: `Look, "${suggest}"! Tap Read and let's start.`,
  }[language] : {
    ru: "Смотри, вот сказка для тебя! Нажми «Читать», и начнём.",
    kk: "Қара, саған арналған ертегі! «Оқу» батырмасын бас та, бастаймыз.",
    en: "Look, a story for you! Tap Read and let's start.",
  }[language];
  return {
    ru: "Выбери сказку, и я помогу её прочитать.",
    kk: "Ертегі таңда, мен оқуға көмектесемін.",
    en: "Pick a story and I'll help you read it.",
  }[language];
}
