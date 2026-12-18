import { readAloudIfAsked } from "./fixtures/readMode.mjs";
import assert from "node:assert/strict";
import { checkAgeEditions } from "./ageIllustrations.browser.mjs";
import { checkGuestTransfer } from "./guestTransfer.browser.mjs";
import { checkKazakhPronunciation } from "./kazakhPhrase.browser.mjs";
import { passParentGate } from "./parentCode.browser.mjs";
import { shelfLanguages, clippedOnSmallPhone, dismissRewards, openShelf } from "./childShell.browser.mjs";
import { mkdir, readFile } from "node:fs/promises";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { chromium, devices, webkit } from "playwright-core";
import { preview } from "vite";

const base = "http://127.0.0.1:4173";
const output = "test-results/reading-room";
const firestore = process.env.FIRESTORE_EMULATOR_HOST;
const auth = process.env.FIREBASE_AUTH_EMULATOR_HOST;
for (const host of [firestore, auth]) assert.match(host ?? "", /^127\.0\.0\.1:\d+$/, "Local emulators required");

const db = getFirestore(initializeApp({ projectId: "demo-bookser" }));
const catalogue = JSON.parse(await readFile(new URL("../src/lib/starterBooks.json", import.meta.url), "utf8"));
const bruno = catalogue.find(book => book.title === "The Bear Who Loved Books");
const brunoPages = bruno.text.trim().split(/\n\s*\n/);
const wordCount = pages => pages.join(" ").trim().split(/\s+/).length;
const savedWords = wordCount(brunoPages.slice(0, 2)) + 4;
const savedPercent = Math.round(100 * savedWords / wordCount(brunoPages));
const books = [
  { id: "bruno", title: bruno.title, language: "en", coverEmoji: bruno.coverEmoji, pages: brunoPages, pageImages: [null, null, "/missing-page-for-test.webp"] },
  { id: "turnip", title: "Репка", coverEmoji: "🌱", language: "ru", pages: ["Посадил дед репку. Выросла репка большая, пребольшая."] },
  { id: "hare", title: "Батыл қоян", coverEmoji: "🐇", language: "kk", pages: ["Қоян үйіне келді. Ол кітап оқыды."] },
  { id: "boat", title: "Бумажный кораблик", coverEmoji: "⛵", language: "ru", pages: ["По реке плыл маленький бумажный кораблик. На берегу стояла девочка."] },
];
for (const { id, ...book } of books) {
  await db.doc("books/" + id).set({ ownerId: null, isCustom: false, band: "6-7", coverUrl: null, totalWords: wordCount(book.pages), ...book });
}

// Exercise the same stored display keys as earlier versions of the app, including private covers.
async function seedHistory(profileId) {
  const profile = (await db.collectionGroup("profiles").get()).docs.find(doc => doc.id === profileId);
  assert.ok(profile, "The signed-in emulator reader has a profile");
  const batch = db.batch();
  const ownerId = profile.ref.parent.parent.id;
  for (const [id, title, coverEmoji] of [["atlas", "Маленький атлас", "🌐"], ["notes", "Дневник открытий", "📖"]]) {
    batch.set(db.doc("books/" + profileId + "-" + id), {
      ownerId, title, coverEmoji, coverUrl: null, isCustom: true, language: "ru", band: "6-7",
      pages: ["Ветер нёс маленький кораблик."], totalWords: 4, createdAt: Date.now(),
    });
  }
  // Older families could save several children with the same starter portrait.
  batch.set(profile.ref.parent.doc("sibling"), { ...profile.data(), name: "Дана", createdAt: profile.data().createdAt + 1 });
  batch.set(db.doc("books/" + profileId + "-photo"), {
    ownerId, title: "Книга с рисунком", language: "ru", coverEmoji: "📖", isCustom: true,
    coverUrl: "/missing-cover-for-test.webp", pageImages: ["/icon-180.png"], band: "6-7", pages: ["У реки рос старый дуб."], totalWords: 5,
  });
  const now = Date.now();
  batch.set(profile.ref.collection("sessions").doc("saved-bruno"), {
    bookId: "bruno", bookTitle: bruno.title, language: "en", startedAt: now - 75000, updatedAt: now,
    durationMs: 72000, currentPage: 2, currentWordIndex: 4, wordsRead: savedWords, wpm: 35, completed: false,
  });
  const badges = ["word_wizard", "century_reader", "bookworm", "first_story", "story_collector", "book_lover", "reading_star", "real_reader"];
  badges.forEach((id, index) => batch.set(profile.ref.collection("achievements").doc(id), { earnedAt: now + index }));
  batch.set(profile.ref.collection("sessions").doc("completed"), {
    bookId: "boat", bookTitle: "Бумажный кораблик", language: "ru", startedAt: now - 60000,
    updatedAt: now, durationMs: 60000, currentPage: 0, currentWordIndex: 30, wordsRead: 30, wpm: 30, completed: true,
    quiz: {correct: 2, total: 3},
  });
  batch.update(profile.ref, { booksCompleted: 1, totalWords: 30, totalMs: 60000, coins: 25, "byLanguage.ru": { books: 1, ms: 60000 } });
  await batch.commit();
  return ownerId;
}

