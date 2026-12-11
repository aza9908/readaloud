// Screens for the age bands of 2026-12-11: the age choice, a 6–7 Russian page with hyphenated
// syllables, and Kazakh and English pages. Run after the local-data build:
//   VITE_BOOKSER_LOCAL_DATA=1 npx vite build && node test/ageBands.browser.mjs [chromium|webkit] [out dir]
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { mkdir, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, webkit } from "playwright-core";
import { preview } from "vite";
import { createApp } from "../server/app.mjs";
import { createStore, openDatabase, RequestError } from "../server/store.mjs";

const engine = process.argv[2] ?? "chromium";
const out = process.argv[3] ?? "test-results/age-bands";
const base = "http://127.0.0.1:4174";
const uid = "age-bands-family";
const dir = await mkdtemp(join(tmpdir(), "bookser-age-bands-"));
const file = join(dir, "records.sqlite");
const db = openDatabase(file);
const reader = (id, name, age, language) => ({ kind: "set", path: `users/${uid}/profiles/${id}`,
  data: { name, age, defaultLanguage: language, avatar: "🦊", coins: 40, totalWords: 0, totalMs: 0, booksCompleted: 0, createdAt: Date.now() } });
createStore(db).commit(uid, [], [
  { kind: "set", path: `users/${uid}`, data: { parentPinHash: createHash("sha256").update(`bookser:${uid}:2580`).digest("hex") } },
  reader("aru", "Ару", 7, "ru"), reader("dana", "Дана", 7, "kk"), reader("tim", "Tim", 7, "en"),
  reader("aisha", "Айша", 13, "kk"), reader("max", "Max", 13, "en"), reader("old", "Мира", 5, "ru"),
]);
db.close();

const app = createApp({ file, origin: base, verifyIdentity: async token => {
  if (token === "fixture-guest") return { uid, isAnonymous: true };
  throw new RequestError(401, "unauthenticated");
} });
app.listen(0, "127.0.0.1");
await once(app, "listening");
const vite = await preview({ preview: { port: 4174, strictPort: true, host: "127.0.0.1", proxy: { "/api/bookser": `http://127.0.0.1:${app.address().port}` } } });
const browser = await (engine === "webkit" ? webkit : chromium).launch();
await mkdir(out, { recursive: true });

