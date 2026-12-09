#!/usr/bin/env node
/**
 * Puts the drawn library pictures into seed/books.full.json and seed/content-audit.json.
 *
 *   node scripts/art/wire-illustrations.mjs && node scripts/build-library.mjs
 *
 * For every book in seed/illustration-prompts.json: images.cover = <set>-cover (when the set has a
 * cover), images.pages = <set>-NN per page. Only files that exist in src/assets/library are used, so
 * a page whose picture was rejected stays without one. Every picture used is added to the content
 * audit as reviewed calm; run this only after looking at every picture (see the prompts file).
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const root = new URL("../../", import.meta.url);
const read = path => JSON.parse(readFileSync(new URL(path, root), "utf8"));
const prompts = read("seed/illustration-prompts.json");
const books = read("seed/books.full.json");
const audit = read("seed/content-audit.json");
const exists = key => existsSync(new URL(`src/assets/library/${key}.webp`, root));
const pad = n => String(n).padStart(2, "0");

export const ILLUSTRATOR = "Bookser (сгенерировано ИИ)";
const NOTE = "Иллюстрации: Bookser (сгенерировано ИИ).";

const used = new Set();
let wired = 0;
for (const book of books) {
  const plan = prompts.books[book.id];
  if (!plan) continue;
  const set = prompts.sets[plan.set];
  if (plan.pages.length !== book.pages.length) throw new Error(`${book.id}: ${plan.pages.length} picture slots for ${book.pages.length} pages`);
  const cover = set.cover === false ? null : `${plan.set}-cover`;
  const pages = plan.pages.map(n => `${plan.set}-${pad(n)}`).map(key => exists(key) ? key : null);
  const images = { cover: cover && exists(cover) ? cover : null, pages };
  if (!images.cover && !pages.some(Boolean)) continue;
  book.images = images;
  for (const key of [images.cover, ...pages].filter(Boolean)) used.add(key);
  book.source.illustrator = ILLUSTRATOR;
  if (!book.source.attribution.includes(NOTE)) book.source.attribution = book.source.attribution.trimEnd() + " " + NOTE;
  wired++;
}

audit.pictures.calm = [...new Set([...audit.pictures.calm, ...used])].sort();
audit.pictures.generated = {
  illustrator: ILLUSTRATOR,
  reviewed: new Date().toISOString().slice(0, 10),
  note: "Все картинки нарисованы моделью Gemini по seed/illustration-prompts.json, каждая просмотрена при проверке (агент Claude): соответствует странице, спокойная, без текста и букв, персонажи одинаковые по всей книге. Неудачную картинку переносят в withdrawn и удаляют файл.",
};
writeFileSync(new URL("seed/books.full.json", root), JSON.stringify(books, null, 2) + "\n");
writeFileSync(new URL("seed/content-audit.json", root), JSON.stringify(audit, null, 2) + "\n");
console.log(`${wired} books illustrated, ${used.size} pictures in the audit`);