async function checkPagePictures(page, profileId, ownerId, inspect) {
  const bookId = profileId + "-page-pictures";
  await db.doc("books/" + bookId).set({ ownerId, isCustom: true, language: "ru", title: "Черновик заметок",
    coverEmoji: "📖", coverUrl: null, band: "6-7", totalWords: 5,
    pages: ["Утро.", "Пока тихо.", "Вечер.", "Светло.", "Поздно."],
    readingEdition: { source: "1b-zduz9p-zwapvv", title: "Полевые заметки",
      pages: ["Утро.", "Тихо.", "Вечер.", "Светло.", "Поздно."] },
    pageImages: ["/icon-180.png", "/icon-180.png", "/missing-page-for-test.webp"] });
  await page.evaluate(() => {
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: undefined });
    Object.defineProperty(window, "SpeechRecognition", {
      configurable: true, value: class {
        get processLocally() { return this.local; }
        set processLocally(value) { this.local = value; }
        start() { if (this.local) this.onstart?.(); }
        stop() { this.onend?.(); }
        abort() { this.onend?.(); }
      },
    });
  });
  const fromDashboard = new URL(page.url()).pathname === "/dashboard";
  if (!fromDashboard) await shelfLanguages(page).getByRole("button", { name: /Русский/ }).click();
  const backToProfiles = fromDashboard ? "Назад" : "Читатели";
  await page.getByRole("button", { name: backToProfiles, exact: true }).click();
  await page.getByRole("button", { name: /Ару.*7 лет/ }).click();
  await openShelf(page);
  const russian = shelfLanguages(page).getByRole("button", { name: /Русский/ });
  const chooseBook = page.locator(`[data-book-id="${bookId}"] .shelf-choice`);
  await russian.click();
  await chooseBook.getByText("Полевые заметки", {exact: true}).waitFor();
  await chooseBook.click(); await readAloudIfAsked(page);
  await page.getByRole("heading", {name: "Полевые заметки", exact: true}).waitFor();
  await page.locator('.reader-illustration[data-art="original"] img').evaluate(img => img.decode());
  const turns = [];
  for (const number of [2, 3]) {
    await page.getByRole("button", { name: /^(Дальше без проверки|Тексерусіз әрі қарай)$/ }).click();
    await page.getByText("Страница " + number + " из 5", { exact: true }).waitFor();
    const art = page.locator('.reader-illustration[data-kind="initial"]');
    const quote = art.locator(".initial-quote");
    await quote.waitFor();
    assert.equal(await quote.innerText(), number === 2 ? "Тихо." : "Вечер.");
    turns.push(await art.getAttribute("data-art"));
  }
  assert.notEqual(turns[0], turns[1]);
  await inspect("imported-page-art");
  await page.getByRole("button", { name: /^(Остановиться и продолжить позже|Тоқтап, кейін жалғастыру)$/ }).click();
  await page.waitForURL("**/library?profile=*");
  await russian.click();
  await chooseBook.click(); await readAloudIfAsked(page);
  await page.getByRole("dialog", { name: "Продолжить чтение?" }).getByRole("button", { name: "Продолжить", exact: true }).click();
  await page.locator(`.reader-illustration[data-art="${turns[1]}"] .initial-quote`).filter({ hasText: "Вечер." }).waitFor();
}

await mkdir(output, { recursive: true });
const server = await preview({ logLevel: "error", preview: {
  host: "127.0.0.1", port: 4173, strictPort: true,
  // Keep the emulator on the page's origin. WebKit otherwise intermittently rejects the local transaction preflight.
  proxy: {
    "/google.firestore.v1.Firestore/": "http://" + firestore,
    "/v1/projects/demo-bookser/databases/": "http://" + firestore,
  },
  headers: { "Content-Security-Policy": "connect-src 'self' http://127.0.0.1:* http://localhost:* https://ru.wikisource.org https://bookser.airl.kz; frame-src 'self' http://127.0.0.1:* http://localhost:*" },
} });
const cases = [
  { label: "iphone", browser: webkit, options: { ...devices["iPhone 13"], deviceScaleFactor: 1 } },
  { label: "ipad", browser: webkit, options: { ...devices["iPad Pro 11"], deviceScaleFactor: 1 } },
  { label: "macbook", browser: webkit, options: { viewport: { width: 1440, height: 900 } } },
  { label: "compact", browser: chromium, options: { viewport: { width: 320, height: 650 }, isMobile: true, hasTouch: true } },
];

