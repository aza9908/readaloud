import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

// Exercise the final image element as well as the art selectors. An original
// must win over a keyword motif or an illuminated initial, including on iOS.
export async function auditReaderScenes(vite) {
  const { StoryScene } = await vite.ssrLoadModule("/src/components/StoryScene.tsx");
  const { IllustrationAgeProvider } = await vite.ssrLoadModule("/src/components/IllustrationAge.ts");
  const { agePicture } = await vite.ssrLoadModule("/src/lib/ageIllustrations.ts");
  const { libraryShelf, LIBRARY_PREFIX } = await vite.ssrLoadModule("/src/lib/licensedLibrary.ts");
  const { scienceShelf } = await vite.ssrLoadModule("/src/lib/scienceShelf.ts");
  const { pageIllustrations } = await vite.ssrLoadModule("/src/lib/pageIllustrations.ts");
  const { withEditionPictures } = await vite.ssrLoadModule("/src/lib/pageOriginals.ts");
  const { planNames, tellPlan, storyPlans } = await vite.ssrLoadModule("/src/lib/storyGen.ts");
  const { books, sets } = JSON.parse(await readFile(new URL("../seed/illustration-prompts.json", import.meta.url), "utf8"));
  const displayed = (picture, language, band = "8-9") => {
    const scene = createElement(StoryScene, { picture, guideLanguage: language });
    const html = renderToStaticMarkup(createElement(IllustrationAgeProvider, { value: band }, scene));
    return html.match(/<img\b[^>]*?\ssrc="([^"]+)"/u)?.[1];
  };
  for (const book of libraryShelf) {
    const { set, pages } = books[book.id.slice(LIBRARY_PREFIX.length)];
    assert.equal(pages.length, book.pages.length, book.title);
    for (const [i, picture] of pageIllustrations(book).entries()) {
      assert.ok(sets[set].scenes[pages[i] - 1], book.title + " has no such scene " + pages[i]);
      const expected = "/src/assets/library/" + set + "-" + String(pages[i]).padStart(2, "0") + ".webp";
      assert.equal(displayed(picture, book.language), expected, book.title + " p." + (i + 1));
    }
  }

  for (const edition of [...libraryShelf, ...scienceShelf]) {
    const old = { ...edition, id: "saved", isCustom: true, origin: "wikisource", pageImages: undefined };
    const restored = await withEditionPictures(old);
    assert.equal(restored.id, old.id);
    assert.equal(restored.pages, old.pages);
    assert.deepEqual(pageIllustrations(restored).map(p => p.originals[0]), edition.pageImages, edition.title);
    const different = { ...old, pages: ["A different story", ...old.pages.slice(1)] };
    const uploaded = { ...old, origin: undefined, pageImages: ["/family.jpg"] };
    assert.equal(await withEditionPictures(different), different);
    assert.equal(await withEditionPictures(uploaded), uploaded);
  }

  // Several collections had been divided into equal intervals instead of by story.
  // Check actual passage anchors so an unrelated scene cannot return on regeneration.
  function anchor(id, page, words, number) {
    const book = libraryShelf.find(b => b.id === LIBRARY_PREFIX + id);
    assert.match(book.pages[page - 1], words);
    assert.equal(books[id].pages[page - 1], number, id + " p." + page);
  }
  anchor("pd-turgenev-stikhotvoreniya-ru", 7, /молоком/, 2);
  anchor("pd-turgenev-stikhotvoreniya-ru", 10, /парохода/, 3);
  anchor("pd-turgenev-stikhotvoreniya-ru", 17, /два белых голубя/, 5);
  anchor("pd-pushkin-saltan-ru", 7, /волна моя/, 3);
  anchor("pd-pushkin-saltan-ru", 9, /лебед/iu, 5);
  anchor("folk-kk-sabalaq", 4, /боран/, 3);
  anchor("pd-abai-qara-sozder-kk", 8, /білім-ғылымды/, 4);
  anchor("pd-aesop-little-fables-en", 8, /fowls from Farmer Brown/, 5);
  anchor("pd-wilde-rocket-en", 35, /the Frog/, 6);
  anchor("pd-wilde-rocket-en", 42, /the Dragon-fly/, 7);
  for (const id of ["folk-ru-verblyud-roga", "folk-kk-tuie-men-bugy", "folk-en-camel-and-deer"]) {
    // The camel has the antlers at the beginning; the deer wears them after the loan.
    assert.deepEqual(books[id].pages.slice(0, 2), [7, 3]);
    assert.deepEqual(books[id].pages.slice(-5), [2, 5, 6, 8, 8]);
  }

  for (const book of scienceShelf) {
    const scenes = pageIllustrations(book).map(p => displayed(p, book.language));
    assert.equal(new Set(scenes).size, book.pages.length, book.title);
    for (const src of scenes) assert.match(src, /^data:image\/svg\+xml/);
  }

  function checkEditions(picture, language, title) {
    assert.equal(picture.art.kind, "scene", title);
    for (const band of ["6-7", "8-9", "10-11", "12-14"]) {
      assert.equal(displayed(picture, language, band), agePicture(picture.art, band), title + " " + band);
    }
  }
  const starters = JSON.parse(await readFile(new URL("../src/lib/starterBooks.json", import.meta.url), "utf8"));
  // The installer uses pages. Splitting text by paragraphs alone misses the
  // short page breaks that used to replace these illustrations with initials.
  const splitScenes = new Map([
    ["Колобок", [1, 1, 2, 3, 3, 4, 5, 6, 6, 6, 6]],
    ["Теремок", [1, 2, 2, 3, 4, 5]],
    ["Маша и медведь", [1, 2, 3, 4, 5, 5]],
  ]);
  for (const book of starters) {
    const pictures = pageIllustrations({ ...book, pages: book.text.trim().split(/\n\s*\n/) });
    for (const picture of pictures) checkEditions(picture, book.language, book.title);
    const installed = pageIllustrations(book);
    for (const picture of installed) checkEditions(picture, book.language, book.title);
    const order = splitScenes.get(book.title) ?? pictures.map((_, i) => i + 1);
    assert.deepEqual(installed.map(p => p.art.id), order.map(n => pictures[n - 1].art.id), book.title);
  }
  const { libraryKey, librarySrcSet } = await vite.ssrLoadModule("/src/lib/libraryHd.ts");
  // The remote HD name is stable and may still resolve to the previous illustration.
  const replaced = JSON.parse(await readFile(new URL("../scripts/library-hd-exclude.json", import.meta.url), "utf8"));
  for (const { key } of replaced) {
    assert.equal(libraryKey(`/assets/${key}-AaBb_Cd3.webp`), null, key);
    const url = `/src/assets/library/${key}.webp`;
    const detail = `/src/assets/library-detail/${key}-detail.webp`;
    assert.equal(librarySrcSet(url), `${url} 768w, ${detail} 1536w`, key);
  }
  assert.equal(libraryKey("https://example.org/assets/rybak-11.webp"), null);
  assert.equal(libraryKey("/assets/rybak-11-AaBb_Cd3.webp"), "rybak-11");
  assert.match(librarySrcSet("/src/assets/library/rybak-11.webp"), / 864w, /);
  assert.match(librarySrcSet("/src/assets/library/turgenev-prose-cover.webp"), / 720w, .*2400.webp\?v=butterfly 2400w$/);
  for (const language of ["ru", "kk", "en"]) {
    for (const plan of storyPlans) {
      const [title, ...pages] = tellPlan(plan, language, planNames(plan, language)[0]);
      const pictures = pageIllustrations({ title, pages, language, origin: "generated" });
      for (const picture of pictures) checkEditions(picture, language, title);
      if (plan.id === "badgerrocket") {
        assert.match(pages[0], /Динара|Dinara/u);
        assert.match(displayed(pictures[0], language), /plate-badgerrocket-1\.webp$/);
      }
    }
  }
}
