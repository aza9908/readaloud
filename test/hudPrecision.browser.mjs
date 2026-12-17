// HUD precision guard (owner, 2026-12-18: «всё съехало», «не видно монет сколько», «знаки закрывают текст сказки»).
// Home and the reader across phones, landscape phones, tablets and desktop, RU/KK/EN × night/day, with three
// profiles (a short rank and 3-digit coins; the longest rank; 6-digit coins and a 4-digit XP), the reading text at
// its largest size, a page picture and a page of very long words. Fails on test/hudChecks.mjs findings:
// badge pieces off their designed places, cut or misplaced HUD text, HUD outside the screen or overlapping,
// reading text under a control or past its column, HUD labels under 4.5:1 against the art beneath them.
// After the local-data build: node test/hudPrecision.browser.mjs   (SIZES=390x844,… to narrow)
import { start, base } from "./fixtures/localApp.mjs";
import { hudIssues, textIssues, contrastIssues } from "./hudChecks.mjs";

const sizes = (process.env.SIZES || "320x568,390x844,430x932,568x320,844x390,932x430,820x1180,1024x768,1116x805,1180x820,1440x900").split(",").map(s => s.split("x").map(Number));
const now = Date.now() - 10000;
const uid = "ux-fixture";
const profile = (id, name, coins, totalWords) => ({ kind: "set", path: `users/${uid}/profiles/${id}`, data: { name, age: 9, defaultLanguage: "ru", avatar: "🦊", coins,
  totalWords, totalMs: 0, booksCompleted: 0, createdAt: now } });
// XP: level 6 «Костёр / Campfire» at 360 XP; level 70 at 49 000 XP gives a 4-digit «1240 / 1410».
const profiles = [["kid", null], ["camp", profile("camp", "Марат", 866, 1800)], ["rich", profile("rich", "Дана", 123456, 5 * 50230)]];
const longWords = { ru: "Достопримечательность высокопревосходительство человеконенавистничество благоприобретение",
  kk: "Қазақстандықтардың ұйымдастырушылығымен жауапкершіліктерімізден",
  en: "Incomprehensibilities counterrevolutionaries uncharacteristically internationalisation" };
const mk = (title, language, pages) => ({ title, language, ownerId: uid, isCustom: true, pages, band: "8-9", ageMin: 8, ageMax: 9,
  totalWords: pages.join(" ").split(/\s+/).length, estimatedMinutes: 1, level: "custom", coverEmoji: "📚", coverUrl: null, createdAt: now });
const books = Object.entries(longWords).map(([lang, text]) => ({ kind: "set", path: `books/long-${lang}`, data: mk("Long " + lang, lang, [text + " " + text, text]) }));
const picture = { ru: "folk-ru-zhirenshe-karashash", kk: "folk-kk-zhirenshe-qarashash", en: "pd-aesop-hare-tortoise-en" };
const HUD_TEXT = ".sh-lv-rank .sh-lv-text, .sh-lv-xp .sh-lv-text, .sh-lv-num, .sh-coin-count, .sh-stat small, .sh-stat b, .sh-scroll-label, .sh-more-toggle:not(.sh-market-art), .sh-market-button:not(.sh-market-art)";

const h = await start({ books: [...profiles.filter(([, w]) => w).map(([, w]) => w), ...books] });
const bad = [];
const report = (tag, list) => { console.log(tag, list.length ? "✗ " + list.join(" | ") : "ok"); if (list.length) bad.push([tag, list]); };
const flat = o => Object.entries(o).flatMap(([k, v]) => v.map(x => `${k}: ${x}`));
let n = 0;
try {
  for (const [width, height] of sizes) for (const language of ["ru", "kk", "en"]) for (const dark of [false, true]) {
    const [pid] = profiles[n++ % profiles.length];
    const tag = `${width}x${height} ${language} ${dark ? "dark" : "light"} ${pid}`;
    const s = await h.open({ width, height, touch: width < 1000, scale: 1, prefs: { language, spoken: false, effects: false, warmup: false }, dark });
    await s.context.addInitScript(pid => {
      localStorage.setItem("bookser.onboarding", "off");
      for (const band of ["6-7", "8-9", "10-11", "12-14"]) localStorage.setItem(`bookser.type.${pid}.${band}`, "36");
    }, pid);
    const settle = async () => { await s.page.evaluate(() => document.fonts.ready); await s.page.waitForTimeout(350); };
    await s.page.goto(`${base}/home?profile=${pid}`); await s.page.locator(".sh-hud .sh-level").waitFor({ timeout: 60000 }); await settle();
    report(`${tag} home`, [...flat(await hudIssues(s.page)), ...(await contrastIssues(s.page, HUD_TEXT)).map(x => "contrast: " + x)]);
    for (const book of [`bookser-library-${picture[language]}`, `long-${language}`]) {
      await s.page.goto(`${base}/read/${book}?profile=${pid}`);
      await s.page.locator(".sh-reader-frame .karaoke-word").first().waitFor({ timeout: 60000 });
      const resume = s.page.locator(".room-sheet:has(.btn-ghost)").filter({ has: s.page.locator(".text-2xl") });
      if (await resume.waitFor({ timeout: 800 }).then(() => true, () => false)) await resume.locator(".btn-ghost").click();
      await settle();
      const text = await textIssues(s.page);
      const contrast = await contrastIssues(s.page, `${HUD_TEXT}, .sh-reader-page .karaoke-word, .sh-reader-caption .sh-caption, .sh-mic-hint`, { limit: 60, clip: ".sh-reader-page",
        covers: ".sh-reader-dock, .sh-reader-hud :is(.sh-back, .sh-level, .sh-stats, .sh-coin-medallion, .sh-market-button, .sh-round), .sh-reader-dock .sh-reader-guide, .sh-reader-dock .sh-reader-actions > *, .sh-reader-dock .sh-reader-status > *, .sh-edge" });
      report(`${tag} reader ${book}`, [...flat(await hudIssues(s.page)), ...text.map(x => "text: " + x), ...contrast.map(x => "contrast: " + x)]);
    }
    // «Читаю сам» and «Слушаю Bookser»: the reader's layout contract (owner, 2026-12-18: the text lay across the
    // picture): no text on the picture, nothing over the text, every label readable.
    for (const mode of ["self", "listen"]) {
      await s.page.goto(`${base}/read/bookser-library-${picture[language]}/${mode}?profile=${pid}`);
      await s.page.locator(".mode-text .karaoke-word").first().waitFor({ timeout: 60000 }); await settle();
      const text = await textIssues(s.page, { words: ".mode-text .karaoke-word", column: ".mode-page", controls: ".mode-top > *, .mode-controls > *" });
      const contrast = await contrastIssues(s.page, ".mode-text .karaoke-word, .mode-title h1, .mode-kicker, .mode-count, .mode-controls button", { limit: 60, clip: ".mode-page", covers: ".mode-controls" });
      report(`${tag} ${mode}`, [...text.map(x => "text: " + x), ...contrast.map(x => "contrast: " + x)]);
    }
    await s.context.close();
  }
} finally { await h.stop(); }
console.log(bad.length ? `${bad.length} screens fail` : "OK");
if (bad.length) process.exit(1);
