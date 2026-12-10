/**
 * libraryDedupe.ts — one copy of each tale on a family's shelf.
 *
 * The same tale could reach a shelf more than once: the starter stories seeded as shared books
 * (`npm run seed`, ownerId null) AND installed again into the family (starterTag), a second tap on
 * «Load the stories», or an old shared copy of a book that now ships on the built-in shelf. Those
 * copies are never deleted (a child may have progress on any of them); the shelf shows one.
 *
 * Two books are the same tale when they are in the same language and either their titles match
 * after normalising, or their pages overlap by shingled Jaccard ≥ NEAR_DUPLICATE. A family's own
 * upload (isCustom without starterTag) is never folded: it may share a title with a starter on purpose.
 *
 * Which copy stays: the one the child has progress on (so a bookmark, a finished mark and the coins
 * already paid stay with the book the child sees), else the best edition: the built-in shelf (our
 * pictures, proofread text), then a shared copy, then an installed starter.
 */
import type { Book } from "./types";

export const NEAR_DUPLICATE = 0.6;
const SHINGLE = 3;

export function normaliseTitle(title: string) {
  return title.normalize("NFKC").toLowerCase().replace(/ё/gu, "е").replace(/[’‘`]/gu, "'")
    .replace(/[^\p{L}\p{N}']+/gu, " ").trim();
}

function words(text: string) {
  return text.normalize("NFKC").toLowerCase().replace(/ё/gu, "е").replace(/[^\p{L}\p{N}\s]+/gu, " ").split(/\s+/u).filter(Boolean);
}

export function shingles(text: string, size = SHINGLE) {
  const list = words(text);
  const set = new Set<string>();
  for (let i = 0; i + size <= list.length; i++) set.add(list.slice(i, i + size).join(" "));
  if (!set.size && list.length) set.add(list.join(" "));
  return set;
}

export function jaccard(a: Set<string>, b: Set<string>) {
  if (!a.size || !b.size) return 0;
  let shared = 0;
  for (const item of a) if (b.has(item)) shared++;
  return shared / (a.size + b.size - shared);
}

type Shelved = Pick<Book, "id" | "title" | "language" | "pages" | "ownerId" | "isCustom"> & { starterTag?: string };

/** A family's own upload is theirs: never folded into another book. */
function foldable(book: Shelved) {
  return !book.isCustom || !!book.starterTag;
}

/** Higher is the better edition to keep when no copy has progress. */
function editionRank(book: Shelved) {
  if (book.id.startsWith("bookser-library-")) return 3;
  if (book.ownerId == null) return 2;
  if (book.starterTag) return 1;
  return 0;
}

export function sameTale(a: Shelved, b: Shelved, cache?: Map<string, Set<string>>) {
  if (a.language !== b.language) return false;
  if (normaliseTitle(a.title) === normaliseTitle(b.title)) return true;
  const of = (book: Shelved) => {
    let set = cache?.get(book.id);
    if (!set) { set = shingles(book.pages.join(" ")); cache?.set(book.id, set); }
    return set;
  };
  return jaccard(of(a), of(b)) >= NEAR_DUPLICATE;
}

/**
 * Groups of the same tale (each group has two or more books). Books keep their input order inside
 * a group; books that are not foldable never join a group.
 */
export function duplicateGroups<T extends Shelved>(books: T[]): T[][] {
  const cache = new Map<string, Set<string>>();
  const groups: T[][] = [];
  const placed = new Set<string>();
  const candidates = books.filter(foldable);
  for (let i = 0; i < candidates.length; i++) {
    const first = candidates[i];
    if (placed.has(first.id)) continue;
    const group = [first];
    for (let j = i + 1; j < candidates.length; j++) {
      const other = candidates[j];
      if (!placed.has(other.id) && sameTale(first, other, cache)) group.push(other);
    }
    if (group.length > 1) { groups.push(group); group.forEach(book => placed.add(book.id)); }
  }
  return groups;
}

/**
 * The shelf with one copy per tale. `progress(id)` scores how far the child got with a copy
 * (0 = never opened); the copy with the most progress stays, else the best edition.
 * Returns the kept books in the input order and, for each kept id, the ids it stands for.
 */
export function dedupeBooks<T extends Shelved>(books: T[], progress: (id: string) => number = () => 0) {
  const hidden = new Set<string>();
  const aliases = new Map<string, string[]>();
  for (const group of duplicateGroups(books)) {
    const keep = [...group].sort((a, b) => progress(b.id) - progress(a.id) || editionRank(b) - editionRank(a))[0];
    const others = group.filter(book => book.id !== keep.id).map(book => book.id);
    others.forEach(id => hidden.add(id));
    aliases.set(keep.id, others);
  }
  return { books: books.filter(book => !hidden.has(book.id)), aliases };
}

/** How far a child got with each book, from their sessions: finished > open bookmark (by words) > nothing. */
export function progressScore(sessions: { bookId: string; completed?: boolean; wordsRead?: number }[]) {
  const score = new Map<string, number>();
  for (const session of sessions) {
    const value = session.completed ? 1e9 : 1 + Math.max(0, session.wordsRead ?? 0);
    score.set(session.bookId, Math.max(score.get(session.bookId) ?? 0, value));
  }
  return (id: string) => score.get(id) ?? 0;
}

/** The shelf with one copy per tale, each kept book carrying its folded copies (by edition only). */
export function foldCopies<T extends Shelved & { copies?: T[] }>(books: T[]): T[] {
  const byId = new Map(books.map(book => [book.id, book]));
  const { books: kept, aliases } = dedupeBooks(books);
  return kept.map(book => {
    const others = aliases.get(book.id);
    return others?.length ? { ...book, copies: others.map(id => byId.get(id)!) } : book;
  });
}

/**
 * Where the child already began a folded copy, that copy takes the tale's place on the shelf, so the
 * bookmark, the finished mark and the coins already paid (all kept by book id) stay with what they see.
 */
export function startedCopies<T extends Shelved & { copies?: T[] }>(books: T[], sessions: { bookId: string; completed?: boolean; wordsRead?: number }[]): T[] {
  const score = progressScore(sessions);
  return books.map(book => {
    if (!book.copies?.length) return book;
    const best = [book, ...book.copies].sort((a, b) => score(b.id) - score(a.id))[0];
    if (best.id === book.id || score(best.id) <= score(book.id)) return book;
    const { copies: _ignored, ...rest } = best;
    return { ...rest, copies: [{ ...book, copies: undefined }, ...book.copies.filter(copy => copy.id !== best.id)] } as T;
  });
}
