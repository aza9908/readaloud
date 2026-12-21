// «Своя сказка» end to end on the VPS build with Gemini mocked: parent code, paste with language
// detection, DOCX, Wikisource, pages by band, inline edit, proofreading, painted covers, saving,
// the unsafe-text block. Run after `VITE_KAZAKH_ASR=1 VITE_BOOKSER_LOCAL_DATA=1 npx vite build`:
//   node test/ownTale.browser.mjs [chromium|webkit]       SCREENS=screens saves 390×844 screenshots.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { strToU8, zipSync } from "fflate";
import { chromium, webkit, devices } from "playwright-core";
import { preview } from "vite";
import { createApp } from "../server/app.mjs";
import { booksService } from "../server/books.mjs";
import { createStore, openDatabase, RequestError } from "../server/store.mjs";
import { passParentGate, PARENT_CODE } from "./parentCode.browser.mjs";

const engine = process.argv[2] ?? "chromium";
const shots = process.env.SCREENS;
const base = "http://127.0.0.1:4173";
const uid = "own-tale-family";
const profile = `users/${uid}/profiles/reader`;
const dir = await mkdtemp(join(tmpdir(), "bookser-own-tale-"));
const file = join(dir, "records.sqlite");
const db = openDatabase(file);
createStore(db).commit(uid, [], [
  { kind: "set", path: `users/${uid}`, data: { parentPinHash: createHash("sha256").update(`bookser:${uid}:2580`).digest("hex") } },
  { kind: "set", path: profile, data: { name: "Айша", age: 6, defaultLanguage: "ru", avatar: "🦊", coins: 0, totalWords: 0, totalMs: 0, booksCompleted: 0, createdAt: Date.now() } },
]);
db.close();

// Gemini, mocked: two corrections for the tale below, and the app's own art as "painted" covers.
const art = await Promise.all(["src/assets/reading-pages/foxhare-2.webp", "src/assets/worlds/turnip-garden-720.webp", "src/assets/reading-pages/kolobok-1.webp"]
  .map(async path => (await readFile(path)).toString("base64")));
let painted = 0;
const asked = [];
const gemini = async (url, init) => {
  const body = JSON.parse(init.body);
  asked.push(url.match(/models\/([^:]+)/)[1]);
  if (body.generationConfig.responseModalities) {
    await new Promise(resolve => setTimeout(resolve, 400));
    const data = art[painted++ % art.length];
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ inlineData: { mimeType: "image/webp", data } }] } }] }));
  }
  const changes = [
    { original: "жили были", corrected: "жили-были", kind: "punctuation" },
    { original: "хитрая лиса", corrected: "хитрая лиса", kind: "spelling" },
    { original: "избушку лубяную", corrected: "избушку лубяную", kind: "spelling" },
    { original: "растаяла", corrected: "растаяла", kind: "spelling" },
    { original: "пашёл зайчик", corrected: "пошёл зайчик", kind: "spelling" },
    { original: "весна красна", corrected: "весна-красна", kind: "punctuation" },
  ];
  return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ changes }) }] } }] }));
};

const app = createApp({ file, origin: base, books: booksService({ apiKey: "test-key", fetcher: gemini }), verifyIdentity: async (token) => {
  if (token === "fixture-guest") return { uid, isAnonymous: true };
  throw new RequestError(401, "unauthenticated");
} });
app.listen(0, "127.0.0.1");
await once(app, "listening");
const vite = await preview({ preview: { port: 4173, strictPort: true, host: "127.0.0.1", proxy: { "/api/bookser": `http://127.0.0.1:${app.address().port}` } } });
const browser = engine === "webkit" ? await webkit.launch() : await chromium.launch({ executablePath: process.env.CHROME || undefined });

