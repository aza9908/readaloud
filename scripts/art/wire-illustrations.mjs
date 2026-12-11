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
 * Which model drew a picture: the audit's pictures.gemini lists the 134 drawn by Gemini (PR #86);
 * every other generated picture was drawn by FLUX.1 [schnell] (Apache-2.0) and is listed in
 * pictures.flux. A book's illustrator and attribution name the models of its own pictures.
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
export const FLUX_ILLUSTRATOR = "Bookser (сгенерировано ИИ, FLUX.1 schnell)";
export const MIXED_ILLUSTRATOR = "Bookser (сгенерировано ИИ: Gemini, FLUX.1 schnell)";
const ILLUSTRATORS = [ILLUSTRATOR, FLUX_ILLUSTRATOR, MIXED_ILLUSTRATOR];
const noteOf = illustrator => `Иллюстрации: ${illustrator}.`;
// Pictures drawn by Gemini before the switch to FLUX (kept as they are).
audit.pictures.gemini ??= [...audit.pictures.calm].filter(key => !key.startsWith("asp-")).sort();
const gemini = new Set(audit.pictures.gemini);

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
  const keys = [images.cover, ...pages].filter(Boolean);
  const byGemini = keys.filter(key => gemini.has(key)).length;
  const illustrator = byGemini === keys.length ? ILLUSTRATOR : byGemini === 0 ? FLUX_ILLUSTRATOR : MIXED_ILLUSTRATOR;
  let attribution = book.source.attribution;
  for (const old of ILLUSTRATORS) attribution = attribution.replace(" " + noteOf(old), "");
  book.source.illustrator = illustrator;
  book.source.attribution = attribution.trimEnd() + " " + noteOf(illustrator);
  wired++;
}

audit.pictures.calm = [...new Set([...audit.pictures.calm, ...used])].sort();
audit.pictures.flux = [...used].filter(key => !gemini.has(key)).sort();
audit.pictures.generated = {
  illustrator: ILLUSTRATOR,
  reviewed: new Date().toISOString().slice(0, 10),
  note: "Все картинки нарисованы ИИ по seed/illustration-prompts.json: pictures.gemini моделью Gemini, pictures.flux моделью FLUX.1 schnell (Apache-2.0, stable-diffusion.cpp на процессоре GitHub Actions). Каждая просмотрена при проверке (агент Claude): соответствует странице, спокойная, без текста, букв и водяных знаков, персонажи одинаковые по всей книге. Неудачную картинку перерисовывают с другим seed.",
};
writeFileSync(new URL("seed/books.full.json", root), JSON.stringify(books, null, 2) + "\n");
writeFileSync(new URL("seed/content-audit.json", root), JSON.stringify(audit, null, 2) + "\n");
console.log(`${wired} books illustrated, ${used.size} pictures in the audit`);
