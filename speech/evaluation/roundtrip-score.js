/**
 * roundtrip-score.js — compares what a speech-to-text model heard with the Russian words Shyraq
 * was asked to say (tts-roundtrip.mjs).
 *
 * A round trip through ASR cannot hear everything. Two outcomes are not voice errors and are
 * reported apart from real mismatches:
 *  - "ending": the words differ only in vowels after the stressed one (родителем / родителям,
 *    пригрело / пригрела, чёрная / чёрное). Russian reduces unstressed vowels, so these sound the
 *    same; the ASR's language model picks one spelling.
 *  - "split": the heard words joined give the expected word (подсвечу / под свечу).
 * Everything else is a "mismatch": the ASR heard another word.
 *
 * Pure, covered by speech/test/roundtrip.test.js.
 */

const VOWELS = "аеёиоуыэюя";
const REDUCED = "аеоя"; // unstressed vowels that merge in standard pronunciation

/** Folded word: NFC, lower case, ё as е, stress and other marks dropped, letters only. */
function fold(text) {
  return String(text ?? "").normalize("NFD").replace(/\p{M}/gu, "").normalize("NFC").toLowerCase()
    .replace(/ё/gu, "е").replace(/[^\p{L}]/gu, "");
}

/** Words of a transcript, folded. */
function words(text) {
  return (String(text ?? "").match(/[\p{L}\p{M}]+(?:-[\p{L}\p{M}]+)*/gu) ?? []).map(fold).filter(Boolean);
}

/** Letter index of the stressed vowel in a spelling with U+0301 or ё, or -1. */
function stressedLetter(stressed) {
  const chars = [...String(stressed).normalize("NFC")];
  let letter = -1;
  for (let i = 0, at = 0; i < chars.length; i++) {
    if (chars[i] === "́") { letter = at - 1; continue; }
    if (chars[i].toLowerCase() === "ё") letter = at;
    at++;
  }
  if (letter >= 0) return letter;
  const vowels = [...fold(stressed)].map((ch, i) => VOWELS.includes(ch) ? i : -1).filter(i => i >= 0);
  return vowels.length === 1 ? vowels[0] : -1;
}

/** Do two spellings differ only in reduced vowels after the stressed letter? */
function sameButEnding(expected, heard, stressAt) {
  if (stressAt < 0 || expected.length !== heard.length) return false;
  let differs = false;
  for (let i = 0; i < expected.length; i++) {
    if (expected[i] === heard[i]) continue;
    if (i <= stressAt || !REDUCED.includes(expected[i]) || !REDUCED.includes(heard[i])) return false;
    differs = true;
  }
  return differs;
}

/** Edit distance of two words over the longer length, 0..1. */
function distance(a, b) {
  const row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let previous = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const here = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, previous + (a[i - 1] === b[j - 1] ? 0 : 1));
      previous = here;
    }
  }
  return row[b.length] / Math.max(a.length, b.length, 1);
}

/**
 * Lines the heard words up with the expected list (edit distance, a heard word may also be two
 * pieces of one expected word) and gives each expected word a verdict:
 * { word, heard, verdict: "match" | "ending" | "split" | "mismatch" | "missing" }.
 */
function score(expected, transcript) {
  const heard = words(transcript);
  const want = expected.map(entry => ({ ...entry, folded: fold(entry.word), stressAt: stressedLetter(entry.stressed ?? entry.word) }));
  const verdictOf = (entry, said) => said === entry.folded ? "match" : sameButEnding(entry.folded, said, entry.stressAt) ? "ending" : "mismatch";
  const n = want.length, m = heard.length;
  const cost = Array.from({ length: n + 1 }, () => new Float64Array(m + 1).fill(Infinity));
  const step = Array.from({ length: n + 1 }, () => new Array(m + 1));
  cost[0][0] = 0;
  for (let i = 0; i <= n; i++) for (let j = 0; j <= m; j++) {
    const here = cost[i][j];
    if (!Number.isFinite(here)) continue;
    const relax = (a, b, c, how) => { if (here + c < cost[a][b]) { cost[a][b] = here + c; step[a][b] = how; } };
    // A wrong word costs less when it is close to the expected one, so it pairs with its own word.
    if (i < n && j < m) relax(i + 1, j + 1, verdictOf(want[i], heard[j]) === "mismatch" ? 0.5 + 0.5 * distance(want[i].folded, heard[j]) : 0, "pair");
    if (i < n && j + 1 < m && heard[j] + heard[j + 1] === want[i].folded) relax(i + 1, j + 2, 0, "split");
    if (i < n) relax(i + 1, j, 1, "missing");
    if (j < m) relax(i, j + 1, 1, "extra");
  }
  const out = [];
  for (let i = n, j = m; i > 0 || j > 0;) {
    const how = step[i][j];
    if (how === "pair") { out.push({ word: want[i - 1].word, heard: heard[j - 1], verdict: verdictOf(want[i - 1], heard[j - 1]) }); i--; j--; }
    else if (how === "split") { out.push({ word: want[i - 1].word, heard: heard[j - 2] + " " + heard[j - 1], verdict: "split" }); i--; j -= 2; }
    else if (how === "missing") { out.push({ word: want[i - 1].word, heard: "", verdict: "missing" }); i--; }
    else j--;
  }
  return out.reverse();
}

/** Counts per verdict and the match rate that counts "ending" and "split" as heard correctly. */
function summary(rows) {
  const counts = { match: 0, ending: 0, split: 0, mismatch: 0, missing: 0 };
  for (const row of rows) counts[row.verdict]++;
  const heard = counts.match + counts.ending + counts.split;
  return { ...counts, total: rows.length, rate: rows.length ? heard / rows.length : 0 };
}

module.exports = { fold, words, stressedLetter, sameButEnding, score, summary };
