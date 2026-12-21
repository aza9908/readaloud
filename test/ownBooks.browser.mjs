// «Мои книги» on the VPS build with local OCR and voice mocked. A parent approves each draft,
// chooses photos, removes the page with no text, and reviews the transcript. It is then
// checked and saved; the three-way chooser of the new book opens at once; the book appears in «Мои книги»
// for this family only; «Слушаю Bookser» voices the open page with the word lit; «Читаю сам» has no microphone
// and ends with questions that pay no coins. Run after `VITE_KAZAKH_ASR=1 VITE_BOOKSER_LOCAL_DATA=1 npx vite build`:
//   node test/ownBooks.browser.mjs [chromium|webkit]     SCREENS=dir saves 390×844 screenshots.
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, webkit, devices } from "playwright-core";
import { preview } from "vite";
import { createApp } from "../server/app.mjs";
import { webBooks } from "../server/webBooks.mjs";
import { passParentGate, PARENT_CODE } from "./parentCode.browser.mjs";
import { createHash } from "node:crypto";
import { createStore, openDatabase, RequestError } from "../server/store.mjs";

const engine = process.argv[2] ?? "chromium";
const shots = process.env.SCREENS;
const port = Number(process.env.UX_PORT || 4173);
const base = `http://127.0.0.1:${port}`;
const uid = "own-books-family";
const dir = await mkdtemp(join(tmpdir(), "bookser-own-books-"));
const file = join(dir, "records.sqlite");
const db = openDatabase(file);
createStore(db).commit(uid, [], [
  { kind: "set", path: `users/${uid}`, data: { parentPinHash: createHash("sha256").update(`bookser:${uid}:${PARENT_CODE}`).digest("hex") } },
  { kind: "set", path: `users/${uid}/profiles/reader`, data: { name: "Айша", age: 8, defaultLanguage: "ru", avatar: "🦊", coins: 5, totalWords: 0, totalMs: 0, booksCompleted: 0, createdAt: Date.now() } },
]);
// Another family's book must never show up here.
createStore(db).commit("someone-else", [], [
  { kind: "set", path: "books/other-family-book", data: { ownerId: "someone-else", isCustom: true, title: "Чужая книга", language: "ru", pages: ["Чужой текст."], coverUrl: null } },
]);
db.close();

const PAGES = [
  "Жил-был ёжик Колючка. Он жил в лесу под старой ёлкой и очень любил яблоки.\n\nКаждое утро ёжик выходил из домика и шёл в сад к доброй белке.",
  "Белка угощала ёжика спелыми яблоками. Ёжик благодарил её и нёс яблоки домой.\n\nВечером они пили чай с малиновым вареньем и смотрели на звёзды.",
];
let read = 0;
const sentPictures = [];
const recognize = async picture => {
  sentPictures.push(picture.mimeType);
  const text = PAGES[read++] ?? "";
  return { hasText: !!text, text, language: text ? "ru" : "other" };
};
async function approve(page, sheet) {
  await passParentGate(page, sheet);
  assert.equal(await sheet.locator('input[capture]').count(), 0);
  await sheet.locator("details summary").click();
  await sheet.getByRole("button", { name: "Разрешаю для этой книги" }).click();
  assert.equal(sentPictures.length, 0);
}

// A short WAV for Shyraq's narration.
function wav(seconds = 1.2, rate = 16000) {
  const samples = Math.round(seconds * rate), out = Buffer.alloc(44 + samples * 2);
  out.write("RIFF", 0); out.writeUInt32LE(36 + samples * 2, 4); out.write("WAVEfmt ", 8); out.writeUInt32LE(16, 16);
  out.writeUInt16LE(1, 20); out.writeUInt16LE(1, 22); out.writeUInt32LE(rate, 24); out.writeUInt32LE(rate * 2, 28);
  out.writeUInt16LE(2, 32); out.writeUInt16LE(16, 34); out.write("data", 36); out.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++) out.writeInt16LE(Math.round(Math.sin(i / 8) * 3000), 44 + i * 2);
  return out;
}
const voice = wav();

