// One compact line per variant from cursor-latency.mjs LATENCY lines (for the sweep of the predictive
// focus in cursor-latency.yml): visible lag p50/p95 (inner words), wrong-ahead, early passes, wrong
// focus on screen, and on the mistake pages how often and how long the focus stood past the wrong word.
// Usage: node speech/evaluation/predictive-summary.mjs FILE.jsonl...
import { readFileSync } from "node:fs";

const rows = process.argv.slice(2).flatMap(file => readFileSync(file, "utf8").split("\n"))
  .filter(line => line.startsWith("LATENCY ") || line.startsWith("{")).map(line => JSON.parse(line.replace(/^LATENCY /, "")));
const byLabel = new Map();
for (const row of rows) {
  const key = row.label + " " + row.language;
  if (!byLabel.has(key)) byLabel.set(key, {});
  byLabel.get(key)[row.set] = row;
}
const reading = (r, name) => r ? `${name} ${r.lagP50ms}/${r.lagP95ms} in95 ${r.innerP95ms} wa ${r.wrongAhead ?? "-"} aov ${r.aheadOfVoice ?? "-"} early ${r.early ?? "-"} wrong ${r.wrongShare ?? "-"} p95 ${r.wrongShownP95ms ?? "-"} cr ${r.wordCredit}` : "";
const mistake = (r, name) => r ? `${name} past ${r.pastWrongWord ?? "-"} snap95 ${r.snapBackP95ms ?? "-"} fc ${r.falseCredit}` : "";
for (const [key, sets] of byLabel) {
  console.log([key, reading(sets["fluent-fast"], "ff"), reading(sets["fluent-faster"], "fF"), reading(sets["joined-fast"], "jf"),
    mistake(sets.substitute, "sub"), mistake(sets.skip, "skip")].filter(Boolean).join(" | "));
}
