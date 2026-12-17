// Design QA sweep (owner, 2026-12-17): every child and parent screen of the campfire shell, dark and light,
// at 390×844, 844×390, 820×1180 and 1440×900, RU everywhere and KK/EN on the screens with long labels.
// Screenshots go to <outDir>/<tag>/<screen>-<lang>-<theme>-<size>.png; the design checks of
// test/designChecks.mjs run on each and land in report.json.
// Usage: VITE_BOOKSER_LOCAL_DATA=1 npx vite build && CHROME=/usr/bin/google-chrome node scripts/design-qa-screens.mjs before|after [outDir]
//   ONLY=landing-signin,library  LANGS=ru  SIZES=390x844  THEMES=dark  limit the sweep.
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { start, base, pagesRu } from "../test/fixtures/localApp.mjs";
import { designIssues } from "../test/designChecks.mjs";

const tag = process.argv[2] || "after";
const out = join(process.argv[3] || join(process.cwd(), "test-results/design-qa"), tag);
await mkdir(out, { recursive: true });
const only = (process.env.ONLY || "").split(",").filter(Boolean);
const want = name => !only.length || only.includes(name);
const langs = (process.env.LANGS || "ru,kk,en").split(",");
const themes = (process.env.THEMES || "dark,light").split(",");
const sizes = (process.env.SIZES || "390x844,844x390,820x1180,1440x900").split(",").map(s => s.split("x").map(Number));
// Screens whose labels grow in Kazakh and English; the rest are captured in Russian only.
const MULTI = new Set(["landing-signin", "entry", "profiles", "home", "library", "market-tales", "reader-idle"]);

const now = Date.now() - 5000;
const uid = "ux-fixture";
const kid = `users/${uid}/profiles/kid`;
const tale = (id, title, language, pages) => ({ kind: "set", path: `books/${id}`, data: {
  title, language, ownerId: uid, isCustom: true, pages, band: "6-7", ageMin: 6, ageMax: 7,
  totalWords: pages.join(" ").split(/\s+/).length, estimatedMinutes: 2, level: "easy", coverEmoji: "📖", coverUrl: null, createdAt: now } });
const h = await start({ books: [
  tale("turnip", "Репка", "ru", [pagesRu[0], pagesRu[1], pagesRu[2]]),
  { kind: "update", path: kid, data: { coins: 140, streak: 3, totalWords: 260, totalMs: 9 * 60000, booksCompleted: 2 } },
] });

const report = [];
let failedSteps = 0;
async function step(label, fn) {
  try { await fn(); } catch (error) { failedSteps++; console.log(`  ! ${label}: ${String(error.message).split("\n")[0]}`); }
}
const settle = async page => { await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(450); };
async function capture(page, file, opts = {}) {
  await settle(page);
  const issues = await designIssues(page, opts).catch(error => ({ error: String(error.message) }));
  await page.screenshot({ path: join(out, file + ".png"), animations: "disabled" });
  report.push({ screen: file, ...issues });
  const n = Object.values(issues).reduce((a, v) => a + (Array.isArray(v) ? v.length : 0), 0);
  console.log(`  ${file}${n ? "  (" + n + ")" : ""}`);
}

