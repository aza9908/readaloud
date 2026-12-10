// PASS or FAIL for a candidate scorecard against a baseline (thresholds in scorecard-lib.mjs,
// justified in SCORECARD.md). Exit code 0 on PASS, 1 on FAIL, 2 on a usage error.
//
//   node speech/evaluation/scorecard-gate.mjs CANDIDATE.json [BASELINE.json] [--json | --markdown]
//   --markdown: the verdict and the failed checks as a table (the workflow's step summary).
//
// BASELINE defaults to speech/evaluation/scorecard/baseline.json. In the workflow a candidate is
// judged against the control measured in the same run on the same audio, because Piper's synthetic
// speech is not bit-identical between runs.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gate, gateReport, metricInfo, formatValue, formatDelta } from "./scorecard-lib.mjs";

const args = process.argv.slice(2);
const json = args.includes("--json");
const md = args.includes("--markdown");
const [candidateFile, baselineFile = join(dirname(fileURLToPath(import.meta.url)), "scorecard", "baseline.json")] = args.filter(arg => !arg.startsWith("--"));
if (!candidateFile || !existsSync(candidateFile) || !existsSync(baselineFile)) {
  console.error("usage: scorecard-gate.mjs CANDIDATE.json [BASELINE.json] [--json]");
  process.exit(2);
}
const candidate = JSON.parse(readFileSync(candidateFile, "utf8"));
const baseline = JSON.parse(readFileSync(baselineFile, "utf8"));
const result = gate(candidate, baseline);
if (json) console.log(JSON.stringify(result, null, 1));
else if (md) {
  const lines = [`### Gate: ${result.verdict} for ${candidate.label ?? candidateFile}`, ""];
  lines.push("A FAIL is a measured result (the change is not good enough), not an error of the run.", "");
  if (result.failed.length) {
    lines.push("| Language | Metric | Control | Candidate | Change | Rule |", "| --- | --- | --- | --- | --- | --- |");
    for (const c of result.failed) lines.push(`| ${c.language} | ${metricInfo(c.key)?.label ?? c.key} | ${formatValue(c.key, c.baseline)} | ${formatValue(c.key, c.candidate)} | ${formatDelta(c.key, c.delta)} | ${c.rule} |`);
    lines.push("");
  }
  lines.push(...result.notes.map(note => `- ${note}`));
  lines.push(`- Gain: mean accept ${formatDelta("accept.alone", result.gains.acceptAlone ?? 0)}, mean word-by-word reading credit ${formatDelta("accept.readingWord", result.gains.readingWord ?? 0)}.`);
  console.log(lines.join("\n"));
} else {
  console.log(gateReport(result, candidate.label ?? candidateFile));
  console.log("\nAll checks:");
  for (const c of result.checks) console.log(`  ${c.ok ? "ok  " : "FAIL"} ${c.language.padEnd(6)} ${c.key.padEnd(22)} ${String(c.baseline).padStart(8)} -> ${String(c.candidate).padStart(8)}  (${c.rule})`);
}
if (!md) console.log(`GATE ${result.verdict}`);
process.exitCode = result.verdict === "PASS" ? 0 : 1;
