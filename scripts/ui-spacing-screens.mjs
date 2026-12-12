// Spacing and overlap sweep: every child and parent screen and every reader state, in RU, KK and EN,
// at 360×740, 390×844, 430×932, 768×1024 and 1440×900. Each screen is screenshotted and checked with
// test/layoutChecks.mjs (covered controls, tight reader controls, callouts on the landing mockup;
// small targets and clipped labels are listed for review). Exit code 1 when a failing issue is found.
// Usage: VITE_KAZAKH_ASR=1 VITE_BOOKSER_LOCAL_DATA=1 npx vite build && CHROME=/usr/bin/google-chrome node scripts/ui-spacing-screens.mjs before|after [outDir]
//   ONLY=landing,reader-idle  LANGS=ru  SIZES=360x740  limit the sweep.
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { start, base, pagesRu, pagesKk } from "../test/fixtures/localApp.mjs";
import { layoutIssues, failures } from "../test/layoutChecks.mjs";

const tag = process.argv[2] || "after";
const out = join(process.argv[3] || join(process.cwd(), "test-results/ui-spacing"), tag);
await mkdir(out, { recursive: true });
const only = (process.env.ONLY || "").split(",").filter(Boolean);
const want = name => !only.length || only.includes(name);
const langs = (process.env.LANGS || "ru,kk,en").split(",");
const sizes = (process.env.SIZES || "360x740,390x844,430x932,768x1024,1440x900").split(",").map(s => s.split("x").map(Number));

const now = Date.now() - 5000;
const uid = "ux-fixture";
const kid = `users/${uid}/profiles/kid`;
const pagesEn = [
  "Once upon a time a little flame called Shyraq lived on the wide steppe. Every morning he woke up before everyone else and lit the road for travellers. One day a boy named Aldar asked him to show the path to a faraway spring. The little flame was happy to have a new friend and hopped over the stones.",
  "By the spring grew an old tree. Birds sat on its branches and told each other the news of the steppe.",
  "They came home together. From that day the boy and the flame were best friends.",
];
const day = offset => { const d = new Date(Date.now() - offset * 86400000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const tale = (id, title, language, pages) => ({ kind: "set", path: `books/${id}`, data: {
  title, language, ownerId: uid, isCustom: true, pages, band: "6-7", ageMin: 6, ageMax: 7,
  totalWords: pages.join(" ").split(/\s+/).length, estimatedMinutes: 2, level: "easy", coverEmoji: "📖", coverUrl: null, createdAt: now } });
const done = (id, bookId, title, daysAgo, words) => ({ kind: "set", path: `${kid}/sessions/${id}`, data: {
  bookId, bookTitle: title, language: "ru", currentPage: 2, currentWordIndex: words, wordsRead: words, durationMs: words * 1800, wpm: 33,
  completed: true, updatedAt: now - daysAgo * 86400000, startedAt: now - daysAgo * 86400000 - 90000, pageCount: 3,
  days: { [day(daysAgo)]: { words, ms: words * 1800 } } } });
const readerTales = { ru: "ru-tale", kk: "kk-tale", en: "en-tale" };
const h = await start({ books: [
  tale("en-tale", "The little flame", "en", pagesEn),
  tale("kk-long", "Шырақ пен бала", "kk", [pagesKk[0] + " " + pagesKk[1], pagesKk[1]]),
  tale("turnip", "Репка", "ru", [pagesRu[0], pagesRu[1], pagesRu[2]]),
  tale("teremok", "Теремок", "ru", [pagesRu[1], pagesRu[2]]),
  tale("rainbow", "Откуда берётся радуга", "ru", [pagesRu[0], pagesRu[2]]),
  done("s-turnip", "turnip", "Репка", 2, 120),
  done("s-teremok", "teremok", "Теремок", 1, 90),
  { kind: "update", path: kid, data: { coins: 140, streak: 3, lastReadDay: day(0), totalWords: 260, totalMs: 9 * 60000, booksCompleted: 2 } },
  { kind: "set", path: `${kid}/achievements/first_story`, data: { earnedAt: now - 2 * 86400000 } },
  { kind: "set", path: `users/${uid}/profiles/fresh`, data: { name: "Дана", age: 7, defaultLanguage: "ru", avatar: "🐻", coins: 0,
    totalWords: 0, totalMs: 0, booksCompleted: 0, createdAt: now } },
] });

const report = [];
const failed = [];
// One screen failing to reach its state is reported and the sweep goes on.
let combo = "";
async function step(label, fn) {
  try { await fn(); } catch (error) { console.log(`  ! ${label}: ${String(error.message).split("\n")[0]}`); failed.push(`${label}-${combo}: could not reach the state`); }
}
const settle = async page => { await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(500); };

async function capture(page, name, { bottom = false } = {}) {
  await settle(page);
  const shots = [];
  const positions = bottom ? ["top", "bottom"] : ["top"];
  for (const at of positions) {
    if (at === "bottom") { await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight)); await page.waitForTimeout(450); }
    const file = `${name}${at === "bottom" ? "-bottom" : ""}`;
    const issues = await layoutIssues(page);
    await page.screenshot({ path: join(out, file + ".png"), animations: "disabled" });
    report.push({ screen: file, ...issues });
    const fail = failures(issues);
    if (fail.length) failed.push(...fail.map(f => `${file}: ${f}`));
    shots.push(file);
  }
  console.log(`  ${name}${failed.some(f => f.startsWith(name)) ? "  ✗" : ""}`);
  return shots;
}

