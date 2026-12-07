#!/usr/bin/env node
/**
 * seed/books.full.json is the one source of truth for the built-in books.
 * This script derives the two files the app imports from it:
 *
 *   src/lib/starterBooks.json  the 14 Bookser retellings a family installs with one tap
 *   src/lib/libraryBooks.json  openly licensed and public-domain books shipped on the shelf
 *
 *   node scripts/build-library.mjs          write both files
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

const outputs = {
  "src/lib/starterBooks.json": JSON.stringify(starters, null, 2) + "\n",
  "src/lib/libraryBooks.json": JSON.stringify(library, null, 1) + "\n",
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
