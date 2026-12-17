// Helpers for the browser suites since a child's card opens the home tab, not the shelf.
// openShelf: from any child tab to «Книги» (the library). dismissRewards: close the reward sheet
// whenever it covers the screen (coins or a finished book since the last visit to home).

/** The picker changes the language of the app as well as the books. */
export function shelfLanguages(page) {
  return page.getByRole("group", { name: /^(Язык книг|Кітап тілі|Book language)$/ });
}

/** Tap the «Книги» tab and wait for the library. In the campfire shell (VITE_SHELL=shyrak, the default)
 * home has no tab bar: the shelf is Маркет → Сказки → «Вся полка». */
export async function openShelf(page) {
  const tab = page.locator('.child-tab[data-tab="library"]');
  const market = page.locator(".sh-market-button");
  await tab.or(market).first().waitFor();
  if (await tab.count()) await tab.click();
  else {
    await market.click();
    await page.locator("#sh-tab-tales").click();
    await page.locator(".sh-market .sh-link").click();
  }
  await page.waitForURL("**/library?profile=*");
}

/** Close the celebratory reward sheet whenever it appears over an action. */
export function dismissRewards(page) {
  return page.addLocatorHandler(page.locator(".reward-sheet"), async sheet => {
    await sheet.getByRole("button", { name: /^(Ура!|Жасасын!|Yay!)$/ }).click();
  });
}

/**
 * Nothing in a child screen's cards may be cut off on a small Android phone, also with the large
 * system font (root font 130%): no element inside a card, the header, Shyraq's bubble, library tools or the tabs is
 * wider than its box, and the page never scrolls sideways. Returns the offenders for the message.
 */
export async function clippedOnSmallPhone(page, ready = ".child-tabs") {
  // A separate page of the same session, so the caller's viewport and zoom stay untouched
  // (resizing a mobile page back and forth left WebKit/Chromium scaled and broke later steps).
  const probe = await page.context().newPage();
  const offenders = [];
  try {
    await probe.setViewportSize({ width: 360, height: 780 });
    await probe.goto(page.url());
    await probe.locator(ready).first().waitFor();
    await probe.evaluate(async () => { await document.fonts.ready; });
    await probe.waitForTimeout(600);
    for (const zoom of ["", "130%"]) {
      await probe.evaluate(zoom => { document.documentElement.style.fontSize = zoom; }, zoom);
      await probe.waitForTimeout(150);
      offenders.push(...await probe.evaluate(zoom => {
        const found = [];
        if (document.documentElement.scrollWidth > innerWidth + 1) found.push(`${zoom || "100%"} page ${document.documentElement.scrollWidth}px wide`);
        const roots = document.querySelectorAll(".child-shell :is(.kid-card, .child-bar, .shyraq-says, .child-tabs, .library-tools, .feed-top)");
        for (const root of roots) {
          for (const control of root.querySelectorAll(".child-tab, .library-tools :is(button,a), .feed-arrows button")) {
            const { width, height } = control.getBoundingClientRect();
            if (Math.min(width, height) < 44) found.push(`${zoom || "100%"} ${control.outerHTML.slice(0, 48)} under 44px`);
          }
          for (const el of [root, ...root.querySelectorAll("*")]) {
            // Screen-reader-only text (1 px boxes), drawings and decorative art that is meant to
            // stick out of its circle (Shyraq's flame, the streak count) are not text being cut.
            if (el.clientWidth <= 2 || el.closest("svg, [aria-hidden=true], .shyraq-says-art")) continue;
            // Ellipsis and line clamps are deliberate: a long name shortens, it is not cut.
            const style = getComputedStyle(el);
            if (style.textOverflow === "ellipsis" || style.webkitLineClamp !== "none") continue;
            if (el.scrollWidth > el.clientWidth + 1) found.push(`${zoom || "100%"} ${el.tagName.toLowerCase()}.${[...el.classList].join(".")} ${el.scrollWidth}>${el.clientWidth}`);
          }
        }
        return found;
      }, zoom));
    }
  } finally {
    await probe.close();
  }
  return offenders;
}
