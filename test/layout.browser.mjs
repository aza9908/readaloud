// Layout check (owner review 2026-12-12): nothing covers a control, the reader's stacked controls keep
// at least 8 px between them (3D edge included) and the landing callouts stand at the sides of the phone,
// covering at most its frame and a 12 px strip at the edge of the screen (never its text, buttons or
// Shyraq), in RU, KK and EN from a 360 px phone to a 1440 px desktop. The full screenshot sweep of every screen
// is scripts/ui-spacing-screens.mjs; this is its cheap subset for CI. Run after the local-data build:
//   VITE_BOOKSER_LOCAL_DATA=1 npx vite build && node test/layout.browser.mjs [chromium|webkit]
import assert from "node:assert/strict";
import { start, base, pagesRu, pagesKk } from "./fixtures/localApp.mjs";
import { layoutIssues, failures, readerActionsIssue } from "./layoutChecks.mjs";

const engine = process.argv[2] ?? "chromium";
const now = Date.now() - 5000;
const pagesEn = ["Once upon a time a little flame called Shyraq lived on the wide steppe. Every morning he woke up early and lit the road for travellers.", "They came home together."];
const h = await start({ engine, books: [{ kind: "set", path: "books/en-tale", data: {
  title: "The little flame", language: "en", ownerId: "ux-fixture", isCustom: true, pages: pagesEn, band: "6-7", ageMin: 6, ageMax: 7,
  totalWords: pagesEn.join(" ").split(/\s+/).length, estimatedMinutes: 1, level: "easy", coverEmoji: "📖", coverUrl: null, createdAt: now } }] });
const tales = { ru: ["ru-tale", pagesRu], kk: ["kk-tale", pagesKk], en: ["en-tale", pagesEn] };
const problems = [];
async function check(page, label) {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(300);
  const found = failures(await layoutIssues(page));
  if (found.length) problems.push(...found.map(f => `${label}: ${f}`));
  console.log(`  ${label}${found.length ? "  ✗ " + found.length : ""}`);
}
const toBottom = page => page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));

