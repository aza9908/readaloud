import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, webkit, devices } from "playwright-core";
import { preview } from "vite";
import { createApp } from "../server/app.mjs";
import { createStore, openDatabase, RequestError } from "../server/store.mjs";
import { shelfLanguages } from "./childShell.browser.mjs";
import { passParentGate } from "./parentCode.browser.mjs";

const engine = process.argv[2] ?? "chromium";
const base = "http://127.0.0.1:4173";
const uid = "migrated-fixture";
const profile = `users/${uid}/profiles/saved-reader`;
const story = "bookser-vps-fixture";
const title = "Тестовая история";
const session = `${profile}/sessions/saved-session`;
const dir = await mkdtemp(join(tmpdir(), "bookser-vps-browser-"));
const file = join(dir, "records.sqlite");
const db = openDatabase(file);
const now = Date.now() - 10000;
const pages = ["Балалар аулада ұзақ ойнады. Күн көрінді.", "Балалар үйге қайтты. Олар шай ішті."];
const book = { title, language: "kk", ownerId: uid, isCustom: true, pages, band: "6-7", ageMin: 6, ageMax: 7,
  totalWords: 12, estimatedMinutes: 1, level: "custom", coverEmoji: "📚", coverUrl: null, createdAt: now };
createStore(db).commit(uid, [], [
  { kind: "set", path: `users/${uid}`, data: { parentPinHash: createHash("sha256").update(`bookser:${uid}:2580`).digest("hex") } },
  { kind: "set", path: profile, data: { name: "Тестовый читатель", age: 7, defaultLanguage: "kk", avatar: "🦊", coins: 0,
    totalWords: 2, totalMs: 75000, booksCompleted: 0, createdAt: now } },
  { kind: "set", path: `books/${story}`, data: book },
  { kind: "set", path: `${profile}/openBooks/${story}`, data: { sessionId: "saved-session" } },
  { kind: "set", path: session, data: { bookId: story, bookTitle: title, language: "kk", currentPage: 0, currentWordIndex: 2,
    wordsRead: 2, durationMs: 75000, wpm: 16, completed: false, updatedAt: now, startedAt: now, pageCount: 2, positionPct: 17 } },
]);
db.close();
const app = createApp({ file, origin: base, verifyIdentity: async (token, googleOnly) => {
  if (token === "fixture-google" && googleOnly) return { uid: "returning-google", isAnonymous: false };
  if (token === "fixture-guest" && !googleOnly) return { uid, isAnonymous: true };
  throw new RequestError(401, "unauthenticated");
} });
app.listen(0, "127.0.0.1");
await once(app, "listening");
const vite = await preview({ preview: { port: 4173, strictPort: true, host: "127.0.0.1",
  proxy: { "/api/bookser": `http://127.0.0.1:${app.address().port}` } } });
const browser = await (engine === "webkit" ? webkit : chromium).launch();
// On a phone the header shows the page as «2 / 2» beside the turn buttons and hides the wordy caption
// (literacy.css, c03a738); on wider screens the caption «Страница 2 из 2» is shown.
let page;
const onPageTwo = () => page.locator(".reader-turns span:visible, .reader-page-caption:visible")
  .filter({ hasText: /^(Страница 2 из 2|2 \/ 2)$/u }).first().waitFor();
