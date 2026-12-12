// Tables for the GigaAM streaming measurement (gigaam-streaming.yml) from cursor-latency.mjs LATENCY lines:
// the anchor (the server's focus: predictive layer off) and the visible focus (predictive layer on), p50/p95 in
// ms after the word's end (words other than the page's last, which turns the page), for the control (window
// looks only) and each streaming variant; then credit, finished pages, never passed, give-backs, false credit
// and false focus on the mistake pages, and the streaming CPU per second of reading.
// Usage: node stream-summary.mjs latency.jsonl
import { readFileSync } from "node:fs";

const rows = readFileSync(process.argv[2], "utf8").split("\n").filter(line => line.startsWith("LATENCY ")).map(line => JSON.parse(line.slice(8)));
const labels = [...new Set(rows.map(row => row.label))].filter(label => !label.endsWith("-predictive") && !label.includes("~"));
const variants = [...new Set(rows.map(row => row.label))].filter(label => label.includes("~"));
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

if (variants.length) {
  console.log(`\n### ${language.toUpperCase()}: predictive variants on the stream's recorded answers (focus p50 / p95, give-backs)\n`);
  console.log("| Variant | " + reading.join(" | ") + " | substitute / skip false focus |");
  console.log("| --- | " + reading.map(() => "---").join(" | ") + " | --- |");
  for (const label of ["control-predictive", "stream-predictive", ...variants]) {
    if (!rows.some(row => row.label === label)) continue;
    console.log(`| ${label} | ` + reading.map(set => { const row = get(label, set); return row ? `${row.innerP50ms} / ${row.innerP95ms}, ${row.wrongAhead}` : "–"; }).join(" | ") +
      ` | ${["substitute", "skip"].map(set => get(label, set)?.falseFocus ?? "–").join(" / ")} |`);
  }
}
const offsets = labels.flatMap(label => reading.map(set => ({ label, set, row: get(label, set) }))).filter(({ row }) => row?.streamEndOffsetN);
if (offsets.length) {
  console.log(`\n### ${language.toUpperCase()}: stream word end minus the true end (ms, p10 / p50 / p90, n; exact on joined sets)\n`);
  console.log("| Variant | Set | offset |");
  console.log("| --- | --- | --- |");
  for (const { label, set, row } of offsets) console.log(`| ${label} | ${set} | ${row.streamEndOffsetP10ms} / ${row.streamEndOffsetP50ms} / ${row.streamEndOffsetP90ms}, ${row.streamEndOffsetN} |`);
}
