// Scores what a reader experiences, not just WER, using the app's own VerifiedReadingCursor.
// Run with: node --import tsx speech/evaluation/reading-score.mjs ru|kk DIR DECODED.json
//  - credit:  share of correctly read words the cursor credits (missed credit = a stuck cursor)
//  - pages:   share of recordings read to the end without any manual skip
//  - false:   share of words credited when the child reads a DIFFERENT text (wrong credit / coins)
//  - WER / latency of the recognizer itself
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { VerifiedReadingCursor } from "../../src/lib/verifiedReading.ts";

const [language, dir, decodedFile] = process.argv.slice(2);
const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
const decoded = new Map(JSON.parse(readFileSync(decodedFile, "utf8")).map(r => [r.path, r]));
const words = text => text.split(/\s+/).filter(w => /[\p{L}\p{N}]/u.test(w));
const tokens = text => text.normalize("NFKC").toLowerCase().replace(/ё/g, "е").match(/[\p{L}\p{N}]+/gu) ?? [];

function edits(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

// Feed the transcript the way the server does: growing partial results, then the final one.
function credit(pageText, transcript) {
  const cursor = new VerifiedReadingCursor();
  const page = words(pageText);
  cursor.setPage(page);
  const heard = transcript.split(/\s+/).filter(Boolean);
  for (let n = 1; n < heard.length; n++) cursor.confirm(heard.slice(0, n).join(" "), false);
  cursor.confirm(heard.join(" "), true);
  return { credited: cursor.cursor, total: page.length };
}

let creditSum = 0, creditTotal = 0, complete = 0, falseSum = 0, falseTotal = 0, we = 0, refWords = 0;
const latency = [];
const stuck = [];
manifest.forEach((row, i) => {
  const hyp = decoded.get(row.path);
  if (!hyp) return;
  const own = credit(row.reference, hyp.text);
  creditSum += own.credited; creditTotal += own.total;
  if (own.credited >= own.total) complete++;
  else stuck.push({ reference: row.reference, heard: hyp.text, at: words(row.reference)[own.credited] });
  const other = manifest[(i + 1) % manifest.length];
  const wrong = credit(other.reference, hyp.text);
  falseSum += wrong.credited; falseTotal += wrong.total;
  const r = tokens(row.reference), h = tokens(hyp.text);
  we += edits(r, h); refWords += r.length;
  latency.push(hyp.ms);
});
latency.sort((a, b) => a - b);
const pct = (a, b) => (100 * a / Math.max(1, b)).toFixed(1) + "%";
const report = {
  language, recordings: manifest.length,
  wordCredit: pct(creditSum, creditTotal),
  pagesWithoutSkip: pct(complete, manifest.length),
  falseCredit: pct(falseSum, falseTotal),
  wer: pct(we, refWords),
  latencyMedianMs: Math.round(latency[Math.floor(latency.length / 2)] ?? 0),
  latencyP95Ms: Math.round(latency[Math.floor(latency.length * .95)] ?? 0),
};
console.log(JSON.stringify(report, null, 2));
console.log("First stuck words (cursor stopped here):");
for (const s of stuck.slice(0, 12)) console.log(`  «${s.at}» | ref: ${s.reference.slice(0, 80)} | heard: ${s.heard.slice(0, 80)}`);