try {
  const context = await browser.newContext({ ...devices["iPhone 13"], defaultBrowserType: undefined, reducedMotion: "reduce", locale: "ru-RU" });
  const post = (route, data) => context.request.post(base + "/api/bookser/" + route, { headers: { Origin: base }, data });
  assert.equal((await post("auth/exchange", { token: "fixture-guest" })).status(), 200);
  page = await context.newPage();
  // Shyraq opens a tricky-word warm-up before a new book; close it whenever it covers the reader.
  let warmups = 0;
  await page.addLocatorHandler(page.getByRole("dialog", { name: /^(Разминка: трудные слова|Жаттығу: қиын сөздер|Warm-up: tricky words)$/ }), async dialog => {
    warmups++;
    await dialog.getByRole("button", { name: /^(Читать книгу|Кітапты оқу|Read the book)$/ }).click();
  });
  process.on("exit", () => { if (warmups) console.log(`warm-up shown ${warmups} time(s)`); });
  const unexpected = [];
  page.on("pageerror", error => unexpected.push(error.stack || error.message));
  page.on("request", request => {
    if (/firestore\.googleapis\.com|cloudfunctions\.net/.test(request.url())) unexpected.push("Unexpected remote data request");
  });
  const link = `/read/${story}?profile=saved-reader`;
  await page.goto(base + link);
  // A saved Kazakh book keeps its text language while controls follow the Russian interface.
  const resume = page.getByRole("dialog", { name: "Продолжить чтение?" });
  await resume.getByRole("button", { name: "Продолжить", exact: true }).click();
  await page.waitForFunction(() => document.querySelector(".word-current")?.dataset.wordIndex === "2");
  assert.equal(await page.locator(".reading-canvas").getAttribute("lang"), "kk");
  // The gliding highlight (one overlay moved by a transform) sits exactly on the one current word.
  const glideOn = () => page.waitForFunction(() => {
    const words = document.querySelectorAll(".reading-canvas .word-current"), glide = document.querySelector(".reading-canvas .focus-glide");
    if (words.length !== 1 || !glide || getComputedStyle(glide).opacity !== "1") return false;
    const a = words[0].getBoundingClientRect(), b = glide.getBoundingClientRect();
    return Math.abs(a.left - b.left) < 1.5 && Math.abs(a.top - b.top) < 1.5 && Math.abs(a.width - b.width) < 1.5 && Math.abs(a.height - b.height) < 1.5;
  });
  await glideOn();
  assert.equal(await page.locator(".reading-canvas .focus-glide").count(), 1, "one gliding highlight per page");
  await page.getByRole("button", { name: /^(Дальше без проверки|Тексерусіз әрі қарай)$/ }).click();
  await onPageTwo();
  await glideOn();
  await page.goto(base + "/profiles");
  // A hard navigation can cancel ordinary requests in WebKit. The pagehide save
  // sends the checkpoint and the report counters together.
  let checkpoint;
  for (let attempt = 0; attempt < 20; attempt++) {
    checkpoint = (await (await post("store", { kind: "read", path: session })).json()).data;
    if (checkpoint.currentPage === 1) break;
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  assert.equal(checkpoint.currentPage, 1);
  await page.getByRole("button", { name: /Тестовый читатель/u }).waitFor();
  await page.goto(base + link);
  await resume.getByRole("button", { name: "Продолжить", exact: true }).click();
  await onPageTwo();
  await page.getByRole("button", { name: /^(Остановиться и продолжить позже|Тоқтап, кейін жалғастыру)$/ }).click();
  await page.waitForURL("**/library?profile=saved-reader");
  const languages = shelfLanguages(page);
  await languages.getByRole("button", { name: "Қазақша", exact: true }).click();
  await page.locator(`[data-book-id="${story}"]`).waitFor();
  await languages.getByRole("button", { name: "Русский", exact: true }).click();
  await page.getByRole("group", { name: "Язык книг", exact: true }).waitFor();
  await page.goto(base + link);
  await resume.getByRole("button", { name: "Продолжить", exact: true }).click();
  await onPageTwo();
  await page.goto(base + "/dashboard");
  // The family already has a code but no recovery question: the gate offers one after the code.
  await passParentGate(page, page.getByText("История чтения", { exact: true }));
  await page.getByText("История чтения", { exact: true }).click();
  await page.locator(".report-book-title").filter({ hasText: title }).waitFor();
  const history = await post("store", { kind: "read", path: session });
  const { data } = await history.json();
  assert.equal(data.currentPage, 1);
  assert.equal(data.wordsRead, 2, "Skipped words do not become reading credit");
  assert.equal(data.durationMs, 75000);
  // The recovery answer is stored only as a salted hash of the normalised text.
  const family = (await (await post("store", { kind: "read", path: `users/${uid}` })).json()).data;
  assert.deepEqual(family.parentRecovery, { question: "birth-city",
    answerHash: createHash("sha256").update(`bookser:recovery:${uid}:астана`).digest("hex") });
  // Leaving the parent area and coming back through "Я родитель" asks for the code again.
  await page.getByRole("button", { name: "Назад", exact: true }).click();
  await page.getByRole("button", { name: "Я родитель", exact: true }).click();
  await page.getByRole("heading", { name: "Родительский код", exact: true }).waitFor();
  await page.getByRole("button", { name: "Отмена", exact: true }).click();
  await page.getByRole("button", { name: /Тестовый читатель/u }).waitFor();
  assert.deepEqual(unexpected, []);
  // A local Google session retains the separately authenticated guest family on this browser.
  const google = await post("auth/exchange", { token: "fixture-google", google: true });
  assert.equal((await google.json()).user.uid, "returning-google");
  assert.equal((await post("store", { kind: "read", path: session })).status(), 403);
  assert.equal((await post("auth/select", { uid })).status(), 200);
  assert.equal((await post("store", { kind: "read", path: session })).status(), 200);
  await context.close();
  console.log(engine, "VPS session, migrated bookmark, new save, protected report and family switching passed");
} finally {
  await browser.close();
  vite.httpServer.closeAllConnections();
  app.closeAllConnections();
  await Promise.all([new Promise(resolve => vite.httpServer.close(resolve)), new Promise(resolve => app.close(resolve))]);
  await rm(dir, { recursive: true, force: true });
}