try {
  for (const [width, height] of sizes) for (const dark of themes.map(t => t === "dark")) for (const language of langs) {
    const touch = width < 1000;
    const multi = name => want(name) && (language === "ru" || MULTI.has(name));
    const file = screen => `${screen}-${language}-${dark ? "dark" : "light"}-${width}x${height}`;
    const prefs = { language, spoken: false, effects: false, warmup: false };

    for (const step2 of ["landing-intro", "landing-signin"]) if (multi(step2)) await step(step2, async () => {
      const context = await h.browser.newContext({ viewport: { width, height }, deviceScaleFactor: touch ? 2 : 1, isMobile: touch, hasTouch: touch,
        locale: "ru-RU", colorScheme: dark ? "dark" : "light", reducedMotion: "reduce" });
      await context.addInitScript(({ prefs, dark, seen }) => {
        localStorage.setItem("bookser.guide.preferences", JSON.stringify(prefs)); localStorage.setItem("theme", dark ? "dark" : "light");
        if (seen) localStorage.setItem("bookser.guide.intro", "seen");
      }, { prefs, dark, seen: step2 === "landing-signin" });
      const page = await context.newPage();
      await page.goto(base);
      await page.locator("#start").waitFor({ timeout: 30000 });
      await page.locator("#start").evaluate(el => el.scrollIntoView({ block: "start" }));
      await capture(page, file(step2), { root: "#start" });
      await context.close();
    });

    const anyChild = ["entry", "profiles", "profile-new", "home", "market-skins", "market-tales", "market-rewards", "quest", "library", "heroes", "progress",
      "reader-idle", "reader-more", "reader-reading", "listen", "self", "dashboard", "gate"].some(multi);
    if (!anyChild) continue;
    const s = await h.open({ width, height, touch, scale: touch ? 2 : 1, prefs, dark });
    const { page, context } = s;
    await context.addInitScript(() => { localStorage.setItem("bookser.guide.intro", "seen"); localStorage.setItem("bookser.shyrak.intro", "seen"); });
    page.setDefaultTimeout(30000);
    await page.addLocatorHandler(page.locator(".reward-sheet"), async sheet => { await sheet.locator("button").last().click(); });

    if (multi("entry")) await step("entry", async () => {
      await page.goto(base + "/profiles");
      await page.locator(".sh-entry").waitFor();
      await capture(page, file("entry"));
    });
    // Everything after the entry skips it (sessionStorage), like a child who already picked «Я ребёнок».
    await context.addInitScript(() => sessionStorage.setItem("bookser.shyrak.entry", "1"));
    if (multi("profiles")) await step("profiles", async () => {
      await page.goto(base + "/profiles");
      await page.locator(".reader-ticket").first().waitFor();
      await capture(page, file("profiles"));
    });
    if (multi("profile-new")) await step("profile-new", async () => {
      await page.goto(base + "/profiles");
      await page.locator(".ticket-add").click();
      await page.getByRole("dialog").waitFor();
      await capture(page, file("profile-new"));
    });
    if (["home", "market-skins", "market-tales", "market-rewards", "quest"].some(multi)) await step("home", async () => {
      await page.goto(base + "/home?profile=kid");
      await page.locator(".sh-hud").waitFor();
      await page.waitForTimeout(600);
      if (multi("home")) await capture(page, file("home"));
      for (const [tab, name] of [[0, "market-skins"], [1, "market-tales"], [2, "market-rewards"]]) if (multi(name)) {
        await page.locator(".sh-market-button").click();
        await page.locator(".sh-market .sh-tabs [role=tab]").nth(tab).click();
        await page.waitForTimeout(500);
        await capture(page, file(name));
        await page.keyboard.press("Escape");
        await page.waitForTimeout(300);
      }
      if (multi("quest") && await page.locator(".sh-scroll").count()) {
        await page.locator(".sh-scroll").click();
        await page.waitForTimeout(500);
        await capture(page, file("quest"));
        await page.keyboard.press("Escape");
      }
    });
    if (multi("library")) await step("library", async () => {
      await page.goto(base + "/library?profile=kid");
      await page.locator("[data-book-id]").first().waitFor();
      await capture(page, file("library"));
    });
    if (multi("heroes")) await step("heroes", async () => {
      await page.goto(base + "/heroes?profile=kid");
      await page.locator(".shop-collection").waitFor();
      await capture(page, file("heroes"));
    });
    if (multi("progress")) await step("progress", async () => {
      await page.goto(base + "/progress?profile=kid");
      await page.locator(".badge-grid").waitFor();
      await capture(page, file("progress"));
    });
    if (["reader-idle", "reader-more"].some(multi)) await step("reader", async () => {
      const book = { ru: "ru-tale", kk: "kk-tale", en: "ru-tale" }[language];
      await page.goto(base + `/read/${book}?profile=kid`);
      await page.locator(".karaoke-word").first().waitFor({ timeout: 60000 });
      const resume = page.locator(".room-sheet:has(.btn-ghost)").filter({ has: page.locator(".text-2xl") });
      if (await resume.waitFor({ timeout: 1500 }).then(() => true, () => false)) await resume.locator(".btn-ghost").click();
      await page.waitForTimeout(400);
      if (multi("reader-idle")) await capture(page, file("reader-idle"));
      if (multi("reader-more") && await page.locator(".sh-more-toggle").count()) {
        await page.locator(".sh-more-toggle").click();
        await capture(page, file("reader-more"));
      }
    });
    for (const mode of ["listen", "self"]) if (multi(mode)) await step(mode, async () => {
      await page.goto(base + `/read/ru-tale/${mode}?profile=kid`);
      await page.locator(".karaoke-word, .mode-kicker").first().waitFor();
      await capture(page, file(mode));
    });
    if (["dashboard", "gate"].some(multi)) await step("dashboard", async () => {
      await page.goto(base + "/dashboard");
      const pad = page.locator('[role="group"]:has(button:text-is("0"))');
      await pad.waitFor();
      if (multi("gate")) await capture(page, file("gate"));
      for (const digit of "2580") await pad.locator(`button:text-is("${digit}")`).click();
      await page.waitForTimeout(1200);
      for (let i = 0; i < 2; i++) {
        const later = page.getByRole("dialog").locator(".btn-ghost.w-full");
        if (await later.count()) { await later.first().click(); await page.waitForTimeout(500); }
      }
      await page.locator(".report-overview, .report-shell").first().waitFor();
      if (multi("dashboard")) await capture(page, file("dashboard"));
    });
    await context.close();
  }
} finally {
  await h.stop();
}
await writeFile(join(out, "report.json"), JSON.stringify(report, null, 1));
console.log(`screens ${report.length}, steps that failed ${failedSteps}`);
