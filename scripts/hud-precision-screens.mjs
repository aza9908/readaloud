// HUD precision evidence (owner, 2026-12-18: «всё съехало», «не видно монет сколько»): the level badge and the
// coin medallion cropped from the live page at DPR 1/2/3 in both themes (then scaled to 400 % by the caller), and
// full reader screens at the owner's sizes. After the local-data build:
//   node scripts/hud-precision-screens.mjs <out-dir> [coins] [words]
// UX_DIST picks another build (e.g. the release build for the «before» set).
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { start, base } from "../test/fixtures/localApp.mjs";

const dir = process.argv[2] || "screens/hud-precision/after";
const coins = Number(process.argv[3] || 866);
const words = Number(process.argv[4] || 160);
await mkdir(dir, { recursive: true });
const now = Date.now() - 10000;
const kid = { kind: "set", path: "users/ux-fixture/profiles/kid", data: { name: "Айша", age: 7, defaultLanguage: "ru", avatar: "🦊", coins,
  totalWords: words, totalMs: 0, booksCompleted: 0, createdAt: now } };
const h = await start({ books: [kid] });
const settle = async page => { await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(500); };
const openReader = async (page, id = "bookser-library-folk-ru-kurochka-ryaba") => {
  await page.goto(`${base}/read/${id}?profile=kid`);
  await page.locator(".sh-reader-frame .karaoke-word").first().waitFor({ timeout: 60000 });
  const resume = page.locator(".room-sheet:has(.btn-ghost)").filter({ has: page.locator(".text-2xl") });
  if (await resume.waitFor({ timeout: 1000 }).then(() => true, () => false)) await resume.locator(".btn-ghost").click();
  await settle(page);
};
try {
  for (const dark of [true, false]) for (const scale of [1, 2, 3]) for (const [w, ht] of [[1180, 820], [390, 844]]) {
    const theme = dark ? "dark" : "light";
    const s = await h.open({ width: w, height: ht, touch: w < 1000, scale, prefs: { language: "ru", spoken: false, effects: false, warmup: false }, dark });
    await s.context.addInitScript(() => localStorage.setItem("bookser.onboarding", "off"));
    await openReader(s.page);
    for (const [sel, name] of [[".sh-level", "badge"], [".sh-coin-medallion", "coin"]]) {
      const el = s.page.locator(sel).first();
      if (await el.count()) await el.screenshot({ path: join(dir, `${name}-${theme}-${w}-dpr${scale}.png`), animations: "disabled" });
    }
    await s.context.close();
  }
  for (const [w, ht, dark] of [[1116, 805, false], [390, 844, false], [844, 390, false], [1180, 820, false], [1180, 820, true], [390, 844, true]]) {
    const s = await h.open({ width: w, height: ht, touch: w < 1000, scale: 2, prefs: { language: "ru", spoken: false, effects: false, warmup: false }, dark });
    await s.context.addInitScript(() => localStorage.setItem("bookser.onboarding", "off"));
    await openReader(s.page);
    await s.page.screenshot({ path: join(dir, `reader-${w}x${ht}-${dark ? "dark" : "light"}.png`), animations: "disabled" });
    await s.page.goto(`${base}/home?profile=kid`); await s.page.locator(".sh-hud").waitFor({ timeout: 60000 }); await settle(s.page);
    await s.page.screenshot({ path: join(dir, `home-${w}x${ht}-${dark ? "dark" : "light"}.png`), animations: "disabled" });
    await s.context.close();
  }
} finally { await h.stop(); }
console.log("saved to", dir);
