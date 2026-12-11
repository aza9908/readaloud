import { readFile, writeFile, mkdir, copyFile } from "node:fs/promises";
import { privacy, terms, home, support } from "../website/content.mjs";

const config = JSON.parse(await readFile(new URL("../website/config.json", import.meta.url), "utf8"));
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(config.supportEmail)) {
  throw new Error("Set the confirmed public supportEmail in website/config.json before publishing.");
}
const escape = (v) => String(v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const c = Object.fromEntries(Object.entries(config).map(([key, value]) => [key, escape(value)]));
c.contact = `<a href="mailto:${c.supportEmail}">${c.supportEmail}</a>`;
const out = new URL("../website/dist/", import.meta.url);
await mkdir(out, { recursive: true });
function page(title, description, path, body) {
  return `<!doctype html>
<html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title} — Bookser</title><meta name="description" content="${description}"><link rel="canonical" href="${c.baseUrl}${path}"><link rel="icon" href="/icon.png"><link rel="stylesheet" href="/site.css"></head>
<body><a class="skip" href="#main">Перейти к содержимому</a><header><a class="brand" href="/">Bookser<span aria-hidden="true"> ✦</span></a><nav aria-label="Основная навигация"><a href="/support">Поддержка</a><a href="/privacy">Конфиденциальность</a><a href="/terms">Условия</a></nav></header><main id="main">${body}</main><footer>Bookser · ${c.operator}<br>Поддержка и вопросы о данных: ${c.contact}<br><a href="/privacy">Privacy Policy</a> · <a href="/terms">Terms of Use</a> · <a href="/support">Support</a></footer></body></html>`;
}
for (const [file, title, description, path, render] of [
  ["index.html", "Чтение с интересом", "Bookser помогает детям 6–14 лет полюбить чтение: чтение вслух как полезная игра. Поддержка, политика конфиденциальности и условия использования.", "/", home],
  ["privacy.html", "Политика конфиденциальности / Privacy Policy", "Какие данные использует Bookser, зачем они нужны и как запросить их удаление.", "/privacy", privacy],
  ["terms.html", "Условия использования / Terms of Use", "Условия использования Bookser, подписка Bookser Pro, бесплатный пробный период и отмена подписки.", "/terms", terms],
  ["support.html", "Поддержка / Support", "Помощь с Bookser, покупками, восстановлением доступа и запросами на удаление данных.", "/support", support],
]) await writeFile(new URL(file, out), page(title, description, path, render(c)));
await writeFile(new URL("404.html", out), page("Страница не найдена", "Bookser: страница не найдена.", "/404", '<h1>Страница не найдена</h1><p><a href="/">Вернуться на главную</a></p>'));
await copyFile(new URL("../website/site.css", import.meta.url), new URL("site.css", out));
await copyFile(new URL("../public/icon-192.png", import.meta.url), new URL("icon.png", out));
await writeFile(new URL("robots.txt", out), `User-agent: *\nAllow: /\nSitemap: ${config.baseUrl}/sitemap.xml\n`);
await writeFile(new URL("sitemap.xml", out), `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${["/", "/privacy", "/terms", "/support"].map((path) => `<url><loc>${c.baseUrl}${path}</loc><lastmod>${c.updatedAt}</lastmod></url>`).join("")}</urlset>`);
console.log("Bookser website built: home, privacy, terms, support (Russian + English).");
