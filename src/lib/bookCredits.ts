/**
 * Links a book on the shelf or in the reader to its entry on the «Источники и лицензии» page.
 * Built-in library books carry their id; a family's installed copy of a starter story is found
 * by title and language, because installed copies predate the source field.
 */
import starters from "./starterBooks.json";
import type { Book, BookSource } from "./types";

const LIBRARY_PREFIX = "bookser-library-";
const starterIds = new Map(starters.map(book => [book.language + ":" + book.title.trim().toLowerCase(), book.id]));
const starterSources = new Map(starters.map(book => [book.id, book.source as BookSource]));

export const CREDITS_PATH = "/credits";

export function creditId(book: Pick<Book, "id" | "title" | "language" | "isCustom"> & { starterTag?: string }): string | null {
  if (book.id.startsWith(LIBRARY_PREFIX)) return book.id.slice(LIBRARY_PREFIX.length);
  const starter = starterIds.get(book.language + ":" + book.title.trim().toLowerCase());
  // A family's own upload may share a title with a starter story; only installed starters count.
  if (starter && (!book.isCustom || book.starterTag)) return starter;
  return null;
}


/** The source to show for a book in the reader: built-in books carry it, installed starters are looked up. */
export function bookSource(book: Pick<Book, "id" | "title" | "language" | "isCustom" | "source"> & { starterTag?: string }): BookSource | null {
  if (book.source) return book.source;
  const id = creditId(book);
  return id ? starterSources.get(id) ?? null : null;
}

export const LICENSE_NAME: Record<string, string> = {
  "CC-BY-3.0": "CC BY 3.0",
  "CC-BY-4.0": "CC BY 4.0",
  "CC-BY-SA-4.0": "CC BY-SA 4.0",
  "CC0-1.0": "CC0 1.0",
  "public-domain": "Общественное достояние",
  "LicenseRef-Bookser-Original": "Текст команды Bookser",
};
