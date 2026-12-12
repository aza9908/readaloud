// Re-shoots the landing mockup picture (src/assets/landing/reading-phone.webp): the real reader on the
// first page of an illustrated Russian library book (text, its picture, Shyraq and the reading button
// on one screen), as an iPhone 13 mini shows it: 375×812 minus the 50 px status bar and the 34 px home
// indicator. The landing's phone frame draws the status bar (time, camera island, battery) and the home
// indicator around the picture (.phone-screen in polish.css), so nothing hides under the island.
// The reading size is 20 px (A− on a 6–7 profile) so the page text and its picture both fit.
// Usage: VITE_BOOKSER_LOCAL_DATA=1 npx vite build && CHROME=/usr/bin/google-chrome node scripts/landing-phone-shot.mjs [bookId]
import { mkdir, writeFile } from "node:fs/promises";
import { start, base } from "../test/fixtures/localApp.mjs";

const WIDTH = 375, HEIGHT = 728;
const book = process.argv[2] || "bookser-library-folk-ru-kurochka-ryaba";
const h = await start();
try {
  const { page, context } = await h.open({ width: WIDTH, height: HEIGHT, scale: 480 / WIDTH, prefs: { language: "ru", spoken: false, effects: false, warmup: false } });
  await context.addInitScript(() => {
    localStorage.setItem("bookser.onboarding", "off");
    localStorage.setItem("bookser.type.kid.6-7", "20");
  });
  await page.goto(`${base}/read/${book}?profile=kid`);
  await page.locator(".karaoke-word").first().waitFor({ timeout: 60000 });
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() => Promise.all([...document.images].map(img => img.decode().catch(() => {}))));
  await page.waitForTimeout(1500);
  const png = await page.screenshot({ animations: "disabled" });
  // Chrome encodes the WebP itself (no image library in the repo).
  const data = await page.evaluate(async src => {
    const img = new Image();
    img.src = src;
    await img.decode();
    const canvas = Object.assign(document.createElement("canvas"), { width: img.naturalWidth, height: img.naturalHeight });
    canvas.getContext("2d").drawImage(img, 0, 0);
    return { url: canvas.toDataURL("image/webp", 0.82), width: canvas.width, height: canvas.height };
  }, "data:image/png;base64," + png.toString("base64"));
  const webp = Buffer.from(data.url.split(",")[1], "base64");
  await writeFile(new URL("../src/assets/landing/reading-phone.webp", import.meta.url), webp);
  await mkdir(new URL("../test-results/", import.meta.url), { recursive: true });
  await writeFile(new URL("../test-results/reading-phone.png", import.meta.url), png);
  console.log(`reading-phone.webp ${data.width}x${data.height} ${(webp.length / 1024).toFixed(1)} KB from ${book}`);
} finally {
  await h.stop();
}
