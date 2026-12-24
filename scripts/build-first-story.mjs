import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync, existsSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { build } from "vite";
import react from "@vitejs/plugin-react";

const out = resolve("dist-onboarding");
const base = "/onboarding/";
if (existsSync(out) && readdirSync(out).length) throw Error("Output directory must be empty");
mkdirSync(resolve(out, "assets"), {recursive:true});

function picture(path) {
  const bytes = readFileSync(path);
  const dest = "assets/story-" + createHash("sha256").update(bytes).digest("hex").slice(0,18) + "." + path.split(".").pop();
  writeFileSync(resolve(out,dest), bytes);
  return base + dest;
}
const catalogue = JSON.parse(readFileSync("src/lib/libraryBooks.json","utf8"));
const pages = {};
for (const id of ["folk-ru-kurochka-ryaba", "folk-kk-bauyrsaq", "folk-en-gingerbread-man"]) {
  const book = catalogue.find(b => b.id === id);
  if (!book || book.source.license !== "LicenseRef-Bookser-Original" || book.pages.length !== book.images.pages.length)
    throw Error("Check edition " + id);
  pages[book.language] = book.pages.map((text,i) => ({
    text, image: picture("src/assets/library/" + book.images.pages[i] + ".webp")
  }));
}
const icon = picture("public/icon-180.png");
const bundle = await build({
  base, envFile: false, publicDir: false, configFile: false,
  plugins:[react(), {name: "woff2-only", enforce:"pre", transform(css, path) {
    if (path.includes("/@fontsource/") && path.endsWith(".css"))
      return css.replace(/,\s*url\([^)]+\.woff\)\s*format\('woff'\)/g,"");
  }}], resolve:{ alias:{ "@":resolve("src") } },
  define:{ __PUBLIC_STORY_PAGES__: JSON.stringify(pages), __STORY_ICON__: JSON.stringify(icon) },
  build:{ write:false, cssCodeSplit:false, assetsInlineLimit:0, target:"es2020",
    rollupOptions:{ input:resolve("scripts/first-story-preview.tsx") } }
});
const outputs = bundle.output;
const js = outputs.find(f => f.type === "chunk" && f.isEntry).fileName;
const css = outputs.find(f => f.fileName.endsWith(".css")).fileName;
for (const file of outputs) {
  if (!/^assets\/[a-zA-Z0-9_.-]+\.(js|css|woff2|webp|png|svg)$/.test(file.fileName)) throw Error(file.fileName);
  writeFileSync(resolve(out,file.fileName),file.type === "chunk" ? file.code : file.source);
}
writeFileSync(resolve(out,"index.html"), `<!doctype html>
<html data-shell="shyrak" lang="ru">
<head>
<meta charset="utf-8">
<meta name="application-name" content="Bookser First Story">
<meta name="robots" content="noindex,nofollow">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="#071127">
<meta http-equiv="Content-Security-Policy" content="default-src 'none';script-src 'self';style-src 'self' 'unsafe-inline';media-src 'self';connect-src 'none';img-src 'self' data:;font-src 'self' data:;base-uri 'none';form-action 'none'">
<title>Bookser · Первая сказка</title>
<link rel="icon" href="${icon}">
<link rel="stylesheet" href="${base + css}">
<script type="module" src="${base + js}"></script>
</head>
<body><div id="root"></div><noscript>Для просмотра Bookser включите JavaScript.</noscript></body>
</html>`);
console.log("Prepared Bookser preview with", Object.keys(pages).length, "stories.");
