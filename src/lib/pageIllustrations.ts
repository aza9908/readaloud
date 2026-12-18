import { illustrationsForEdition } from "./editorialEditions";
import { assignedImage, editionPictures } from "./pageOriginals";
import { subjectPicture } from "./passageSubjects";
import { passageWords } from "./passageText";
import type { StoryArt } from "./storyArt";
import type { Book, Language } from "./types";

export interface PageInitial {
  kind: "initial";
  id: string;
  language: Language;
  letter: string;
  excerpt: string;
  pageNumber: number;
  seed: number;
}
export interface PageIllustration {
  originals: string[];
  art: StoryArt | PageInitial;
  initial: PageInitial;
}

function pageInitial(passage: string, index: number, language: Language): PageInitial {
  const trimmed = passage.trim().replace(/\s+/g, " ");
  const tokens = trimmed.match(/\S+/gu) ?? [];
  const opening = Array.from(tokens.slice(0, 10).join(" ")).slice(0, 100).join("");
  const excerpt = opening + (opening.length < trimmed.length ? "…" : "");
  const letter = trimmed.match(/[\p{L}\p{N}]/u)?.[0].toUpperCase() ?? "❦";
  let seed = index + 1;
  for (const ch of excerpt) seed = (Math.imul(seed, 31) + ch.charCodeAt(0)) >>> 0;
  return { kind: "initial", id: "initial-" + (index + 1) + "-" + seed.toString(36),
    language, pageNumber: index + 1, seed, letter, excerpt };
}

type IllustratedBook = { [editionPictures]?: Book["pageImages"] } & Pick<Book, "pages" | "language" | "title"> &
  Partial<Pick<Book, "id" | "origin" | "coverEmoji" | "pageImages" | "sourcePages" | "sourceTitle">>;
const cache = new WeakMap<IllustratedBook, PageIllustration[]>();

export function pageIllustrations(book: IllustratedBook): PageIllustration[] {
  const existing = cache.get(book);
  if (existing) return existing;
  const text = book.pages.map(passageWords);
  const edited = illustrationsForEdition(text, book.language, book.title);
  const original = book.sourcePages?.length === text.length
    ? illustrationsForEdition(book.sourcePages.map(passageWords), book.language, book.sourceTitle ?? book.title) : [];
  const scenes = edited.map((art, index) => art ?? original[index]);
  const seenArt = new Set(scenes.flatMap(scene => scene ? [scene.id] : []));
  // A library scene can deliberately span several pages of a fable.
  // Imported books can repeat a generic cover, so still dedupe those.
  const curated = !!book[editionPictures] || book.id?.startsWith("bookser-library-");
  const seenUrls = new Set<string>();
  const pictures = book.pages.map((passage, index) => {
    const initial = pageInitial(passage, index, book.language);
    const art = scenes[index] ?? subjectPicture(text[index], book.language, seenArt) ?? initial;
    seenArt.add(art.id);
    const url = book[editionPictures]?.[index] ?? assignedImage(book, book.pageImages?.[index]);
    const originals = url && (curated || !seenUrls.has(url)) ? [url] : [];
    if (url) seenUrls.add(url);
    return { originals, art, initial };
  });
  cache.set(book, pictures);
  return pictures;
}
