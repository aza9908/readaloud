import { readAloudIfAsked } from "./fixtures/readMode.mjs";
import assert from "node:assert/strict";
import { shelfLanguages, openShelf } from "./childShell.browser.mjs";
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
  // Bands of 2026-12-11; 10-11 and 12-14 share the older drawn edition.
  const cases = [[7, "6-7"], [9, "8-9"], [11, "10-11"], [13, "12-14"]];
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
  const bookmark = page.getByRole("button", { name: /^(Остановиться и продолжить позже|Тоқтап, кейін жалғастыру)$/ });
  await bookmark.click();
  for (const [age, band] of cases) {
    await page.getByRole("button", { name: "Читатели", exact: true }).click();
    await page.locator(".profile-grid").getByText("Пилот " + age, { exact: true }).click();
    await openShelf(page);
    await shelfLanguages(page).getByRole("button", { name: /Русский/ }).click();
    const topics = page.getByRole("group", { name: "Темы книг" });
    await topics.evaluate(group => group.scrollIntoView({ block: "center", inline: "nearest" }));
    if (age === 7) await inspect?.("youngest-shelf");
    await page.locator(`[data-book-id="${bookId}"] .shelf-choice`).click(); await readAloudIfAsked(page);
    await page.getByRole("dialog", { name: "Продолжить чтение?" }).getByRole("button", { name: "Продолжить", exact: true }).click();
    const figure = page.locator(`.reader-illustration[data-art="plate-berries-4"][data-age-band="${band}"]`);
    const img = figure.getByRole("img", { name: /барсук/ });
    sources.push(await img.evaluate(async el => { await el.decode(); return el.currentSrc; }));
    assert.match(await page.locator(".reading-canvas").innerText(), /Мимо шёл старый барсук/);
    await figure.scrollIntoViewIfNeeded();
    await inspect?.("badger-" + band);
    await bookmark.click();
  }
  assert.equal(new Set(sources).size, 3);
  assert.equal(sources[2], sources[3], "10-11 and 12-14 show the same older edition");
  assert.equal(wrongRequests, 0);
}
