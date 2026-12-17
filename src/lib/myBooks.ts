/** «Мои книги»: which books are the family's own and where each way of reading lives. Pure. */
import type { Book } from "./types";

/** An installed starter tale is the family's copy of a library book, not a book of their own. */
export const starterCopy = (book: Pick<Book, "isCustom">) => !!(book as { starterTag?: string }).starterTag;
/** A book the family added itself: it lives in «Мои книги» and opens the mode chooser. */
export const isOwnBook = (book: Pick<Book, "isCustom">) => !!book.isCustom && !starterCopy(book);

export type ReadMode = "aloud" | "listen" | "self";
/** Aloud is the karaoke reader; listening and reading alone are BookModePage. */
export const readModePath = (bookId: string, mode: ReadMode, profileId: string) =>
  `/read/${bookId}${mode === "aloud" ? "" : "/" + mode}?profile=${encodeURIComponent(profileId)}`;
