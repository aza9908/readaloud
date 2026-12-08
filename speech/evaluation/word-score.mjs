// Scores the decodes of production-words.cjs: for every variant, how often a word said alone is
// credited (the cursor's exact match), how often a wrong word is credited instead (false
// acceptance), split by what was said, and the same with a confidence guard on the model's own
// token log-probabilities (the mean over the tokens of the hypothesis).
//
// Usage: node word-score.mjs DIR DECODE.json [DECODE.json ...]
import { readFileSync } from "node:fs";
import { join } from "node:path";

const [dir, ...files] = process.argv.slice(2);
const cases = JSON.parse(readFileSync(join(dir, "cases.json"), "utf8"));
const byId = new Map(cases.map(row => [row.id, row]));
const decoded = files.flatMap(file => JSON.parse(readFileSync(file, "utf8")).cases);
const language = JSON.parse(readFileSync(files[0], "utf8")).language;

// The cursor's own word folding (verifiedReading.ts lexicalParts): lowercase, ё → е, letters only.
const normalize = text => (text.normalize("NFKC").toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? []).map(part => part.replace(/ё/gu, "е"));
// A word alone must be heard alone; after a context word, the target must be the last word heard.
const credited = (heard, target, context) => { const parts = normalize(heard); return context ? parts.length >= 2 && parts.at(-1) === target : parts.length === 1 && parts[0] === target; };
function distanceOf(a, b) {
  const x = [...a], y = [...b];
  let row = Array.from({ length: y.length + 1 }, (_, j) => j);
  for (let i = 1; i <= x.length; i++) {
    const next = [i];
    for (let j = 1; j <= y.length; j++) next.push(Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1)));
    row = next;
  }
  return row[y.length];
}
const meanLogProb = (probs = []) => probs.length ? probs.reduce((a, b) => a + b, 0) / probs.length : -Infinity;

// Levers (production-words.cjs BENCH_SET=levers): derive the F0-triggered pitch variants and the
// second-opinion variants from what was decoded, so every threshold is scored on the same decodes.
const levers = files.some(file => JSON.parse(readFileSync(file, "utf8")).set === "levers");
const triggers = [0, 200, 220, 235, 250, 270];
const checks = [];
for (const perLetter of [0.03, 0.06, 0.1, 0.15, 0.25, 0.4, 0.6]) for (const margin of [0, 1e9]) checks.push({ perLetter, margin });
const vetoes = [0.1, 0.2, 0.3, 0.45, 0.6, 0.8, 1.0];
const checkName = c => `+v${c.perLetter}/${c.margin > 1e8 ? "any" : c.margin}`;
if (levers) {
  for (const row of decoded) {
    const base = Object.keys(row.v).find(key => key.startsWith("hot2:"));
    for (const shift of ["sh2", "sh3", "rb3"]) {
      if (!row.v[shift]) continue;
      for (const above of triggers) row.v[`${shift}@${above}`] = { ...(row.f0 > above ? row.v[shift] : row.v[base]) };
    }
    for (const key of Object.keys(row.v)) {
      const answer = row.v[key];
      if (!("vt" in answer) && !key.startsWith("hot2:") && !key.startsWith("ctx")) continue;
      if ("vt" in answer || answer.vk !== undefined) for (const check of checks) {
        const ok = answer.vf && answer.vf.l <= check.perLetter && (answer.vf.d === null || answer.vf.d >= -check.margin);
        row.v[key + checkName(check)] = { t: ok ? answer.vt : answer.t, ms: answer.ms };
      }
      // Guard: the first word of a window with context is dropped when the decoder's own mean token
      // probability for it is below the bar (BOOKSER_CONTEXT_GUARD).
      if (answer.fp !== undefined) for (const guard of [0.3, 0.45, 0.6, 0.7, 0.8, 0.9]) {
        const drop = answer.c && answer.fp < Math.log(guard);
        row.v[key + "~g" + guard] = { t: drop ? ["[unk]", ...answer.t.split(" ").slice(1)].join(" ") : answer.t, ms: answer.ms };
      }
      // Tolerant match at the cursor (no model): a near miss of a long word counts as the word.
      const item = byId.get(row.i);
      const heardWords = normalize(answer.t);
      const lastHeard = heardWords.at(-1) ?? "";
      const tolerant = (rule) => {
        if (!item || !lastHeard || lastHeard === item.target) return answer.t;
        const a = [...lastHeard], b = [...item.target];
        let ok = false;
        if (rule === "d1" && b.length >= 5) ok = distanceOf(lastHeard, item.target) === 1;
        if (rule === "end" && b.length >= 5) ok = a.length >= b.length - 2 && b.slice(0, b.length - 2).join("") === a.slice(0, b.length - 2).join("") && distanceOf(lastHeard, item.target) <= 2;
        return ok ? [...heardWords.slice(0, -1), item.target].join(" ") : answer.t;
      };
      for (const rule of ["d1", "end"]) row.v[key + "~tol-" + rule] = { t: tolerant(rule), ms: answer.ms };
      // Veto: a cursor word heard exactly is refused when its CTC loss per letter is above the bar.
      if (answer.vk !== undefined || "vt" in answer) for (const veto of vetoes) row.v[key + "-x" + veto] = { t: answer.vk !== undefined && answer.vk > veto ? "[unk]" : answer.t, ms: answer.ms };
    }
  }
  // Distribution of the second-opinion loss (eligible near misses) and the veto loss (exact words), by class.
  const spread = {};
  for (const row of decoded) {
    const item = byId.get(row.i);
    if (!item) continue;
    const kind = item.cls + (item.context ? "+ctx" : "");
    for (const [key, answer] of Object.entries(row.v)) {
      if (answer.vf) (spread[key + " check " + kind] ??= []).push(answer.vf.l);
      if (answer.vk !== undefined) (spread[key + " veto " + kind] ??= []).push(answer.vk);
    }
  }
  for (const [key, list] of Object.entries(spread)) {
    if (/[+:]v|-x|@/u.test(key)) continue;
    list.sort((a, b) => a - b);
    const q = p => list[Math.min(list.length - 1, Math.floor(list.length * p))];
    console.log(`SPREAD ${key}: n=${list.length} p10=${q(.1)} p25=${q(.25)} median=${q(.5)} p75=${q(.75)} p90=${q(.9)}`);
  }
  // F0 of the recordings by voice and pitch shift: where the trigger should sit.
  const groups = {};
  for (const row of decoded) {
    const item = byId.get(row.i);
    if (!item || item.cls !== "pos" || !row.f0) continue;
    (groups[`${item.voice}+${item.pitch}`] ??= []).push(row.f0);
  }
  console.log("F0 " + JSON.stringify(Object.fromEntries(Object.entries(groups).map(([key, list]) => {
    list.sort((a, b) => a - b);
    return [key, { n: list.length, p10: list[Math.floor(list.length * .1)], median: list[Math.floor(list.length / 2)], p90: list[Math.floor(list.length * .9)] }];
  }))));
}
const variants = [...new Set(decoded.flatMap(row => Object.keys(row.v)))];
const guards = levers ? [-Infinity] : [-Infinity, Math.log(0.1), Math.log(0.2), Math.log(0.3), Math.log(0.45)];
const pct = (a, b) => b ? +(100 * a / b).toFixed(1) : null;

