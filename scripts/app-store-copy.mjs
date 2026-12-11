#!/usr/bin/env node
/**
 * Checks the App Store texts in docs/APP_STORE.md against the App Store Connect limits:
 * subtitle 30, promotional text 170, description 4000, keywords 100 characters, for RU, EN and KK.
 *
 *   node scripts/app-store-copy.mjs     (part of npm test)
 */
import { readFileSync } from "node:fs";

const doc = readFileSync(new URL("../docs/APP_STORE.md", import.meta.url), "utf8");
const line = prefix => doc.split("\n").find(l => l.startsWith(prefix)) ?? "";
const failures = [];
const check = (what, text, limit) => {
  const length = [...text].length;
  if (!text) failures.push(`${what}: missing`);
  else if (length > limit) failures.push(`${what}: ${length} characters, limit ${limit}`);
  else console.log(`${what.padEnd(16)} ${String(length).padStart(4)} / ${limit}`);
};

const subtitles = [...line("- **Subtitle** (30):").matchAll(/(RU|EN|KK) «([^»]+)»/g)];
for (const language of ["RU", "EN", "KK"]) check(`subtitle ${language}`, subtitles.find(m => m[1] === language)?.[2] ?? "", 30);

for (const language of ["RU", "EN", "KK"]) {
  const promo = doc.match(new RegExp(`^  - ${language}: «(.+)»$`, "m"));
  check(`promo ${language}`, promo?.[1] ?? "", 170);
}

const descriptionPart = doc.slice(doc.indexOf("- **Description** (4000)"), doc.indexOf("- **Keywords**"));
for (const language of ["RU", "EN", "KK"]) {
  const start = descriptionPart.indexOf(`\n  ${language}:\n`);
  const lines = descriptionPart.slice(start).split("\n").slice(2);
  const text = [];
  for (const l of lines) { if (!l.startsWith("  >")) break; text.push(l.replace(/^  > ?/, "")); }
  check(`description ${language}`, start < 0 ? "" : text.join("\n").trim(), 4000);
}

const keywords = [...line("- **Keywords**").matchAll(/(RU|EN|KK) `([^`]+)`/g)];
for (const language of ["RU", "EN", "KK"]) check(`keywords ${language}`, keywords.find(m => m[1] === language)?.[2] ?? "", 100);

if (failures.length) {
  console.error("App Store texts out of limits:\n  " + failures.join("\n  "));
  process.exit(1);
}
