#!/usr/bin/env node
// App Store screenshots from the real app (the local-data build behind the fixture server of
// test/fixtures/localApp.mjs, dark campfire shell): home with Bookser at the campfire, the reader with
// a page picture and the highlighted word, Market tales, add my book, listen mode, parent rewards.
//
//   npm run ios:sync            (or any VITE_BOOKSER_LOCAL_DATA=1 build in dist/)
//   CHROME=/usr/bin/google-chrome node scripts/appstore-screens.mjs [out-dir] [ru,en]
//
// Sizes: iPhone 6.9" 1320x2868, iPhone 6.5" 1284x2778 (both @3x), iPad 13" 2064x2752 (@2x), portrait.
import { mkdir, rename } from "node:fs/promises";
import { join } from "node:path";
import { start, base } from "../test/fixtures/localApp.mjs";

const outDir = process.argv[2] || "docs/appstore/screenshots/2.1.0";
const languages = (process.argv[3] || "ru").split(",");
const devices = [
  { name: "iphone-6.9", width: 440, height: 956, scale: 3, touch: true },
  { name: "iphone-6.5", width: 428, height: 926, scale: 3, touch: true },
  { name: "ipad-13", width: 1032, height: 1376, scale: 2, touch: true },
];
const now = Date.now() - 60000;
const reward = (id, title, emoji, price) => ({ kind: "set", path: `users/ux-fixture/rewards/${id}`, data: { title, emoji, price, active: true, createdAt: now } });
const rewards = {
  ru: [reward("r1", "Мороженое", "🍦", 30), reward("r2", "Поход в парк", "🌳", 60), reward("r3", "Мультфильм вечером", "🎬", 40), reward("r4", "Новая книга", "📗", 120)],
  en: [reward("r1", "Ice cream", "🍦", 30), reward("r2", "A trip to the park", "🌳", 60), reward("r3", "A cartoon tonight", "🎬", 40), reward("r4", "A new book", "📗", 120)],
};
const libraryBook = { ru: "folk-ru-kurochka-ryaba", en: "pd-aesop-hare-tortoise-en" };

const settle = async (page, ms = 700) => { await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(ms); };

for (const language of languages) {
  const h = await start({ books: rewards[language] });
  try {
    for (const device of devices) {
      const dir = join(outDir, language, device.name);
      await mkdir(dir, { recursive: true });
      const s = await h.open({ width: device.width, height: device.height, scale: device.scale, touch: device.touch, dark: true,
        reducedMotion: "no-preference", prefs: { language, spoken: false, effects: false, warmup: false } });
      await s.context.addInitScript(() => { localStorage.setItem("bookser.onboarding", "off"); localStorage.setItem("bookser.shyrak.intro", "seen"); });
      const { page } = s;
      const shot = async (n, name) => { const file = await s.shot(`appstore-${device.name}-${n}`); await rename(file, join(dir, `${n}-${name}.png`)); console.log(language, device.name, n, name); };
      page.on("dialog", d => d.dismiss());
      await page.addLocatorHandler(page.locator(".reward-sheet"), async sheet => { await sheet.getByRole("button").last().click(); });

      // 1. Home: Bookser at the campfire.
      await page.goto(`${base}/home?profile=kid`);
      await page.locator(".sh-hud").waitFor({ timeout: 60000 });
      await settle(page, 2500);
      await shot(1, "home");

      // 2. Reader: the page picture and the word being read.
      await page.goto(`${base}/read/bookser-library-${libraryBook[language]}?profile=kid`);
      await page.locator(".karaoke-word").first().waitFor({ timeout: 60000 });
      const resume = page.locator(".room-sheet:has(.btn-ghost)").filter({ has: page.locator(".text-2xl") });
      if (await resume.waitFor({ timeout: 1000 }).then(() => true, () => false)) await resume.locator(".btn-ghost").click();
      const words = await page.locator(".karaoke-word").allTextContents();
      s.speech.transcript = words.slice(0, 4).join(" ").replace(/[.,!?«»:;]/g, "");
      const go = page.locator(".reader-go").first();
      if (await go.isVisible().catch(() => false)) await go.click();
      await page.locator(".word-current").first().waitFor({ timeout: 30000 }).catch(() => {});
      await settle(page, 1800);
      await shot(2, "reader");
      await page.goto(`${base}/home?profile=kid`);
      await page.locator(".sh-hud").waitFor();

      // 3. Market: tales.
      await page.locator(".sh-market-button").click();
      await page.locator(".sh-market[open]").waitFor();
      await page.locator("#sh-tab-tales").click();
      await settle(page, 1500);
      await shot(3, "market-tales");

      // 4. Add my book (photos of the pages, a file or text).
      await page.locator(".sh-tale-tools button").last().click();
      await page.locator(".room-sheet, [role=dialog]").last().waitFor();
      await settle(page, 1000);
      await shot(4, "add-my-book");
      await page.keyboard.press("Escape");

      // 5. Listen mode: Bookser reads the book aloud, words light up.
      await page.goto(`${base}/read/bookser-library-${libraryBook[language]}/listen?profile=kid`);
      await page.locator(".karaoke-word, [lang]").first().waitFor({ timeout: 30000 });
      const play = page.getByRole("button", { name: /^(Слушать|Listen|Тыңдау)$/ }).first();
      await settle(page, 1200);
      if (await play.isVisible().catch(() => false)) await play.click();
      await page.waitForTimeout(1400);
      await shot(5, "listen");

      // 6. Parent area behind the code: rewards the child reads for.
      await page.goto(`${base}/dashboard?profile=kid`);
      for (const digit of "2580") await page.getByRole("button", { name: digit, exact: true }).click();
      // The gate offers a recovery question and Face ID once: «Позже».
      for (let i = 0; i < 3; i++) {
        const later = page.getByRole("button", { name: /^(Позже|Не сейчас|Later|Not now|Кейін|Қазір емес)$/ });
        if (!await later.first().waitFor({ timeout: 2500 }).then(() => true, () => false)) break;
        await later.first().click();
      }
      await page.locator("text=/Мороженое|Ice cream/").first().waitFor({ timeout: 30000 });
      await page.locator("text=/Мороженое|Ice cream/").first().scrollIntoViewIfNeeded();
      await page.evaluate(() => window.scrollBy(0, -240));
      await settle(page, 1200);
      await shot(6, "parent-rewards");

      if (s.errors.length) console.log("page errors:", s.errors.slice(0, 5));
      await s.context.close();
    }
  } finally { await h.stop(); }
}
process.exit(0);
