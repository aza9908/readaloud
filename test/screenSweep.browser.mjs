// Overlap sweep (owner, 2026-12-18: «исправляй такие моменты: сдвиги, знаки закрывают текст сказки и т. д.»):
// every child screen of the campfire shell, RU/KK/EN × night/day, phone, phone on its side, tablet and desktop.
// On each: no text drawn under another element or off the screen (test/hudChecks.mjs coveredText), no sideways
// scroll, and the layout checks of test/designChecks.mjs for rows / columns / cut labels.
// After the local-data build: node test/screenSweep.browser.mjs   (SIZES=… to narrow)
import { start, base } from "./fixtures/localApp.mjs";
import { coveredText } from "./hudChecks.mjs";
import { designIssues, designFailures } from "./designChecks.mjs";

const sizes = (process.env.SIZES || "320x568,390x844,844x390,820x1180,1180x820,1440x900").split(",").map(s => s.split("x").map(Number));
const h = await start({});
const bad = [];
const report = (tag, list) => { console.log(tag, list.length ? "✗ " + list.join(" | ") : "ok"); if (list.length) bad.push([tag, list]); };
const check = async (page, tag, root) => {
  await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(400);
  const issues = await designIssues(page, root ? { root } : {});
  // Home's bottom row stands on one bottom line by design (the scan button and the quest scroll have different heights).
  issues.rows = issues.rows.filter(x => !/sh-scan/.test(x));
  report(tag, [...(await coveredText(page, root ? { scope: root } : {})).map(x => "covered: " + x), ...designFailures(issues, ["rows", "columns", "overflow"])]);
};
try {
  for (const [width, height] of sizes) for (const language of ["ru", "kk", "en"]) for (const dark of [false, true]) {
    const tag = `${width}x${height} ${language} ${dark ? "dark" : "light"}`;
    const s = await h.open({ width, height, touch: width < 1000, scale: 1, prefs: { language, spoken: false, effects: false, warmup: false }, dark });
    await s.context.addInitScript(() => localStorage.setItem("bookser.onboarding", "off"));
    const { page } = s;
    await page.addLocatorHandler(page.locator(".reward-sheet"), async sheet => { await sheet.locator("button").last().click(); });
    await page.goto(`${base}/home?profile=kid`); await page.locator(".sh-hud").waitFor({ timeout: 60000 });
    await check(page, `${tag} home`);
    // Quest, Market tabs, talk: opened from home.
    if (await page.locator(".shyrak-home .sh-scroll").count()) {
      await page.locator(".shyrak-home .sh-scroll").first().click();
      if (await page.locator(".sh-panel[open]").waitFor({ timeout: 5000 }).then(() => true, () => false)) { await check(page, `${tag} quest`, ".sh-panel[open]"); await page.keyboard.press("Escape"); await page.waitForTimeout(300); }
    }
    await page.locator(".sh-market-button").first().click();
    if (await page.locator(".sh-market[open]").waitFor({ timeout: 5000 }).then(() => true, () => false)) {
      for (const tab of [0, 1, 2]) { await page.locator(".sh-market .sh-tabs [role=tab]").nth(tab).click(); await check(page, `${tag} market ${tab}`, ".sh-market"); }
      await page.keyboard.press("Escape"); await page.waitForTimeout(300);
    }
    await page.goto(base + "/profiles");
    await page.locator(".profile-shell .world-bar").waitFor();
    const signOut = page.locator(".world-bar .bar-actions > .bar-link");
    if (await signOut.count()) {
      const fits = await signOut.evaluate(el => {
        const label = document.createRange();
        label.selectNodeContents(el.lastChild);
        return label.getClientRects().length === 1 && el.getBoundingClientRect().right <= innerWidth;
      });
      report(tag + " profile action", fits ? [] : ["wrapped or clipped sign out"]);
    }
    for (const path of ["/library", "/heroes", "/progress"]) {
      await page.goto(`${base}${path}?profile=kid`); await page.waitForTimeout(1500);
      await check(page, `${tag} ${path.slice(1)}`);
      if (path === "/library") {
        const lines = await page.locator("#library-title").evaluate(h1 =>
          Math.round(h1.offsetHeight / parseFloat(getComputedStyle(h1).lineHeight)));
        report(tag + " shelf", lines === 1 ? [] : ["wrapped shelf heading"]);
      }
    }
    // The reader's «Ещё» menu, open.
    await page.goto(`${base}/read/ru-tale?profile=kid`); await page.locator(".sh-reader-frame .karaoke-word").first().waitFor({ timeout: 60000 });
    const resume = page.locator(".room-sheet:has(.btn-ghost)").filter({ has: page.locator(".text-2xl") });
    if (await resume.waitFor({ timeout: 800 }).then(() => true, () => false)) await resume.locator(".btn-ghost").click();
    await check(page, `${tag} reader`);
    await page.locator(".sh-more-toggle").click(); await page.waitForTimeout(300);
    await check(page, `${tag} reader more`, "#sh-more-menu");
    // Talk with Shyraq, from home.
    await page.goto(`${base}/home?profile=kid`); await page.locator(".sh-hud").waitFor({ timeout: 60000 });
    const talk = page.locator('.sh-round[data-icon="talk"]').first();
    // Talk is a mode of home: the same screen with Shyraq's conversation instead of the book.
    if (await talk.count()) { await talk.click(); await page.waitForTimeout(800); await check(page, `${tag} talk`); }
    // «Читаю сам» to its end: Shyraq's questions.
    await page.goto(`${base}/read/ru-tale/self?profile=kid`); await page.locator(".mode-text .karaoke-word").first().waitFor({ timeout: 60000 });
    for (let i = 0; i < 8 && !await page.locator("[role=dialog]").count(); i++) { await page.locator(".mode-next").click(); await page.waitForTimeout(250); }
    if (await page.locator("[role=dialog]").waitFor({ timeout: 5000 }).then(() => true, () => false)) await check(page, `${tag} questions`, "[role=dialog]");
    await s.context.close();
    // Warm-up of tricky words, opened by itself before a book that has them.
    const w = await h.open({ width, height, touch: width < 1000, scale: 1, prefs: { language, spoken: false, effects: false, warmup: true }, dark });
    await w.context.addInitScript(() => localStorage.setItem("bookser.onboarding", "off"));
    const book = { ru: "pd-krylov-basni-ru", kk: "original-kk-shyraq", en: "pd-wilde-rocket-en" }[language];
    await w.page.goto(`${base}/read/bookser-library-${book}?profile=kid`);
    await w.page.locator(".tricky-word").waitFor({ timeout: 15000 });
    await check(w.page, `${tag} warm-up`, ".tricky-sheet");
    // Check every card the child was offered, including words joined by a hyphen.
    const clipped = [];
    for (const dot of await w.page.locator(".tricky-dots button").all()) {
      await dot.click();
      const word = await dot.getAttribute("aria-label");
      const fits = await w.page.locator(".tricky-card").evaluate((card, expected) => {
        if (card.querySelector(".tricky-word .practice-line")?.textContent !== expected) return false;
        return [...card.querySelectorAll(".practice-line")].every(line =>
          line.parentElement.scrollWidth <= line.parentElement.clientWidth + 1 &&
          line.offsetHeight <= 2 * parseFloat(getComputedStyle(line).fontSize));
      }, word);
      if (!fits) clipped.push(word);
    }
    report(`${tag} warm-up words`, clipped);
    await w.context.close();
  }
} finally { await Promise.race([h.stop(), new Promise(r => setTimeout(r, 5000))]); }
console.log(bad.length ? `${bad.length} screens fail` : "OK");
process.exit(bad.length ? 1 : 0);
