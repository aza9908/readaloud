// Campfire home layout (VITE_SHELL=shyrak): no covered controls, no sideways scroll, and Shyraq never sits on the HUD,
// the text or the buttons, from a 320 px phone to a 4:3 tablet, portrait and landscape, RU/KK/EN.
// After the local-data build: node test/shyrakLayout.browser.mjs
import { start, base } from "./fixtures/localApp.mjs";
import { readFileSync } from "node:fs";
import { layoutIssues, failures, readerActionsIssue } from "./layoutChecks.mjs";
// Reproduce the level-six home screenshot with real counters: 350 XP to reach
// this level, 28 more earned towards the next 130, and an inactive streak.
const camp = { kind: "set", path: "users/ux-fixture/profiles/camp", data: {
  name: "Марат", age: 9, defaultLanguage: "ru", avatar: "🦊", coins: 957,
  totalWords: (350 + 28) * 5, totalMs: 0, booksCompleted: 0, createdAt: Date.now() - 10000,
} };
// The crowded Kazakh phone screenshot was a starter edition, not a library slug.
const story = JSON.parse(readFileSync(new URL("../src/lib/starterBooks.json", import.meta.url), "utf8"))
  .find(book => book.id === "starter-kk-er-tostik");
const tostik = { kind: "set", path: "books/er-tostik", data: {
  title: story.title, language: story.language, pages: story.pages, band: story.band,
  totalWords: story.text.split(/\s+/).length, ownerId: "ux-fixture", isCustom: false, createdAt: Date.now(),
} };
const h = await start({ books: [camp, tostik] }); const bad = [];
try { for (const [w, ht] of [[320, 568], [360, 740], [369, 724], [390, 844], [844, 390], [667, 375], [1024, 768], [1180, 820], [1466, 800]]) for (const language of ["ru", "kk", "en"]) for (const dark of [false, true]) {
  const s = await h.open({ width: w, height: ht, touch: w < 1000, scale: 1, prefs: { language, spoken: false, effects: false, warmup: false }, dark });
  await s.context.addInitScript(() => localStorage.setItem("bookser.onboarding", "off"));
  const profile = w >= 1024 || w === 320 ? "camp" : "kid";
  await s.page.goto(`${base}/home?profile=${profile}`); await s.page.locator(".sh-read-next").waitFor({ timeout: 60000 });
  await s.page.evaluate(() => document.fonts.ready); await s.page.waitForTimeout(300);
  const f = failures(await layoutIssues(s.page));
  f.push(...await s.page.evaluate(({ dark, profile }) => {
    const issues = [];
    const box = selector => document.querySelector(selector).getBoundingClientRect();
    const scene = box(".sh-scene"), stats = box(".sh-stats");
    if (innerHeight >= innerWidth) {
      if (stats.bottom > scene.top + 0.5) issues.push("portrait stats cover the forest");
    } else if (!dark && innerHeight > 500) {
      const gap = Math.min(stats.left - scene.left, scene.right - stats.right,
        stats.top - scene.top, scene.bottom - stats.bottom);
      if (gap < 4) issues.push(`stats too close to the forest frame (${gap.toFixed(1)}px)`);
    }
    for (const label of document.querySelectorAll(".sh-stat small, .sh-stat b")) {
      const b = label.getBoundingClientRect();
      if (b.left < stats.left - 1 || b.right > stats.right + 1 || label.scrollWidth > label.clientWidth + 1)
        issues.push(`stat overflows: ${label.textContent}`);
    }
    const xp = document.querySelector(".sh-lv-xp .sh-lv-text");
    const text = xp.getBoundingClientRect(), plate = box(".sh-lv-xp");
    if (profile === "camp" && xp.textContent.replace(/\s/g, "") !== "28/130") issues.push("missing level-six progress");
    if (Math.min(text.top - plate.top, plate.bottom - text.bottom) < plate.height * .15 ||
        text.left < plate.left || text.right > plate.right || xp.scrollWidth > xp.clientWidth + 1)
      issues.push(`XP touches the plate edge: ${xp.textContent}`);
    const flame = document.querySelector(".sh-says .sh-flame-icon");
    if (flame.clientWidth < parseFloat(getComputedStyle(flame).fontSize) * .85 ||
        flame.scrollWidth > flame.clientWidth + 1) issues.push("home prompt clips the flame");
    const read = box(".sh-read-next"), nav = box(".sh-navigation");
    if (nav.top - read.bottom < 4) issues.push("reading button touches the navigation");
    return issues;
  }, { dark, profile }));
  // also: does the mascot overlap HUD controls or text?
  const o = await s.page.evaluate(() => { const r = e => e.getBoundingClientRect(); const m = r(document.querySelector(".sh-mascot"));
    const hit = []; for (const el of document.querySelectorAll(".sh-hud button, .sh-level, .sh-stat, .sh-side .sh-caption, .sh-preview, .sh-continue button, .sh-navigation > *, .sh-coin-pill, .sh-says")) {
      const b = r(el); const x = Math.min(m.right, b.right) - Math.max(m.left, b.left), y = Math.min(m.bottom, b.bottom) - Math.max(m.top, b.top);
      // the canvas corners are transparent: count overlaps deeper than 18% of the sprite
      if (x > m.width * .18 && y > m.height * .18) hit.push(el.className.baseVal ?? el.className); }
    // Bookser stays whole inside the scene (design QA 2026-12-17: at 1180×820 he sat half off the left edge).
    const scene = r(document.querySelector(".sh-scene"));
    if (m.left < scene.left - 2 || m.right > scene.right + 2) hit.push(`mascot outside the scene: ${Math.round(m.left)}–${Math.round(m.right)} of ${Math.round(scene.left)}–${Math.round(scene.right)}`);
    const over = document.documentElement.scrollWidth > innerWidth; return { hit, over, mascot: [Math.round(m.left), Math.round(m.top), Math.round(m.width)] }; });
  console.log(w + "x" + ht, language, dark ? "dark" : "light", f.length, JSON.stringify(o), f.join(" | ")); if (f.length || o.hit.length || o.over) bad.push([w, ht, language, dark, f, o]);
  // The campfire reader with a real page picture, in the book's language.
  const book = { ru: "folk-ru-kurochka-ryaba", kk: "folk-kk-tulki-men-tyrna", en: "pd-aesop-hare-tortoise-en" }[language];
  const edition = w === 369 && language === "kk" ? "er-tostik" : "bookser-library-" + book;
  await s.page.goto(`${base}/read/${edition}?profile=kid`);
  await s.page.locator(".sh-reader-frame .karaoke-word").first().waitFor({ timeout: 60000 });
  const resume = s.page.locator(".room-sheet:has(.btn-ghost)").filter({ has: s.page.locator(".text-2xl") });
  if (await resume.waitFor({ timeout: 1000 }).then(() => true, () => false)) await resume.locator(".btn-ghost").click();
  await s.page.waitForTimeout(400);
  const fr = failures(await layoutIssues(s.page));
  const textClear = await s.page.evaluate(() => {
    const issues = [];
    const box = q => document.querySelector(q)?.getBoundingClientRect();
    const word = box(".sh-reader-page .karaoke-word");
    if (!word || word.top < box(".sh-reader-hud").bottom - 1 || word.bottom > box(".sh-reader-dock").top + 1)
      issues.push("first word is not visible at the top of the page");
    const picture = box(".sh-reader-scene .reader-picture"), explore = box(".scene-explore-trigger");
    if (picture && explore && picture.bottom > explore.top + 1) issues.push("activity covers the picture");
    const art = document.querySelector(".sh-reader-scene .reader-picture img:not(.initial-ornament)");
    if (art && getComputedStyle(art).objectFit !== "contain") issues.push("picture may be cropped");
    if (box(".sh-reader-hud .sh-coin-medallion").right > box(".sh-page-turns").left)
      issues.push("coins cover page turns");
    return issues;
  });
  const actionIssue = await s.page.evaluate(readerActionsIssue);
  if (actionIssue) textClear.push(actionIssue);
  // The central button keeps its place during live reading.
  if (!dark && language === "ru") {
    // The fixture's own tale reads through the mocked server engine, so reading really starts.
    await s.page.goto(`${base}/read/ru-tale?profile=kid`);
    await s.page.locator(".sh-reader-frame .karaoke-word").first().waitFor({ timeout: 60000 });
    const again = s.page.locator(".room-sheet:has(.btn-ghost)").filter({ has: s.page.locator(".text-2xl") });
    if (await again.waitFor({ timeout: 1000 }).then(() => true, () => false)) await again.locator(".btn-ghost").click();
    await s.page.locator(".sh-reader-mic .reader-go").click();
    // Without a speech engine (this sandbox has no device model) reading cannot start: CI checks it in layout.browser.mjs.
    if (!await s.page.locator(".reader-live-actions .reader-pause").waitFor({ timeout: 15000 }).then(() => true, () => false)) console.log("  (reading did not start here; pause position checked in layout.browser.mjs)");
    else {
      const pauseClash = await s.page.evaluate(readerActionsIssue);
      if (pauseClash) textClear.push(pauseClash);
    }
  }
  console.log(w + "x" + ht, language, dark ? "dark" : "light", "reader", fr.length, JSON.stringify(textClear), fr.join(" | "));
  if (fr.length || textClear.length) bad.push([w, ht, language, dark, "reader", fr, textClear]);
  await s.context.close(); } } finally { await h.stop(); }
console.log(bad.length ? JSON.stringify(bad, null, 1) : "OK");
if (bad.length) process.exit(1);
