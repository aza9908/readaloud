/**
 * shyraqLines.ts — what Shyraq says aloud while a child reads, in all three languages.
 *
 * Phrases are short on purpose: while Shyraq talks the microphone pauses, so a long
 * speech would steal reading time. Each list has several variants and the choice is
 * deterministic (seeded by the word index), so the text on screen and the voice match,
 * and the same word does not always get the same phrase.
 */
import type { Language } from "./types";

type Lines = Record<Language, string[]>;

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

/** Shyraq opens the warm-up himself, before any reading. */
export const WARMUP_INTRO: Record<Language, string> = {
  ru: "Привет! Сначала разомнёмся. Вот трудные слова из этой книги. Слушай и повторяй за мной!",
  kk: "Сәлем! Алдымен жаттығып алайық. Мына кітаптағы қиын сөздер. Тыңда да, менен кейін қайтала!",
  en: "Hi! Let's warm up first. Here are the tricky words from this book. Listen and say them after me!",
};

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
