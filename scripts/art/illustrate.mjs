#!/usr/bin/env node
/**
 * Draws the library illustrations (run by .github/workflows/illustrate.yml) with one of two providers:
 *
 *   ART_PROVIDER=pollinations node scripts/art/illustrate.mjs [set …]   free: FLUX.1 [schnell] (Apache-2.0)
 *   GEMINI_API_KEY=… node scripts/art/illustrate.mjs [set …]            Gemini image model (paid)
 *
 * Reads seed/illustration-prompts.json: one set per tale (the same tale in RU/KK/EN shares it),
 * each with a setting, a character sheet and one prompt per scene. Writes
 * src/assets/library/<set>-cover.webp and <set>-NN.webp as 960×640 WebP (≤ 60 KB; a busy scene steps down to 864 or 768 px wide). A file that
 * already exists is skipped, so deleting a picture and running again redraws only that picture.
 * Gemini: the cover is drawn first and sent with every scene as the reference picture, so the
 * characters look the same on every page.
 * Pollinations (https://image.pollinations.ai, no key, model "flux" = FLUX.1 [schnell], whose
 * Apache-2.0 licence allows commercial use): there are no reference pictures, so every prompt carries
 * the whole character sheet, the setting and the same style (prompts.flux), and every picture of a
 * set uses the set's fixed seed (set.seed, else a hash of the set id; set.seeds["cover" | "NN"]
 * overrides one picture after a rejection). Requests go one at a time, spaced, with backoff on 429,
 * 402 FREE_LIMIT and 5xx. Only pictures that Pollinations reports as drawn by FLUX are kept: its
 * anonymous tier now serves the non-commercial "sana" model instead, so in practice it needs
 * POLLINATIONS_TOKEN (a free account) to draw anything.
 * Needs sharp: from the project, or from SHARP_PATH (the workflow installs it outside the project).
 *
 * flux-cpu: FLUX.1 [schnell] drawn on the runner's own CPU by stable-diffusion.cpp
 * (.github/workflows/illustrate-flux-cpu.yml, a matrix of runners, each with ILLUSTRATE_SHARD=i/n),
 * with the same prompts and seeds as the Pollinations path.
 *
 * Env: ART_PROVIDER (gemini | pollinations | flux-cpu, default gemini), GEMINI_API_KEY (Gemini only),
 * SD_BIN and SD_MODELS (flux-cpu), ILLUSTRATE_SHARD (i/n), ILLUSTRATE_VARIANTS (candidates per picture),
 * ILLUSTRATE_MODELS (Gemini model list, overrides the prompts file), ILLUSTRATE_CONCURRENCY (sets
 * drawn at once with Gemini, default 4), ILLUSTRATE_LIMIT (max new pictures), ILLUSTRATE_KIND
 * (covers | pages | all, default all: covers of every set first, then pages), ILLUSTRATE_DEADLINE_MIN
 * (stop starting new pictures after this many minutes, so the workflow can still commit),
 * POLLINATIONS_TOKEN (optional, uses gen.pollinations.ai), POLLINATIONS_GAP_MS (pause between
 * requests, default 50000 anonymous, 6000 with a token).
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { execFile } from "node:child_process";
import { availableParallelism, tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
// The workflow installs sharp outside the project (SHARP_PATH) so package.json stays untouched.
const sharp = process.env.ILLUSTRATE_COUNT_ONLY ? null : (await import(process.env.SHARP_PATH || "sharp")).default;

const root = new URL("../../", import.meta.url);
const prompts = JSON.parse(readFileSync(new URL("seed/illustration-prompts.json", root), "utf8"));
const outDir = fileURLToPath(new URL("src/assets/library/", root));
mkdirSync(outDir, { recursive: true });

const provider = (process.env.ART_PROVIDER || "gemini").toLowerCase();
if (!["gemini", "pollinations", "flux-cpu"].includes(provider)) { console.error(`Unknown ART_PROVIDER ${provider}`); process.exit(1); }
const apiKey = process.env.GEMINI_API_KEY;
if (provider === "gemini" && !apiKey) { console.error("GEMINI_API_KEY is not set"); process.exit(1); }
const models = provider !== "gemini" ? ["flux"]
  : (process.env.ILLUSTRATE_MODELS?.split(",").map(s => s.trim()).filter(Boolean)) ?? prompts.model;
// The free tier limits requests per IP: one picture at a time.
const concurrency = provider !== "gemini" ? 1 : Math.max(1, Number(process.env.ILLUSTRATE_CONCURRENCY) || 4);
let budget = Number(process.env.ILLUSTRATE_LIMIT) || Infinity;
const kind = (process.env.ILLUSTRATE_KIND || "all").toLowerCase();
const deadline = Date.now() + (Number(process.env.ILLUSTRATE_DEADLINE_MIN) || Infinity) * 60_000;
const gapMs = Number(process.env.POLLINATIONS_GAP_MS) || (process.env.POLLINATIONS_TOKEN ? 6_000 : 50_000);
const only = new Set(process.argv.slice(2));
// ILLUSTRATE_SHARD=i/n: this job draws every n-th missing picture, starting at i (a matrix of runners).
const [shardIndex, shardCount] = (process.env.ILLUSTRATE_SHARD || "0/1").split("/").map(Number);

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

/** FNV-1a of the set id: the same set always gets the same seed. */
function seedOf(text) {
  let hash = 2166136261;
  for (const char of text) hash = Math.imul(hash ^ char.codePointAt(0), 16777619) >>> 0;
  return hash % 1_000_000;
}