const app = createApp({ file, origin: base, books: webBooks({ recognize }), verifyIdentity: async token => {
  if (token === "fixture-guest") return { uid, isAnonymous: true };
  throw new RequestError(401, "unauthenticated");
} });
app.listen(0, "127.0.0.1");
await once(app, "listening");
const vite = await preview({ preview: { port, strictPort: true, host: "127.0.0.1", proxy: { "/api/bookser": `http://127.0.0.1:${app.address().port}` } } });
const browser = engine === "webkit" ? await webkit.launch() : await chromium.launch({ executablePath: process.env.CHROME || undefined });
const photos = await Promise.all(["src/assets/reading-pages/foxhare-2.webp", "src/assets/reading-pages/kolobok-1.webp", "src/assets/worlds/turnip-garden-720.webp"]
  .map(async (path, i) => ({ name: `page-${i + 1}.webp`, mimeType: "image/webp", buffer: await readFile(path) })));

try {
  const context = await browser.newContext({ ...devices["iPhone 13"], viewport: { width: 390, height: 844 }, defaultBrowserType: undefined, reducedMotion: "reduce", locale: "ru-RU" });
  await context.addInitScript(() => { try { localStorage.setItem("bookser.onboarding", "off"); } catch {} });
  const narrated = [];
  await context.route(/\/api\/speech\/speak$/, route => {
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*" } });
    narrated.push(route.request().postDataJSON());
    return route.fulfill({ body: voice, contentType: "audio/wav", headers: { "Access-Control-Allow-Origin": "*" } });
  });
  const post = (route, data) => context.request.post(base + "/api/bookser/" + route, { headers: { Origin: base }, data });
  assert.equal((await post("auth/exchange", { token: "fixture-guest" })).status(), 200);
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.stack || error.message));
  const shot = async name => {
    if (!shots) return;
    await mkdir(shots, { recursive: true });
    await page.screenshot({ path: join(shots, `${name}.png`) });
  };

  // 0. Home: «Добавить» in the dock, on the first screen, leads to the parent gate.
  await page.goto(base + "/home?profile=reader");
  const scan = page.getByRole("button", { name: "Добавить", exact: true });
  await scan.waitFor({ timeout: 60000 });
  await page.waitForTimeout(400);
  const scanBox = await scan.boundingBox();
  if (process.env.DEBUG_SHOT) { console.log(scanBox); await page.screenshot({ path: process.env.DEBUG_SHOT }); }
  assert.ok(scanBox && scanBox.y >= 0 && scanBox.y + scanBox.height <= 844 && scanBox.x >= 0 && scanBox.x + scanBox.width <= 390, "the scan action is on the first screen of home");
  await shot("0-home-scan");
  await scan.click();
  const homeSheet = page.getByRole("dialog", { name: "Добавить свою книгу" });
  await approve(page, homeSheet);
  await homeSheet.getByRole("button", { name: "Сфотографировать", exact: true }).waitFor();
  assert.equal(await homeSheet.locator('input[type="file"][capture="environment"]').count(), 1, "the camera is available after approval");
  await page.keyboard.press("Escape");
  await homeSheet.waitFor({ state: "hidden" });

  // 1. The shelf: «Добавить» is always in the dock, on the first screen, a fresh approval is needed.
  await page.goto(base + "/library?profile=reader");
  const add = page.getByRole("button", { name: "Добавить", exact: true });
  await add.waitFor();
  const addBox = await add.boundingBox();
  assert.ok(addBox && addBox.y < 844 - 48 && addBox.x >= 0 && addBox.x + addBox.width <= 390, "the add card is on the first screen of the shelf");
  assert.equal(await add.count(), 1, "one add action in the library");
  assert.equal(await page.getByText("Чужая книга").count(), 0, "another family's book is never shown");
  await shot("1-shelf-add");
  await add.click();
  const sheet = page.getByRole("dialog", { name: "Добавить свою книгу" });
  await approve(page, sheet);
  await sheet.getByRole("button", { name: "Сфотографировать", exact: true }).waitFor();

  // 2. Photos: three pages, camera input with capture; order and remove; progress per page.
  const camera = sheet.locator('input[type="file"][capture="environment"]');
  assert.equal(await camera.getAttribute("accept"), "image/*");
  assert.equal(await camera.getAttribute("multiple"), "");
  const rows = sheet.locator(".tale-photo-list li");
  await camera.setInputFiles(photos[0]);
  await rows.first().waitFor();
  const gallery = sheet.locator('input[type="file"][accept="image/*"]:not([capture])');
  await gallery.setInputFiles({ ...photos[1], name: "page.bin", mimeType: "application/octet-stream" });
  await rows.nth(1).waitFor();
  await sheet.locator(".tale-sources button").filter({ hasText: "Файл" }).click();
  await sheet.locator(".tale-file input").setInputFiles({ ...photos[2], name: "page", mimeType: "application/octet-stream" });
  await rows.nth(2).waitFor();
  assert.equal(sentPictures.length, 0, "no picture is sent before the parent requests OCR");
  await sheet.getByRole("button", { name: "Страницу 2 позже", exact: true }).click();
  await sheet.getByRole("button", { name: "Страницу 2 раньше", exact: true }).click();
  await shot("2-camera");
  await sheet.getByRole("button", { name: "Распознать текст (3)", exact: true }).click();
  await sheet.getByText("Здесь нет текста", { exact: true }).waitFor();
  await sheet.getByLabel("Текст со страницы 2").waitFor();
  assert.deepEqual(sentPictures, ["image/jpeg", "image/jpeg", "image/jpeg"], "photos are shrunk to JPEG before upload");
  assert.equal(await sheet.getByRole("button", { name: "Дальше: проверить текст" }).count(), 0, "blank pages must not disappear silently");
  await sheet.getByLabel("Текст со страницы 3").fill("Дополнение");
  await sheet.getByRole("button", { name: "Дальше: проверить текст" }).waitFor();
  await sheet.getByRole("button", { name: "Убрать страницу 3", exact: true }).click();
  await sheet.getByLabel("Текст со страницы 1").fill(PAGES[0].replace("Колючка", "Колючка-Пушок"));
  await sheet.getByLabel("Текст со страницы 1").scrollIntoViewIfNeeded();
  await shot("3-review-pages");
  await sheet.getByRole("button", { name: "Дальше: проверить текст", exact: true }).click();

  // 3. Review: the text, the title, the language found by its letters.
  assert.match(await sheet.getByLabel("Текст сказки").inputValue(), /Колючка-Пушок[\s\S]+малиновым вареньем/);
  await sheet.getByLabel("Название").fill("Ёжик и белка");
  assert.equal(await sheet.getByRole("group", { name: /Язык сказки/ }).getByRole("button", { name: "Русский", exact: true }).getAttribute("aria-pressed"), "true");
  await sheet.getByText("Это моя книга, добавляю её для личного чтения в семье", { exact: true }).click();
  await sheet.getByLabel("Название").scrollIntoViewIfNeeded();
  await shot("4-review-text");
  await sheet.getByRole("button", { name: "Дальше: страницы", exact: true }).click();
  await sheet.getByRole("button", { name: "Дальше: обложка", exact: true }).click();
  // Explicit opt-in is required to save the first photograph as a jacket.
  const cover = sheet.getByRole("button", { name: "Обложка с фото", exact: true });
  await cover.waitFor();
  assert.equal(await cover.getAttribute("aria-pressed"), "false");
  await cover.click();
  assert.equal(await cover.getAttribute("aria-pressed"), "true");
  await sheet.getByRole("button", { name: "Добавить в библиотеку", exact: true }).click();
  await passParentGate(page, page.getByRole("dialog", { name: "Как будем читать?" }));
  await sheet.waitFor({ state: "hidden" });

  const books = await (await post("store", { kind: "query", query: { path: "books" } })).json();
  const saved = books.find(row => row.data.title === "Ёжик и белка");
  assert.ok(saved, "saved for the family");
  assert.equal(saved.data.ownerId, uid);
  assert.equal(saved.data.isCustom, true);
  assert.match(saved.data.coverUrl, /^data:image\/(webp|jpeg);base64,/);
  assert.ok(!books.some(row => row.data.title === "Чужая книга"));
  const bookId = saved.path.split("/")[1];

  // 4. Saved: the «Как будем читать?» chooser of the new book opens at once; the row shows it after the add card.
  const modes = page.getByRole("dialog", { name: "Как будем читать?" });
  await modes.getByRole("button", { name: /Читаю вслух/ }).waitFor();
  assert.equal(await modes.getByText("Ёжик и белка", { exact: true }).count(), 1, "the chooser is for the new book");
  await shot("5-modes");
  await page.keyboard.press("Escape");
  await modes.waitFor({ state: "hidden" });
  const card = page.locator(`[aria-labelledby="shelf-family"] [data-book-id="${bookId}"]`).first();
  await card.waitFor();
  assert.equal(await page.locator('[aria-labelledby="shelf-family"] [data-book-id]').first().getAttribute("data-book-id"), bookId, "new book leads the family shelf");
  assert.equal(await add.count(), 1, "the dock still offers Add");
  await card.click();
  await modes.getByRole("button", { name: /Читаю вслух/ }).waitFor();

  // 5. Listening: Bookser voices only the open page, the word being said is lit.
  await modes.getByRole("button", { name: /Слушаю Bookser/ }).click();
  await page.waitForURL(new RegExp(`/read/${bookId}/listen`));
  await page.getByRole("button", { name: "Слушать", exact: true }).click();
  await page.locator(".mode-text .word-narrated").first().waitFor({ timeout: 15000 });
  await shot("6-listen");
  assert.ok(narrated.length > 0 && narrated.every(part => part.language === "ru"));
  assert.ok(narrated.every(part => !part.text.includes("малиновым")), "the next page is not synthesised before it is opened");
  await page.getByRole("button", { name: "Пауза", exact: true }).click();
  await page.getByRole("button", { name: "К полке", exact: true }).click();

  // 6. Reading alone: no microphone, size buttons, page turns, then questions.
  await card.click();
  await modes.getByRole("button", { name: /Читаю сам/ }).click();
  await page.waitForURL(new RegExp(`/read/${bookId}/self`));
  await page.getByRole("button", { name: "Шрифт больше", exact: true }).click();
  assert.equal(await page.getByRole("button", { name: "Слушать" }).count(), 0);
  await shot("7-self");
  const pages = saved.data.pages.length;
  for (let i = 1; i < pages; i++) await page.getByRole("button", { name: "Дальше", exact: true }).click();
  await page.getByRole("button", { name: "К вопросам", exact: true }).click();
  const questions = page.getByRole("dialog", { name: "Вопросы от Bookser" });
  await questions.getByText(/из \d+$/).first().waitFor();
  assert.equal(await questions.getByRole("button", { name: "Ответить голосом" }).count(), 0, "no microphone in «Читаю сам»");
  await shot("8-questions");
  for (let turn = 0; turn < 80; turn++) {
    const finish = questions.getByRole("button", { name: "Завершить", exact: true }).last();
    if (await finish.isVisible()) { await finish.click(); break; }
    const forward = questions.getByRole("button", { name: /^(Следующий вопрос|Итог)$/ });
    if (await forward.isVisible()) { await forward.click(); continue; }
    const skip = questions.getByRole("button", { name: "Не знаю", exact: true });
    if (await skip.isVisible()) await skip.click();
    await page.waitForTimeout(150);
  }
  if (process.env.DEBUG_SHOT) await page.screenshot({ path: process.env.DEBUG_SHOT });
  await page.getByRole("heading", { name: "Книга прочитана!" }).waitFor();
  await page.getByText("Монеты Bookser даёт за чтение вслух", { exact: false }).waitFor();
  const profile = (await (await post("store", { kind: "read", path: `users/${uid}/profiles/reader` })).json()).data;
  assert.equal(profile.coins, 5, "reading alone pays no coins");

  assert.deepEqual(errors, []);
  await context.close();
  console.log(`${engine} own books: photos, review, shelf row, three modes, listening, reading alone and questions passed`);
} finally {
  await browser.close();
  await new Promise(resolve => vite.httpServer.close(resolve));
  await new Promise(resolve => app.close(resolve));
  await rm(dir, { recursive: true, force: true });
}
