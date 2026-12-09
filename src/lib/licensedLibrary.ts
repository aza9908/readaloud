/**
 * The built-in shelf of openly licensed and public-domain books (seed/books.full.json,
 * collection "library"). Like the science shelf, these books ship with the app: every
 * family sees them without installing anything, and no server or Firestore write is involved.
 *
 * Pictures live as WebP in src/assets/library: since 2026-12-10 they are drawn for Bookser by a
 * Gemini image model from seed/illustration-prompts.json (scripts/art/illustrate.mjs, one set per
 * tale shared by its RU/KK/EN editions). A book or page without a picture shows the BookJacket
 * cover, which varies by title. Each book carries its source and licence for the credits page.
 * Loaded lazily by getBooks/getBook so the text does not weigh on the first screen.
 */
import type { Book } from "./types";
import entries from "./libraryBooks.json";

export const LIBRARY_PREFIX = "bookser-library-";

const pictures = import.meta.glob<string>("../assets/library/*.webp", { eager: true, import: "default" });
const picture = (key: string | null | undefined) => key ? pictures[`../assets/library/${key}.webp`] ?? null : null;

// `images` is null for every book while the shelf has no licensed artwork; keep its shape typed.
type Entry = Omit<(typeof entries)[number], "images"> & { images: { cover: string | null; pages: (string | null)[] } | null };

function toBook(entry: Entry): Book {
  const totalWords = entry.pages.reduce((n, page) => n + (page.match(/\S+/gu)?.length ?? 0), 0);
  const band = entry.band as NonNullable<Book["band"]>;
  const ages = { "4-5": [4, 5], "6-7": [6, 7], "8-9": [8, 9], "10-12": [10, 12] }[band];
  return {
    id: LIBRARY_PREFIX + entry.id,
    title: entry.title,
    language: entry.language as Book["language"],
    pages: entry.pages,
    totalWords,
    estimatedMinutes: Math.max(1, Math.round(totalWords / 60)),
    difficulty: band === "4-5" || band === "6-7" ? "easy" : band === "8-9" ? "medium" : "hard",
    band,
    ageMin: ages[0],
    ageMax: ages[1],
    coverEmoji: entry.coverEmoji,
    coverUrl: picture(entry.images?.cover),
    pageImages: entry.images ? entry.images.pages.map(picture) : undefined,
    ownerId: null,
    isCustom: false,
    createdAt: 0,
    source: entry.source as Book["source"],
  };
}

export const libraryShelf: Book[] = (entries as Entry[]).map(toBook);
