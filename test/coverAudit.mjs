import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

// Exercise the real shelf component, including the title-only copies left behind by older imports.
export async function auditCovers(vite) {
  const { BookJacket } = await vite.ssrLoadModule("/src/components/BookJacket.tsx");
  const { IllustrationAgeProvider } = await vite.ssrLoadModule("/src/components/IllustrationAge.ts");
  const { selectJacket } = await vite.ssrLoadModule("/src/lib/bookJackets.ts");
  const { libraryShelf } = await vite.ssrLoadModule("/src/lib/licensedLibrary.ts");
  const { scienceShelf } = await vite.ssrLoadModule("/src/lib/scienceShelf.ts");
  const { storyPlans, planNames, tellPlan } = await vite.ssrLoadModule("/src/lib/storyGen.ts");
  const starters = JSON.parse(await readFile(new URL("../src/lib/starterBooks.json", import.meta.url), "utf8"));
  const languages = ["ru", "kk", "en"];
  const counts = { ru: 0, kk: 0, en: 0 };
  const plans = languages.flatMap(language => storyPlans.map(plan => {
    const [title, ...pages] = tellPlan(plan, language, planNames(plan, language)[0]);
    return { language, title, pages, origin: "generated", coverEmoji: "✨", isCustom: true, plan: plan.id };
  }));
  const files = new Set();
  function checkPicture(src) {
    if (src.startsWith("data:image/svg+xml")) {
      const svg = decodeURIComponent(src.slice(src.indexOf(",") + 1));
      assert.match(svg, /<svg .*viewBox=/);
      assert.doesNotMatch(svg, /<text|\p{Extended_Pictographic}/u);
    } else {
      assert.match(src, /^\/src\/assets\/.+\.webp$/u);
      files.add(src);
    }
  }

  for (const book of [...libraryShelf, ...starters, ...scienceShelf, ...plans]) {
    counts[book.language]++;
    const { title, language } = book;
    const old = { title, language, isCustom: true, coverEmoji: "📖" };
    const imported = { ...old, title: "«" + title.toUpperCase().replaceAll("Ё", "Е").replaceAll("'", "’") + "»",
      origin: "wikisource", coverEmoji: "🌐", coverUrl: "https://example.org/unrelated.jpg" };
    for (const band of ["6-7", "8-9", "10-11", "12-14"]) {
      const choice = selectJacket(book, band, []);
      assert.ok(!choice.id.startsWith("pattern-"), title);
      if (book.coverUrl) assert.equal(choice.src, book.coverUrl, title);
      if (book.plan) assert.ok(choice.id.startsWith("plan-" + book.plan) || choice.id === "plate-" + book.plan + "-1", title);
      checkPicture(choice.src);
      for (const copy of [book, old, imported]) {
        const html = renderToStaticMarkup(createElement(IllustrationAgeProvider, { value: band }, createElement(BookJacket, { book: copy })));
        assert.ok(html.includes('src="' + choice.src.replaceAll("'", "&#x27;") + '"'), title + " — " + band);
      }
    }

    // Simulate both failed HD candidates and failed local downloads. Every chain terminates.
    const failed = [];
    let done = false;
    for (let i = 0; i < (book.pages?.length ?? 0) * 2 + 16; i++) {
      const choice = selectJacket(book, "10-11", failed);
      checkPicture(choice.src);
      if (choice.src.startsWith("data:image/svg+xml")) { done = true; break; }
      const rejected = choice.srcSet ?? choice.src;
      assert.ok(!failed.includes(rejected), title + " retried a broken picture");
      failed.push(rejected);
      if (choice.srcSet) {
        const retry = selectJacket(book, "10-11", failed);
        assert.equal(retry.src, choice.src);
        assert.equal(retry.srcSet, undefined);
      }
    }
    assert.ok(done, title + " has no offline fallback");
  }
  for (const src of files) {
    const data = await readFile(new URL(".." + src, import.meta.url));
    assert.equal(data.toString("ascii", 8, 12), "WEBP", src);
  }
  const custom = { title: "Стихотворения в прозе", language: "ru", isCustom: true, coverEmoji: "📖", pageImages: ["/user/photo.jpg"] };
  assert.equal(selectJacket(custom, "8-9", []).src, "/user/photo.jpg");
  assert.match(selectJacket(custom, "8-9", ["/user/photo.jpg"]).src, /turgenev-prose-cover/);
  for (const language of languages) {
    const unknown = { title: "My personal notes", language, isCustom: true, coverEmoji: "🐙" };
    checkPicture(selectJacket(unknown, "8-9", []).src);
  }
  console.log("Covers verified in four age bands, including old copies and download failures", counts);
}
