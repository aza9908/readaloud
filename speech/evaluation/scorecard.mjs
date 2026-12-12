// ASR scorecard orchestrator (SCORECARD.md). It runs the existing evaluation scripts on the
// production configuration and gathers one fixed set of numbers per language; nothing here decodes
// audio itself.
//
//   node --import tsx speech/evaluation/scorecard.mjs run LANG PART OUT_DIR [options]
//     PART: words    tts-reading.mjs + word-cases.mjs → scorecard-words.cjs → word-score.mjs
//           reading  engine-sim.mjs (word, fluent, skip, substitute, silence)
//           latency  scorecard-words.cjs latency (2 s windows, 1 thread)
//           fleurs   reading-prepare.py → reading-decode.cjs → fleurs.py score
//           ksc      the same on the ISSAI Kazakh Speech Corpus sample (kk)
//           load     load-test.cjs, 16 readers (language-independent, stored as "shared")
//     options: --env "BOOKSER_X=1 BOOKSER_Y=2"  server switches for a candidate
//              --work DIR (default /tmp/scorecard)  generated data, reused when present
//              --words N (120)  --every N (2: every second word case, as README/PR #79)  --sentences N (24)  --fleurs N per gender (32)
//              --optional  record a failure as "not measured" instead of failing
//     Writes OUT_DIR/LANG-PART.json: { language, part, metrics, counts, info }.
//
//   node --import tsx speech/evaluation/scorecard.mjs collect PARTS_DIR OUT_DIR [options]
//     options: --baseline FILE (default speech/evaluation/scorecard/baseline.json)
//              --label NAME  --date YYYY-MM-DD  --history (also write history/DATE.json and a
//              line in history.md)  --name latest (file name of the result)
//     Writes OUT_DIR/NAME.json and NAME.md with deltas against the baseline.
//
// Privacy: only synthetic speech (Piper) and public corpora are decoded; nothing reaches or leaves
// production. Part files hold numbers only, never audio or transcripts.
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync, appendFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { LANGUAGES, markdown, summaryLine, sharedLine } from "./scorecard-lib.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "../..");
const STORE = join(HERE, "scorecard");

function options(args) {
  const named = {}, positional = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i].startsWith("--")) {
      const key = args[i].slice(2);
      if (i + 1 < args.length && !args[i + 1].startsWith("--")) named[key] = args[++i];
      else named[key] = true;
    } else positional.push(args[i]);
  }
  return { named, positional };
}

/**
 * "A=1 B=two" → { A: "1", B: "two" }. Accepted: BOOKSER_* server switches, and SIM_TUNE, the reading
 * engine's timing (ReadingAudio.tuning) as a JSON object of numbers without spaces, so a client-side
 * change is scored against a control on the same audio and runner.
 */
export function parseEnv(text = "") {
  const env = {};
  for (const pair of String(text).split(/\s+/u).filter(Boolean)) {
    const at = pair.indexOf("=");
    const key = pair.slice(0, at), value = pair.slice(at + 1);
    if (key === "SIM_TUNE") {
      let tune;
      try { tune = JSON.parse(value); } catch { tune = undefined; }
      if (!tune || typeof tune !== "object" || Array.isArray(tune) ||
          !Object.entries(tune).every(([name, number]) => /^[a-zA-Z]{1,32}$/u.test(name) && Number.isFinite(number))) {
        throw new Error(`SIM_TUNE must be a JSON object of numbers: ${pair}`);
      }
    } else if (at < 1 || !/^BOOKSER_[A-Z0-9_]+$/u.test(key)) throw new Error(`not a server switch: ${pair}`);
    env[key] = value;
  }
  return env;
}

