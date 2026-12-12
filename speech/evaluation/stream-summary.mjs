// Tables for the GigaAM streaming measurement (gigaam-streaming.yml) from cursor-latency.mjs LATENCY lines:
// the anchor (the server's focus: predictive layer off) and the visible focus (predictive layer on), p50/p95 in
// ms after the word's end (words other than the page's last, which turns the page), for the control (window
// looks only) and each streaming variant; then credit, finished pages, never passed, give-backs, false credit
// and false focus on the mistake pages, and the streaming CPU per second of reading.
// Usage: node stream-summary.mjs latency.jsonl
import { readFileSync } from "node:fs";

const rows = readFileSync(process.argv[2], "utf8").split("\n").filter(line => line.startsWith("LATENCY ")).map(line => JSON.parse(line.slice(8)));
const labels = [...new Set(rows.map(row => row.label))].filter(label => !label.endsWith("-predictive"));
const get = (label, set) => rows.find(row => row.label === label && row.set === set);
const reading = ["fluent-fast", "fluent-faster", "joined-fast"].filter(set => rows.some(row => row.set === set));
const language = rows[0]?.language ?? "";
const cell = value => value === undefined || value === null ? "–" : value;

console.log(`### ${language.toUpperCase()}: anchor and focus lag (ms after the word's end, p50 / p95)\n`);
console.log("| Set | wpm | " + labels.map(label => `${label} anchor | ${label} focus`).join(" | ") + " |");
console.log("| --- | --- | " + labels.map(() => "--- | ---").join(" | ") + " |");
for (const set of reading) {
  const wpm = get(labels[0], set)?.wpmMedian;
  console.log(`| ${set} | ${cell(wpm && Math.round(wpm))} | ` + labels.map(label => {
    const anchor = get(label, set), focus = get(label + "-predictive", set);
    return `${cell(anchor?.innerP50ms)} / ${cell(anchor?.innerP95ms)} | ${cell(focus?.innerP50ms)} / ${cell(focus?.innerP95ms)}`;
  }).join(" | ") + " |");
}

console.log(`\n### ${language.toUpperCase()}: credit and safety (same audio; credit never comes from the stream)\n`);
console.log("| Variant | " + reading.map(set => `${set} credit / pages / never passed / give-backs (focus)`).join(" | ") + " | substitute false credit / false focus | skip false credit / false focus | stream CPU per second of reading |");
console.log("| --- | " + reading.map(() => "---").join(" | ") + " | --- | --- | --- |");
for (const label of labels.flatMap(label => [label, label + "-predictive"])) {
  if (!rows.some(row => row.label === label)) continue;
  const mistakes = ["substitute", "skip"].map(set => { const row = get(label, set); return row ? `${row.falseCredit} / ${row.falseFocus}` : "–"; });
  const cpu = reading.map(set => get(label, set)?.streamCpuPerSecond).filter(value => value !== undefined);
  console.log(`| ${label} | ` + reading.map(set => {
    const row = get(label, set);
    return row ? `${row.wordCredit} / ${row.pagesFinished} / ${row.neverPassed} / ${row.wrongAhead}` : "–";
  }).join(" | ") + ` | ${mistakes.join(" | ")} | ${cpu.length ? (cpu.reduce((a, b) => a + b, 0) / cpu.length).toFixed(3) : "–"} |`);
}
