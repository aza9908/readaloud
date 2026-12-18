// Design guard (owner review 2026-12-17, «кнопки криво стоят», «ту кнопку сложно найти»): the checks of
// test/designChecks.mjs on the welcome page, the campfire shelf, home and the Market, RU/KK/EN × night/day,
// from a 320 px phone to a desktop. Fails on: buttons in one row with different tops or heights, stacked buttons
// with different left edges or widths, the primary action off the first screen, purple or teal on a campfire
// child screen, sideways scroll or cut labels, or «Добавить свою книгу» (home's «Сканировать книгу», the shelf's add
// card) off the first screen (owner 2026-12-18, «где функция добавить свою книгу»). Spacing off the 4-px scale is printed for review.
// After the local-data build: node test/designQa.browser.mjs
import { start, base } from "./fixtures/localApp.mjs";
import { designIssues, designFailures } from "./designChecks.mjs";

const sizes = (process.env.SIZES || "320x568,390x844,844x390,820x1180,1440x900").split(",").map(s => s.split("x").map(Number));
const h = await start({});
const bad = [];
/** The add-book action is whole on the first screen: inside the width, its top at least 48 px above the fold. */
const onFirstScreen = (page, selector) => page.locator(selector).first().evaluate(el => {
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.top >= 0 && r.top <= innerHeight - Math.min(48, r.height) && r.left >= 0 && r.right <= innerWidth + 1
    ? null : `${el.className} at ${Math.round(r.left)},${Math.round(r.top)}–${Math.round(r.right)},${Math.round(r.bottom)} of ${innerWidth}×${innerHeight}`;
});
const report = (label, issues) => {
  const fail = designFailures(issues);
  console.log(label, fail.length ? "✗ " + fail.join(" | ") : "ok", issues.spacing?.length ? `(spacing to review: ${issues.spacing.length})` : "");
  if (fail.length) bad.push([label, fail]);
};
try {
  for (const [width, height] of sizes) for (const language of ["ru", "kk", "en"]) for (const dark of [false, true]) {
    const touch = width < 1000;
    const tag = `${width}x${height} ${language} ${dark ? "dark" : "light"}`;
    const prefs = { language, spoken: false, effects: false, warmup: false };
    // The welcome page, sign-in step, as a family sees it before any account.
    const context = await h.browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, isMobile: touch, hasTouch: touch, colorScheme: dark ? "dark" : "light", reducedMotion: "reduce" });
    await context.addInitScript(({ prefs, dark }) => { localStorage.setItem("bookser.guide.preferences", JSON.stringify(prefs)); localStorage.setItem("theme", dark ? "dark" : "light"); localStorage.setItem("bookser.guide.intro", "seen"); }, { prefs, dark });
    const welcome = await context.newPage();
    await welcome.goto(base);
    await welcome.locator('#start[data-step="sign-in"] .sign-in-stack').waitFor({ timeout: 60000 });
    await welcome.locator("#start").evaluate(el => el.scrollIntoView({ block: "start" }));
    await welcome.evaluate(() => document.fonts.ready); await welcome.waitForTimeout(250);
    report(`${tag} sign-in`, await designIssues(welcome, { root: "#start" }));
    await context.close();

    const s = await h.open({ width, height, touch, scale: 1, prefs, dark });
    await s.context.addInitScript(() => { localStorage.setItem("bookser.onboarding", "off"); });
    await s.page.addLocatorHandler(s.page.locator(".reward-sheet"), async sheet => { await sheet.locator("button").last().click(); });
    await s.page.goto(`${base}/library?profile=kid`);
    await s.page.locator("[data-book-id]").first().waitFor({ timeout: 60000 });
    await s.page.evaluate(() => document.fonts.ready); await s.page.waitForTimeout(250);
    const shelf = await designIssues(s.page, { root: ".library-shell" });
    // Library filters keep their positions even for long genre names. The full button opens the native picker.
    const picker = s.page.locator(".sh-topic-picker");
    const checkPicker = () => picker.evaluate(el => {
      const rect = sel => el.querySelector(sel).getBoundingClientRect();
      const r = el.getBoundingClientRect(), icon = rect("svg"), label = rect("span"), select = rect("select");
      const left = label.left - r.left, right = r.right - icon.right;
      const issues = [];
      if (Math.min(left, right) < 6 || Math.abs(left - right) > 2 || icon.left - label.right < 3 ||
          Math.abs(icon.top + icon.bottom - r.top - r.bottom) > 2 || el.querySelector("span").scrollWidth > label.width + 1)
        issues.push("topic label and arrow are not centred with clear edges");
      if (r.height < 44 || select.width < r.width - 5 || select.height < r.height - 5)
        issues.push("topic picker has a small touch target");
      return { issues, width: r.width, x: r.x };
    });
    const before = await checkPicker();
    await picker.locator("select").selectOption("adventure");
    const after = await checkPicker();
    shelf.overflow.push(...before.issues, ...after.issues);
    if (Math.abs(before.x - after.x) > 1 || Math.abs(before.width - after.width) > 1)
      shelf.overflow.push("topic picker shifts after choosing a genre");
    await s.page.locator(".sh-shelf-switch button").first().click();
    // On a phone held upright the first cover starts in the top 45 % of the screen (coordinator review 2026-12-17).
    if (height > width && width <= 430 && height >= 700) {
      const top = await s.page.locator(".library-shell .book-jacket").first().evaluate(el => el.getBoundingClientRect().top);
      if (top > height * .45) shelf.primary.push(`first cover at ${Math.round(top)} px, below 45 % of ${height}`);
    }
    const addCard = await onFirstScreen(s.page, '.sh-navigation [data-tab="add"]');
    if (addCard) shelf.primary.push(`add-book card off the first screen: ${addCard}`);
    report(`${tag} shelf`, shelf);
    // «Добавить свою книгу» → the photo step: no clipped label, every icon inside its button (coordinator review 2026-12-18).
    await s.page.locator('.sh-navigation [data-tab="add"]').first().evaluate(el => el.click());
    await s.page.locator(".tale-photo-add button").first().waitFor({ timeout: 30000 });
    await s.page.waitForTimeout(250);
    const photoStep = { rows: [], columns: [], primary: [], colours: [], overflow: [] };
    photoStep.overflow.push(...await s.page.locator(".tale-photo-add button").evaluateAll(buttons => buttons.flatMap(button => {
      const r = button.getBoundingClientRect(), out = [];
      const name = button.textContent.trim();
      if (button.scrollWidth > button.clientWidth + 1) out.push(`«${name}» label clipped (${button.scrollWidth} > ${button.clientWidth})`);
      for (const icon of button.querySelectorAll("svg")) {
        const i = icon.getBoundingClientRect();
        if (i.left < r.left - 1 || i.right > r.right + 1 || i.top < r.top - 1 || i.bottom > r.bottom + 1) out.push(`«${name}» icon outside the button`);
      }
      if (r.left < 0 || r.right > innerWidth + 1) out.push(`«${name}» off the screen`);
      return out;
    })));
    const heights = await s.page.locator(".tale-photo-add button").evaluateAll(buttons => buttons.map(b => Math.round(b.getBoundingClientRect().height)));
    if (new Set(heights).size > 1) photoStep.rows.push(`photo buttons of different heights ${heights.join("/")}`);
    report(`${tag} add-book photo step`, photoStep);
    await s.page.keyboard.press("Escape");
    await s.page.locator(".tale-photo-add").waitFor({ state: "detached" });
    await s.page.goto(`${base}/home?profile=kid`);
    await s.page.locator(".sh-hud").waitFor({ timeout: 60000 });
    await s.page.waitForTimeout(250);
    const home = await designIssues(s.page, { root: ".sh-hud" });
    const tabs = await s.page.locator(".sh-navigation > *").evaluateAll(items => items.map(item => item.dataset.tab));
    if (tabs.join() !== "home,add,library") home.primary.push("Expected Home / Add / Books");
    const scan = await onFirstScreen(s.page, '.sh-navigation [data-tab="add"]');
    if (scan) home.primary.push(`«Добавить» off the first screen: ${scan}`);
    report(`${tag} home`, home);
    await s.page.locator(".sh-market-button").click();
    for (const tab of [0, 1, 2]) {
      await s.page.locator(".sh-market .sh-tabs [role=tab]").nth(tab).click();
      await s.page.waitForTimeout(250);
      // A list of equal offers: no single primary action to check.
      const issues = await designIssues(s.page, { root: ".sh-market" });
      if (tab === 1) {
        const jackets = await s.page.locator(".sh-tale-open").evaluateAll(cards => cards.slice(0, 4).map(card => {
          const img = card.querySelector(".jacket-picture");
          const { width, height } = img.getBoundingClientRect();
          return width >= card.clientWidth * .8 && Math.abs(width / height - 1.5) < .05 && getComputedStyle(img).objectFit === "contain";
        }));
        if (!jackets.length || !jackets.every(Boolean)) issues.overflow.push("Tale jackets must fill the card at their natural ratio");
      }
      report(`${tag} market ${tab}`, { ...issues, primary: [] });
    }
    await s.context.close();
  }
} finally { await h.stop(); }
console.log(bad.length ? `${bad.length} screens fail` : "OK");
if (bad.length) process.exit(1);