async function check(screen) {
  const browser = await screen.browser.launch();
  const context = await browser.newContext({ ...screen.options, locale: "ru-RU", colorScheme: "light", reducedMotion: "reduce" });
  await context.addInitScript(({ firestore, auth }) => {
    window.__FIREBASE_DEFAULTS__ = { emulatorHosts: { firestore, auth, functions: "127.0.0.1:5001" } };
    localStorage.setItem("bookser.guide.preferences", JSON.stringify({ language: "ru", spoken: false, effects: false }));
    // The sign-up path below goes straight to the shelf: the first-run intro has its own harness.
    localStorage.setItem("bookser.onboarding", "off");
  }, { firestore: new URL(base).host, auth });
  const page = await context.newPage();
  // Shyraq opens a tricky-word warm-up before a new book; close it whenever it covers the reader.
  let warmups = 0;
  await page.addLocatorHandler(page.getByRole("dialog", { name: /^(Разминка: трудные слова|Жаттығу: қиын сөздер|Warm-up: tricky words)$/ }), async dialog => {
    warmups++;
    await dialog.getByRole("button", { name: /^(Читать книгу|Кітапты оқу|Read the book)$/ }).click();
  });
  process.on("exit", () => { if (warmups) console.log(`warm-up shown ${warmups} time(s)`); });
  await dismissRewards(page);
  page.setDefaultTimeout(65000);
  await page.route("https://ru.wikisource.org/**", route => route.fulfill({
    json: { query: { search: [{ title: "Теремок", snippet: "Лесная сказка" }, { title: "Карта путешественника", snippet: "Атлас" }] } },
    headers: { "access-control-allow-origin": "*" },
  }));
  await page.route("**/europe-west1/recommendBook", route => route.fulfill({
    headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" },
    json: { result: { ok: false } },
  }));
  await page.route("**/missing-*-for-test.webp", route => route.fulfill({ status: 404, body: "" }));
  const errors = [];
  const network = [];
  page.on("request", req => {
    const { pathname } = new URL(req.url());
    if (pathname.startsWith("/google.firestore.") || pathname.startsWith("/v1/projects/")) network.push([req.method(), pathname]);
  });
  page.on("requestfailed", req => network.push([req.method(), new URL(req.url()).pathname, req.failure()?.errorText]));
  page.on("response", res => { if (res.status() >= 400) network.push([res.status(), new URL(res.url()).pathname]); });
  page.on("console", msg => { if (msg.type() === "error" || msg.type() === "warning") network.push(msg.text().split("?")[0].slice(0, 220)); });
  page.on("pageerror", err => errors.push(err.message));

  async function inspect(name) {
    const model = page.locator(".world-model");
    if (await model.count()) {
      await model.evaluate(img => img.decode());
      assert.ok((await model.boundingBox()).height >= 100);
    }
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), name + " overflows horizontally");
    await page.screenshot({ path: `${output}/${screen.label}-${name}.png`, scale: "css", animations: "disabled" });
    // Progress in the job log: a stalled browser is found by its last screen.
    console.log(`  ${screen.label}: ${name}`);
  }

  const button = (name) => page.getByRole("button", { name, exact: true });
  try {
    await page.goto(base);
    // The emulator adds its own persistent overlay above all application controls.
    await page.addStyleTag({ content: ".firebase-emulator-warning { display: none !important; }" });
    await button("Войти через Google").waitFor();
    assert.equal(await page.locator(".sh-intro").count(), 0);
    // With onboarding disabled the interactive tutorial opens only on demand.
    await button("Настройки помощника").click();
    await button("Как читать с Bookser?").click();
    await button("Продолжить к входу").waitFor();
    assert.equal(await button("Войти через Google").count(), 0);
    await page.evaluate(async () => { await document.fonts.ready; });
    assert.match(await page.locator("#welcome-title").evaluate(h => getComputedStyle(h).fontFamily), /Source Sans 3/);
    await inspect("welcome");
    await button("Послушать Bookser").click();
    await page.locator(".guide-landing-art .shyraq-avatar[data-speaking=true]").waitFor();
    await page.waitForFunction(() => Number(document.querySelector(".guide-landing-art .shyraq-rig")
      ?.style.getPropertyValue("--voice-level")) >= .15);
    await button("Остановить озвучку").click();
    // A language switch via the settings sheet must cancel the old intro and its captions.
    await button("Послушать Bookser").click();
    await page.locator(".guide-landing-art .shyraq-avatar[data-speaking=true]").waitFor();
    await button("Настройки помощника").click();
    await page.locator(".guide-settings").getByRole("button", { name: "English", exact: true }).click();
    await button("Close").click();
    await button("Listen to Bookser").waitFor();
    assert.equal(await page.locator("#start .guide-karaoke, .guide-landing-art .shyraq-avatar[data-speaking=true]").count(), 0);
    await page.locator(".guide-landing-languages button[lang=kk]").click();
    await button("Bookser-ді тыңдау").waitFor();
    await page.locator(".guide-landing-languages button[lang=ru]").click();
    await button("Что мы будем делать?").click();
    await page.getByRole("status").filter({hasText:"Откроем сказку"}).waitFor();
    await page.locator(".guide-landing-art :is(canvas[data-ready=true], .bookser img)").first().waitFor();
    await button("Продолжить к входу").click();
    await page.getByRole("heading", { name: "Начнём с родителя" }).waitFor();
    await button("Попробовать без входа").click();
    await page.getByText("Добавь свой первый профиль", { exact: false }).waitFor({ timeout: 65000 });
    const dialog = page.getByRole("dialog", { name: "Новый профиль" });
    await dialog.waitFor();
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    await page.waitForFunction(() => document.activeElement?.textContent.trim() === "Новый профиль");
    await button("Новый профиль").click();
    await page.getByLabel("Имя ребёнка").fill("Ару");
    await button("Лиса").click();
    assert.equal(await dialog.locator(".companion-choices img").count(), 10);
    await inspect("avatars");
    await button("Создать профиль").click();
    const profile = page.getByRole("button", { name: /Ару.*7 лет/ });
    await profile.waitFor({ timeout: 65000 });
    await inspect("profiles");

    // Children pick their card; the parent entry is separate and always asks for the code.
    await button("Я родитель").click();
    await page.getByRole("heading", { name: "Придумайте родительский код" }).waitFor();
    assert.equal(await page.getByText("Книг прочитано", { exact: true }).count(), 0);
    await page.goBack();
    await profile.click();
    // A child's card opens home (the campfire shell by default, the reading path in the classic one);
    // the shelf is one tab, or Market → Tales, away.
    await page.locator(".child-tabs, .sh-hud").first().waitFor();
    await inspect("home");
    // Talking with Shyraq starts from home as well, and a 360 px phone with a large font cuts nothing.
    await button("Поговорить с Bookser").waitFor();
    if (screen.label === "compact") assert.deepEqual(await clippedOnSmallPhone(page, await page.locator(".sh-hud").count() ? ".sh-hud" : ".child-tabs"), [], "home clips text at 360 px");
    await openShelf(page);
    const shelf = page.locator('[data-book-id="turnip"] button').first();
    await shelf.waitFor();
    if (screen.label === "compact") assert.deepEqual(await clippedOnSmallPhone(page, "[data-book-id]"), [], "the shelf clips text at 360 px");
    const profileId = new URL(page.url()).searchParams.get("profile");
    const ownerId = await seedHistory(profileId);
    await button("Читатели").click();
    const sibling = page.getByRole("button", { name: /Дана.*7 лет/ });
    await sibling.waitFor();
    assert.notEqual(await profile.locator("img").getAttribute("src"), await sibling.locator("img").getAttribute("src"));
    await page.locator(".profile-grid").evaluate(el => el.scrollIntoView({ block: "center" }));
    await inspect("siblings");
    await button("Новый профиль").click();
    const suggested = dialog.locator(".companion-choices button[aria-pressed=true] img");
    const existingPortraits = await page.locator(".reader-ticket img").evaluateAll(items => items.map(img => img.src));
    assert.ok(!existingPortraits.includes(await suggested.evaluate(img => img.src)));
    assert.equal(await dialog.getByRole("button", { name: "Лиса" }).isDisabled(), true);
    await inspect("family-animals");
    await page.keyboard.press("Escape");
    await sibling.click();
    // The classic shelf shows the reader's animal; the campfire home (default shell) shows the HUD.
    await page.locator('.library-reader img[alt="Лев"], .shyrak-home .sh-hud').first().waitFor();
    await button("Читатели").click();
    await profile.click();
    await openShelf(page);
    const cover = id => page.locator(`[data-book-id="${profileId}-${id}"] .book-jacket img`);
    await cover("atlas").waitFor();
    assert.equal(await cover("atlas").locator("..").getAttribute("data-art"), "atlas-desk");
    assert.match(await cover("notes").locator("..").getAttribute("data-art"), /^pattern-/u, "a book without art gets its own title-pattern cover, not the stock desk");
    await cover("photo").scrollIntoViewIfNeeded();
    await page.waitForFunction(() => document.querySelector('[data-book-id$="-photo"] .book-jacket img')?.src.endsWith("/icon-180.png"));
    // A lazy cover may swap its source while the feed scrolls; wait for the final picture instead of decode().
    // WebKit never loads a lazy image that stays off screen, and the shelf is longer now: bring it into view first.
    await cover("atlas").scrollIntoViewIfNeeded();
    await cover("atlas").evaluate(img => img.complete && img.naturalWidth > 0 ? undefined : new Promise(done => { img.onload = img.onerror = done; }));
    // The campfire shelf has no «К полке» tab or bottom tab bar (design QA 2026-12-17): the shelf sits under its bar.
    const toShelf = page.getByRole("link", { name: "К полке", exact: true });
    if (await toShelf.count()) await toShelf.click();
    await page.waitForFunction(() => {
      const shelf = document.querySelector(".shelf-books").getBoundingClientRect();
      const bar = document.querySelector(".child-bar, .sh-page-bar").getBoundingClientRect();
      const tabs = document.querySelector(".child-tabs")?.getBoundingClientRect().top ?? innerHeight;
      return shelf.top >= bar.bottom - 1 && shelf.top < tabs;
    });
    await inspect("jackets");
    assert.equal(await page.getByRole("group", { name: "Возраст читателя" }).count(), 0);
    const topics = page.getByRole("group", { name: "Темы книг" });
    await topics.getByRole("button", { name: "Наука", exact: true }).click();
    await page.getByText("Ракета и воздушный шар", { exact: true }).waitFor();
    assert.equal(await page.getByText("Как спутник остаётся на орбите", { exact: true }).count(), 0);
    await topics.getByRole("button", { name: "Моя полка", exact: true }).click();
    const progress = page.getByRole("dialog", { name: "Награды", exact: true });
    await button("Награды").click();
    await progress.waitFor();
    await progress.locator(".achievement-badge").last().waitFor();
    assert.equal(await progress.locator(".achievement-badge").count(), 8);
    await progress.locator(".reading-metric").last().waitFor();
    await inspect("progress");
    await progress.locator(".achievement-badge").last().scrollIntoViewIfNeeded();
    const closeBox = await progress.getByRole("button", { name: "Закрыть" }).boundingBox();
    assert.ok(closeBox && closeBox.y >= 0 && closeBox.height >= 44, "The close button stays within reach while browsing awards");
    await inspect("awards");
    await button("Закрыть").click();
    await progress.waitFor({ state: "hidden" });
    await button("Добавить свою книгу").click();
    const upload = page.getByRole("dialog", { name: "Добавить свою книгу" });
    // The child adds a book by themself (#117): no parent code unless a page is flagged mature (test/ownTale.browser.mjs).
    await upload.getByText("Своя сказка", { exact: true }).waitFor();
    assert.equal(await page.getByRole("heading", { name: "Родительский код", exact: true }).count(), 0, "adding a book asks no parent code");
    await upload.getByLabel("Текст сказки").fill("Посадил дед репку. Выросла репка большая-пребольшая. Стал дед репку из земли тянуть: тянет-потянет, вытянуть не может. Позвал дед бабку. Бабка за дедку, дедка за репку: тянут-потянут, вытянуть не могут. Позвала бабка внучку. Внучка за бабку, бабка за дедку, дедка за репку. Тянут-потянут и вытянули репку.");
    await upload.getByLabel("Название").fill("Моя репка");
    await upload.getByText(/Это моя сказка или книга в общественном достоянии/).click();
    // The sheet needs at least 20 words; a shorter tale left «Дальше» disabled and the step timed out.
    assert.equal(await upload.getByText(/нужно хотя бы/).count(), 0, "the tale is long enough to continue");
    await upload.getByRole("button", { name: "Дальше: страницы", exact: true }).click();
    await upload.locator(".tale-fits").waitFor();
    await upload.getByRole("button", { name: "Дальше: обложка", exact: true }).click();
    await upload.getByRole("button", { name: "Ракета", exact: true }).click();
    assert.equal(await upload.getByRole("button", { name: "Ракета" }).getAttribute("aria-pressed"), "true");
    await upload.locator('.tale-cover-stage .book-jacket[data-art="rocket-garden"] img').evaluate(img => img.decode());
    await page.keyboard.press("Escape");
    await upload.waitFor({ state: "hidden" });
    await button("Подобрать книгу").first().click();
    const guide = page.getByRole("dialog", { name: "Книжный помощник" });
    await guide.getByRole("button", { name: "Животные" }).click();
    await guide.getByRole("button", { name: "Дальше" }).click();
    await guide.getByRole("button", { name: "Назад" }).click();
    await guide.getByRole("button", { name: "Дальше" }).click();
    await guide.getByRole("button", { name: /Обычную/ }).click();
    await guide.getByRole("button", { name: "Дальше" }).click();
    await guide.getByRole("button", { name: /Как обычно/ }).click();
    await guide.getByRole("button", { name: "Дальше" }).click();
    await guide.getByRole("button", { name: "Подобрать книгу" }).click();
    // The first pick may be a library book whose cover swaps to its age edition: wait for the loaded
    // picture (decode() is aborted by a source change on iPad WebKit).
    const firstPick = guide.locator("button .book-jacket img").first();
    await firstPick.scrollIntoViewIfNeeded();
    await page.waitForFunction(img => img.complete && img.naturalWidth > 0, await firstPick.elementHandle());
    await guide.getByRole("button", { name: "Поискать в интернете" }).click();
    await guide.getByText("Карта путешественника", { exact: true }).waitFor();
    const onlineCover = '[role="dialog"] [data-art="teremok"] img';
    await page.locator(onlineCover).scrollIntoViewIfNeeded();
    await page.waitForFunction(selector => {
      const img = document.querySelector(selector);
      return img?.complete && img.naturalWidth > 0;
    }, onlineCover);
    await page.keyboard.press("Escape");
    await guide.waitFor({ state: "hidden" });
    await button("Занятия").click();
    assert.equal(await button("Математика").count(), 0);
    assert.equal(await button("Матч").count(), 0);
    await page.keyboard.press("Escape");
    // A child's header keeps only back, streak and settings: the theme switch is in the settings sheet.
    await button("Настройки помощника").click();
    await page.getByLabel("Тёмная тема").check();
    await page.keyboard.press("Escape");
    await page.getByRole("dialog", { name: "Настройки помощника" }).waitFor({ state: "hidden" });
    await inspect("library-dark");
    await shelf.scrollIntoViewIfNeeded();
    await inspect("shelf");
    const lang = shelfLanguages(page);
    async function checkRewards({ code, title, time, badge, close, menu, cards, album, space }) {
      await page.locator(`.child-tabs[lang="${code}"], .sh-page-bar[lang="${code}"]`).first().waitFor();
      assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem("bookser.guide.preferences")).language), code);
      await button(title).click();
      const dialog = page.getByRole("dialog", { name: title, exact: true });
      await dialog.getByText(time, { exact: true }).waitFor();
      await dialog.getByText(badge, { exact: true }).waitFor();
      await dialog.getByRole("button", { name: close, exact: true }).click();
      await dialog.waitFor({ state: "hidden" });
      await button(menu).click();
      await button(cards).click();
      const collection = page.getByRole("dialog", { name: album, exact: true });
      await collection.getByText(space, { exact: true }).waitFor();
      await collection.getByRole("button", { name: close, exact: true }).click();
      await collection.waitFor({ state: "hidden" });
    }
    await lang.getByRole("button", { name: /Қазақ/ }).click();
    await page.locator('[data-book-id="hare"]').waitFor();
    await checkRewards({ code: "kk", title: "Жүлделер", time: "Оқу уақыты", badge: "Кішкентай оқырман", close: "Жабу",
      menu: "Сабақтар", cards: "Карталар", album: "Жинағым", space: "Ғарыш" });
    await lang.getByRole("button", { name: /Русский/ }).click();
    await shelf.waitFor();
    await button("Занятия").click();
    await page.getByRole("dialog", { name: "Занятия и награды" }).waitFor();
    await button("Герои").click();
    await page.getByRole("dialog", { name: "Магазин героев" }).waitFor();
    await button("Сова").click();
    await page.waitForFunction(() => document.querySelector('.hero-owner img')?.alt === "Сова");
    await button("Закрыть").first().click();
    await page.locator('.library-reader img[alt="Сова"]').waitFor();
    await shelf.click();
    await page.locator(".karaoke-word").first().waitFor();
    await page.locator(".story-bookplate img").evaluate(img => img.decode());
    const text = page.locator(".reading-canvas p").first();
    const initial = await text.evaluate(p => parseFloat(getComputedStyle(p).fontSize));
    // The campfire reader keeps size and theme in «Ещё» and shows the size ×1.5 on wide screens.
    const campfire = await page.locator(".sh-more-toggle").count() > 0;
    if (campfire) await page.locator(".sh-more-toggle").click();
    await button(campfire ? "Увеличить текст" : "Больше").click();
    const grown = await text.evaluate(p => parseFloat(getComputedStyle(p).fontSize)) - initial;
    assert.ok(campfire ? grown >= 2 && grown <= 3 : grown === 2, `text grew by ${grown}px`);
    await button("Включить светлую тему").click();
    await page.getByText("Герой выбран", { exact: true }).waitFor({ state: "hidden" });
    if (campfire) await page.locator(".sh-more-toggle").click();
    await inspect("reader");
    await button(campfire ? "Остановиться и продолжить позже" : "Назад").click();
    await shelf.waitFor();
    await lang.getByRole("button", { name: /English/ }).click();
    await checkRewards({ code: "en", title: "Rewards", time: "Reading time", badge: "Little reader", close: "Close",
      menu: "Activities", cards: "Cards", album: "Collection", space: "Space" });
    await page.locator('[data-book-id="bruno"] .shelf-choice').click(); await readAloudIfAsked(page);
    const resume = page.getByRole("dialog", { name: "Continue reading?" });
    await resume.locator('[data-art="bruno-library"] img').evaluate(img => img.decode());
    await resume.getByRole("button", { name: "Continue", exact: true }).click();
    const scene = page.locator('.reader-illustration[data-art="bruno-discovery"] img');
    await scene.evaluate(img => img.decode());
    const meter = page.getByRole("progressbar", { name: "Read so far" });
    await page.waitForFunction(expected => document.querySelector('[role="progressbar"][aria-label="Read so far"]')?.getAttribute("aria-valuenow") === String(expected), savedPercent);
    assert.match(await meter.getAttribute("aria-valuetext"), /page 3 of 6/);
    assert.equal(await text.evaluate(p => parseFloat(getComputedStyle(p).fontSize)), initial + grown);
    const fontOK = await page.evaluate(async () => {
      const text = document.querySelector(".reading-canvas p");
      const fonts = await document.fonts.load('20px "Source Sans 3 Variable"', "Бруно Қоян English");
      return fonts.length > 0 && getComputedStyle(text).fontFamily.includes("Source Sans 3");
    });
    assert.equal(fontOK, true);
    await inspect("bruno");
    // The campfire reader keeps the theme switch in «More» and shows the page picture full-bleed (cropped on purpose).
    if (campfire) await page.locator(".sh-more-toggle").click();
    await button("Switch to the dark theme").click();
    if (campfire) await page.locator(".sh-more-toggle").click();
    await inspect("bruno-night");
    if (!campfire && (screen.label === "iphone" || screen.label === "compact")) {
      await scene.evaluate(img => img.scrollIntoView({ block: "center" }));
      const bounds = await scene.boundingBox();
      const nativeRatio = await scene.evaluate(img => img.naturalWidth / img.naturalHeight);
      assert.ok(Math.abs(bounds.width / bounds.height - nativeRatio) < 0.02, "Mobile displays the whole story illustration without cropping");
      const dock = await page.locator(".reader-controls").boundingBox();
      assert.ok(bounds.y + bounds.height <= dock.y + 1, "The whole illustration can be viewed above the controls");
      await inspect("bruno-illustration");
    }
    // Both the interface and the selected story are now in English.
    const enterScene = button("Inside the story");
    await enterScene.click();
    const exploration = page.getByRole("dialog", { name: "Inside the story" });
    await exploration.getByRole("heading", { name: "What does Bruno find behind the shelf?" }).waitFor();
    const storyteller = exploration.locator(".scene-companion .shyraq-avatar");
    await storyteller.locator(":is(canvas[data-ready=true], .bookser img)").first().waitFor();
    assert.equal(await storyteller.getAttribute("data-mood"), "think");
    await exploration.getByRole("button", { name: "A jar of honey", exact: true }).click();
    await exploration.getByText("Take another look.").waitFor();
    assert.equal(await storyteller.getAttribute("data-mood"), "encourage");
    const correct = exploration.getByRole("button", { name: "A star atlas", exact: true });
    await correct.click();
    await exploration.getByText(/You spotted it!/).waitFor();
    assert.equal(await storyteller.getAttribute("data-mood"), "celebrate");
    assert.equal(await correct.getAttribute("data-answer"), "found");
    await inspect("inside-the-story");
    await exploration.getByRole("button", { name: "Close", exact: true }).click();
    await exploration.waitFor({ state: "hidden" });
    await page.waitForFunction(() => document.activeElement?.classList.contains("scene-explore-trigger"));
    assert.equal(await enterScene.getAttribute("data-solved"), "true");
    await enterScene.click();
    await exploration.getByText(/You spotted it!/).waitFor();
    await exploration.getByRole("button", { name: "Close", exact: true }).click();
    // The campfire reader keeps the text size in «More».
    if (await page.locator(".sh-more-toggle").count() && await page.locator("#sh-more-menu").isHidden()) await page.locator(".sh-more-toggle").click();
    const [smaller, bigger] = campfire ? ["Make the text smaller", "Make the text bigger"] : ["Smaller", "Bigger"];
    for (let size = initial + 2; size > 16; size -= 2) await button(smaller).click();
    assert.equal(await button(smaller).isDisabled(), true);
    assert.ok((await button(bigger).boundingBox()).height >= 44);
    // Young bands may go up to 36 px (philologist review: bigger letters for the youngest readers).
    for (let size = 16; size < 36; size += 2) await button(bigger).click();
    assert.equal(await button(bigger).isDisabled(), true);
    await inspect("large-type");
    await button("Switch to the light theme").click();
    await button(campfire ? "Stop and continue later" : "Back").click();
    await page.locator('[data-book-id="bruno"]').waitFor();
    assert.equal(await lang.getByRole("button", { name: "English" }).getAttribute("aria-pressed"), "true");
    await lang.getByRole("button", { name: /Русский/ }).click();
    await shelf.waitFor();
    await button("Читатели").click();
    await button("Я родитель").click();
    await passParentGate(page, page.getByText("Книг прочитано", { exact: true }));
    const detail = page.getByRole("region", { name: "Подробный отчёт о чтении" });
    await detail.getByRole("button", {name:"7 дней"}).click();
    await detail.getByText("Верных ответов — 2 из 3.", {exact:true}).waitFor();
    await button("Дана").click();
    await detail.getByText("За этот период нет сохранённых ответов на вопросы по книгам.", {exact:true}).waitFor();
    assert.equal(await detail.getByText("Верных ответов — 2 из 3.", {exact:true}).count(), 0);
    await button("Ару").click();
    await detail.getByText("Верных ответов — 2 из 3.", {exact:true}).waitFor();
    await page.locator('img.companion-portrait[alt="Сова"]').waitFor();
    const metrics = page.locator(".report-overview .reading-metric");
    assert.deepEqual(await metrics.locator("img").evaluateAll(imgs => imgs.map(img => img.dataset.object)), ["book", "watch", "pace", "coins"]);
    await metrics.last().scrollIntoViewIfNeeded();
    await inspect("report");
    await detail.scrollIntoViewIfNeeded();
    const label = detail.locator("dt").first();
    assert.ok(await label.evaluate(el => parseFloat(getComputedStyle(el).fontSize)) >= 14);
    assert.equal(await detail.locator("dd").first().evaluate(el => getComputedStyle(el).fontVariantNumeric), "tabular-nums");
    await inspect("report-detail");
    const history = page.locator(".report-history");
    const historyToggle = history.locator("summary");
    const historyFilters = history.getByRole("group", {name:"Язык занятий"});
    assert.equal(await historyFilters.isVisible(),false);
    await historyToggle.press("Enter");
    await historyFilters.waitFor();
    await history.locator(".report-session").first().waitFor();
    const english = historyFilters.getByRole("button",{name:"Английский",exact:true});
    await english.click();
    assert.equal(await english.getAttribute("aria-pressed"),"true");
    await historyToggle.click();
    assert.equal(await historyFilters.isVisible(),false);
    await historyToggle.click();
    assert.equal(await english.getAttribute("aria-pressed"),"true");
    await historyToggle.scrollIntoViewIfNeeded();
    await inspect("report-history");
    await historyToggle.click();
    await page.locator(".achievement-badge").first().waitFor();
    await button("Включить тёмную тему").click();
    await inspect("report-dark");
    if (process.env.VITE_KAZAKH_ASR === "1") {
      await checkKazakhPronunciation(page, base, inspect);
      const attempts = await db.collection(`users/${ownerId}/profiles/${profileId}/sessions`).where("bookId", "==", "hare").get();
      assert.deepEqual(attempts.docs[0].get("pronunciation"), { matched: 1, practice: 1, unclear: 0, practiceWords: ["Қоян"] });
    }
    await checkPagePictures(page, profileId, ownerId, inspect);
    if (screen.label === "iphone" || screen.label === "compact") await checkAgeEditions({ page, db, ownerId, profileId, inspect });
    assert.deepEqual(errors, []);
    console.log(screen.label + " passed the reading flow");
  } catch (error) {
    console.error(screen.label, new URL(page.url()).pathname, (await page.locator("body").innerText()).slice(-1400), errors, network.slice(-15));
    await page.screenshot({ path: `${output}/${screen.label}-failure.png`, scale: "css" });
    throw error;
  } finally {
    await browser.close();
  }
}

try {
  // The reader stops recording when backgrounded. Give each device the foreground
  // throughout its reading session, including when the other browsers close.
  await checkGuestTransfer({base,db,auth,firestore});
  const failures = [];
  for (const screen of cases) {
    try { await check(screen); }
    catch (error) { console.error(error); failures.push(screen.label); }
  }
  assert.deepEqual(failures, []);
} finally {
  server.httpServer.closeAllConnections();
  await new Promise(resolve => server.httpServer.close(resolve));
  await db.terminate();
}
