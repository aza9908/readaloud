// A family's own book asks how to read it («Мои книги»). Suites that read aloud pick that card;
// for a library book no chooser comes and this returns at once.
export async function readAloudIfAsked(page) {
  const card = page.locator(".mode-sheet .mode-card[data-mode='aloud']");
  if (await card.waitFor({ timeout: 2500 }).then(() => true, () => false)) await card.click();
}
