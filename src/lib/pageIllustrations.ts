import starters from "./starterBooks.json";
import { jacketArt, passageArt, titleKey, type StoryArt } from "./storyArt";
import { storySequences } from "./storySequences";
import { readingTables, type ReadingTable } from "./readingTable";
import type { Book, Language } from "./types";

export interface PageIllustration {
  originals: string[];
  art: StoryArt | ReadingTable;
}

const words = (text: string) => (text.normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).join(" ");
const editions = new Map(starters.map(story => [
  titleKey(story.language as Language, story.title),
  story.text.trim().split(/\n\s*\n/).map(words),
]));

function originalPictures(book: Book) {
  const claimed = new Set<string>();
  const pages = book.pages.map((_, index) => {
    const src = book.pageImages?.[index]?.trim();
    if (!src || claimed.has(src)) return [];
    claimed.add(src);
    return [src];
  });
  // An illustration assigned to a later page belongs there, even if the importer
  // copied its URL into the cover field.
  const cover = book.coverUrl?.trim();
  if (pages.length && cover && !claimed.has(cover)) pages[0].push(cover);
  return pages;
}

function storyMoment(page: string, paragraphs: string[], finalPage: boolean) {
  const text = words(page);
  if (!text) return -1;
  const opening = text.split(" ").slice(0, 7).join(" ");
  const matches = paragraphs.flatMap((paragraph, index) =>
    text.includes(paragraph.split(" ").slice(0, 7).join(" ")) || paragraph.includes(opening) ? [index] : []);
  return (finalPage ? matches[matches.length - 1] : matches[0]) ?? -1;
}

export function pageIllustrations(book: Book): PageIllustration[] {
  const originals = originalPictures(book);
  const jacket = jacketArt(book);
  const key = titleKey(book.language, book.title);
  const sequence = storySequences[key];
  const paragraphs = editions.get(key) ?? [];
  const moments = sequence ? book.pages.map((text, i) => storyMoment(text, paragraphs, i === book.pages.length - 1)) : [];
  const reserved = new Set(moments.filter(index => index >= 0));
  const seen = new Set<string>();
  const table = readingTables(book.id || key, book.title, book.language);

  return book.pages.map((passage, index) => {
    let art: StoryArt | undefined;
    if (sequence) {
      // Older editions can combine several paragraphs or split one scene over two pages.
      const position = Math.round(index * (sequence.length - 1) / Math.max(book.pages.length - 1, 1));
      const moment = moments[index];
      if (moment >= 0) art = sequence[moment];
      else if (!reserved.has(position)) art = sequence[position];
    }
    if (!art || seen.has(art.id)) art = passageArt(passage) ?? (index === 0 ? jacket : undefined);
    if (art && !seen.has(art.id)) {
      seen.add(art.id);
      return { originals: originals[index], art };
    }
    return { originals: originals[index], art: table(passage) };
  });
}
