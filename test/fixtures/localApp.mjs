// A local Bookser for browser checks: the built app (local-data build) behind vite preview, the
// fixture data server and a mocked speech API, so screens can be driven into real states.
// Used by test/layout.browser.mjs and scripts/ui-spacing-screens.mjs. Chrome: CHROME=/path, else
// Playwright's own build; `engine` "webkit" uses Playwright's WebKit.
import { createHash } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm, readFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, webkit } from "playwright-core";
import { preview } from "vite";
import { createApp } from "../../server/app.mjs";
import { createStore, openDatabase, RequestError } from "../../server/store.mjs";

const here = dirname(fileURLToPath(import.meta.url));
export const out = join(here, "../../test-results");
const port = Number(process.env.UX_PORT || 4311);
export const base = `http://127.0.0.1:${port}`;
const uid = "ux-fixture";
// The same text as the library book «Огонёк и мальчик» (seed/books.full.json, original-ru-ogonek), so
// screenshots match the shelf. The fixture id stays books/ru-tale.
export const pagesRu = [
  "Жил-был в степи маленький огонёк Буксер. Каждое утро он светил путникам на дороге.",
  "Однажды пришёл мальчик Алдар. Он спросил дорогу к далёкому роднику. Огонёк обрадовался и запрыгал по камням.",
  "Они долго шли по степи. Алдар пел песни. Буксер тихо потрескивал в такт.",
  "Друзья считали облака: одно, два, три. Одно было похоже на верблюда, другое на зайца. Алдар смеялся.",
  "К вечеру впереди заблестела вода. Это был родник под старым деревом. Алдар напился и сказал огоньку спасибо.",
  "Домой они шли под звёздами. Буксер светил на тропинку, и Алдар не боялся. С тех пор они лучшие друзья.",
];
export const pagesKk = ["Балалар аулада ұзақ ойнады. Күн көрінді. Құстар ән салды, жел ақырын соқты.", "Балалар үйге қайтты. Олар шай ішті."];

