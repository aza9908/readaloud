// Coins for a read page fly to the HUD medallion (owner, 2026-12-18: «когда страница прочитана не видно анимации
// как монетки собираются»). The campfire reader had no [data-coin-target], so the flight and the burst had
// nowhere to go and were never drawn. Reads the fixture's first page with the mocked engine, then checks that the
// flying coins appear inside the screen, land on the medallion, the «+N» shows beside it and its count grows;
// with reduced motion only «+N» shows. Portrait (the HUD scrolled away: a pinned copy of the medallion takes the
// coins) and landscape, night and day.
// After the local-data build: node test/coinFlight.browser.mjs [video-dir]
import assert from "node:assert/strict";
import { start, base, pagesRu } from "./fixtures/localApp.mjs";

const videoDir = process.argv[2];
// One fresh child per case: a page pays only the first time it is read.
const cases = [[390, 844, false, "no-preference"], [1180, 820, true, "no-preference"], [844, 390, false, "no-preference"], [390, 844, true, "reduce"]];
const now = Date.now() - 10000;
const h = await start({ books: cases.map((_, i) => ({ kind: "set", path: `users/ux-fixture/profiles/coins${i}`, data: { name: "Айша", age: 7, defaultLanguage: "ru", avatar: "🦊", coins: 12,
  totalWords: 0, totalMs: 0, booksCompleted: 0, createdAt: now } })) });
const bad = [];
try {
  for (const [i, [width, height, dark, motion]] of cases.entries()) {
    const tag = `${width}x${height} ${dark ? "dark" : "light"} ${motion}`;
    if (process.env.ONLY && !tag.includes(process.env.ONLY)) continue;
    const s = await h.open({ width, height, touch: width < 1000, scale: 1, dark, reducedMotion: motion, prefs: { language: "ru", spoken: false, effects: false, warmup: false },
      video: videoDir && width === 1180 ? videoDir : undefined });
    await s.context.addInitScript(() => localStorage.setItem("bookser.onboarding", "off"));
    const { page, speech } = s;
    await page.goto(`${base}/read/ru-tale?profile=coins${i}`);
    await page.locator(".sh-reader-frame .karaoke-word").first().waitFor({ timeout: 60000 });
    const resume = page.locator(".room-sheet:has(.btn-ghost)").filter({ has: page.locator(".text-2xl") });
    if (await resume.waitFor({ timeout: 1500 }).then(() => true, () => false)) { await resume.locator(".btn-ghost").click(); await resume.waitFor({ state: "hidden" }); }
    const before = Number((await page.locator(".sh-reader-hud .sh-coin-medallion").getAttribute("aria-label")).match(/\d[\d\s]*/)[0].replace(/\s/g, ""));
    // Watch for the coins and the «+N» from the start, so nothing is missed between polls.
    await page.evaluate(() => {
      window.__coins = { flight: [], gain: null, target: document.querySelector("[data-coin-target]")?.getBoundingClientRect().toJSON() };
      new MutationObserver(() => {
        for (const el of document.querySelectorAll(".reader-coin-flight span")) window.__coins.flight.push(el.getBoundingClientRect().toJSON());
        // The «+N» that is on screen: the HUD's, or the pinned copy's when the HUD has scrolled away.
        for (const gain of document.querySelectorAll(".sh-coin-gain")) {
          const r = gain.getBoundingClientRect();
          if (!window.__coins.gain && r.bottom > 0 && r.top < innerHeight) window.__coins.gain = { rect: r.toJSON(), text: gain.textContent };
        }
      }).observe(document.body, { childList: true, subtree: true });
    });
    if (process.env.DEBUG) console.log("start");
    speech.transcript = pagesRu[0].replace(/[.,!?]/g, "");
    await page.locator(".sh-reader-mic .reader-go").click();
    // The mocked engine hears the whole page in every window; when its cursor settles short of the end (it can,
    // after a phrase boundary), the rest is said again on its own, as a child would.
    const done = page.locator('.reader-page-rewards[data-done="true"]');
    for (let attempt = 0; attempt < 6 && !await done.waitFor({ state: "attached", timeout: 10000 }).then(() => true, () => false); attempt++) {
      const rest = await page.locator(".sh-reader-page .karaoke-word:not(.word-verified)").allTextContents();
      speech.transcript = rest.join(" ").replace(/[.,!?«»]/g, "");
      if (process.env.DEBUG) console.log("retry", attempt, rest.join(" "));
    }
    await done.waitFor({ state: "attached", timeout: 5000 });
    // Polled from here (a long locator wait on this page could outlive the test's own timers).
    for (let i = 0; i < 60 && !await page.evaluate(() => !!window.__coins.gain); i++) await new Promise(r => setTimeout(r, 250));
    await new Promise(r => setTimeout(r, 1600));
    const seen = await page.evaluate(() => window.__coins);
    const after = Number((await page.locator(".sh-reader-hud .sh-coin-medallion").getAttribute("aria-label")).match(/\d[\d\s]*/)[0].replace(/\s/g, ""));
    const shown = Number((await page.locator(".sh-reader-hud .sh-coin-count").textContent()).replace(/\D/g, ""));
    const inside = r => r.left >= -1 && r.top >= -1 && r.right <= width + 1 && r.bottom <= height + 1;
    const problems = [];
    if (!(after > before)) problems.push(`coins ${before} → ${after}`);
    if (shown !== after) problems.push(`medallion shows ${shown}, the total is ${after}`);
    if (!seen.gain || !/^\+\d+$/.test(seen.gain.text) || !inside(seen.gain.rect)) problems.push(`«+N» ${JSON.stringify(seen.gain)}`);
    if (motion === "no-preference") {
      if (!seen.flight.length) problems.push("no flying coins");
      else if (!seen.flight.every(inside)) problems.push("a flying coin starts off screen");
    } else if (seen.flight.length) problems.push("coins fly with reduced motion");
    console.log(tag, problems.length ? "✗ " + problems.join(" | ") : `ok (${before} → ${after}, ${seen.flight.length} coins)`);
    if (problems.length) bad.push([tag, problems]);
    await s.context.close();
  }
} finally { await Promise.race([h.stop(), new Promise(r => setTimeout(r, 5000))]); }
assert.deepEqual(bad, []);
console.log("coins fly to the medallion");
process.exit(0);
