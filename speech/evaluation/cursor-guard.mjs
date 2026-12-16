// Regression guard for the reading cursor: a same-run comparison of a candidate (this branch) with the
// control (the release branch's own code) on the same recordings and the same runner
// (`.github/workflows/cursor-latency.yml`, same-runner job), plus a drift check of the control against
// the stored release numbers (speech/evaluation/cursor-baseline.json).
//
// Usage: node speech/evaluation/cursor-guard.mjs LATENCY.jsonl [more.jsonl ...]
//   GUARD_CANDIDATE=after GUARD_CONTROL=before   labels of the LATENCY lines to compare
//   GUARD_BASELINE=file   stored release numbers (default speech/evaluation/cursor-baseline.json)
//   GUARD_WRITE=file      write the control's numbers as a new baseline (after a release changed them)
//   GUARD_FAIL=1          exit 1 when the gate says FAIL
//   GUARD_SCORECARD=file  also check an ASR scorecard JSON (scorecard.mjs collect, or the SCORECARD_JSON log
//                         line) against the stored release scorecard: FA at most +0.5 point, credit, accept
//                         and pages not lower, stalls not higher, decode p95 and 16-reader load at most +10 %.
//                         A FAIL only when its audio is the stored one (same hashes); otherwise warnings.
// Prints a Markdown report (for $GITHUB_STEP_SUMMARY) and a last line "CURSOR-GUARD PASS|FAIL ...".
//
// The gate (owner, 16 Dec 2026: «только не потеряй нынешние показатели»), per language and set:
//   credit of correctly read words must not drop; false credit on the substitute / skip pages must not
//   rise; words given back (wrongAhead, aheadOfVoice, wrongFocus) at most +1 point; visible lag p50 at
//   most +30 ms (over all words when both sides have it, a word never passed counted as very late, so
//   passing more words late cannot make it look worse) and p95 at most +10 % (+50 ms); words never
//   passed at most +1 point; requests and decode CPU per second of reading at most +10 %.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const main = !!process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
const files = main ? process.argv.slice(2) : [];
const CANDIDATE = process.env.GUARD_CANDIDATE ?? "after";
const CONTROL = process.env.GUARD_CONTROL ?? "before";
const BASELINE = process.env.GUARD_BASELINE ?? join(here, "cursor-baseline.json");

const rows = files.flatMap(file => readFileSync(file, "utf8").split("\n"))
  .map(line => line.indexOf("LATENCY {") >= 0 ? line.slice(line.indexOf("LATENCY {") + 8) : "")
  .filter(line => line.startsWith("{")).map(line => JSON.parse(line));
const find = (label, language, set) => rows.find(row => row.label === label && row.language === language && row.set === set);
const pct = value => value === undefined || value === null ? undefined : typeof value === "number" ? value : Number(String(value).replace("%", ""));
const MISTAKES = new Set(["substitute", "skip"]);

/** The numbers the gate looks at, from one LATENCY line. */
export function metrics(row) {
  if (!row) return undefined;
  const load = { requestsPerSecond: row.requestsPerSecond, decodeCpuPerSecond: row.decodeCpuPerSecond };
  if (MISTAKES.has(row.set)) return { falseCredit: pct(row.falseCredit), markerPastWrong: pct(row.markerPastWrong), ...load };
  return { wordCredit: pct(row.wordCredit), neverPassed: pct(row.neverPassed), wrongAhead: pct(row.wrongAhead),
    aheadOfVoice: pct(row.aheadOfVoice), wrongFocus: pct(row.wrongFocus), lagP50ms: row.lagP50ms, lagP95ms: row.lagP95ms,
    allP50ms: row.allP50ms, allP95ms: row.allP95ms,
    // The painted marker and its smoothness (smoothness.mjs; absent in lines from before 17 Dec).
    markerP50ms: row.markerP50ms, markerP95ms: row.markerP95ms, markerEarly: pct(row.markerEarly), teleports: pct(row.teleports),
    burstsPerPage: row.burstsPerPage, unevenP90: row.unevenP90, ...load };
}

