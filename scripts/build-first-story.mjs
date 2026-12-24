import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync, existsSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { build } from "vite";
import react from "@vitejs/plugin-react";
import { voskCsp } from "./vosk-csp.mjs";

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
const icon = picture("public/icon-180.png");
const bundle = await build({
  base, envFile: false, publicDir: false, configFile: false,
  plugins:[voskCsp(), react(), {name: "woff2-only", enforce:"pre", transform(css, path) {
    if (path.includes("/@fontsource/") && path.endsWith(".css"))
      return css.replace(/,\s*url\([^)]+\.woff\)\s*format\('woff'\)/g,"");
  }}], resolve:{ alias:{ "@":resolve("src") } },
  define:{ __STORY_ICON__: JSON.stringify(icon) },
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
<meta http-equiv="Content-Security-Policy" content="default-src 'none';script-src 'self' 'wasm-unsafe-eval';worker-src 'self' blob:;style-src 'self' 'unsafe-inline';media-src 'self';connect-src https://bookser.airl.kz/assets/speech/ data:;img-src 'self' data:;font-src 'self' data:;base-uri 'none';form-action 'none'">
<title>Bookser · Первая сказка</title>
<link rel="icon" href="${icon}">
<link rel="stylesheet" href="${base + css}">
<script type="module" src="${base + js}"></script>
</head>
<body><div id="root"></div><noscript>Для просмотра Bookser включите JavaScript.</noscript></body>
</html>`);
const forbidden = /shyraq-flame|(?:bauyrsaq|gingerbread|kurochka)-0[2-9]|libraryBooks|__PUBLIC_STORY_PAGES__/;
if (outputs.some(f => forbidden.test(f.fileName) || (f.type === "chunk" && forbidden.test(f.code)))) throw Error("Unexpected preview content");
console.log("Built three one-page samples using the shared Bookser mascot.");