export async function start({ books, withOlderReader = false, engine = "chromium" } = {}) {
  const dir = await mkdtemp(join(tmpdir(), "bookser-ux-"));
  const file = join(dir, "records.sqlite");
  const db = openDatabase(file);
  const now = Date.now() - 10000;
  const mk = (title, language, pages) => ({ title, language, ownerId: uid, isCustom: true, pages, band: "6-7", ageMin: 6, ageMax: 7,
    totalWords: pages.join(" ").split(/\s+/).length, estimatedMinutes: 1, level: "custom", coverEmoji: "📚", coverUrl: null, createdAt: now });
  const writes = [
    { kind: "set", path: `users/${uid}`, data: { parentPinHash: createHash("sha256").update(`bookser:${uid}:2580`).digest("hex") } },
    { kind: "set", path: `users/${uid}/profiles/kid`, data: { name: "Айша", age: 7, defaultLanguage: "ru", avatar: "🦊", coins: 12,
      totalWords: 0, totalMs: 0, booksCompleted: 0, createdAt: now } },
    { kind: "set", path: "books/ru-tale", data: mk("Огонёк и мальчик", "ru", pagesRu) },
    { kind: "set", path: "books/kk-tale", data: mk("Балалар", "kk", pagesKk) },
    { kind: "set", path: "books/ru-saved", data: mk("Сохранённая сказка", "ru", pagesRu) },
    { kind: "set", path: `users/${uid}/profiles/kid/openBooks/ru-saved`, data: { sessionId: "saved" } },
    { kind: "set", path: `users/${uid}/profiles/kid/sessions/saved`, data: { bookId: "ru-saved", bookTitle: "Сохранённая сказка", language: "ru",
      currentPage: 0, currentWordIndex: 9, wordsRead: 9, durationMs: 42000, wpm: 16, completed: false, updatedAt: now, startedAt: now, pageCount: pagesRu.length, positionPct: 12 } },
    ...(books || []),
  ];
  if (withOlderReader) {
    writes.push({ kind: "set", path: "users/" + uid + "/profiles/ten", data: {
      name: "Марат", age: 10, defaultLanguage: "ru", avatar: "🦁", coins: 12,
      totalWords: 0, totalMs: 0, booksCompleted: 0, createdAt: now,
    } });
    writes.push({ kind: "set", path: "books/ru-long", data: mk("Длинная сказка", "ru", Array(8).fill(pagesRu.join(" "))) });
  }
  createStore(db).commit(uid, [], writes);
  db.close();
  const app = createApp({ file, origin: base, verifyIdentity: async (token, googleOnly) => {
    if (token === "fixture-guest" && !googleOnly) return { uid, isAnonymous: true };
    throw new RequestError(401, "unauthenticated");
  } });
  app.listen(0, "127.0.0.1");
  await once(app, "listening");
  const vite = await preview({ logLevel: "error", build: { outDir: process.env.UX_DIST || "dist" }, preview: { port, strictPort: true, host: "127.0.0.1",
    proxy: { "/api/bookser": `http://127.0.0.1:${app.address().port}` } } });
  const browser = engine === "webkit" ? await webkit.launch() : await chromium.launch({ executablePath: process.env.CHROME || undefined,
    args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--autoplay-policy=no-user-gesture-required"] });
  const sample = await readFile(join(here, "../../src/assets/guide/ru-praise.mp3"));
  async function open({ width = 390, height = 844, dark = false, reducedMotion = "reduce", prefs, touch = true, scale = 2, video } = {}) {
    const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: scale, isMobile: touch, hasTouch: touch,
      ...(video ? { recordVideo: { dir: video, size: { width, height } } } : {}),
      locale: "ru-RU", colorScheme: dark ? "dark" : "light", reducedMotion,
      // WebKit has no microphone permission to grant.
      permissions: engine === "webkit" ? [] : ["microphone"] });
    await context.addInitScript(({ prefs, dark }) => {
      if (prefs) localStorage.setItem("bookser.guide.preferences", JSON.stringify(prefs));
      localStorage.setItem("bookser.theme", dark ? "dark" : "light");
      localStorage.setItem("theme", dark ? "dark" : "light");
    }, { prefs, dark });
    const post = (route, data) => context.request.post(base + "/api/bookser/" + route, { headers: { Origin: base }, data });
    const login = await post("auth/exchange", { token: "fixture-guest" });
    if (login.status() !== 200) throw new Error("login " + login.status());
    const speech = { transcript: "", narrated: [], windows: 0, speakDelay: 0 };
    const headers = { "Access-Control-Allow-Origin": base, "Access-Control-Allow-Headers": "authorization,content-type", "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Credentials": "true" };
    await context.route("https://bookser.airl.kz/api/speech/speak", async route => {
      if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
      speech.narrated.push(route.request().postDataJSON());
      if (speech.speakDelay) await new Promise(r => setTimeout(r, speech.speakDelay));
      return route.fulfill({ body: sample, contentType: "audio/mpeg", headers });
    });
    await context.route("https://bookser.airl.kz/api/speech/reading", async route => {
      if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
      speech.windows++;
      const words = speech.transcript.split(" ").filter(Boolean);
      const tokens = words.flatMap((w, i) => i ? [" ", w] : [w]);
      return route.fulfill({ json: { text: words.join(" "), tokens, timestamps: tokens.map((_, i) => 0.15 + 0.28 * i) }, headers }).catch(() => {});
    });
    await context.route("https://bookser.airl.kz/api/speech/**", async route => {
      // Later routes run first in Playwright: hand speak/reading back to their own handlers.
      if (/\/api\/speech\/(speak|reading)$/.test(route.request().url())) return route.fallback();
      if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
      return route.fulfill({ status: 503, json: { code: "unavailable" }, headers });
    });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    page.on("console", m => { if (m.type() === "error") errors.push(m.text().slice(0, 300)); });
    const shot = async (name, opts = {}) => {
      await mkdir(out, { recursive: true });
      await page.screenshot({ path: join(out, name + ".png"), animations: "disabled", ...opts });
      return join(out, name + ".png");
    };
    return { context, page, speech, errors, shot, post };
  }
  async function stop() {
    await browser.close();
    vite.httpServer.closeAllConnections();
    app.closeAllConnections();
    await Promise.all([new Promise(r => vite.httpServer.close(r)), new Promise(r => app.close(r))]);
    await rm(dir, { recursive: true, force: true });
  }
  return { open, stop, browser };
}

export const WARMUP = /^(Разминка: трудные слова|Жаттығу: қиын сөздер|Warm-up: tricky words)$/;
export const READ_BOOK = /^(Читать книгу|Кітапты оқу|Read the book)$/;
/** Contrast ratio between two CSS colours as computed in the page. */
export function contrastOf(page, selector, bgSelector) {
  return page.evaluate(({ selector, bgSelector }) => {
    const parse = value => {
      const c = document.createElement("canvas"); c.width = c.height = 1;
      const g = c.getContext("2d"); g.fillStyle = value; g.fillRect(0, 0, 1, 1);
      return [...g.getImageData(0, 0, 1, 1).data].slice(0, 3);
    };
    const lum = ([r, g, b]) => { const f = v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }; return .2126 * f(r) + .7152 * f(g) + .0722 * f(b); };
    const el = document.querySelector(selector);
    const bg = document.querySelector(bgSelector);
    if (!el || !bg) return null;
    const fg = parse(getComputedStyle(el).color), back = parse(getComputedStyle(bg).backgroundColor);
    const [a, b] = [lum(fg), lum(back)].sort((x, y) => y - x);
    return { color: getComputedStyle(el).color, background: getComputedStyle(bg).backgroundColor, ratio: Math.round((a + .05) / (b + .05) * 100) / 100 };
  }, { selector, bgSelector });
}