function run(command, args, { env = {}, cwd = ROOT, quiet = false } = {}) {
  const started = Date.now();
  console.log(`▶ ${[command, ...args].join(" ")}${Object.keys(env).length ? `  [${Object.entries(env).map(([k, v]) => `${k}=${v}`).join(" ")}]` : ""}`);
  const result = spawnSync(command, args, { cwd, env: { ...process.env, ...env }, encoding: "utf8", maxBuffer: 512 << 20 });
  const output = (result.stdout ?? "") + (result.stderr ?? "");
  // Transcripts of public corpora are long and not needed in the log.
  if (!quiet) process.stdout.write(output.split("\n").filter(line => !line.startsWith("DECODED ")).join("\n"));
  console.log(`  (${Math.round((Date.now() - started) / 1000)} s, exit ${result.status})`);
  if (result.status !== 0) throw new Error(`${command} ${args[0]} failed with ${result.status}: ${output.slice(-2000)}`);
  return output;
}
function runAsync(command, args, { env = {}, cwd = ROOT } = {}) {
  console.log(`▶ ${[command, ...args].join(" ")}`);
  return new Promise((done, fail) => {
    const child = spawn(command, args, { cwd, env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] });
    let tail = "";
    const keep = chunk => { tail = (tail + chunk).slice(-4000); };
    child.stdout.on("data", chunk => { keep(chunk); process.stdout.write(chunk); });
    child.stderr.on("data", chunk => { keep(chunk); process.stderr.write(chunk); });
    child.on("close", code => code === 0 ? done() : fail(new Error(`${command} ${args[0]} failed with ${code}: ${tail}`)));
  });
}
const tagged = (output, tag) => output.split("\n").filter(line => line.startsWith(tag + " ")).map(line => JSON.parse(line.slice(tag.length + 1)));
const percent = text => text === undefined ? undefined : parseFloat(text);

/** SHA-256 over the generated audio of a directory (order-independent of the file system). */
function fingerprint(dir) {
  const hash = createHash("sha256");
  for (const name of readdirSync(dir).filter(name => name.endsWith(".s16") || name.endsWith(".json")).sort()) {
    hash.update(name);
    hash.update(readFileSync(join(dir, name)));
  }
  return hash.digest("hex").slice(0, 16);
}

function buildBook(language, work, sentences) {
  const dir = join(work, "book");
  if (!existsSync(join(dir, "manifest.json"))) run("node", ["speech/evaluation/tts-reading.mjs", language, dir, String(sentences)]);
  const rows = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8")).length;
  if (rows < sentences) throw new Error(`only ${rows / 2} of ${sentences} sentences could be spoken in ${dir}`);
  return dir;
}
function buildWords(language, work, words, book) {
  const dir = join(work, "words");
  if (!existsSync(join(dir, "cases.json"))) run("node", ["speech/evaluation/word-cases.mjs", language, dir, String(words), book]);
  return dir;
}

// ── hardest words: what a reading tutor most often gets wrong ──
const KAZAKH_LETTERS = /[әғқңөұүһі]/gu;
const syllables = (word, language) => (word.match(language === "en" ? /[aeiouy]+/gu : /[аеёиоуыэюяәөұүі]/gu) ?? []).length;
async function hardWord(language) {
  // The scorecard checkout's list (GITHUB_WORKSPACE), so control and candidate score the same words.
  const home = process.env.GITHUB_WORKSPACE ? join(process.env.GITHUB_WORKSPACE, "src/lib/narrationStress.ts") : undefined;
  const file = home && existsSync(home) ? home : join(ROOT, "src/lib/narrationStress.ts");
  const { RU_HOMOGRAPHS } = existsSync(file) ? await import(file) : { RU_HOMOGRAPHS: [] };
  const homographs = new Set(RU_HOMOGRAPHS);
  return word => language === "kk" ? (word.match(KAZAKH_LETTERS) ?? []).length >= 2
    : language === "ru" ? homographs.has(word) || syllables(word, "ru") >= 4
    : syllables(word, "en") >= 3;
}

