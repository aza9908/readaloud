import type { Book } from "./types";
import { normaliseTitle } from "./libraryDedupe";
import { scienceShelf } from "./scienceShelf";
import covers from "./libraryCovers.json";
import type { JacketBook } from "./storyArt";

export function assignedImage(book: JacketBook, url?: string | null): string | undefined {
  const source = url?.trim();
  if (!source || book.origin === "generated" || book.origin === "wikisource") return;
  // Older discoveries sometimes have only the generic import symbol and a Commons URL.
  if ((book.coverEmoji === "✨" || book.coverEmoji === "🌐") &&
      /^https?:\/\/(?:[^/]+\.)?(?:wikimedia\.org|wikisource\.org)\//i.test(source)) return;
  return source;
}

// A bookmark can open an older copy via its own id. Never take this value
// from a database record or persist a replacement for a family's pictures.
export const editionPictures = Symbol("matched edition pictures");
type ReaderCopy = Book & { [editionPictures]?: Book["pageImages"] };
const clean = (page: string) => page.normalize("NFC").trim().replace(/\s+/gu, " ");

export async function withEditionPictures(book: Book): Promise<ReaderCopy> {
  if ((book.isCustom && !book.origin) || book.pageImages?.some(url => assignedImage(book, url))) return book;
  const title = normaliseTitle(book.title);
  const matches = (b: Book) => b.language === book.language && normaliseTitle(b.title) === title &&
    b.pages.length === book.pages.length && b.pages.every((page, i) => clean(page) === clean(book.pages[i]));
  let edition = scienceShelf.find(matches);
  if (!edition && covers.some(([language, name]) => language === book.language && normaliseTitle(name) === title)) {
    // An optional, lazily loaded catalogue must not block opening a saved book offline.
    const library = await import("./licensedLibrary").catch(() => null);
    edition = library?.libraryShelf.find(matches);
  }
  return edition?.pageImages ? { ...book, [editionPictures]: edition.pageImages } : book;
}
