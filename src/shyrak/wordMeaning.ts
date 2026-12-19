import { childSafe, sentences } from "../../server/shyraq-talk.mjs";
import { commonMeaning } from "./commonMeanings";
import { glossaryKey, sharedGlossary, type GlossaryEntry } from "./glossary";
import type { Language } from "./types";

export function lookupWord(token: string) {
  return token.normalize("NFC").replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{M}\p{N}]+$/gu, "");
}

export function localMeaning(word: string, language: Language, book: ReadonlyMap<string, GlossaryEntry>) {
  const key = glossaryKey(word);
  return book.get(key) ?? commonMeaning(word, language) ?? sharedGlossary(language).get(key);
}

/** Unknown words go to the existing child-filtered Bookser route, one word
 * per explicit tap. Never pass the page, title, reading history or profile. */
export function meaningRequest(word: string, language: Language) {
  if (word.length > 64 || !/^\p{L}[\p{L}\p{M}]*(?:[-‐‑’']\p{L}[\p{L}\p{M}]*)*$/u.test(word) || !childSafe(word)) return null;
  const prefix = {
    ru: "Объясни ребёнку по-русски одним коротким простым предложением, без приветствия и вопросов, что значит слово",
    kk: "Балаға қазақша бір қысқа әрі қарапайым сөйлеммен, амандаспай, сұрақ қоймай мына сөздің мағынасын түсіндір",
    en: "In one short, simple English sentence for a child, with no greeting or question, explain the word",
  }[language];
  return { language, question: prefix + " «" + word + "»." };
}

/** The conversation can add a follow-up question or a safety handoff.
 * Neither belongs in a dictionary, nor should it be read out as a meaning. */
export function meaningFromReply(word: string, language: Language, reply: { answer?: string; scripted?: boolean }): GlossaryEntry | undefined {
  if (reply.scripted || typeof reply.answer !== "string" || !childSafe(reply.answer)) return;
  const meaning = sentences(reply.answer).find(line =>
    !/[?…]|https?:\/\/|www\./iu.test(line) && line.length <= 220 && line.split(/\s+/u).length >= 2
    && !/^(?:привет|отличный вопрос|хороший вопрос|сәлем|жақсы сұрақ|тамаша сұрақ|hello|great question|good question)[!,.\s]/iu.test(line));
  if (!meaning || glossaryKey(meaning) === glossaryKey(word)) return;
  if (language === "en" ? !/[a-z]/iu.test(meaning) || /\p{Script=Cyrillic}/u.test(meaning) : !/\p{Script=Cyrillic}/u.test(meaning)) return;
  return { word, meaning, synonyms: [] };
}