/** Denominators of word-score.mjs's classes, from the cases (every case is decoded). */
function classCounts(cases) {
  const n = { pos: 0, adult: 0, child: 0, context: 0, neg: 0, near: 0, nearctx: 0, random: 0, trunc: 0, noise: 0 };
  for (const row of cases) {
    if (row.cls === "pos") {
      if (row.context) { n.context++; continue; }
      n.pos++;
      if (row.sub !== "base") row.pitch ? n.child++ : n.adult++;
    } else if (row.cls === "near" && row.sub === "context") n.nearctx++;
    else { n.neg++; n[row.cls]++; }
  }
  return n;
}

async function partWords(language, work, opts, env) {
  const book = buildBook(language, work, opts.sentences);
  const dir = buildWords(language, work, opts.words, book);
  const decoded = join(work, `decoded${opts.tag}.json`);
  // One decoder thread per process (as production; more threads make the beam search slower), one
  // process per core.
  const shards = Math.max(1, Number(process.env.SCORECARD_PROCESSES) || 4);
  const parts = await Promise.all(Array.from({ length: shards }, (_, shard) => runAsync("node",
    ["speech/evaluation/scorecard-words.cjs", "decode", language, dir, `${decoded}.${shard}`, String(opts.every), "2", `${shard}/${shards}`],
    { env: { BOOKSER_DECODE_THREADS: "1", ...env } }).then(() => JSON.parse(readFileSync(`${decoded}.${shard}`, "utf8")))));
  writeFileSync(decoded, JSON.stringify({ ...parts[0], shard: undefined, cases: parts.flatMap(part => part.cases) }));
  const score = file => {
    // Under tsx with the run's switches: word-score.mjs applies the cursor's homophone rule (SIM_TUNE).
    const rows = tagged(run("node", ["--import", "tsx", "speech/evaluation/word-score.mjs", file, decoded], { quiet: true, env }), "WORDSCORE")[0].rows;
    return Object.fromEntries(rows.filter(row => row.guard === "none").map(row => [row.variant, row]));
  };
  const all = score(dir);
  // Denominators of what was decoded: every EVERY-th case, and the augmented subset of those.
  const decodedRows = JSON.parse(readFileSync(decoded, "utf8")).cases;
  const picked = new Set(decodedRows.map(row => row.i));
  const augmented = new Set(decodedRows.filter(row => row.v["prod@fast"]).map(row => row.i));
  const cases = JSON.parse(readFileSync(join(dir, "cases.json"), "utf8")).filter(row => picked.has(row.id));
  const na = classCounts(cases.filter(row => augmented.has(row.id)));
  const isHard = await hardWord(language);
  const hardDir = join(work, "words-hard");
  mkdirSync(hardDir, { recursive: true });
  const hardCases = cases.filter(row => isHard(row.target));
  writeFileSync(join(hardDir, "cases.json"), JSON.stringify(hardCases));
  const hard = score(hardDir);
  const prod = all.prod, n = classCounts(cases), nh = classCounts(hardCases);
  const metrics = {
    "accept.alone": prod.acceptance, "accept.afterWord": prod.context,
    "fa.all": prod.falseAcceptance, "fa.near": prod.near, "fa.nearAfterWord": prod.nearContext, "fa.random": prod.random, "fa.trunc": prod.trunc, "fa.noise": prod.noise,
    "slice.adult": prod.adult, "slice.child": prod.child, "slice.hard": hard.prod?.acceptance, "sliceFa.hard": hard.prod?.falseAcceptance,
  };
  const counts = { "accept.alone": n.pos, "accept.afterWord": n.context, "fa.all": n.neg, "fa.near": n.near, "fa.nearAfterWord": n.nearctx, "fa.random": n.random,
    "fa.trunc": n.trunc, "fa.noise": n.noise, "slice.adult": n.adult, "slice.child": n.child, "slice.hard": nh.pos, "sliceFa.hard": nh.neg };
  // "Say it again": a correctly read word answered as not understood ([unk]), neither credited nor
  // counted as a miss. Zero for production; a verifier that abstains shows here.
  const byId = new Map(cases.map(row => [row.id, row]));
  const alone = decodedRows.filter(row => { const item = byId.get(row.i); return item?.cls === "pos" && !item.context; });
  metrics["abstain.alone"] = +(100 * alone.filter(row => /\[unk\]/u.test(row.v.prod?.t ?? "")).length / Math.max(1, alone.length)).toFixed(1);
  counts["abstain.alone"] = alone.length;
  for (const name of ["fast", "slow", "snr20", "snr10"]) {
    const row = all["prod@" + name];
    if (!row) continue;
    metrics["slice." + name] = row.acceptance; counts["slice." + name] = na.pos;
    metrics["sliceFa." + name] = row.falseAcceptance; counts["sliceFa." + name] = na.neg;
  }
  return { metrics, counts, info: { words: opts.words, every: opts.every, cases: cases.length, hardWords: new Set(hardCases.map(row => row.target)).size,
    decodeMsMean: prod.msMean, audio: { book: fingerprint(book), words: fingerprint(dir) } } };
}