let lastRequest = 0;
// The anonymous tier answers 402 FREE_LIMIT ("1 image every 45 seconds per IP") and, since late 2026,
// serves only the "sana" model whatever model is asked for (x-model-used: sana). Sana's weights are
// not licensed for commercial use, so a picture from any model other than FLUX is refused, never saved.
// POLLINATIONS_TOKEN (free account at enter.pollinations.ai) uses gen.pollinations.ai, which serves FLUX.
const token = process.env.POLLINATIONS_TOKEN;
let wrongModel = null;
async function callPollinations(prompt, seed) {
  const wait = lastRequest + gapMs - Date.now();
  if (wait > 0) await sleep(wait);
  lastRequest = Date.now();
  const params = new URLSearchParams({
    width: String(WIDTH), height: String(HEIGHT), model: "flux", seed: String(seed),
    nologo: "true", enhance: "false", private: "true", safe: "true",
  });
  const url = token
    ? `https://gen.pollinations.ai/image/${encodeURIComponent(prompt)}?${params}`
    : `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}?${params}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 180_000);
  try {
    const headers = { "user-agent": "bookser-illustrate/1.0", ...(token ? { authorization: `Bearer ${token}` } : {}) };
    const response = await fetch(url, { signal: controller.signal, headers });
    const type = response.headers.get("content-type") ?? "";
    const used = response.headers.get("x-model-used");
    const body = Buffer.from(await response.arrayBuffer());
    if (!response.ok) {
      const text = body.toString("utf8");
      const retry = Number(text.match(/Retry after (\d+)s/i)?.[1]);
      return { status: response.status, error: text.slice(0, 200), retryMs: retry ? (retry + 5) * 1000 : undefined, freeLimit: /FREE_LIMIT/.test(text) };
    }
    if (used && !/^flux/i.test(used)) { wrongModel = used; return { status: 451, error: `served by "${used}", not FLUX.1 [schnell]: refused (licence)` }; }
    if (!type.startsWith("image/") || body.length < 8_000) return { status: 502, error: `not a picture: ${type} ${body.length} B ${body.toString("utf8").slice(0, 200)}` };
    return { image: body };
  } catch (error) {
    return { status: 0, error: String(error?.message ?? error) };
  } finally {
    clearTimeout(timer);
    lastRequest = Date.now();
  }
}

async function drawPollinations(prompt, seed, label) {
  if (wrongModel) return null;
  for (let attempt = 0; attempt < 6; attempt++) {
    const result = await callPollinations(prompt, seed);
    if (result.image) {
      stats.models.flux = (stats.models.flux ?? 0) + 1;
      return result.image;
    }
    console.warn(`  ${label}: pollinations → ${result.status} ${result.error}`);
    if (result.status === 451) { console.error("Pollinations does not serve FLUX here: stopping."); return null; }
    const retryable = result.status === 0 || result.status === 408 || result.status === 429 || result.status >= 500 || result.freeLimit;
    if (!retryable) return null;
    await sleep(result.retryMs ?? Math.min(240_000, 20_000 * 2 ** attempt));
  }
  return null;
}

/**
 * flux-cpu: FLUX.1 [schnell] run locally by stable-diffusion.cpp (scripts/art/setup-flux-cpu.sh):
 * SD_BIN is the binary, SD_MODELS the folder with the pinned model files. 4 steps, no guidance.
 * A 960×640 picture takes about 35 min on a 4-core runner, so it is drawn at 768×512 (about 20 min)
 * and enlarged to 960×640 by toWebp; soft watercolour survives that well.
 */
const CPU_WIDTH = 768, CPU_HEIGHT = 512;
function drawFluxCpu(prompt, seed, label) {
  const out = `${tmpdir()}/${label}.png`;
  const m = process.env.SD_MODELS;
  const args = [
    "--diffusion-model", `${m}/flux1-schnell-Q5_0.gguf`, "--t5xxl", `${m}/t5xxl-Q4_0.gguf`,
    "--clip_l", `${m}/clip_l.safetensors`, "--vae", `${m}/ae.safetensors`,
    "-p", prompt, "--cfg-scale", "1.0", "--sampling-method", "euler", "--steps", "4",
    "-W", String(CPU_WIDTH), "-H", String(CPU_HEIGHT), "-s", String(seed), "-t", String(availableParallelism()), "-o", out,
  ];
  const started = Date.now();
  return new Promise(resolve => {
    execFile(process.env.SD_BIN, args, { maxBuffer: 64 * 1024 * 1024, timeout: 60 * 60_000 }, (error, _stdout, stderr) => {
      if (error || !existsSync(out)) {
        console.warn(`  ${label}: stable-diffusion.cpp failed: ${String(error?.message ?? "").slice(0, 200)} ${String(stderr).slice(-600)}`);
        return resolve(null);
      }
      const image = readFileSync(out);
      rmSync(out, { force: true });
      stats.models.flux = (stats.models.flux ?? 0) + 1;
      console.log(`  ${label}: ${((Date.now() - started) / 1000).toFixed(0)} s, seed ${seed}`);
      resolve(image);
    });
  });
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

/** FLUX reads about 256 tokens: the scene first, then the style, the character sheet, the setting and what to avoid. */
function fluxPrompt(set, scene, key) {
  const { lead, style, avoid } = prompts.flux;
  // set.cast["NN"]: only the characters of this one picture (FLUX draws everyone in the sheet otherwise).
  const characters = set.cast?.[key] ?? set.characters;
  return [lead + " " + scene, style, "Characters: " + characters, "Setting: " + set.setting, avoid]
    .map(part => part.trim().replace(/\s+/g, " ")).join(" ");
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

function jobsOf(id, set) {
  const jobs = [];
  if (set.cover !== false) jobs.push({ id, set, file: `${id}-cover.webp`, key: "cover", scene: set.cover, cover: true });
  set.scenes.forEach((scene, i) => jobs.push({ id, set, file: `${id}-${pad(i + 1)}.webp`, key: pad(i + 1), scene, cover: false }));
  return jobs;
}

async function drawJob(job) {
  const path = outDir + job.file;
  if (existsSync(path)) { stats.skipped++; return; }
  if (budget <= 0 || outOfCredits || Date.now() > deadline) { stats.failed.push(job.file); return; }
  budget--;
  let image;
  if (provider !== "gemini") {
    const seed = (job.set.seeds?.[job.key] ?? job.set.seed ?? seedOf(job.id)) + (job.seedOffset ?? 0);
    image = provider === "flux-cpu"
      ? await drawFluxCpu(fluxPrompt(job.set, job.scene, job.key), seed, job.file)
      : await drawPollinations(fluxPrompt(job.set, job.scene, job.key), seed, job.file);
  } else {
    // The cover (or, for a set without one, the first scene) is the character reference.
    const referenceFile = jobsOf(job.id, job.set)[0].file;
    const reference = job.file !== referenceFile && existsSync(outDir + referenceFile)
      ? await sharp(readFileSync(outDir + referenceFile)).png().toBuffer() : null;
    const parts = reference
      ? [{ inlineData: { mimeType: "image/png", data: reference.toString("base64") } }, { text: promptFor(job.set, job.scene, true) }]
      : [{ text: promptFor(job.set, job.scene, false) }];
    image = await draw(parts, job.file);
  }
  if (!image) { stats.failed.push(job.file); console.error(`✗ ${job.file}`); return; }
  const webp = await toWebp(image);
  writeFileSync(path, webp);
  stats.drawn++;
  console.log(`✓ ${job.file} ${(webp.length / 1024).toFixed(1)} KB`);
}

const sets = Object.entries(prompts.sets).filter(([id]) => !only.size || only.has(id));
console.log(`Provider: ${provider}; models: ${models.join(", ")}; sets: ${sets.length}; kind: ${kind}; concurrency ${concurrency}`);
// A shard takes every n-th picture still missing (covers first), so the matrix jobs share the work evenly.
const missing = [
  ...(kind !== "pages" ? sets.flatMap(([id, set]) => jobsOf(id, set).filter(job => job.cover)) : []),
  ...(kind !== "covers" ? sets.flatMap(([id, set]) => jobsOf(id, set).filter(job => !job.cover)) : []),
].filter(job => !existsSync(outDir + job.file))
  // ILLUSTRATE_VARIANTS=n: draw n candidates of each missing picture (<key>--v2.webp … with other
  // seeds); the reviewer keeps the best one under the plain name and deletes the rest.
  .flatMap(job => [job, ...Array.from({ length: Math.max(0, (Number(process.env.ILLUSTRATE_VARIANTS) || 1) - 1) }, (_, i) =>
    ({ ...job, file: job.file.replace(/\.webp$/, `--v${i + 2}.webp`), seedOffset: 7919 * (i + 1) }))]);
const mine = new Set(missing.filter((_, i) => i % shardCount === shardIndex).map(job => job.file));
const inShard = job => shardCount === 1 || mine.has(job.file);
console.log(`Shard ${shardIndex}/${shardCount}: ${mine.size} of ${missing.length} missing pictures`);
// ILLUSTRATE_COUNT_ONLY: say how many pictures this shard would draw (the workflow skips idle shards).
if (process.env.ILLUSTRATE_COUNT_ONLY) {
  if (process.env.GITHUB_OUTPUT) writeFileSync(process.env.GITHUB_OUTPUT, `count=${mine.size}\n`, { flag: "a" });
  process.exit(0);
}
const covers = missing.filter(job => job.cover && inShard(job));
if (kind !== "pages") {
  // Covers of every set first: a shelf book should never be left with only page pictures.
  const queue = [...covers];
  await Promise.all(Array.from({ length: concurrency }, async () => { while (queue.length) await drawJob(queue.shift()); }));
}
if (kind !== "covers") {
  // With Gemini a set's pages follow its cover (the reference); sets are drawn in parallel.
  const queue = sets.map(([id]) => missing.filter(job => job.id === id && !job.cover && inShard(job))).filter(jobs => jobs.length);
  await Promise.all(Array.from({ length: concurrency }, async () => {
    while (queue.length) for (const job of queue.shift()) await drawJob(job);
  }));
}
console.log(JSON.stringify(stats, null, 2));
if (stats.failed.length) process.exitCode = 2;
