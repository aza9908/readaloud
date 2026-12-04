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
const credited = (heard, target) => { const parts = normalize(heard); return parts.length === 1 && parts[0] === target; };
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
      const key = item.cls === "pos" ? "pos/" + (item.sub === "base" ? "base" : item.pitch ? "child" : "adult") : item.cls;
      const hit = credited(answer.t, item.target) && meanLogProb(answer.p) >= guard;
      tally[key] ??= { credited: 0, total: 0 };
      tally[key].credited += hit; tally[key].total++;
      if (item.cls === "pos") { tally.pos ??= { credited: 0, total: 0 }; tally.pos.credited += hit; tally.pos.total++; }
      else { tally.neg ??= { credited: 0, total: 0 }; tally.neg.credited += hit; tally.neg.total++; }
      ms += answer.ms; n++;
    }
    const cell = key => pct(tally[key]?.credited ?? 0, tally[key]?.total ?? 0);
    table.push({
      variant, guard: guard === -Infinity ? "none" : "p>=" + Math.exp(guard).toFixed(2),
      acceptance: cell("pos"), adult: cell("pos/adult"), child: cell("pos/child"), base: cell("pos/base"),
      falseAcceptance: cell("neg"), near: cell("near"), random: cell("random"), trunc: cell("trunc"), noise: cell("noise"),
      cases: tally.pos?.total ?? 0, negatives: tally.neg?.total ?? 0, msMean: Math.round(ms / Math.max(1, n)),
    });
  }
}
console.log("WORDSCORE " + JSON.stringify({ language, decoded: decoded.length, rows: table }));
console.log(`\n${language}: single words said alone (acceptance = credited by the cursor), false acceptance = a different sound credited as the target`);
console.log("variant      guard    accept  adult  child  base | FA    near  random trunc noise | ms");
for (const row of table) {
  console.log([row.variant.padEnd(12), row.guard.padEnd(8), String(row.acceptance).padStart(6), String(row.adult).padStart(6), String(row.child).padStart(6), String(row.base).padStart(6), "|",
    String(row.falseAcceptance).padStart(5), String(row.near).padStart(5), String(row.random).padStart(6), String(row.trunc).padStart(5), String(row.noise).padStart(5), "|", row.msMean].join(" "));
}

// Which near pairs slip through with the strongest biasing: the risk the owner should know.
const strongest = variants.filter(v => v.startsWith("hot:")).at(-1);
if (strongest) {
  const slipped = decoded.filter(row => { const item = byId.get(row.i); return item && item.cls !== "pos" && item.cls !== "noise" && credited(row.v[strongest]?.t ?? "", item.target); })
    .map(row => { const item = byId.get(row.i); return `${item.said}→${item.target}`; });
  console.log(`\n${strongest}: wrong words credited (${slipped.length}): ${[...new Set(slipped)].slice(0, 60).join(", ")}`);
}