async function partReading(language, work, opts, env) {
  const book = buildBook(language, work, opts.sentences);
  const output = run("node", ["--import", "tsx", "speech/evaluation/engine-sim.mjs", language, book, String(opts.sentences * 2)],
    { env: { SIM_DECODE_FIXED: "0.1,0.11", SIM_PACINGS: "word,fluent,skip,substitute,silence", ...env } });
  const engine = Object.fromEntries(tagged(output, "ENGINE").map(row => [row.pacing, row]));
  const { word = {}, fluent = {}, skip = {}, substitute = {}, silence = {} } = engine;
  const metrics = {
    "accept.readingWord": percent(word.wordCredit), "accept.readingFluent": percent(fluent.wordCredit),
    "pages.word": percent(word.pagesFinished), "pages.fluent": percent(fluent.pagesFinished), "pages.cleanWord": percent(word.cleanPages),
    "pages.afterSkip": percent(skip.pagesFinished),
    "stalls.word": word.stallsPerPage, "stalls.fluent": fluent.stallsPerPage,
    "drift.word": word.driftBehindWords, "drift.fluent": fluent.driftBehindWords,
    "drift.ahead": Math.max(word.driftAheadMaxWords ?? 0, fluent.driftAheadMaxWords ?? 0),
    "lag.word": word.lagMedianS,
    // Latency to highlight: from the end of a word in the audio to the server's credit of it
    // (median and p90), and to the purple focus a partial result already moves.
    "highlight.creditWord": word.lagMedianS, "highlight.creditWordP90": word.lagP90S,
    "highlight.creditFluent": fluent.lagMedianS, "highlight.creditFluentP90": fluent.lagP90S,
    "highlight.focusWord": word.focusMoveMedianS, "highlight.focusFluent": fluent.focusMoveMedianS,
    "fa.skip": percent(skip.falseCredit), "fa.substitute": percent(substitute.falseCredit), "fa.silence": percent(silence.falseCredit),
  };
  // Words on the simulator's pages, for the gate's "2 words" allowance.
  const manifest = JSON.parse(readFileSync(join(book, "manifest.json"), "utf8"));
  const pageWords = manifest.filter(row => row.pacing === "word").reduce((sum, row) => sum + row.reference.split(/\s+/).filter(w => /[\p{L}\p{N}]/u.test(w)).length, 0);
  const counts = { "accept.readingWord": pageWords, "accept.readingFluent": pageWords, "pages.word": word.recordings, "pages.fluent": fluent.recordings,
    "pages.cleanWord": word.recordings, "pages.afterSkip": skip.recordings, "fa.skip": skip.recordings, "fa.substitute": substitute.recordings, "fa.silence": silence.recordings };
  return { metrics, counts, info: { engine, audio: { book: fingerprint(book) } } };
}

