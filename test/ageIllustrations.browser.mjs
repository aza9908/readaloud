import assert from "node:assert/strict";
import { berryStory } from "./fixtures/berry-story.mjs";

const wordCount = pages => pages.join(" ").trim().split(/\s+/).length;

export async function checkAgeEditions({ page, db, ownerId, profileId, inspect }) {
  const profiles = db.collection("users").doc(ownerId).collection("profiles");
  const familyReader = (await profiles.doc(profileId).get()).data();
  const bookId = profileId + "-berries";
  const book = { ownerId, title: "Лесная поляна", isCustom: true, language: "ru", origin: "generated", band: "6-7",
    pages: berryStory, totalWords: wordCount(berryStory), coverEmoji: "✨", pageImages: berryStory.map(() => "/unrelated-fossil.jpg") };
  const batch = db.batch();
  batch.set(db.doc("books/" + bookId), book);
  const cases = [[4, "4-5"], [7, "6-7"], [9, "8-9"], [12, "10-12"]];
  for (const [age, band] of cases) {
    const child = profiles.doc("reader-" + band);
    batch.set(child, { ...familyReader, name: "Пилот " + age, age, defaultLanguage: "ru", lastBookFit: "match" });
    batch.set(child.collection("sessions").doc("bookmark"), { bookId, bookTitle: book.title, language: "ru",
      startedAt: Date.now() - 40000, updatedAt: Date.now(), durationMs: 40000, currentPage: 3, currentWordIndex: 0,
      wordsRead: wordCount(berryStory.slice(0, 3)), wpm: 35, completed: false });
  }
  await batch.commit();
  let wrongRequests = 0;
  await page.route("**/unrelated-fossil.jpg", route => { wrongRequests++; return route.abort(); });
  const sources = [];
  const bookmark = page.getByRole("button", { name: "Остановиться и продолжить позже" });
  await bookmark.click();
  for (const [age, band] of cases) {
    await page.getByRole("button", { name: "Читатели", exact: true }).click();
    await page.locator(".profile-grid").getByText("Пилот " + age, { exact: true }).click();
    await page.getByRole("group", { name: "Язык книг" }).getByRole("button", { name: /Русский/ }).click();
    const allAges = page.getByRole("group", { name: "Возраст читателя" }).getByRole("button", { name: "Все", exact: true });
    // Bring the filter above the fixed bottom bar, as on a phone after scrolling down from the shelf header.
    await allAges.evaluate(button => button.scrollIntoView({ block: "center", inline: "nearest" }));
    if (age === 4) await inspect?.("youngest-shelf");
    await allAges.click();
    await page.locator(`[data-book-id="${bookId}"] .shelf-choice`).click();
    await page.getByRole("dialog", { name: "Продолжить чтение?" }).getByRole("button", { name: "Продолжить", exact: true }).click();
    const figure = page.locator(`.reader-illustration[data-art="plate-berries-4"][data-age-band="${band}"]`);
    const img = figure.getByRole("img", { name: /барсук/ });
    sources.push(await img.evaluate(async el => { await el.decode(); return el.currentSrc; }));
    assert.match(await page.locator(".reading-canvas").innerText(), /Мимо шёл старый барсук/);
    await figure.scrollIntoViewIfNeeded();
    await inspect?.("badger-" + band);
    await bookmark.click();
  }
  assert.equal(new Set(sources).size, 4);
  assert.equal(wrongRequests, 0);
}
