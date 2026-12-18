import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer } from "vite";
import { berryStory } from "./fixtures/berry-story.mjs";

const vite = await createServer({ server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true, include: [] }, appType: "custom" });
const local = file => new URL(".." + file, import.meta.url);
const load = file => readFile(local(file), "utf8").then(JSON.parse);
try {
  const { pageIllustrations } = await vite.ssrLoadModule("/src/lib/pageIllustrations.ts");
  const { agePicture, readerIllustrationBand } = await vite.ssrLoadModule("/src/lib/ageIllustrations.ts");
  const { storySequences } = await vite.ssrLoadModule("/src/lib/storySequences.ts");
  const { subjectPicture } = await vite.ssrLoadModule("/src/lib/passageSubjects.ts");
  // Bands since 2026-12-11; a profile saved at 4 reads as a 6-year-old.
  assert.deepEqual([4, "7", 8, 11, 13, 17].map(readerIllustrationBand), ["6-7", "6-7", "8-9", "10-11", "12-14", "12-14"]);
  // 10-11 and 12-14 share the drawn 10-12 edition, so three bands show three distinct editions.
  const bands = ["7", 8, 11].map(readerIllustrationBand);
  assert.equal(agePicture({ id: "x", page: "/x.webp" }, "12-14"), agePicture({ id: "x", page: "/x.webp" }, "10-11"));
  assert.equal(readerIllustrationBand(null), "8-9");
  const checked = new Map();
  async function imageDigest(url) {
    if (!checked.has(url)) {
      const bytes = await readFile(local(url));
      assert.equal(bytes.toString("ascii", 8, 12), "WEBP");
      checked.set(url, createHash("sha256").update(bytes).digest("hex"));
    }
    return checked.get(url);
  }
  async function checkArt(art) {
    assert.equal(art.kind, "scene");
    assert.ok(art.alt);
    const urls = bands.map(band => agePicture(art, band));
    assert.equal(new Set(urls).size, 3, "Three distinct images for " + art.id);
    assert.equal(agePicture(art, "12-14"), agePicture(art, "10-11"), "12-14 uses the older edition for " + art.id);
    const hashes = await Promise.all(urls.map(imageDigest));
    assert.equal(new Set(hashes).size, 3, "Each age has its own artwork for " + art.id);
  }
  let scenes = 0;
  for (const story of await load("/src/lib/starterBooks.json")) {
    const pages = story.text.trim().split(/\n\s*\n/);
    const book = { ...story, pages };
    const full = pageIllustrations(book);
    const expected = storySequences[book.language + ":" + book.title.trim().toLowerCase().replace(/[’‘]/g, "'")];
    assert.deepEqual(full.map(p => p.art.id), expected.map(a => a.id));
    for (const picture of full) await checkArt(picture.art);
    scenes += full.length;
    const combined = pageIllustrations({ ...book, title: "Another title", pages: [pages.slice(0, 2).join("\n\n"), ...pages.slice(2)] });
    assert.equal(combined[0].art.id, full[0].art.id);
    assert.equal(combined.at(-1).art.id, full.at(-1).art.id);
    const different = pageIllustrations({ ...book, pages: ["Совершенно другой текст."] });
    assert.equal(different[0].art.kind, "initial");
  }
  assert.equal(scenes, 82);
  for (const book of await load("/seed/books.sample.json")) {
    const pages = book.text.trim().split(/\n\s*\n/);
    const pictures = pageIllustrations({ ...book, pages });
    assert.equal(new Set(pictures.map(p => p.art.id)).size, pages.length);
    for (const picture of pictures) await checkArt(picture.art);
  }
  const { generateStoryOffline } = await vite.ssrLoadModule("/src/lib/storyGen.ts");
  for (const language of ["ru", "kk", "en"]) {
    const generated = generateStoryOffline({ prompt: "rocket" }, language, 11, 7);
    const pictures = pageIllustrations({ ...generated, language });
    assert.deepEqual(pictures.map(p => p.art.id), generated.pages.map((_, i) => "plate-badgerrocket-" + (i + 1)));
    for (const p of pictures) {
      assert.equal(p.art.language, language);
      await checkArt(p.art);
    }
    const short = generateStoryOffline({ prompt: "rocket" }, language, 5, 7);
    assert.equal(pageIllustrations({ ...short, language }).at(-1).art.id, "plate-badgerrocket-6");
  }
  for (const edition of await load("/src/lib/editorialEditions.json")) {
    for (const [id, words, alt] of edition.moments) {
      const page = (id.startsWith("plate-") ? "/src/assets/passage-plates/" : "/src/assets/reading-pages/") + id + ".webp";
      assert.ok(words > 0 && alt);
      await checkArt({ id, page, cover: page, alt, kind: "scene", language: edition.language });
    }
  }
  const { libraryShelf } = await vite.ssrLoadModule("/src/lib/licensedLibrary.ts");
  for (const title of libraryShelf) {
    const art = pageIllustrations(title);
    for (const [i, url] of (title.pageImages ?? []).entries()) {
      if (url) assert.deepEqual(art[i].originals, [url], title.id + " page " + (i+1));
    }
  }
  // Both the built-in edition and older shelf copies must render the same butterfly,
  // including when an import has no usable photo or its source is Wikisource.
  const { BookJacket } = await vite.ssrLoadModule("/src/components/BookJacket.tsx");
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const jacket = book => renderToStaticMarkup(createElement(BookJacket, { book }));
  const prose = libraryShelf.find(book => book.id === "bookser-library-pd-turgenev-stikhotvoreniya-ru");
  const old = { language: "ru", title: "Стихотворения в прозе", coverEmoji: "📖", isCustom: true };
  for (const book of [prose, old, { ...old, origin: "wikisource", coverEmoji: "🌐" }]) {
    const html = jacket(book);
    assert.ok(html.includes('src="' + prose.coverUrl + '"'));
    assert.ok(html.includes("turgenev-prose-cover-1600.webp?v=butterfly 1600w"));
  }
  assert.ok(jacket({ ...old, coverUrl: "/family.webp" }).includes('src="/family.webp"'));
  assert.ok(!jacket({ ...old, title: "Песни в прозе" }).includes(prose.coverUrl));
  await (await import("./coverAudit.mjs")).auditCovers(vite);
  await (await import("./readerScenes.mjs")).auditReaderScenes(vite);
  const fables = libraryShelf.find(book => book.id === "bookser-library-pd-krylov-basni-ru");
  const scenesByPage = [1,1,2,3,4,4,5,5,6,6,7,7,8,8,8];
  assert.match(fables.pages[3], /^Лебедь, Щука и Рак/);
  assert.deepEqual(pageIllustrations(fables).map(p => p.originals[0]),
    scenesByPage.map(n => "/src/assets/library/krylov-fables-0" + n + ".webp"));
  const prompts = await load("/seed/illustration-prompts.json");
  assert.deepEqual(prompts.books["pd-krylov-basni-ru"].pages, scenesByPage);

  const generated = { title: "Любое название", pages: berryStory, language: "ru", origin: "generated",
    coverUrl: "/paleontology.jpg", pageImages: berryStory.map(() => "/paleontology.jpg") };
  const berry = pageIllustrations(generated);
  assert.deepEqual(berry.map(p => p.art.id), berryStory.map((_, i) => "plate-berries-" + (i + 1)));
  assert.deepEqual(berry.map(p => p.originals), berryStory.map(() => []));
  assert.match(berry[2].art.alt, /белка/);
  assert.match(berry[3].art.alt, /барсук/);
  assert.match(berry[5].art.alt, /корзину/);
  assert.equal(pageIllustrations({ ...generated, origin: "wikisource" })[0].originals.length, 0);
  const unknown = { title: "Дневник", language: "ru", coverEmoji: "📖", pages: Array.from({ length: 2200 }, () => "Мы продолжили путь.") };
  const notes = pageIllustrations(unknown);
  assert.ok(notes.every((p, i) => p.art.kind === "initial" && p.art.pageNumber === i + 1 && p.art.excerpt === unknown.pages[i]));
  assert.equal(new Set(notes.map(p => p.art.id)).size, notes.length);
  assert.deepEqual(pageIllustrations(structuredClone(unknown)), notes);
  const originals = { ...unknown, pages: unknown.pages.slice(0, 5), coverUrl: "/cover.jpg",
    pageImages: [" /first.jpg ", "/broken.jpg", "/first.jpg", "/assigned.jpg", null] };
  assert.deepEqual(pageIllustrations(originals).map(p => p.originals), [["/first.jpg"], ["/broken.jpg"], [], ["/assigned.jpg"], []]);
  assert.deepEqual(pageIllustrations({ ...originals, pageImages: [] })[0].originals, []);
  assert.deepEqual(pageIllustrations({ ...unknown, coverEmoji: "🌐", pages: ["Идём."], pageImages: ["https://upload.wikimedia.org/wikipedia/commons/f/f1/plate.jpg"] })[0].originals, []);
  for (const [language, text] of [["ru", "барсук"], ["kk", "борсық"], ["en", "badger"]]) {
    const art = subjectPicture(text, language, new Set());
    assert.equal(art.id, "motif-badger");
    await checkArt(art);
  }
  assert.equal(subjectPicture("футболка ракетка", "ru", new Set()), undefined);
  console.log("Verified catalogue editions in four age bands, repagination, legacy image provenance, multilingual subjects and 2,200 stable page initials.");
} finally { await vite.close(); }