async function partLatency(language, work, opts, env) {
  const book = buildBook(language, work, opts.sentences);
  const out = join(work, `latency${opts.tag}.json`);
  run("node", ["speech/evaluation/scorecard-words.cjs", "latency", language, book, out], { env: { BOOKSER_DECODE_THREADS: "1", ...env } });
  const report = JSON.parse(readFileSync(out, "utf8"));
  return { metrics: { "latency.p50": report.p50Ms, "latency.p95": report.p95Ms }, counts: { "latency.p95": report.windows }, info: report };
}

async function partCorpus(language, work, opts, env, corpus) {
  const dir = join(work, corpus);
  if (!existsSync(join(dir, "manifest.json"))) run("python3", ["speech/evaluation/reading-prepare.py", corpus === "ksc" ? "ksc" : language, dir, String(corpus === "ksc" ? 2 * opts.fleurs : opts.fleurs)]);
  const decoded = join(work, `${corpus}-decoded${opts.tag}.json`);
  run("node", ["speech/evaluation/reading-decode.cjs", language, dir, decoded], { env, quiet: true });
  const output = run("python3", ["speech/evaluation/fleurs.py", "score", dir, decoded]);
  const match = /WER ([\d.]+)% \((\d+)\/(\d+)\), CER ([\d.]+)%.*p50\/p95 (\d+)\/(\d+) ms/u.exec(output);
  if (!match) throw new Error("no WER in " + output);
  const recordings = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8")).length;
  return { metrics: { [`wer.${corpus}`]: +match[1], [`cer.${corpus}`]: +match[4] }, counts: { [`wer.${corpus}`]: +match[3] },
    info: { recordings, words: +match[3], decodeP50Ms: +match[5], decodeP95Ms: +match[6] } };
}

async function partLoad(language, work, opts, env) {
  const output = run("node", ["speech/evaluation/load-test.cjs", "16", "25"],
    { env: { BOOKSER_DECODE_CONCURRENCY: "4", BOOKSER_DECODE_THREADS: "1", BOOKSER_DECODE_WAITING: "40", LOAD_TEXT: "1", ...env } });
  const load = tagged(output, "LOAD")[0];
  return { shared: true, metrics: { "load.p95": load.answerP95S, "load.p50": load.answerMedianS }, counts: { "load.p95": load.answers }, info: load };
}

const PARTS = { words: partWords, reading: partReading, latency: partLatency, load: partLoad,
  fleurs: (l, w, o, e) => partCorpus(l, w, o, e, "fleurs"), ksc: (l, w, o, e) => partCorpus(l, w, o, e, "ksc") };

async function runPart([language, part, outDir], named) {
  if (!LANGUAGES.includes(language) || !PARTS[part] || !outDir) throw new Error("usage: scorecard.mjs run ru|kk|en words|reading|latency|fleurs|ksc|load OUT_DIR");
  const env = parseEnv(named.env);
  const work = resolve(named.work ?? "/tmp/scorecard", language);
  mkdirSync(work, { recursive: true });
  mkdirSync(outDir, { recursive: true });
  const opts = { words: Number(named.words ?? 120), every: Number(named.every ?? 2), sentences: Number(named.sentences ?? 24), fleurs: Number(named.fleurs ?? 32),
    tag: Object.keys(env).length || named.tag ? "-" + (named.tag ?? "candidate") : "" };
  const started = Date.now();
  const file = join(outDir, `${language}-${part}.json`);
  let result;
  try {
    result = await PARTS[part](language, work, opts, env);
  } catch (error) {
    // --optional: a corpus that cannot be fetched is recorded as not measured, not as a failure.
    if (!named.optional) throw error;
    console.error(error.stack ?? error);
    result = { metrics: {}, counts: {}, error: String(error.message ?? error).split("\n")[0].slice(0, 200) };
  }
  writeFileSync(file, JSON.stringify({ language, part, env, seconds: Math.round((Date.now() - started) / 1000), ...result }, null, 1));
  console.log(`SCOREPART ${JSON.stringify({ language, part, metrics: result.metrics })}`);
}

