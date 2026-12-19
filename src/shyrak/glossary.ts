/**
 * glossary.ts — words a child may not know (philologist review, 2026-12-09: «благоговея» and the
 * like). Each built-in book carries a short list in seed/books.full.json (`glossary`), written in
 * the book's language: the word, the forms it takes in the text, a child-friendly meaning and one
 * or two synonyms. scripts/build-library.mjs copies them to bookAids.json.
 *
 * In the reader these words get a dotted underline; a tap opens a bubble with the meaning, and
 * Shyraq can read it aloud. Pure apart from the JSON import; covered by test/glossary.test.mjs.
 */
import aids from "./bookAids.json";
import { creditId } from "./bookCredits";
import { plainWord } from "./trickyWords";
import type { Book, Language } from "./types";

export interface GlossaryEntry {
  word: string;
  /** Other spellings of the word in this text (cases, tenses), when they differ from `word`. */
  forms?: string[];
  meaning: string;
  synonyms: string[];
}

type BookRef = Pick<Book, "id" | "title" | "language" | "isCustom"> & { starterTag?: string; origin?: Book["origin"] };
const byBook = aids as Record<string, { glossary?: GlossaryEntry[]; stress?: Record<string, string> }>;

/** The glossary of a built-in book or of a family's installed starter copy; empty for anything else. */
export function glossaryFor(book: BookRef): GlossaryEntry[] {
  const id = creditId(book);
  return id ? byBook[id]?.glossary ?? [] : [];
}

/** The book's narration stress overrides (Russian homographs whose reading the text decides). */
export function bookStressFor(book: BookRef): Record<string, string> | undefined {
  // Plan titles are fixed even though the child chooses the protagonist.
  // In this story sugar spilled, whereas a child in another story could wake up.
  if (book.origin === "generated" && book.language === "ru") {
    if (book.title === "Пустая сахарница") return { пересыпала: "пересы́пала", просыпалось: "просы́палось" };
    if (book.title === "Когда поднимется тесто?") return { разрезала: "разре́зала" };
  }
  const id = creditId(book);
  return id ? byBook[id]?.stress : undefined;
}

/** The comparison key of a page token: letters only, lower case, ё as е («Благоговея,» → «благоговея»). */
export const glossaryKey = (token: string) => plainWord(token);

/** Every form of every entry → its entry. */
export function glossaryIndex(entries: GlossaryEntry[]): ReadonlyMap<string, GlossaryEntry> {
  const index = new Map<string, GlossaryEntry>();
  for (const entry of entries) for (const form of [entry.word, ...(entry.forms ?? [])]) {
    const key = glossaryKey(form);
    if (key && !index.has(key)) index.set(key, entry);
  }
  return index;
}

/** Reuse the other books' definitions only within the same language. A
 * book's own entry always wins when a word has a special sense there. */
const shared = new Map<Language, ReadonlyMap<string, GlossaryEntry>>();
export function sharedGlossary(language: Language) {
  let entries = shared.get(language);
  if (!entries) {
    entries = glossaryIndex(Object.entries(byBook)
      .filter(([id]) => id.split("-").includes(language))
      .flatMap(([, book]) => book.glossary ?? []));
    shared.set(language, entries);
  }
  return entries;
}

export const GLOSSARY_COPY = {
  ru: { similar: "Похожие слова", listen: "Послушать", close: "Закрыть", title: "Что значит это слово",
    loading: "Ищу значение…", failed: "Не получилось найти значение.", retry: "Попробовать ещё раз", limited: "Сегодня закончились подсказки. Попробуй завтра." },
  kk: { similar: "Мағынасы жақын сөздер", listen: "Тыңдау", close: "Жабу", title: "Бұл сөздің мағынасы",
    loading: "Мағынасын іздеп жатырмын…", failed: "Сөздің мағынасын таба алмадым.", retry: "Қайталап көру", limited: "Бүгінгі кеңестер таусылды. Ертең қайталап көр." },
  en: { similar: "Similar words", listen: "Listen", close: "Close", title: "What this word means",
    loading: "Looking up this word…", failed: "I couldn’t find a meaning.", retry: "Try again", limited: "We’re out of hints for today. Try again tomorrow." },
};

/** What Shyraq says for a bubble: the word as written on the page, its meaning, the synonyms. */
export function glossarySpeech(shown: string, entry: GlossaryEntry, language: Language): string {
  const word = shown.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, "");
  const intro = { ru: "Это значит:", kk: "Мағынасы:", en: "It means:" }[language];
  const similar = { ru: "Похожие слова:", kk: "Мағынасы жақын сөздер:", en: "Similar words:" }[language];
  const parts = [`${word}.`, `${intro} ${entry.meaning}`];
  if (entry.synonyms.length) parts.push(`${similar} ${entry.synonyms.join(", ")}.`);
  return parts.join(" ");
}
