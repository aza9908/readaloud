#!/usr/bin/env node
/**
 * Draws the library illustrations with a Gemini image model (run by .github/workflows/illustrate.yml).
 *
 *   GEMINI_API_KEY=… node scripts/art/illustrate.mjs [set …]
 *
 * Reads seed/illustration-prompts.json: one set per tale (the same tale in RU/KK/EN shares it),
 * each with a setting, a character sheet and one prompt per scene. Writes
 * src/assets/library/<set>-cover.webp and <set>-NN.webp as 960×640 WebP (≤ 60 KB; a busy scene steps down to 864 or 768 px wide). A file that
 * already exists is skipped, so deleting a picture and running again redraws only that picture.
 * The cover is drawn first and sent with every scene as the reference picture, so the characters
 * look the same on every page. Needs sharp: from the project, or from SHARP_PATH (the workflow installs it outside the project).
 *
 * Env: GEMINI_API_KEY (required), ILLUSTRATE_MODELS (comma list, overrides the prompts file),
 * ILLUSTRATE_CONCURRENCY (sets drawn at once, default 4), ILLUSTRATE_LIMIT (max new pictures).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
// The workflow installs sharp outside the project (SHARP_PATH) so package.json stays untouched.
const sharp = (await import(process.env.SHARP_PATH || "sharp")).default;

const root = new URL("../../", import.meta.url);
const prompts = JSON.parse(readFileSync(new URL("seed/illustration-prompts.json", root), "utf8"));
const outDir = fileURLToPath(new URL("src/assets/library/", root));
mkdirSync(outDir, { recursive: true });

const apiKey = process.env.GEMINI_API_KEY;
if (!apiKey) { console.error("GEMINI_API_KEY is not set"); process.exit(1); }
const models = (process.env.ILLUSTRATE_MODELS?.split(",").map(s => s.trim()).filter(Boolean)) ?? prompts.model;
const concurrency = Math.max(1, Number(process.env.ILLUSTRATE_CONCURRENCY) || 4);
let budget = Number(process.env.ILLUSTRATE_LIMIT) || Infinity;
const only = new Set(process.argv.slice(2));

const WIDTH = 960, HEIGHT = 640, MAX_BYTES = 60 * 1024;
const stats = { drawn: 0, skipped: 0, failed: [], models: {} };
const deadModels = new Set();
// HTTP 402: the prepaid credits are used up. Nothing more can be drawn until someone tops them up.
let outOfCredits = false;

const pad = n => String(n).padStart(2, "0");
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function callModel(model, parts) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
  const body = {
    contents: [{ role: "user", parts }],
    generationConfig: { responseModalities: ["IMAGE"], imageConfig: { aspectRatio: "3:2" } },
  };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 120_000);
  try {
    const response = await fetch(url, {
      method: "POST", signal: controller.signal,
      headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify(body),
    });
    const text = await response.text();
    if (!response.ok) return { status: response.status, error: text.slice(0, 300) };
    const data = JSON.parse(text);
    for (const part of data?.candidates?.[0]?.content?.parts ?? []) {
      const inline = part.inlineData ?? part.inline_data;
      if (inline?.data) return { image: Buffer.from(inline.data, "base64") };
    }
    return { status: 200, error: "no image: " + (data?.candidates?.[0]?.finishReason ?? JSON.stringify(data?.promptFeedback ?? {})).slice(0, 200) };
  } catch (error) {
    return { status: 0, error: String(error?.message ?? error) };
  } finally {
    clearTimeout(timer);
  }
}

async function draw(parts, label) {
  for (let attempt = 0; attempt < 3; attempt++) {
    for (const model of models) {
      if (deadModels.has(model)) continue;
      if (outOfCredits) return null;
      const result = await callModel(model, parts);
      if (result.image) {
        stats.models[model] = (stats.models[model] ?? 0) + 1;
        return result.image;
      }
      console.warn(`  ${label}: ${model} → ${result.status} ${result.error}`);
      if (result.status === 402) { outOfCredits = true; console.error("Gemini credits are used up (402): stopping."); return null; }
      // An unknown model or a model this key cannot use: stop asking it.
      if (result.status === 404 || (result.status === 400 && /not found|not supported|invalid model/i.test(result.error))) deadModels.add(model);
      if (result.status === 429 || result.status >= 500) await sleep(5000 * (attempt + 1));
    }
  }
  return null;
}

async function toWebp(buffer) {
  // Busy scenes (a palace feast, a crowded street) do not fit 60 KB at 960 px: step the size down a little.
  let out;
  for (const width of [WIDTH, 864, 768]) {
    const base = sharp(buffer).resize(width, Math.round(width * HEIGHT / WIDTH), { fit: "cover", position: "centre" });
    for (const quality of [72, 66, 60, 55, 50]) {
      out = await base.clone().webp({ quality, effort: 6, smartSubsample: true }).toBuffer();
      if (out.length <= MAX_BYTES) return out;
    }
  }
  return out;
}

function promptFor(set, scene, withReference) {
  return [
    prompts.style,
    "Setting: " + set.setting,
    "Characters (draw them exactly like this): " + set.characters,
    withReference ? prompts.reference : "Draw this scene:",
    scene,
  ].join("\n\n");
}

async function drawSet(id, set) {
  const jobs = [];
  if (set.cover !== false) jobs.push({ file: `${id}-cover.webp`, scene: set.cover });
  set.scenes.forEach((scene, i) => jobs.push({ file: `${id}-${pad(i + 1)}.webp`, scene }));
  // The cover (or, for a set without one, the first scene) is the character reference.
  const referenceFile = jobs[0].file;
  for (const job of jobs) {
    const path = outDir + job.file;
    if (existsSync(path)) { stats.skipped++; continue; }
    if (budget <= 0 || outOfCredits) { stats.failed.push(job.file); continue; }
    budget--;
    const reference = job.file !== referenceFile && existsSync(outDir + referenceFile)
      ? await sharp(readFileSync(outDir + referenceFile)).png().toBuffer() : null;
    const parts = reference
      ? [{ inlineData: { mimeType: "image/png", data: reference.toString("base64") } }, { text: promptFor(set, job.scene, true) }]
      : [{ text: promptFor(set, job.scene, false) }];
    const image = await draw(parts, job.file);
    if (!image) { stats.failed.push(job.file); console.error(`✗ ${job.file}`); continue; }
    const webp = await toWebp(image);
    writeFileSync(path, webp);
    stats.drawn++;
    console.log(`✓ ${job.file} ${(webp.length / 1024).toFixed(1)} KB`);
  }
}

const queue = Object.entries(prompts.sets).filter(([id]) => !only.size || only.has(id));
console.log(`Models: ${models.join(", ")}; sets: ${queue.length}; concurrency ${concurrency}`);
await Promise.all(Array.from({ length: concurrency }, async () => {
  while (queue.length) {
    const [id, set] = queue.shift();
    await drawSet(id, set);
  }
}));
console.log(JSON.stringify(stats, null, 2));
if (stats.failed.length) process.exitCode = 2;
