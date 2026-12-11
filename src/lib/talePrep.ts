/**
 * talePrep.ts — turns a parent's own tale (pasted, from a file or from Wikisource) into book pages.
 *
 *   detectLanguage(text)        RU / KK / EN by letters; Kazakh by ә ғ қ ң ө ұ ү һ і.
 *   cleanTaleText(text, lang)   page numbers, running headers, OCR hyphenation, soft line wraps,
 *                               quotes and dashes per language, double spaces.
 *   paginateForBand(text, band) reading pages sized for the age band (PAGE_RULES).
 *   prepareTale(raw, options)   all of it at once, band computed by readingLevel.ts.
 *   applyChange(pages, change)  one accepted proofreading change.
 *
 * Pure (no React, no network) and covered by test/talePrep.test.mjs.
 */
import { bandForText, type AgeBand } from "./readingLevel";
import type { Language } from "./types";

// ───────────────────────── Language ─────────────────────────

const KAZAKH_LETTERS = /[әғқңөұүһі]/giu;
const CYRILLIC = /[а-яёәғқңөұүһі]/giu;
const LATIN = /[a-z]/giu;

/** The language of a text by its letters, or null when there are no letters to judge by. */
export function detectLanguage(text: string): Language | null {
  const cyrillic = text.match(CYRILLIC)?.length ?? 0;
  const latin = text.match(LATIN)?.length ?? 0;
  if (!cyrillic && !latin) return null;
  if (latin > cyrillic) return "en";
  const kazakh = text.match(KAZAKH_LETTERS)?.length ?? 0;
  // One stray «і» in a Russian text is a typo; Kazakh prose carries a special letter in most sentences.
  return kazakh >= Math.max(2, cyrillic * 0.006) ? "kk" : "ru";
}

// ───────────────────────── Cleaning ─────────────────────────