try {
  for (const [width, height] of sizes) {
    const touch = width < 1000;
    for (const language of langs) {
      const size = `${width}x${height}`;
      combo = `${language}-${size}`;
      const name = screen => `${screen}-${language}-${size}`;
      const prefs = { language, spoken: false, effects: false, warmup: false };

      if (want("landing")) await step("landing", async () => {
        const context = await h.browser.newContext({ viewport: { width, height }, deviceScaleFactor: touch ? 2 : 1, isMobile: touch, hasTouch: touch,
          locale: "ru-RU", colorScheme: "light", reducedMotion: "reduce" });
        await context.addInitScript(prefs => { localStorage.setItem("bookser.guide.preferences", JSON.stringify(prefs)); localStorage.setItem("theme", "light"); }, prefs);
        const page = await context.newPage();
        await page.goto(base);
        await page.locator(".phone-screen").waitFor({ timeout: 30000 });
        await page.locator(".phone-screen img").evaluateAll(images => Promise.all(images.map(img => img.decode())));
        await page.locator(".landing-hero").evaluate(el => el.scrollIntoView({ block: "start" }));
        await capture(page, name("landing"));
        await page.locator(".landing-phone").evaluate(el => el.scrollIntoView({ block: "center" }));
        await capture(page, name("landing-phone"));
        await context.close();
      });

      const s = await h.open({ width, height, touch, scale: touch ? 2 : 1, prefs });
      const { page, speech, context } = s;
      await context.addInitScript(() => { localStorage.setItem("bookser.onboarding", "off"); localStorage.setItem("bookser.guide.intro", "seen"); });
      page.setDefaultTimeout(30000);
      // The reward sheet greets a returning child; close it like the browser suites do.
      await page.addLocatorHandler(page.locator(".reward-sheet"), async sheet => {
        await sheet.locator("button").last().click();
      });

      // Open a reader; a saved session asks first (captured once), then the page starts over.
      async function openReader(resumeShot) {
        await page.goto(base + `/read/${readerTales[language]}?profile=kid`);
        await page.locator(".karaoke-word").first().waitFor();
        const resume = page.locator(".room-sheet:has(.btn-ghost)").filter({ has: page.locator(".text-2xl") });
        if (await resume.waitFor({ timeout: 1500 }).then(() => true, () => false)) {
          if (resumeShot) await capture(page, name("reader-resume"));
          await resume.locator(".btn-ghost").click();
          await resume.waitFor({ state: "hidden" });
        }
      }
      if (want("profiles")) await step("profiles", async () => {
        await page.goto(base + "/profiles");
        await page.locator(".reader-ticket").first().waitFor();
        await capture(page, name("profiles"), { bottom: true });
        await page.locator(".ticket-add").click();
        await page.getByRole("dialog").waitFor();
        await capture(page, name("profile-new"));
      });
      if (want("home")) await step("home", async () => {
        await page.goto(base + "/home?profile=kid");
        await page.locator(".reading-path").waitFor();
        await capture(page, name("home"), { bottom: true });
      });
      if (want("library")) await step("library", async () => {
        await page.goto(base + "/library?profile=kid");
        await page.locator("[data-book-id]").first().waitFor();
        await capture(page, name("library"), { bottom: true });
      });
      if (want("heroes")) await step("heroes", async () => {
        await page.goto(base + "/heroes?profile=kid");
        await page.locator(".shop-collection").waitFor();
        await capture(page, name("heroes"), { bottom: true });
      });
      if (want("progress")) await step("progress", async () => {
        await page.goto(base + "/progress?profile=kid");
        await page.locator(".badge-grid").waitFor();
        await capture(page, name("progress"), { bottom: true });
      });
      if (want("dashboard")) await step("dashboard", async () => {
        await page.goto(base + "/dashboard");
        // The gate speaks the app language: type the code on the digit pad, skip the optional steps.
        const pad = page.locator('[role="group"]:has(button:text-is("0"))');
        await pad.waitFor();
        for (const digit of "2580") await pad.locator(`button:text-is("${digit}")`).click();
        await page.waitForTimeout(1200);
        for (let i = 0; i < 2; i++) {
          const later = page.getByRole("dialog").locator(".btn-ghost.w-full");
          if (await later.count()) { await later.first().click(); await page.waitForTimeout(500); }
        }
        await page.locator(".report-overview, .report-shell").first().waitFor();
        await page.waitForTimeout(800);
        await capture(page, name("dashboard"), { bottom: true });
      });

      if (want("reader-idle") || want("reader")) await step("reader-idle", async () => {
        await openReader(false);
        await capture(page, name("reader-idle"), { bottom: true });
      });
      if (want("reader-talk") || want("reader")) await step("reader-talk", async () => {
        const trigger = page.locator(".shyraq-chat-trigger");
        if (await trigger.count()) {
          await trigger.click();
          await page.getByRole("dialog").first().waitFor({ timeout: 8000 }).catch(() => {});
          await page.waitForTimeout(600);
          await capture(page, name("reader-talk"));
          await page.keyboard.press("Escape");
          await page.waitForTimeout(400);
        }
      });
      if (want("reader-reading") || want("reader")) await step("reader-reading", async () => {
        await openReader(true);
        speech.transcript = "";
        await page.locator(".reader-paused > .reader-go").click();
        await page.locator(".reader-live").waitFor();
        await capture(page, name("reader-reading"), { bottom: true });
        await page.locator(".reader-pause").click().catch(() => {});
      });
      if (want("reader-done") || want("reader")) await step("reader-done", async () => {
        await openReader(false);
        speech.transcript = { ru: pagesRu, kk: pagesKk, en: pagesEn }[language][0].replace(/[.,!?]/g, "");
        await page.locator(".reader-paused > .reader-go").click();
        await page.locator('.reader-page-rewards[data-done="true"]').waitFor({ timeout: 60000 });
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
        await capture(page, name("reader-done"));
        if (want("reader-retell") || want("reader")) {
          // The next page (or the end) may open the retelling in the child's own words.
          await page.locator(".reader-paused > .reader-go").click().catch(() => {});
          const dialog = page.getByRole("dialog");
          if (await dialog.first().waitFor({ timeout: 8000 }).then(() => true, () => false)) {
            await page.waitForTimeout(600);
            await capture(page, name("reader-retell"));
          }
        }
        speech.transcript = "";
      });
      if (want("reader-warmup") || want("reader")) await step("reader-warmup", async () => {
        // The warm-up sheet, opened from its row under the big button (the same sheet Shyraq offers on entry).
        await openReader(false);
        await page.locator(".warmup-offer").click();
        await page.getByRole("dialog", { name: /^(Разминка: трудные слова|Жаттығу: қиын сөздер|Warm-up: tricky words)$/ }).waitFor();
        await page.waitForTimeout(500);
        await capture(page, name("reader-warmup"));
      });
      if (want("first-run")) await step("first-run", async () => {
        const f = await h.open({ width, height, touch, scale: touch ? 2 : 1, prefs });
        await f.context.addInitScript(() => localStorage.setItem("bookser.guide.intro", "seen"));
        await f.page.goto(base + "/profiles");
        await f.page.locator(".reader-ticket", { hasText: "Дана" }).click();
        if (await f.page.getByRole("dialog").first().waitFor({ timeout: 10000 }).then(() => true, () => false)) {
          await f.page.waitForTimeout(700);
          await capture(f.page, name("first-run"));
        }
        await f.context.close();
      });
      const errors = s.errors.filter(e => !/Failed to load resource|speech/.test(e));
      if (errors.length) console.log("  errors", errors.slice(0, 3));
      await context.close();
    }
  }
} finally {
  await h.stop();
}

await writeFile(join(out, "report.json"), JSON.stringify(report, null, 1));
const tally = key => report.reduce((n, r) => n + r[key].length, 0);
console.log(`screens ${report.length}; covered ${tally("covered")}, tight ${tally("tight")}, callouts ${tally("callouts")}, small ${tally("small")}, clipped ${tally("clipped")}, stacked ${tally("stacked")}`);
if (failed.length) {
  console.log([...new Set(failed)].slice(0, 80).join("\n"));
  process.exitCode = 1;
}