/** Each check: [metric, worse when, tolerance]. Returns failed checks with their numbers. */
export function compare(control, candidate) {
  const out = [];
  const check = (name, bad, note) => out.push({ name, control: control[name], candidate: candidate[name], ok: !bad, note });
  const has = name => Number.isFinite(control[name]) && Number.isFinite(candidate[name]);
  if (has("falseCredit")) check("falseCredit", candidate.falseCredit > control.falseCredit + 1e-9, "must not rise");
  if (has("wordCredit")) check("wordCredit", candidate.wordCredit < control.wordCredit - 1e-9, "must not drop");
  for (const name of ["wrongAhead", "aheadOfVoice", "wrongFocus", "neverPassed"]) {
    if (has(name)) check(name, candidate[name] > control[name] + 1.0, "at most +1 point");
  }
  // p50: over all words when both have it (a word passed late instead of never cannot look worse).
  const p50 = has("allP50ms") ? "allP50ms" : "lagP50ms";
  if (has(p50)) check(p50, candidate[p50] > control[p50] + 30, "at most +30 ms");
  if (has("lagP95ms")) check("lagP95ms", candidate.lagP95ms > Math.max(control.lagP95ms * 1.1, control.lagP95ms + 50), "at most +10 %");
  for (const name of ["requestsPerSecond", "decodeCpuPerSecond"]) {
    if (has(name)) check(name, candidate[name] > control[name] * 1.1 + 1e-9, "at most +10 %");
  }
  // The painted marker: lag at most +5 % (+20 ms of rounding room), never more often ahead of the voice
  // or past a wrong word, no more bursts, teleports or unevenness.
  for (const name of ["markerP50ms", "markerP95ms"]) {
    if (has(name)) check(name, candidate[name] > Math.max(control[name] * 1.05, control[name] + 20), "at most +5 %");
  }
  if (has("markerEarly")) check("markerEarly", candidate.markerEarly > control.markerEarly + 1.0, "at most +1 point");
  if (has("markerPastWrong")) check("markerPastWrong", candidate.markerPastWrong > control.markerPastWrong + 1e-9, "must not rise");
  for (const name of ["teleports", "burstsPerPage"]) {
    if (has(name)) check(name, candidate[name] > control[name] + 1e-9, "must not rise");
  }
  if (has("unevenP90")) check("unevenP90", candidate.unevenP90 > control.unevenP90 + 0.05, "at most +0.05");
  return out;
}

/** Drift of the control (the release on this runner) from the stored release numbers: a warning only
 * (runner CPU types move credit by a few points between jobs of the same code). */
export function drift(stored, control) {
  const out = [];
  if (!stored || !control) return out;
  for (const [name, value] of Object.entries(stored)) {
    const now = control[name];
    if (!Number.isFinite(value) || !Number.isFinite(now)) continue;
    const loose = name.endsWith("ms") ? now > value * 1.25 + 100 : name === "wordCredit" ? now < value - 4 :
      name === "falseCredit" ? now > value + 4.2 : name.endsWith("PerSecond") ? now > value * 1.15 : now > value + 2;
    if (loose) out.push({ name, stored: value, now });
  }
  return out;
}

/** An ASR scorecard against the stored release scorecard (cursor-baseline.json "scorecard"). */
export function scorecardCheck(stored, card) {
  const out = [];
  if (!stored || !card?.languages) return out;
  for (const language of ["ru", "kk", "en"]) {
    const before = stored[language], now = card.languages[language]?.metrics;
    if (!before || !now) continue;
    for (const [name, value] of Object.entries(before)) {
      const current = now[name];
      if (!Number.isFinite(value) || !Number.isFinite(current)) continue;
      const bad = name.startsWith("fa.") ? current > value + 0.5 : name.startsWith("stalls.") ? current > value + 0.05 :
        name === "latency.p95" ? current > value * 1.1 : current < value - 1e-9;
      out.push({ language, name, stored: value, now: current, ok: !bad });
    }
  }
  const load = card.shared?.metrics?.["load.p95"];
  if (Number.isFinite(stored["load.p95"]) && Number.isFinite(load)) out.push({ language: "all", name: "load.p95", stored: stored["load.p95"], now: load, ok: load <= stored["load.p95"] * 1.1 });
  return out;
}

