#!/usr/bin/env node
/**
 * seed/books.full.json is the one source of truth for the built-in books.
 * This script derives the files the app imports from it:
 *
 *   src/lib/starterBooks.json  the 14 Bookser retellings a family installs with one tap
 *   src/lib/libraryBooks.json  openly licensed and public-domain books shipped on the shelf
 *   src/lib/libraryCovers.json title lookup for imported / bookmarked copies without a cover URL
 *   src/lib/bookAids.json      per book: the glossary (words a child may not know, a meaning and
 *                              synonyms) and the narration stress overrides for Russian homographs
 *
 *   node scripts/build-library.mjs          write all files
 *   node scripts/build-library.mjs --check  fail if they are out of date (used by npm test)
 *
 * Text, pages, bands and attributions are edited in seed/books.full.json only.
 */
import { readFileSync, writeFileSync } from "node:fs";

const root = new URL("../", import.meta.url);
const read = path => readFileSync(new URL(path, root), "utf8");
const books = JSON.parse(read("seed/books.full.json"));

const starters = books.filter(book => book.collection === "starter").map(({ id, title, language, band, coverEmoji, text, pages, source }) =>
  ({ id, title, language, band, coverEmoji, text, pages, source }));
const library = books.filter(book => book.collection === "library").map(({ id, title, language, band, coverEmoji, pages, images, source }) =>
  ({ id, title, language, band, coverEmoji, pages, images: images ?? null, source }));

// Reading aids ship apart from the texts, so the reading screen loads them without the whole shelf.
const aids = Object.fromEntries(books.filter(book => book.glossary?.length || book.stress)
  .map(book => [book.id, { ...(book.glossary?.length && { glossary: book.glossary }), ...(book.stress && { stress: book.stress }) }]));

// The cover index must not pull every book's text into the initial bundle.
const covers = library.filter(book => book.images?.cover)
  .map(({ language, title, coverEmoji, images }) => JSON.stringify([language, title, coverEmoji, images.cover]));

const outputs = {
  "src/lib/libraryCovers.json": "[\n  " + covers.join(",\n  ") + "\n]\n",
  "src/lib/starterBooks.json": JSON.stringify(starters, null, 2) + "\n",
  "src/lib/libraryBooks.json": JSON.stringify(library, null, 1) + "\n",
  "src/lib/bookAids.json": JSON.stringify(aids, null, 1) + "\n",
};

if (process.argv.includes("--check")) {
  const stale = Object.entries(outputs).filter(([path, text]) => read(path) !== text).map(([path]) => path);
  if (stale.length) {
    console.error("Out of date, run node scripts/build-library.mjs: " + stale.join(", "));
    process.exit(1);
  }
  console.log(`library files in sync (${starters.length} starter, ${library.length} library books)`);
} else {
  for (const [path, text] of Object.entries(outputs)) writeFileSync(new URL(path, root), text);
  console.log(`wrote ${starters.length} starter and ${library.length} library books`);
}