const PAGE_NUMBER = [
  /^[-–—]?\s*\d{1,4}\s*[-–—]?$/u,
  /^(?:стр\.?|страница|бет|page|p\.)\s*\d{1,4}$/iu,
  /^\d{1,4}\s*(?:\/|из|of|ішінен)\s*\d{1,4}$/iu,
];
const SENTENCE_END = /[.!?…:»“”"')]$/u;
const DASH_START = /^(?:--|[-–—])\s*/u;

const isPageNumber = (line: string) => PAGE_NUMBER.some(pattern => pattern.test(line));
const headerKey = (line: string) => line.replace(/\d+/gu, "").replace(/\s+/gu, " ").trim().toLowerCase();

/** Short lines that repeat on many pages (book or chapter title in the running head). */
function runningHeaders(lines: string[]): Set<string> {
  const counts = new Map<string, number>();
  for (const line of lines) {
    if (!line || line.length > 60 || /[.!?…]$/u.test(line)) continue;
    const key = headerKey(line);
    if (key.length >= 3) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return new Set([...counts].filter(([, count]) => count >= 3).map(([key]) => key));
}

/** Straight and mixed quotes to the language's own: «ёлочки» and „лапки“ for ru/kk, “curly” for en. */
function curlQuotes(text: string, language: Language): string {
  const [outerOpen, outerClose, innerOpen, innerClose] = language === "en" ? ["“", "”", "‘", "’"] : ["«", "»", "„", "“"];
  let depth = 0;
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const prev = i ? text[i - 1] : "";
    if (language !== "en" && (ch === "«" || ch === "»")) {
      depth = ch === "«" ? Math.min(2, depth + 1) : Math.max(0, depth - 1);
      out += ch;
      continue;
    }
    if (ch === "\"" || ch === "“" || ch === "”" || ch === "„") {
      const opening = ch === "„" || (ch !== "”" && (!prev || /[\s([{—–-]/u.test(prev)));
      if (opening) {
        out += depth === 0 ? outerOpen : innerOpen;
        depth = Math.min(2, depth + 1);
      } else if (depth > 0) {
        out += depth === 2 ? innerClose : outerClose;
        depth--;
      } else out += outerClose;
      continue;
    }
    if (language === "en" && ch === "'") {
      out += !prev || /[\s([{—–-]/u.test(prev) ? "‘" : "’";
      continue;
    }
    if (ch === "\n" && text[i + 1] === "\n") depth = 0;
    out += ch;
  }
  return out;
}

/** Dialogue and pause dashes: «— » in Russian and Kazakh, a closed em dash in English. */
function fixDashes(text: string, language: Language): string {
  const paragraphs = text.split("\n\n").map(paragraph => {
    let p = paragraph;
    if (language !== "en") p = p.replace(/^(?:--|[-–—])\s*(?=\S)/u, "— ");
    p = language === "en"
      ? p.replace(/\s+(?:--|[-–—])\s+/gu, "—").replace(/(\p{L})--(\p{L})/gu, "$1—$2")
      : p.replace(/\s+(?:--|[-–—])\s+/gu, " — ").replace(/([,.!?…»])(?:--|[-–—])\s/gu, "$1 — ");
    return p;
  });
  return paragraphs.join("\n\n");
}

/**
 * Cleans text taken from a file, a scan's text layer or a paste. Paragraphs are separated by
 * an empty line in the result; everything inside a paragraph is one line.
 */
export function cleanTaleText(raw: string, language: Language): string {
  let text = raw.normalize("NFC")
    .replace(/\r\n?/gu, "\n")
    .replace(/\f/gu, "\n\n")
    .replace(/[   \t]/gu, " ")
    .replace(/[​-‍⁠﻿­]/gu, "");

  const lines = text.split("\n").map(line => line.replace(/ +/gu, " ").trim());
  const headers = lines.length >= 6 ? runningHeaders(lines) : new Set<string>();
  const kept = lines.filter(line => !isPageNumber(line) && !(line && headers.has(headerKey(line))));

  // A text without empty lines uses single line breaks for paragraphs; otherwise they are soft wraps.
  const blankParagraphs = kept.some((line, i) => !line && i > 0 && kept[i - 1]);
  const paragraphs: string[] = [];
  let current = "";
  const flush = () => { if (current.trim()) paragraphs.push(current.trim()); current = ""; };
  for (const line of kept) {
    if (!line) { flush(); continue; }
    if (!current) { current = line; continue; }
    // OCR and print hyphenation: «при-» + «ключение».
    if (/\p{L}[-‐]$/u.test(current) && /^\p{Ll}/u.test(line)) { current = current.slice(0, -1) + line; continue; }
    const newSpeaker = DASH_START.test(line) && SENTENCE_END.test(current);
    const lineParagraph = !blankParagraphs && SENTENCE_END.test(current) && /^[\p{Lu}«“"„—–-]/u.test(line);
    if (newSpeaker || lineParagraph) { flush(); current = line; continue; }
    current += " " + line;
  }
  flush();

  text = paragraphs.join("\n\n");
  text = curlQuotes(text, language);
  text = fixDashes(text, language);
  return text
    .replace(/\.{3,}/gu, "…")
    .replace(/ +([,.;:!?…»“”’)\]])/gu, (match, mark: string) => (mark === "“" && language === "en") ? match : mark)
    .replace(/([«„(\[]) +/gu, "$1")
    .replace(/([,;:!?])(?=\p{L})/gu, "$1 ")
    .replace(/([.…])(?=\p{Lu}\p{Ll})/gu, "$1 ")
    .replace(/ {2,}/gu, " ")
    .replace(/\n{3,}/gu, "\n\n")
    .trim();
}

// ───────────────────────── Pages ─────────────────────────

/** Sentences per page and a word ceiling for each age band. */
export const PAGE_RULES: Record<AgeBand, { minSentences: number; maxSentences: number; maxWords: number }> = {
  "6-7": { minSentences: 1, maxSentences: 4, maxWords: 45 },
  "8-9": { minSentences: 4, maxSentences: 6, maxWords: 75 },
  "10-11": { minSentences: 1, maxSentences: 99, maxWords: 90 },
  "12-14": { minSentences: 1, maxSentences: 99, maxWords: 110 },
};
/** The book store and the Firestore rules accept at most this many pages. */
export const MAX_PAGES = 120;

export const countWords = (text: string) => text.split(/\s+/u).filter(Boolean).length;

/**
 * Sentences of a paragraph. Author's words after a line of speech stay with it:
 * «— Кто ты? — спросил волк.» is one unit, never split over two pages.
 */
export function splitSentences(paragraph: string): string[] {
  const parts = paragraph.match(/[^.!?…]+(?:[.!?…]+[»“”"’')\]]*|$)/gu)?.map(part => part.trim()).filter(Boolean) ?? [];
  const sentences: string[] = [];
  for (const part of parts) {
    const continues = /^(?:[—–-]\s*)?\p{Ll}/u.test(part) || /^[,;:)]/u.test(part) || !/\p{L}/u.test(part);
    if (sentences.length && continues) sentences[sentences.length - 1] += " " + part;
    else sentences.push(part);
  }
  return sentences;
}

/** A sentence too long for one page is cut after commas and semicolons. */
function splitLong(sentence: string, maxWords: number): string[] {
  if (countWords(sentence) <= Math.round(maxWords * 1.25)) return [sentence];
  const pieces = sentence.match(/[^,;:]+[,;:]?/gu)?.map(piece => piece.trim()).filter(Boolean) ?? [sentence];
  const chunks: string[] = [];
  let current = "";
  for (const piece of pieces) {
    if (current && countWords(current) + countWords(piece) > maxWords) { chunks.push(current); current = piece; }
    else current = current ? current + " " + piece : piece;
  }
  if (current) chunks.push(current);
  return chunks;
}

interface Unit { text: string; words: number; paragraphStart: boolean; speech: boolean }

export function paginateForBand(text: string, band: AgeBand): string[] {
  const rule = PAGE_RULES[band];
  const units: Unit[] = [];
  for (const paragraph of text.split(/\n\s*\n/u).map(p => p.replace(/\s+/gu, " ").trim()).filter(Boolean)) {
    const speech = /^[—–«“"„]/u.test(paragraph);
    splitSentences(paragraph).flatMap(sentence => splitLong(sentence, rule.maxWords)).forEach((sentence, i) => {
      units.push({ text: sentence, words: countWords(sentence), paragraphStart: i === 0, speech });
    });
  }

  const pages: { text: string; sentences: number; words: number }[] = [];
  let page = "", sentences = 0, words = 0;
  const flush = () => {
    if (page) pages.push({ text: page, sentences, words });
    page = ""; sentences = 0; words = 0;
  };
  for (const unit of units) {
    // One speaker's line stays on one page while it still fits comfortably.
    const sameLine = unit.speech && !unit.paragraphStart && words + unit.words <= rule.maxWords * 1.2;
    const full = !sameLine && (sentences >= rule.maxSentences || words + unit.words > rule.maxWords);
    // A new paragraph is a natural place to turn the page once the page has enough.
    const niceBreak = unit.paragraphStart && sentences >= rule.minSentences && words + unit.words > rule.maxWords * 0.7;
    if (page && (full || niceBreak)) flush();
    page = page ? page + (unit.paragraphStart ? "\n\n" : " ") + unit.text : unit.text;
    sentences++;
    words += unit.words;
  }
  flush();

  // A lonely short last page joins the one before when that still reads as one page.
  const last = pages[pages.length - 1], before = pages[pages.length - 2];
  if (last && before && last.sentences < rule.minSentences && before.words + last.words <= rule.maxWords * 1.2 &&
      before.sentences + last.sentences <= rule.maxSentences + 1) {
    pages.splice(-2, 2, { text: before.text + (/^\p{Lu}|^[—«“]/u.test(last.text) ? "\n\n" : " ") + last.text,
      sentences: before.sentences + last.sentences, words: before.words + last.words });
  }
  return pages.map(p => p.text);
}

// ───────────────────────── All together ─────────────────────────

export interface PreparedTale {
  language: Language;
  text: string;
  /** The band computed from the text; `band` is the one used (the parent may pick another). */
  autoBand: AgeBand;
  band: AgeBand;
  pages: string[];
  words: number;
}

export function prepareTale(raw: string, options: { language?: Language | null; band?: AgeBand | null } = {}): PreparedTale {
  const language = options.language ?? detectLanguage(raw) ?? "ru";
  const text = cleanTaleText(raw, language);
  const autoBand = bandForText(text, language);
  const band = options.band ?? autoBand;
  return { language, text, autoBand, band, pages: paginateForBand(text, band), words: countWords(text) };
}

/** Pages back into one text (paragraph breaks kept), e.g. to paginate again for another band. */
export const joinPages = (pages: string[]) => pages.map(page => page.trim()).filter(Boolean).join("\n\n");

// ───────────────────────── Proofreading ─────────────────────────

export interface TaleChange { id: string; original: string; corrected: string; kind?: string }

/** Applies one change to the first page that has its original text; null if no page has it any more. */
export function applyChange(pages: string[], change: Pick<TaleChange, "original" | "corrected">): string[] | null {
  const index = pages.findIndex(page => page.includes(change.original));
  if (index < 0) return null;
  const next = pages.slice();
  next[index] = next[index].replace(change.original, () => change.corrected);
  return next;
}