try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
    reducedMotion: "reduce", locale: "ru-RU" });
  // Shyraq stays quiet: these screens are about the text, and the speech server is not part of the check.
  await context.addInitScript(() => {
    try {
      localStorage.setItem("bookser.onboarding", "off");
      localStorage.setItem("bookser.guide.preferences", JSON.stringify({ language: "ru", spoken: false, effects: false }));
    } catch {}
  });
  assert.equal((await context.request.post(base + "/api/bookser/auth/exchange", { headers: { Origin: base }, data: { token: "fixture-guest" } })).status(), 200);
  const page = await context.newPage();
  const errors = [];
  // A blocked request to the production speech server is not this check's concern.
  page.on("pageerror", error => { if (!/\/api\/speech\//.test(error.message)) errors.push(error.stack || error.message); });

  // 1. The age choice: nine chips from 6 to 14, the band they open said underneath.
  await page.goto(base + "/profiles");
  await page.getByRole("button", { name: "Новый профиль" }).click();
  const ages = page.getByRole("group", { name: "Возраст ребёнка" });
  await ages.waitFor();
  assert.deepEqual(await ages.getByRole("button").allTextContents(), ["6", "7", "8", "9", "10", "11", "12", "13", "14"]);
  await ages.getByRole("button", { name: "7 лет" }).click();
  await page.getByText("Книги для 6–7 лет: для начинающих. Длинные слова показаны по слогам.").waitFor();
  await page.getByLabel("Имя ребёнка").fill("Ару");
  await page.screenshot({ path: join(out, "1-age-choice.png") });
  await ages.getByRole("button", { name: "13 лет" }).click();
  await page.getByText("Книги для 12–14 лет: большая классика.").waitFor();
  await page.screenshot({ path: join(out, "1b-age-choice-teen.png") });

  async function read(profile, bookId, name, expect) {
    await page.goto(`${base}/read/bookser-library-${bookId}?profile=${profile}`);
    const warmup = page.getByRole("dialog", { name: /^(Разминка: трудные слова|Жаттығу: қиын сөздер|Warm-up: tricky words)$/ });
    await warmup.or(page.locator(".reading-canvas")).first().waitFor();
    if (await warmup.isVisible()) {
      await warmup.getByRole("button", { name: /^(Читать книгу|Кітапты оқу|Read the book)$/ }).click();
      await warmup.waitFor({ state: "hidden" });
    }
    const canvas = page.locator(".reading-canvas");
    await canvas.waitFor();
    await page.waitForTimeout(800);
    if (expect) await expect(canvas);
    await canvas.evaluate(el => el.scrollIntoView({ block: "start" }));
    await page.evaluate(() => window.scrollBy(0, -12));
    await page.screenshot({ path: join(out, name) });
  }
  // The pieces of every split word join back to exactly the word the engine matches.
  const wordsIntact = async canvas => canvas.evaluate(root => [...root.querySelectorAll(".syl-split")]
    .every(el => [...el.querySelectorAll(".syl")].map(s => s.textContent).join("") === el.textContent));
  const shown = canvas => canvas.evaluate(root => [...root.querySelectorAll(".syl-split")].slice(0, 8)
    .map(el => [...el.querySelectorAll(".syl")].map((s, i) => (s.classList.contains("syl-sep") ? "-" : "") + s.textContent).join("")));

  // 2. A 6–7 Russian page: long words with hyphens, the word element unchanged.
  await read("aru", "folk-ru-kolosok", "2-ru-6-7-hyphenated.png", async canvas => {
    assert.equal(await canvas.getAttribute("data-band"), "6-7");
    assert.ok(await canvas.locator(".syl-split").count() > 0, "Russian long words are split");
    assert.ok(await wordsIntact(canvas));
    console.log("ru:", (await shown(canvas)).join(" "));
  });
  // 3. Kazakh and English at 6–7, with their own syllable rules.
  await read("dana", "folk-kk-bauyrsaq", "3-kk-6-7-hyphenated.png", async canvas => {
    assert.ok(await canvas.locator(".syl-split").count() > 0, "Kazakh long words are split");
    assert.ok(await wordsIntact(canvas));
    console.log("kk:", (await shown(canvas)).join(" "));
  });
  await read("tim", "folk-en-gingerbread-man", "4-en-6-7-hyphenated.png", async canvas => {
    await canvas.locator(".syl-split").first().waitFor();
    assert.ok(await wordsIntact(canvas));
    console.log("en:", (await shown(canvas)).join(" "));
  });
  // 4. New 12–14 books in Kazakh and English: no syllables for a teenager, pattern cover for now.
  await read("aisha", "folk-kk-ayaz-bi", "5-kk-12-14.png", async canvas => {
    assert.equal(await canvas.getAttribute("data-band"), "12-14");
    assert.equal(await canvas.locator(".syl-split").count(), 0, "no syllables at 13 by default");
  });
  await read("max", "pd-kipling-camel-en", "6-en-12-14.png", async canvas => {
    assert.equal(await canvas.getAttribute("data-band"), "12-14");
    assert.equal(await canvas.locator(".syl-split").count(), 0);
  });
  // 5. An old profile saved at 5 reads as a 6-year-old: the 6–7 shelf.
  await page.goto(`${base}/library?profile=old`);
  await page.locator("[data-book-id]").first().waitFor();
  await page.screenshot({ path: join(out, "7-old-profile-shelf.png") });
  assert.deepEqual(errors, []);
  console.log(`${engine}: age choice, hyphenated 6–7 pages (ru, kk, en) and 12–14 pages saved to ${out}`);
} finally {
  await browser.close();
  vite.httpServer.close();
  app.close();
}
