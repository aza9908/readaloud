import type { Book, ReadingSession } from "./types";
import { editionKey, passageWords } from "./passageText";

export interface ReadingEdition {
  source: string;
  title: string;
  pages: string[];
}

export function readingTextKey(pages: string[]): string {
  return editionKey(pages.join("\n\f\n"));
}

/** A reviewed copy keeps the original in its owner's book. Edits apply only to the exact source pages. */
export function withReadingEdition(book: Book & { readingEdition?: ReadingEdition }): Book {
  const edition = book.readingEdition;
  if (!edition || !Array.isArray(edition.pages) || edition.pages.length !== book.pages.length ||
      !edition.pages.every(p => typeof p === "string" && p.trim()) || typeof edition.title !== "string" ||
      !edition.title.trim() || edition.source !== readingTextKey(book.pages)) return book;
  const totalWords = edition.pages.reduce((n, p) => n + (p.match(/\S+/gu)?.length ?? 0), 0);
  return { ...book, sourcePages: book.pages, sourceTitle: book.title, title: edition.title, pages: edition.pages,
    readingRevision: readingTextKey(edition.pages), totalWords, estimatedMinutes: Math.max(1, Math.round(totalWords / 60)) };
}

/** Prefer a surviving word and its neighbours on the original page. Reworded passages resume near the same position. */
export function resumeWord(book: Book, session: Pick<ReadingSession, "currentPage" | "currentWordIndex" | "readingRevision" | "nextWord">): number {
  const raw = book.sourcePages?.[session.currentPage];
  const edited = book.pages[session.currentPage];
  const index = Math.max(0, session.currentWordIndex || 0);
  if (!raw || !edited || raw === edited || session.readingRevision === book.readingRevision || !index) return index;
  const original = raw.trim().split(/\s+/u).map(passageWords);
  const revised = edited.trim().split(/\s+/u).map(passageWords);
  if (session.readingRevision) {
    // A newer edit may no longer share positions with either the last reading copy or its original.
    const next = passageWords(session.nextWord ?? "");
    if (session.nextWord === "") return revised.length;
    const nearest = revised.reduce((found, word, i) => word === next &&
      (found < 0 || Math.abs(i - index) < Math.abs(found - index)) ? i : found, -1);
    return nearest >= 0 ? nearest : Math.min(index, revised.length - 1);
  }
  if (index >= original.length) return revised.length;
  const estimate = Math.min(revised.length - 1, Math.round(index * revised.length / original.length));
  for (let ahead = 0; ahead <= 3 && index + ahead < original.length; ahead++) {
    const anchor = index + ahead;
    if (!original[anchor]) continue;
    let best = -1, score = -Infinity;
    revised.forEach((word, i) => {
      if (word !== original[anchor]) return;
      const neighbours = [-2, -1, 1, 2].filter(d => original[anchor + d] && original[anchor + d] === revised[i + d]).length;
      const weight = neighbours - Math.abs(i - estimate) / revised.length;
      if (weight > score) { score = weight; best = i; }
    });
    if (best >= 0) return best;
  }
  return estimate;
}
