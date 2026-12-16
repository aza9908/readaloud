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
// The cursor's Russian homophone spellings («-тся»/«-ться», «-ого» heard «-ова», «что» heard «што»),
// with its rules switched by SIM_TUNE as in the simulator, where this runs under tsx (scorecard.mjs).
let russianHomophone = () => false;
try {
  const reading = await import("../../src/lib/verifiedReading.ts");
  for (const [key, value] of Object.entries(JSON.parse(process.env.SIM_TUNE || "{}"))) if (key in reading.VerifiedReadingCursor.rules) reading.VerifiedReadingCursor.rules[key] = value;
  russianHomophone = reading.russianHomophone ?? russianHomophone;
} catch { /* plain node (word-bench.yml): exact spelling only, as before */ }
const same = (said, target) => said === target || russianHomophone(target, said);
// A word alone must be heard alone; after a context word, the target must be the last word heard.
const credited = (heard, target, context) => { const parts = normalize(heard); return context ? parts.length >= 2 && same(parts.at(-1), target) : parts.length === 1 && same(parts[0], target); };
const meanLogProb = probs => probs.length ? probs.reduce((a, b) => a + b, 0) / probs.length : -Infinity;

const variants = [...new Set(decoded.flatMap(row => Object.keys(row.v)))];
const guards = [-Infinity, Math.log(0.1), Math.log(0.2), Math.log(0.3), Math.log(0.45)];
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
