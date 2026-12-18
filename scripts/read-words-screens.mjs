// The read-word style after a page is read (2026-12-18): reads the fixture's first page with the mocked engine and
// captures the reader. UX_DIST picks the build: node scripts/read-words-screens.mjs <out-dir> <tag>
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { start, base, pagesRu } from "../test/fixtures/localApp.mjs";
const [dir = "screens/read-words", tag = "after"] = process.argv.slice(2);
await mkdir(dir, { recursive: true });
const now = Date.now() - 10000;
const cases = [[1180, 820, true], [390, 844, true], [1180, 820, false], [390, 844, false]];
const h = await start({ books: cases.map((_, i) => ({ kind: "set", path: `users/ux-fixture/profiles/w${i}`, data: { name: "Айша", age: 7, defaultLanguage: "ru", avatar: "🦊", coins: 12, totalWords: 0, totalMs: 0, booksCompleted: 0, createdAt: now } })) });
try {
  for (const [i, [width, height, dark]] of cases.entries()) {
    const s = await h.open({ width, height, touch: width < 1000, scale: 2, dark, prefs: { language: "ru", spoken: false, effects: false, warmup: false } });
    await s.context.addInitScript(() => localStorage.setItem("bookser.onboarding", "off"));
    const { page, speech } = s;
    await page.goto(`${base}/read/ru-tale?profile=w${i}`);
    await page.locator(".sh-reader-frame .karaoke-word").first().waitFor({ timeout: 60000 });
    // Two thirds of the page: read words, the current word and the words still ahead are all on screen.
    const words = pagesRu[0].replace(/[.,!?]/g, "").split(" ");
    speech.transcript = words.slice(0, Math.ceil(words.length * .6)).join(" ");
    await page.locator(".sh-reader-mic .reader-go").click();
    for (let k = 0; k < 40 && await page.locator(".sh-reader-page .word-verified").count() < 4; k++) await new Promise(r => setTimeout(r, 250));
    await new Promise(r => setTimeout(r, 1500));
    await page.screenshot({ path: join(dir, `reader-${width}x${height}-${dark ? "dark" : "light"}-${tag}.png`), animations: "disabled" });
    await s.context.close();
  }
} finally { await Promise.race([h.stop(), new Promise(r => setTimeout(r, 4000))]); }
process.exit(0);