const table = [];
for (const variant of variants) {
  for (const guard of guards) {
    const tally = {};
    let ms = 0, n = 0;
    for (const row of decoded) {
      const item = byId.get(row.i), answer = row.v[variant];
      if (!item || !answer) continue;
      const key = item.cls === "pos" ? "pos/" + (item.sub === "base" ? "base" : item.sub === "context" ? "context" : item.pitch ? "child" : "adult")
        : item.cls === "near" && item.sub === "context" ? "nearctx" : item.cls;
      const hit = credited(answer.t, item.target, item.context) && meanLogProb(answer.p) >= guard;
      tally[key] ??= { credited: 0, total: 0 };
      tally[key].credited += hit; tally[key].total++;
      if (item.cls === "pos") { if (!item.context) { tally.pos ??= { credited: 0, total: 0 }; tally.pos.credited += hit; tally.pos.total++; } }
      else if (!item.context) { tally.neg ??= { credited: 0, total: 0 }; tally.neg.credited += hit; tally.neg.total++; }
      ms += answer.ms; n++;
    }
    const cell = key => pct(tally[key]?.credited ?? 0, tally[key]?.total ?? 0);
    table.push({
      variant, guard: guard === -Infinity ? "none" : "p>=" + Math.exp(guard).toFixed(2),
      acceptance: cell("pos"), adult: cell("pos/adult"), child: cell("pos/child"), base: cell("pos/base"), context: cell("pos/context"),
      falseAcceptance: cell("neg"), near: cell("near"), nearContext: cell("nearctx"), random: cell("random"), trunc: cell("trunc"), noise: cell("noise"),
      cases: tally.pos?.total ?? 0, negatives: tally.neg?.total ?? 0, msMean: Math.round(ms / Math.max(1, n)),
    });
  }
}
console.log("WORDSCORE " + JSON.stringify({ language, decoded: decoded.length, rows: table }));
console.log(`\n${language}: single words said alone (acceptance = credited by the cursor), false acceptance = a different sound credited as the target`);
console.log("variant      guard    alone  adult  child  base | +ctx | FA    near  random trunc noise | near+ctx | ms");
for (const row of table) {
  console.log([row.variant.padEnd(12), row.guard.padEnd(8), String(row.acceptance).padStart(6), String(row.adult).padStart(6), String(row.child).padStart(6), String(row.base).padStart(6), "|",
    String(row.context).padStart(5), "|", String(row.falseAcceptance).padStart(5), String(row.near).padStart(5), String(row.random).padStart(6), String(row.trunc).padStart(5), String(row.noise).padStart(5), "|",
    String(row.nearContext).padStart(8), "|", row.msMean].join(" "));
}

// Which near pairs slip through with the strongest biasing: the risk the owner should know.
const strongest = variants.filter(v => v.startsWith("hot:")).at(-1);
if (strongest) {
  const slipped = decoded.filter(row => { const item = byId.get(row.i); return item && item.cls !== "pos" && item.cls !== "noise" && credited(row.v[strongest]?.t ?? "", item.target, item.context); })
    .map(row => { const item = byId.get(row.i); return `${item.said}→${item.target}`; });
  console.log(`\n${strongest}: wrong words credited (${slipped.length}): ${[...new Set(slipped)].slice(0, 60).join(", ")}`);
}