const TALE = `ЗАЮШКИНА ИЗБУШКА
В лесу жили были лиса да заяц. У лисицы была избушка ледяная, а у зайчика лубяная. Пришла весна красна, у лисицы избушка растаяла, а у зайчика стоит по-старому.
- 7 -
ЗАЮШКИНА ИЗБУШКА
Вот лиса и попросилась у зайчика погреться, да зайчика-то и выгнала. Идёт дорогой зайчик да плачет. Ему навстречу собаки.
- Тяф, тяф, тяф! Про что, зайчик, плачешь?
- Как мне не плакать? Была у меня избушка лубяная, а у лисы ледяная. Попросилась она ко мне, да меня и выгнала.
- 8 -
ЗАЮШКИНА ИЗБУШКА
Пошли собаки, да испугались лисы и убежали. Снова пашёл зайчик по дороге и плачет. Ему навстречу петух с косой.
- Петух , петух, помоги мне! Петух подошёл к избушке и запел: "Ку-ка-ре-ку! Иду на пятах, несу косу на плечах!" Лиса испугалась и убежала. И стали они с зайчиком жить-поживать.`;

try {
  const context = await browser.newContext({ ...devices["iPhone 13"], defaultBrowserType: undefined, reducedMotion: "reduce", locale: "ru-RU" });
  // Init scripts also run in opaque frames (pdf/docx parsing), where localStorage throws.
  await context.addInitScript(() => { try { localStorage.setItem("bookser.onboarding", "off"); } catch {} });
  const post = (route, data) => context.request.post(base + "/api/bookser/" + route, { headers: { Origin: base }, data });
  assert.equal((await post("auth/exchange", { token: "fixture-guest" })).status(), 200);
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.stack || error.message));
  // Wikisource answers from a fixture, never from the network.
  await page.route(/wikisource\.org\/w\/api\.php/, route => {
    const url = new URL(route.request().url());
    const json = url.searchParams.get("list") === "search"
      ? { query: { search: [{ title: "Теремок (Толстой)", snippet: "Стоит в поле теремок. Бежит мимо мышка-норушка." }, { title: "Теремок (сказка)", snippet: "Русская народная сказка" }] } }
      : { query: { pages: { 1: { extract: "Стоит в поле теремок. Бежит мимо мышка-норушка. Увидела теремок, остановилась и спрашивает: «Терем-теремок! Кто в тереме живёт?» Никто не отзывается. Вошла мышка в теремок и стала в нём жить. Прискакала к терему лягушка-квакушка и спрашивает: «Терем-теремок! Кто в тереме живёт?»" } } } };
    return route.fulfill({ json });
  });
  const shot = async name => {
    if (!shots) return;
    await mkdir(shots, { recursive: true });
    await page.screenshot({ path: join(shots, `own-tale-${name}.png`) });
  };
  const sheet = page.getByRole("dialog", { name: "Добавить свою книгу" });
  const button = (name, scope = sheet) => scope.getByRole("button", { name, exact: true });
  const consent = async dialog => {
    const before = asked.length;
    await dialog.locator("details summary").click();
    assert.match(await dialog.locator("details").innerText(), /Google Gemini/);
    assert.equal(await dialog.locator("input[capture]").count(), 0);
    await dialog.locator("details button").click();
    await dialog.locator("input[capture]").waitFor({ state: "attached" });
    assert.equal(asked.length, before, "permission alone never sends material");
  };

  await page.goto(base + "/library?profile=reader");
  await page.getByRole("button", { name: "Добавить свою книгу", exact: true }).click();
  await passParentGate(page, sheet);
  await sheet.getByText("Своя сказка", { exact: true }).waitFor();
  await consent(sheet);
  await sheet.getByRole("button", { name: "Сфотографировать", exact: true }).waitFor();
  await shot("1-start");
  await button("Текст", sheet.getByRole("group", { name: "Откуда сказка" })).click();

  // 1. Paste: the language follows the letters, the copyright box is required.
  await sheet.getByLabel("Текст сказки").fill(TALE);
  await sheet.getByLabel("Название").fill("Заюшкина избушка");
  const languages = sheet.getByRole("group", { name: /Язык сказки/ });
  assert.equal(await button("Русский", languages).getAttribute("aria-pressed"), "true");
  assert.ok(await button("Дальше: страницы").isDisabled(), "the copyright box comes first");
  await sheet.getByText(/Это моя сказка или книга в общественном достоянии/).click();
  await sheet.getByText("Сказка видна только вашей семье", { exact: false }).waitFor();
  await shot("2-text");
  await button("Дальше: страницы").click();

  // 2. Pages: cleaned, split by band, band changeable, editable inline.
  const fits = sheet.locator(".tale-fits");
  await fits.waitFor();
  assert.match(await fits.textContent(), /^Подходит для (6–7|8–9|10–11|12–14) лет$/);
  const firstPage = sheet.getByLabel("Текст страницы 1");
  const first = await firstPage.inputValue();
  assert.ok(!/ЗАЮШКИНА|- 7 -/.test(first), "running heads and page numbers are gone");
  await shot("3-pages");
  const ages = sheet.getByRole("group", { name: "Для какого возраста" });
  await button(/^6–7 лет/, ages).click();
  const small = await sheet.locator(".tale-page textarea").count();
  await button(/^12–14 лет/, ages).click();
  const big = await sheet.locator(".tale-page textarea").count();
  assert.ok(small > big, `6–7 has more pages (${small}) than 12–14 (${big})`);
  await button(/^6–7 лет/, ages).click();
  await button("Следующая страница").click();
  await sheet.getByText(/^Стр\. 2 из \d+$/).waitFor();
  await button("Предыдущая страница").click();
  await firstPage.fill(first.replace("В лесу", "В густом лесу"));

  // Proofreading: exact, small corrections only; each accepted or rejected.
  await button("Проверить текст").click();
  const changes = sheet.locator(".tale-changes li");
  await changes.first().waitFor();
  assert.equal(await changes.count(), 3, "unchanged suggestions are dropped on the server");
  await changes.first().scrollIntoViewIfNeeded();
  await shot("4-proofread");
  await changes.nth(0).getByRole("button", { name: "Принять" }).click();
  await changes.nth(1).getByRole("button", { name: "Оставить как было" }).click();
  await changes.nth(2).getByRole("button", { name: "Принять" }).click();
  assert.match(await firstPage.inputValue(), /В густом лесу жили-были лиса да заяц/);
  await button("Дальше: обложка").click();

  // 3. Cover: one painted straight away, another on request, a simple one always there.
  const variants = sheet.getByRole("group", { name: "Обложка" });
  await button("Обложка 1", variants).waitFor();
  await sheet.locator('.tale-cover-stage .book-jacket[data-kind="photo"] img').evaluate(img => img.decode());
  await shot("5-cover");
  await button("Ещё вариант (2)").click();
  await button("Обложка 2", variants).waitFor();
  assert.equal(await button("Обложка 2", variants).getAttribute("aria-pressed"), "true");
  await button("Ракета").click();
  assert.equal(await button("Ракета").getAttribute("aria-pressed"), "true");
  await sheet.locator('.tale-cover-stage .book-jacket[data-art="rocket-garden"] img').evaluate(img => img.decode());
  await button("Обложка 1", variants).click();
  await sheet.locator('.tale-cover-stage .book-jacket[data-kind="photo"] img').evaluate(img => img.decode());
  await shot("6-cover-variants");
  await button("Добавить в библиотеку").click();
  await sheet.waitFor({ state: "hidden" });

  // Saved for this family only, with the band, the edits and a WebP cover.
  const books = (await (await post("store", { kind: "query", query: { path: "books" } })).json());
  const saved = books.find(row => row.data.title === "Заюшкина избушка")?.data;
  assert.ok(saved, "the tale is in the family's books");
  assert.equal(saved.ownerId, uid);
  assert.equal(saved.band, "6-7");
  assert.equal(saved.language, "ru");
  assert.match(saved.coverUrl, /^data:image\/(webp|jpeg);base64,/);
  assert.match(saved.pages[0], /^В густом лесу жили-были лиса да заяц\./);
  const all = saved.pages.join(" ");
  assert.ok(all.includes("весна-красна") && all.includes("пашёл зайчик"), "the accepted change is in, the rejected one is not");
  assert.ok(all.includes("— Петух, петух, помоги мне!"), "dialogue dashes and spaces are cleaned");
  assert.ok(saved.pages.join("\n").includes("«Ку-ка-ре-ку!"), "quotes are «ёлочки»");
  assert.deepEqual([...new Set(asked)], ["gemini-2.5-flash", "gemini-3.1-flash-lite-image"]);
  await page.locator(".book-jacket[data-kind=photo]").first().waitFor();

  // Kazakh is recognised by its letters; a DOCX file and Wikisource fill the text.
  await page.getByRole("button", { name: "Добавить свою книгу", exact: true }).click();
  await passParentGate(page, sheet);
  assert.equal(await sheet.locator("input[capture]").count(), 0, "a second book has no inherited approval");
  await button("Текст", sheet.getByRole("group", { name: "Откуда сказка" })).click();
  await sheet.getByLabel("Текст сказки").fill("Ерте, ерте, ертеде бір түлкі өмір сүріпті. Ол орманда қырғауылды көріпті. Түлкі қырғауылға жақындап, оған әдемі сөздер айтыпты. Қырғауыл ағаштың басына ұшып кетіпті.");
  assert.equal(await button("Қазақша", languages).getAttribute("aria-pressed"), "true");
  await sheet.getByText("определили по буквам", { exact: false }).waitFor();
  await languages.scrollIntoViewIfNeeded();
  await shot("7-kazakh");
  await button("Файл", sheet.getByRole("group", { name: "Откуда сказка" })).click();
  const docx = zipSync({ "word/document.xml": strToU8(`<w:document><w:body><w:p><w:r><w:t>Once upon a time a little red hen found some wheat.</w:t></w:r></w:p><w:p><w:r><w:t xml:space="preserve">"Who will help me plant it?" she asked. "Not I," said the cat. "Not I," said the dog.</w:t></w:r></w:p></w:body></w:document>`) });
  await sheet.locator('input[type="file"]').setInputFiles({ name: "The Little Red Hen.docx", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", buffer: Buffer.from(docx) });
  await sheet.getByText(/^Файл прочитан: \d+ слов/).waitFor();
  assert.equal(await button("English", languages).getAttribute("aria-pressed"), "true");
  await button("Викитека", sheet.getByRole("group", { name: "Откуда сказка" })).click();
  await sheet.getByLabel("Название сказки").fill("Теремок");
  await button("Русский", languages).click();
  await button("Найти").click();
  await sheet.getByRole("button", { name: /Теремок \(Толстой\)/ }).waitFor();
  await shot("8-wikisource");
  await sheet.getByRole("button", { name: /Теремок \(Толстой\)/ }).click();
  await sheet.getByText("Текст из Викитеки", { exact: false }).waitFor();
  assert.match(await sheet.getByLabel("Текст сказки").inputValue(), /^Стоит в поле теремок/);
  assert.equal(await sheet.getByLabel("Название").inputValue(), "Теремок");

  // Unsafe words: a polite block, nothing saved.
  await sheet.getByLabel("Текст сказки").fill("Жил-был кот. Кот сказал: блядь, опять этот дождь идёт и идёт. Кот пошёл домой и лёг спать на тёплую печку.");
  await sheet.getByLabel("Название").fill("Кот");
  // A Wikisource text ticked the box; typing another text takes the tick back.
  assert.ok(await button("Дальше: страницы").isDisabled());
  await sheet.getByText(/Это моя сказка или книга в общественном достоянии/).click();
  await button("Дальше: страницы").click();
  await sheet.getByRole("alert").filter({ hasText: "Эту сказку добавить не получится" }).waitFor();
  await shot("9-blocked");
  await page.keyboard.press("Escape");
  await sheet.waitFor({ state: "hidden" });

  assert.deepEqual(errors, []);
  await context.close();

  // The sheet in Kazakh and English: the same three steps in the parent's interface language.
  const tales = {
    kk: { text: "Ерте, ерте, ертеде бір түлкі өмір сүріпті. Ол орманда қырғауылды көріпті. Түлкі қырғауылға жақындап, оған әдемі сөздер айтыпты. Қырғауыл ағаштың басына ұшып кетіпті. Түлкі қарап тұра беріпті.",
      title: "Түлкі мен қырғауыл", textSource: "Мәтін", add: "Өз кітабымды қосу", dialog: "Өз кітабыңызды қосу", digits: "Код сандары", rights: /Бұл менің ертегім/, next: "Әрі қарай: беттер",
      fits: /балаларға лайық$/, cover: "Әрі қарай: мұқаба", first: "1-мұқаба", proof: "Мәтінді тексеру", none: "Қате табылмады." },
    en: { text: "Once upon a time a little red hen found some grains of wheat. “Who will help me plant the wheat?” she asked. “Not I,” said the cat. “Not I,” said the dog. So she planted it herself.",
      title: "The Little Red Hen", textSource: "Text", add: "Add my own book", dialog: "Add your own book", digits: "Code digits", rights: /This is my own tale/, next: "Next: pages",
      fits: /^Good for ages/, cover: "Next: cover", first: "Cover 1", proof: "Check the text", none: "No mistakes found." },
  };
  for (const [ui, copy] of Object.entries(tales)) {
    const other = await browser.newContext({ ...devices["iPhone 13"], defaultBrowserType: undefined, reducedMotion: "reduce" });
    await other.addInitScript(language => {
      try {
        localStorage.setItem("bookser.onboarding", "off");
        localStorage.setItem("bookser.guide.preferences", JSON.stringify({ language, spoken: false, effects: false, warmup: false }));
      } catch {}
    }, ui);
    assert.equal((await other.request.post(base + "/api/bookser/auth/exchange", { headers: { Origin: base }, data: { token: "fixture-guest" } })).status(), 200);
    const tab = await other.newPage();
    tab.on("pageerror", error => errors.push(error.stack || error.message));
    await tab.goto(base + "/library?profile=reader");
    await tab.getByRole("button", { name: copy.add, exact: true }).click();
    const own = tab.getByRole("dialog", { name: copy.dialog });
    const pad = tab.getByRole("group", { name: copy.digits, exact: true });
    for (const digit of PARENT_CODE) await button(digit, pad).click();
    await consent(own);
    await own.getByRole("button", { name: copy.textSource, exact: true }).click();
    await own.locator("textarea").fill(copy.text);
    await own.locator("#tale-title").fill(copy.title);
    assert.equal(await own.getByRole("button", { name: ui === "kk" ? "Қазақша" : "English", exact: true }).getAttribute("aria-pressed"), "true");
    await own.getByText(copy.rights).click();
    await own.getByRole("button", { name: copy.next, exact: true }).click();
    assert.match(await own.locator(".tale-fits").textContent(), copy.fits);
    await own.getByRole("button", { name: copy.proof, exact: true }).click();
    await own.getByText(copy.none, { exact: true }).waitFor();
    if (shots) await tab.screenshot({ path: join(shots, `own-tale-${ui}-pages.png`) });
    await own.getByRole("button", { name: copy.cover, exact: true }).click();
    await own.getByRole("button", { name: copy.first, exact: true }).waitFor();
    await own.locator('.tale-cover-stage .book-jacket[data-kind="photo"] img').evaluate(img => img.decode());
    if (shots) await tab.screenshot({ path: join(shots, `own-tale-${ui}-cover.png`) });
    await other.close();
  }
  assert.deepEqual(errors, []);
  console.log(engine, "own tale: paste, DOCX, Wikisource, pages by band, proofreading, painted covers, saving and the unsafe block passed");
} finally {
  await browser.close();
  await new Promise(resolve => vite.httpServer.close(resolve));
  await new Promise(resolve => app.close(resolve));
  await rm(dir, { recursive: true, force: true });
}