try {
  for (const [width, height] of [[360, 740], [390, 844], [430, 932], [768, 1024], [1440, 900]]) {
    const touch = width < 1000;
    for (const language of ["ru", "kk", "en"]) {
      const label = `${language} ${width}`;
      const prefs = { language, spoken: false, effects: false, warmup: false };
      // The public landing, for a visitor without a session.
      const context = await h.browser.newContext({ viewport: { width, height }, isMobile: touch && engine !== "webkit" ? true : undefined, hasTouch: touch, reducedMotion: "reduce" });
      await context.addInitScript(prefs => localStorage.setItem("bookser.guide.preferences", JSON.stringify(prefs)), prefs);
      const landing = await context.newPage();
      await landing.goto(base);
      const movie = landing.locator(".sh-intro");
      await movie.waitFor();
      assert.equal(await movie.getAttribute("lang"), language);
      assert.equal(await movie.locator("audio").evaluate(el => el.muted), true);
      const track = new URL(await movie.locator("audio").getAttribute("src"), base);
      assert.equal(track.pathname, "/shyrak/intro-story-" + language + ".m4a");
      assert.ok(track.searchParams.get("v"), "the browser must request the versioned narration");
      assert.equal(await landing.locator("#start").count(), 0);
      assert.equal(await movie.locator("video").count(), 0, "reduced motion uses stills");
      await movie.locator(".sh-intro-skip").click();
      await landing.locator('#start[data-step="sign-in"]').waitFor();
      await landing.evaluate(() => document.fonts.ready);
      const actions = landing.locator("#start .sign-in-stack");
      const replay = await actions.locator(":scope > .guide-replay:first-child").boundingBox();
      const provider = await actions.locator(":scope > [data-primary]").boundingBox();
      assert.ok(replay && provider && replay.height >= 48 && replay.width >= 160, "intro has a full-sized button " + label);
      assert.ok(replay.y + replay.height + 8 <= provider.y && Math.abs(replay.width - provider.width) < 1 &&
        Math.abs(replay.x - provider.x) < 1, "intro and first sign-in are stacked with the same edges " + label);
      if (width === 390) {
        await landing.reload();
        await landing.locator("#start .guide-replay").click();
        await movie.waitFor();
        await movie.locator(".sh-intro-skip").click();
        await landing.locator('#start[data-step="sign-in"]').waitFor();
      }
      await landing.locator(".phone-screen").waitFor({ timeout: 60000 });
      await landing.locator(".phone-screen img").evaluateAll(images => Promise.all(images.map(img => img.decode())));
      await landing.locator(".landing-phone").evaluate(el => el.scrollIntoView({ block: "center" }));
      await check(landing, `landing ${label}`);
      if (width === 390) {
        // One accessible target on the miniature opens real, touch-sized magnifiers.
        // The campfire shell shows a shot of the real reader; the classic one draws a miniature.
        const shot = await landing.locator(".phone-shot img").count() > 0;
        const title = shot ? null : await landing.locator(".phone-book .reader-title").textContent();
        if (!shot) {
          assert.equal(await landing.locator(".phone-size svg").count(), 2);
          assert.equal(await landing.locator(".phone-meter .phone-progress").isVisible(), true);
          assert.equal(await landing.locator(".phone-coins").isVisible(), true);
        }
        await landing.locator(".phone-open").click();
        const sample = landing.locator("dialog.sample-reader[open]");
        if (title !== null) assert.equal(await sample.locator(".sample-source .reader-title").textContent(), title);
        else await sample.locator(".sample-source .reader-title").waitFor();
        const size = () => sample.locator(".sample-text > div").evaluate(el => parseFloat(getComputedStyle(el).fontSize));
        const initial = await size();
        await sample.locator(".sample-scale button").nth(1).click();
        assert.ok(await size() > initial);
        await sample.locator(".sample-scale button").first().click();
        assert.equal(await size(), initial);
      }
      await context.close();

      // The reader (not at 390 and 768: the landing is what those sizes add), before reading and with the page done (the big button and its 3D edge).
      if (width !== 768 && width !== 390) {
        const s = await h.open({ width, height, touch, scale: 1, prefs });
        await s.context.addInitScript(() => localStorage.setItem("bookser.onboarding", "off"));
        const { page, speech } = s;
        const [id, pages] = tales[language];
        await page.goto(`${base}/read/${id}?profile=kid`);
        await page.locator(".karaoke-word").first().waitFor({ timeout: 60000 });
        // An earlier width left a bookmark: start the page over.
        const resume = page.locator(".room-sheet:has(.btn-ghost)").filter({ has: page.locator(".text-2xl") });
        if (await resume.waitFor({ timeout: 1500 }).then(() => true, () => false)) {
          await resume.locator(".btn-ghost").click();
          await resume.waitFor({ state: "hidden" });
        }
        if (width === 360) {
          // Switch languages in place, without replacing the passage or changing its speech language.
          const passage = page.locator(".reading-canvas");
          const originalWords = await passage.locator(".karaoke-word").allTextContents();
          const expected = {
            ru: ["Язык приложения", "Послушать страницу", "Монеты за страницу", "Ещё"],
            kk: ["Қолданба тілі", "Бетті тыңдау", "Беттегі тиындар", "Тағы"],
            en: ["App language", "Listen to the page", "Page coins", "More"],
          };
          const more = page.locator(".sh-more-toggle");
          const campfire = await more.count() > 0;
          if (campfire) {
            await more.click();
            const panel = page.locator("#sh-more-menu");
            await panel.locator(".sh-type output").waitFor();
            assert.equal(await panel.locator(".reader-page-arrow:visible").count(), 0);
            assert.equal(await page.locator(".sh-page-turns button:visible").count(), 2);
            assert.ok(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
            assert.ok(await panel.locator(".sh-type button, .sh-more-modes button").evaluateAll(buttons =>
              buttons.length >= 5 && buttons.every(button => button.offsetWidth >= 44 && button.offsetHeight >= 44)));
            await panel.locator(".sh-more-close").click();
            assert.ok(await more.evaluate(el => el === document.activeElement));
            await more.click();
          }
          await page.locator("#reader-tools .guide-settings-button").click();
          const settings = page.locator(".guide-settings");
          for (const selected of [...Object.keys(expected).filter(l => l !== language), language]) {
            await settings.locator(`.language-choices button[lang="${selected}"]`).click();
            const [label, listen, rewards, menu] = expected[selected];
            await settings.getByRole("group", { name: label, exact: true }).waitFor();
            assert.equal(await page.locator(".reader-listen-page").textContent(), listen);
            assert.equal(await page.locator(".reader-reward-line strong").textContent(), rewards);
            const panelLabel = { ru: "Настройки", kk: "Баптаулар", en: "Settings" }[selected];
            assert.equal(await page.locator("#reader-tools .guide-settings-label").textContent(), campfire ? panelLabel : menu);
            for (const selector of [".reader-toolbar, .sh-reader-hud", ".reader-guide", ".reader-page-rewards"]) {
              assert.equal(await page.locator(selector).getAttribute("lang"), selected);
            }
            assert.equal(await passage.getAttribute("lang"), language);
            assert.equal(await passage.locator(".word-audio-hint").getAttribute("lang"), selected);
            assert.deepEqual(await passage.locator(".karaoke-word").allTextContents(), originalWords);
          }
          await settings.locator(".sheet-close").click();
          await settings.waitFor({ state: "hidden" });
          if (await more.count() && await more.getAttribute("aria-expanded") === "true") await more.click();
        }
        await toBottom(page);
        await check(page, `reader ${label}`);
        // The finished page needs the fake microphone, which only Chromium has here.
        if (engine === "chromium") {
          speech.transcript = pages[0].replace(/[.,!?]/g, "");
          await page.locator(".reader-paused > .reader-go").click();
          if (await page.locator(".sh-reader-mic").count()) {
            await page.locator(".reader-live-actions .reader-pause").waitFor({ timeout: 30000 });
            const issue = await page.evaluate(readerActionsIssue);
            if (issue) problems.push(`reader ${label}: ${issue}`);
          }
          await page.locator('.reader-page-rewards[data-done="true"]').waitFor({ timeout: 60000 });
          await toBottom(page);
          await check(page, `reader page done ${label}`);
        }
        if (width === 360 || width === 1440) {
          // The campfire home (default shell) in every language; the classic home when built with VITE_SHELL=classic.
          await page.goto(`${base}/home?profile=kid`);
          await page.locator(".sh-hud, .reading-path").first().waitFor();
          await check(page, `home ${label}`);
          if (await page.locator(".sh-market-button").count()) {
            await page.locator(".sh-market-button").click();
            await page.locator(".sh-market[open]").waitFor();
            await check(page, `market ${label}`);
            await page.keyboard.press("Escape");
          }
        }
        if (language === "ru" && width === 360) {
          await page.goto(`${base}/library?profile=kid`);
          await page.locator("[data-book-id]").first().waitFor();
          await check(page, `library ${label}`);
        }
        await s.context.close();
      }
    }
  }
} finally {
  await h.stop();
}
assert.deepEqual(problems, [], "layout problems:\n" + problems.join("\n"));
console.log("layout check passed");
