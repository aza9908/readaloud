// Helpers for the browser suites since a child's card opens the home tab, not the shelf.
// openShelf: from any child tab to «Книги» (the library). dismissRewards: close the reward sheet
// whenever it covers the screen (coins or a finished book since the last visit to home).

/** Tap the «Книги» tab and wait for the library. */
export async function openShelf(page) {
  await page.locator('.child-tab[data-tab="library"]').click();
  await page.waitForURL("**/library?profile=*");
}

/** Close the celebratory reward sheet whenever it appears over an action. */
export function dismissRewards(page) {
  return page.addLocatorHandler(page.locator(".reward-sheet"), async sheet => {
    await sheet.getByRole("button", { name: /^(Ура!|Жасасын!|Yay!)$/ }).click();
  });
}
