/**
 * Shyraq's fixed lines (guideLines.json) are pre-recorded per language in src/assets/guide as
 * `<language>-<line>.mp3`. When a recording is missing or fails to load, the same line is spoken by
 * live speech synthesis IN THE SAME LANGUAGE: a reader never hears another language's clip.
 */
import lines from "./guideLines.json";
import type { Language } from "./types";

export type GuideLine = keyof typeof lines.ru;

export const GUIDE_LINES = lines as Record<Language, Record<GuideLine, string>>;

/** The file name (without the folder) of a recorded line. */
export function guideClipName(language: Language, line: GuideLine) {
  return `${language}-${line}`;
}

/** The live-synthesis stand-in for a recorded line: the same words, the same language. */
export function guideLineAsText(language: Language, line: GuideLine) {
  return { language, text: GUIDE_LINES[language][line] };
}

type PracticePart = {
  language: Language; text: string; patient?: boolean; slow?: boolean; syllables?: string[]; mood?: string;
};

/** One recording per opening question, including the complete «Сәлем!».
 * Keep the screen text and the lookup in sync. Custom replies still use live speech. */
export const talkGreetings = {
  ru: { hello: "Привет! Я Bookser. Как у тебя дела?", book: "Привет! Тебе нравится книга, которую мы читаем?" },
  kk: { hello: "Сәлем! Менің атым Bookser. Қалың қалай?", book: "Сәлем! Оқып отырған кітабың саған ұнай ма?" },
  en: { hello: "Hi! I'm Bookser. How are you today?", book: "Hi! How do you like the book we're reading?" },
};

export function talkGreetingClip(part: PracticePart) {
  if (part.mood !== "cheerful" || part.slow || part.patient || part.syllables?.length) return;
  const lines = talkGreetings[part.language];
  if (part.text === lines.hello) return `${part.language}-talk-hello`;
  if (part.text === lines.book) return `${part.language}-talk-book`;
}

/** Same Ekaterina recordings as the speech service. Only exact reviewed
 * spellings and syllable cuts qualify, never a sentence or a custom split. */
const russianCuts = new Map([
  ["мед·ве́дь", "bear"],
  ["ли·си́ч·ка-·сес·три́ч·ка", "fox"],
  ["те́с·на·я-·пре·те́с·на·я", "tight"],
  ["жи́·ли-·бы́·ли", "live"],
]);

export function russianPracticePath(part: PracticePart) {
  if (part.language !== "ru" || part.patient || part.mood) return;
  const word = part.text.toLowerCase();
  if (part.syllables?.length) {
    if (part.syllables.join("").toLowerCase() !== word) return;
    const take = russianCuts.get(part.syllables.join("·").toLowerCase());
    if (take) return "/server/deploy/ru-practice/" + take + ".mp3";
  } else if (word === "лиси́чка-сестри́чка") {
    return "/server/deploy/ru-practice/" + (part.slow ? "fox-slow.mp3" : "fox-word.mp3");
  }
}

/** A whole practice word only. Narration, expressive lines and syllable cuts keep their own audio. */
export function practiceClipName(part: PracticePart) {
  if (part.language !== "kk" || part.patient || part.mood || part.syllables?.length) return null;
  const word = part.text.trim().toLowerCase();
  // These two short vowel/nasal transitions need the original slow cuts.
  // Source: server/deploy/kk-practice, same Azhar take, atempo 0.78 and 0.80.
  if (part.slow && word === "пісіріп") return "kk-pisirip-slow";
  if (part.slow && word === "құлақтарыңды") return "kk-kulaktaryndy-slow";
  return word === "жібереді" ? "kk-zhiberedi" : null;
}