function git(...args) {
  const result = spawnSync("git", args, { cwd: ROOT, encoding: "utf8" });
  return result.status === 0 ? result.stdout.trim() : undefined;
}

/** Merges part files into one scorecard. */
export function assemble(parts, { label, date, commit } = {}) {
  const card = { schema: 1, date, label, commit, env: {}, data: { audio: {} }, languages: {}, shared: { metrics: {}, counts: {} }, notes: [], parts: {} };
  for (const part of parts) {
    Object.assign(card.env, part.env ?? {});
    const box = part.shared ? card.shared : (card.languages[part.language] ??= { metrics: {}, counts: {} });
    for (const [key, v] of Object.entries(part.metrics ?? {})) if (Number.isFinite(v)) box.metrics[key] = v;
    Object.assign(box.counts, part.counts ?? {});
    if (part.info?.audio) for (const [kind, hash] of Object.entries(part.info.audio)) card.data.audio[`${part.language}.${kind}`] = hash;
    card.parts[`${part.language}-${part.part}`] = { seconds: part.seconds, ...(part.error ? { error: part.error } : {}) };
    if (part.error) card.notes.push(`${part.language} ${part.part} not measured: ${part.error}`);
  }
  // Language order of LANGUAGES, stable keys.
  card.languages = Object.fromEntries(LANGUAGES.filter(l => card.languages[l]).map(l => [l, card.languages[l]]));
  return card;
}

async function collect([partsDir, outDir], named) {
  if (!partsDir || !outDir) throw new Error("usage: scorecard.mjs collect PARTS_DIR OUT_DIR");
  const files = readdirSync(partsDir, { recursive: true }).map(String).filter(name => /(^|\/)(ru|kk|en)-[a-z]+\.json$/u.test(name));
  const parts = files.map(name => JSON.parse(readFileSync(join(partsDir, name), "utf8")));
  const date = named.date ?? new Date().toISOString().slice(0, 10);
  const card = assemble(parts, { label: named.label ?? "production", date, commit: named.commit ?? git("rev-parse", "--short", "HEAD") });
  const baselineFile = named.baseline === "none" ? undefined : (named.baseline ?? join(STORE, "baseline.json"));
  const baseline = baselineFile && existsSync(baselineFile) ? JSON.parse(readFileSync(baselineFile, "utf8")) : undefined;
  mkdirSync(outDir, { recursive: true });
  const name = named.name ?? "latest";
  let gateResult;
  if (named.gate) {
    const { gate } = await import("./scorecard-lib.mjs");
    gateResult = baseline ? gate(card, baseline) : undefined;
  }
  writeFileSync(join(outDir, name + ".json"), JSON.stringify(card, null, 1) + "\n");
  writeFileSync(join(outDir, name + ".md"), markdown(card, baseline, { title: named.title ?? "ASR scorecard", gateResult }));
  const lines = [...Object.keys(card.languages).map(language => summaryLine(card, baseline, language)), sharedLine(card, baseline)].filter(Boolean);
  if (named.history) {
    mkdirSync(join(outDir, "history"), { recursive: true });
    writeFileSync(join(outDir, "history", `${date}.json`), JSON.stringify(card, null, 1) + "\n");
    appendFileSync(join(outDir, "history.md"), `\n## ${date} · ${card.label} · ${card.commit ?? ""}\n\n` + lines.map(line => "    " + line).join("\n") + "\n");
  }
  console.log(lines.join("\n"));
}

const [command, ...rest] = process.argv.slice(2);
if (command === "run" || command === "collect") {
  const { named, positional } = options(rest);
  (command === "run" ? runPart(positional, named) : collect(positional, named)).catch(error => { console.error(error.stack ?? error); process.exitCode = 1; });
} else if (command) {
  console.error("usage: scorecard.mjs run LANG PART OUT_DIR [--env ...] | collect PARTS_DIR OUT_DIR [--baseline FILE] [--history]");
  process.exitCode = 1;
}
