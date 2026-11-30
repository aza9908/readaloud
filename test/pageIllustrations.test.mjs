import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createServer } from "vite";

const vite = await createServer({
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true, include: [] },
  appType: "custom",
});
try {
  const { pageIllustrations } = await vite.ssrLoadModule("/src/lib/pageIllustrations.ts");
  const catalogue = JSON.parse(await readFile(new URL("../src/lib/starterBooks.json", import.meta.url), "utf8"));
  const signature = ({ art }) => art.kind === "table"
    ? [art.backdrop, art.hero, art.detail, art.reversed, art.accent?.src, art.accent?.left].join("|")
    : art.page;
  function unique(pages) {
    assert.equal(new Set(pages.map(signature)).size, pages.length, "Every displayed composition is different");
    for (const { art } of pages) {
      assert.ok(art.alt);
      for (const path of art.kind === "table" ? [art.backdrop, art.hero, art.detail] : [art.page]) assert.match(path, /\.webp/);
    }
  }
  let scenes = 0;
  for (const story of catalogue) {
    const pages = story.text.trim().split(/\n\s*\n/);
    const book = { ...story, id: story.title, pages };
    const full = pageIllustrations(book);
    unique(full);
    assert.ok(full.every(p => p.art.kind === "scene" && p.art.language === book.language));
    scenes += full.length;
    const grouped = pageIllustrations({ ...book, pages: [pages.slice(0, 2).join("\n\n"), ...pages.slice(2)] });
    unique(grouped);
    assert.equal(grouped[0].art.id, full[0].art.id);
    assert.equal(grouped[grouped.length - 1].art.id, full[full.length - 1].art.id);
  }
  assert.equal(scenes, 82);
  const manual = { id: "old-upload", title: "Дневник", language: "ru", coverEmoji: "📖",
    isCustom: true, pages: Array.from({ length: 2200 }, (_, i) => i % 3 === 0 ? "В лесу были деревья." : "Мы продолжили путь.") };
  const pictures = pageIllustrations(manual);
  unique(pictures);
  assert.deepEqual(pageIllustrations(structuredClone(manual)).map(signature), pictures.map(signature));
  const imported = { ...manual, pages: manual.pages.slice(0, 5),
    pageImages: [" /first.jpg ", "/broken.jpg", "/first.jpg", "/assigned.jpg", null], coverUrl: "/assigned.jpg" };
  assert.deepEqual(pageIllustrations(imported).map(p => p.originals),
    [["/first.jpg"], ["/broken.jpg"], [], ["/assigned.jpg"], []]);
  const cover = pageIllustrations({ ...imported, coverUrl: "/cover.jpg" });
  assert.deepEqual(cover[0].originals, ["/first.jpg", "/cover.jpg"]);
  unique(cover);
  console.log("Verified 82 story scenes, combined paragraphs, original illustrations and 2,200 distinct, reproducible page compositions.");
} finally {
  await vite.close();
}
