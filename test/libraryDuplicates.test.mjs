// One copy of each tale (owner, 2026-12-10): the library must not offer the same tale twice, in the
// seed (starters and shelf), nor on a family's shelf where seeded, installed and built-in copies meet.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  NEAR_DUPLICATE, dedupeBooks, duplicateGroups, foldCopies, jaccard, normaliseTitle, shingles, startedCopies,
} from "../src/lib/libraryDedupe.ts";

const read = path => JSON.parse(readFileSync(new URL("../" + path, import.meta.url), "utf8"));
const seed = read("seed/books.full.json");
const audit = read("seed/content-audit.json");

test("the seed holds no two editions of one tale in the same language", () => {
  const problems = [];
  for (let i = 0; i < seed.length; i++) {
    for (let j = i + 1; j < seed.length; j++) {
      const a = seed[i], b = seed[j];
      if (a.language !== b.language) continue;
      if (normaliseTitle(a.title) === normaliseTitle(b.title)) problems.push(`${a.id} / ${b.id}: same title`);
      const similarity = jaccard(shingles(a.pages.join(" ")), shingles(b.pages.join(" ")));
      if (similarity >= NEAR_DUPLICATE) problems.push(`${a.id} / ${b.id}: pages ${Math.round(similarity * 100)}% alike`);
      if (a.source?.url && a.source.url === b.source?.url && normaliseTitle(a.source.title ?? "") === normaliseTitle(b.source?.title ?? ""))
        problems.push(`${a.id} / ${b.id}: same source`);
    }
  }
  assert.deepEqual(problems, []);
});

test("a removed book does not come back under another id", () => {
  const removed = new Set(Object.values(audit.removed).map(entry => normaliseTitle(entry.title)));
  const back = seed.filter(book => removed.has(normaliseTitle(book.title))
    && !Object.prototype.hasOwnProperty.call(audit.books, book.id));
  assert.deepEqual(back.map(book => book.id), []);
});

const page = text => [text];
const tale = (id, title, extra = {}) => ({ id, title, language: "ru", pages: page("Посадил дед репку. Выросла репка большая-пребольшая. Тянет-потянет, вытянуть не может."),
  ownerId: null, isCustom: false, ...extra });

test("seeded, installed and built-in copies of a tale fold into one, the best edition kept", () => {
  const books = [
    tale("system-ru-репка", "Репка"),
    tale("own-1", "Репка", { ownerId: "u", isCustom: true, starterTag: "starter-v1" }),
    tale("own-2", "Репка ", { ownerId: "u", isCustom: true, starterTag: "starter-v1" }),
    tale("bookser-library-repka", "РЕПКА!"),
    tale("other", "Колобок", { pages: page("Жили-были старик со старухой. Испекла старуха колобок.") }),
  ];
  const shelf = foldCopies(books);
  assert.deepEqual(shelf.map(book => book.id), ["bookser-library-repka", "other"]);
  assert.deepEqual(shelf[0].copies.map(book => book.id), ["system-ru-репка", "own-1", "own-2"]);
});

test("near-identical pages fold even under another title; other languages and own uploads never fold", () => {
  const books = [
    tale("a", "Репка"),
    tale("b", "Большая репка"),
    tale("c", "Репка", { language: "kk" }),
    tale("d", "Репка", { ownerId: "u", isCustom: true }),
  ];
  assert.deepEqual(duplicateGroups(books).map(group => group.map(book => book.id)), [["a", "b"]]);
});

test("the copy a child began stays on the shelf, with its bookmark and coins", () => {
  const books = foldCopies([
    tale("bookser-library-repka", "Репка"),
    tale("own-1", "Репка", { ownerId: "u", isCustom: true, starterTag: "starter-v1" }),
  ]);
  assert.deepEqual(books.map(book => book.id), ["bookser-library-repka"]);
  const started = startedCopies(books, [{ bookId: "own-1", completed: false, wordsRead: 12 }]);
  assert.deepEqual(started.map(book => book.id), ["own-1"]);
  assert.deepEqual(started[0].copies.map(book => book.id), ["bookser-library-repka"]);
  assert.deepEqual(startedCopies(books, []).map(book => book.id), ["bookser-library-repka"]);
  // Progress decides before edition: a finished copy beats a bookmark.
  const { books: kept } = dedupeBooks([tale("x", "Репка"), tale("y", "Репка")],
    id => ({ x: 5, y: 1e9 })[id] ?? 0);
  assert.deepEqual(kept.map(book => book.id), ["y"]);
});
