// Run against the local-data build with Playwright Chromium or WebKit.
// All input and the SQLite family are fixtures. No production requests.
import assert from "node:assert/strict";
import { start, base } from "./fixtures/localApp.mjs";
import { practicePaper } from "../src/lib/modo.ts";

const engine = process.argv[2] || "chromium";
const h = await start({ engine, withOlderReader: true });
const prefs = { language: "ru", spoken: false, effects: false, warmup: false, fastHighlight: true };
const path = name => base + "/" + name + "?profile=kid";
const checkLayout = async page => {
  const dims = await page.evaluate(() => {
    const nav = document.querySelector(".reader-turns");
    const buttons = Array.from(nav?.querySelectorAll("button") ?? [], b => {
      const r = b.getBoundingClientRect();
      return [r.width, r.height, r.left, r.right, r.top];
    });
    return { w: document.documentElement.scrollWidth, width: innerWidth, buttons, scroll: scrollY };
  });
  console.log(engine, dims);
  assert.ok(dims.w <= dims.width + 1);
  for (const [w, h, x, right, y] of dims.buttons) assert.ok(w >= 44 && h >= 44 && x >= 0 && right <= dims.width && y < 180);
};
try {
  const { context, page, shot, errors } = await h.open({ prefs, width: 390, height: 844, scale: 1 });
  page.setDefaultTimeout(8500);
  try {
    await page.goto(path("read/ru-tale"));
    await page.locator(".karaoke-word").first().waitFor();
    await page.evaluate(() => document.fonts.ready);
    for (const width of [320, 360, 390, 768, 834]) {
      await page.setViewportSize({ width, height: width > 500 ? 1024 : 800 });
      await checkLayout(page);
      if (width === 320 || width === 390) await shot(engine + "-header-" + width);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    const next = page.locator(".reader-turns button").last();
    await next.click();
    await page.getByText("2 / 6", { exact: true }).waitFor();
    await page.locator(".reader-turns button").first().click();
    await page.getByText("1 / 6", { exact: true }).waitFor();
    for (let i = 1; i <= 6; i++) {
      await page.getByText(i + " / 6", { exact: true }).waitFor();
      await next.click();
    }
    await page.getByText("Пропустить", { exact: true }).click();
    const q = page.locator(".shyraq-questions");
    const opts = q.locator(".task-options button");
    await opts.first().waitFor();
    await shot(engine + "-first");
    assert.equal(await q.locator(".question-dots i").count(), 10);
    const correct = (await opts.allTextContents()).find(s => s.includes("Жил-был"));
    assert.ok(correct);
    await opts.filter({ hasNotText: "Жил-был" }).first().click();
    await q.locator(".reading-clue blockquote").waitFor();
    assert.equal(await q.locator(".answer-card").count(), 0);
    await shot(engine + "-retry");
    await opts.filter({ hasText: "Жил-был" }).first().click();
    await q.locator('.answer-card[data-verdict="right"]').waitFor();
    for (let i = 1; i <= 9; i++) {
      await q.getByText("Следующий вопрос", { exact: true }).click();
      await opts.first().click();
      await q.locator(".reading-clue, .answer-card").first().waitFor();
      if (await q.locator(".reading-clue").count()) await opts.last().click();
    }
    await q.getByText("Итог", { exact: true }).click();
    await q.locator(".skill-summary").waitFor();
    assert.equal(await q.locator(".skill-line").count(), 4);
    await shot(engine + "-summary");
    await q.getByText("Завершить", { exact: true }).first().click();
    await q.waitFor({ state: "hidden" });
    // Merely turning pages is a quiet comprehension exercise, with no card or book credit.
    await page.waitForURL(path("library"));
    // Campfire shell: the coins are in the bar's pill; the classic shell keeps its stats under Shyraq's bubble.
    if (await page.locator(".sh-page-bar").count()) assert.equal((await page.locator(".sh-page-bar .sh-coin-pill b").textContent()).trim(), "12");
    else assert.deepEqual(await page.locator(".shelf-stats dd").allTextContents(), ["0","12"]);
    await page.locator(".shelf-topics").waitFor();
    assert.equal(await page.locator(".study-links, .modo-sheet").count(), 0);
    await page.goto(base + "/library?profile=ten");
    await page.locator(".library-tools + .shelf-topics").waitFor();
    assert.equal(await page.locator(".study-mode, .study-links, .study-books").count(), 0);
    await shot(engine + "-library");
    await page.goto(base + "/read/ru-tale?profile=ten");
    const openSettings = () => page.locator(".guide-settings-button").click();
    await openSettings();
    await page.locator(".study-mode").click();
    const mode = page.locator(".modo-content");
    await mode.getByText("Начать", { exact: true }).click();
    await mode.locator("article").waitFor();
    await shot(engine + "-article");
    await mode.locator("footer .btn-primary").click();
    const { questions } = practicePaper("ru");
    for (const [i, item] of questions.entries()) {
      const options = mode.locator(".task-options");
      await options.getByText(i === 0 ? "Два" : item.answer, { exact: true }).click();
      if (i === 1) {
        await shot(engine + "-practice");
        await page.reload();
        await openSettings();
        await page.locator(".study-mode").click();
        await mode.locator(".modo-numbers button[data-filled=true]").first().waitFor();
        assert.equal(await mode.locator(".modo-numbers button[data-filled=true]").count(), 2);
      }
      await mode.locator("footer .btn-primary").click();
    }
    await mode.getByText("Завершить", { exact: true }).click();
    await mode.getByText("Сохранено в отчёте").waitFor();
    assert.match(await mode.locator("h2").textContent(), /9 \/ 10/);
    await mode.locator("summary").click();
    await mode.locator(".task-options").getByText("Шесть").click();
    await mode.getByText("Верно!").waitFor();
    assert.match(await mode.locator("h2").textContent(), /9 \/ 10/);
    await mode.getByText("Готово", { exact: true }).click();
    await openSettings();
    await page.locator(".study-mode").click();
    await mode.locator("button[lang=kk]").click();
    await mode.getByText("Бастау", { exact: true }).click();
    await page.evaluate(() => {
      const now = Date.now();
      Date.now = () => now + 1201000;
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await mode.getByText("Уақыт бітті", { exact: false }).waitFor();
    await mode.getByText("Есепке сақталды").waitFor();
    await context.route("**/index.html?version=*", r => r.fulfill({ contentType: "text/html", body: '<script type="module" src="/assets/index-new123.js"></script>' }));
    await page.goto(path("library"));
    await page.locator(".web-update").waitFor();
    await page.goto(path("read/kk-tale"));
    await page.locator(".reader-turns").waitFor();
    assert.equal(await page.locator(".web-update").count(), 0);
    console.log("PASS", engine);
  } catch (e) {
    await shot(engine + "-problem");
    console.error((await page.locator("body").innerText()).slice(-600), errors.slice(-4));
    throw e;
  } finally { await context.close(); }
} finally { await h.stop(); }