const fmt = value => value === undefined || value === null || Number.isNaN(value) ? "–" : String(value);
if (main) {
  const languages = [...new Set(rows.map(row => row.language))];
  const sets = [...new Set(rows.map(row => row.set))];
  let stored;
  try { stored = JSON.parse(readFileSync(BASELINE, "utf8")); } catch { stored = undefined; }
  let failed = 0, compared = 0, warnings = 0;
  const lines = [`## Cursor guard: ${CANDIDATE} vs ${CONTROL} (same runner, same recordings)`, ""];
  for (const language of languages) {
    lines.push(`### ${language.toUpperCase()}`, "", "| Set | Metric | Control | Candidate | Rule | |", "| --- | --- | ---: | ---: | --- | --- |");
    for (const set of sets) {
      const control = metrics(find(CONTROL, language, set)), candidate = metrics(find(CANDIDATE, language, set));
      if (!control || !candidate) continue;
      compared++;
      for (const result of compare(control, candidate)) {
        if (!result.ok) failed++;
        lines.push(`| ${set} | ${result.name} | ${fmt(result.control)} | ${fmt(result.candidate)} | ${result.note} | ${result.ok ? "ok" : "**FAIL**"} |`);
      }
      for (const item of drift(stored?.[language]?.[set], control)) {
        warnings++;
        lines.push(`| ${set} | ${item.name} (release baseline) | ${fmt(item.stored)} | ${fmt(item.now)} | control drifted from the stored release numbers | warn |`);
      }
    }
    lines.push("");
  }
  if (process.env.GUARD_SCORECARD) {
    const text = readFileSync(process.env.GUARD_SCORECARD, "utf8");
    const card = JSON.parse(text.includes("SCORECARD_JSON ") ? text.slice(text.indexOf("SCORECARD_JSON ") + 15).split("\n")[0] : text);
    const same = JSON.stringify(card.data?.audio ?? {}) === JSON.stringify(stored?.scorecard?.audio ?? {});
    lines.push(`## ASR scorecard ${card.commit ?? ""} vs the stored release scorecard (${same ? "same audio" : "other audio: warnings only"})`, "",
      "| Language | Metric | Release | Now | |", "| --- | --- | ---: | ---: | --- |");
    for (const item of scorecardCheck(stored?.scorecard, card)) {
      if (!item.ok) { if (same) failed++; else warnings++; }
      lines.push(`| ${item.language} | ${item.name} | ${fmt(item.stored)} | ${fmt(item.now)} | ${item.ok ? "ok" : same ? "**FAIL**" : "warn"} |`);
    }
    lines.push("");
    compared++;
  }
  if (process.env.GUARD_WRITE) {
    const out = { source: `LATENCY lines labelled "${CONTROL}"`, written: new Date().toISOString().slice(0, 10) };
    for (const row of rows.filter(row => row.label === CONTROL)) ((out[row.language] ??= {})[row.set] = metrics(row));
    writeFileSync(process.env.GUARD_WRITE, JSON.stringify(out, null, 2) + "\n");
  }
  const verdict = !compared ? "NONE" : failed ? "FAIL" : "PASS";
  lines.push(`CURSOR-GUARD ${verdict} compared=${compared} failed=${failed} baselineWarnings=${warnings}`);
  console.log(lines.join("\n"));
  if (process.env.GUARD_FAIL === "1" && verdict === "FAIL") process.exit(1);
}
