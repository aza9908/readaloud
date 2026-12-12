// Where the reading cursor gets stuck, and why. Replays the DUMP lines of cursor-latency.mjs
// (LAT_DUMP=1) and engine-sim.mjs (SIM_DUMP=1): per recording the page, the true end of every word
// and every answer the cursor got, through VerifiedReadingCursor with the reading rules of this
// checkout (or STUCK_TUNE, the same keys as SIM_TUNE / LAT_TUNE). Nothing is decoded: the answers
// are those of the run, so a matching rule is scored on exactly the same server answers. (A rule
// that moves the cursor would also change the page words the next request sends as hotwords; the
// live harnesses measure that. Here the answers stay fixed.)
//
// A stuck word: the cursor sat on it more than 1.5 s after the reader had finished it and the cursor
// had arrived there, or never passed it (as engine-sim.mjs counts stalls). Each one is classified
// from what the server wrote while the cursor waited on it (the heard token at the cursor):
//   unk               only [unk] (a sound the recogniser could not write)
//   not-heard         nothing at the cursor at all (short function words separately)
//   number            the page word has a digit
//   hyphen            a hyphenated page word («кто-то»)
//   ending            the heard word is the page word with another unstressed ending or vowel
//                     («-ого» heard «-ова», «-ться» «-ца», «-ет» «-ит», final devoicing, «что» «што»)
//   ё                 only ё/е differs (the cursor folds it; listed to be sure it no longer occurs)
//   split             the word heard as two tokens, or two page words heard as one
//   prefix            a long word heard only in part (cut at the window's edge)
//   repeat            the heard token is the word before (an echo of the audio context)
//   behind            the heard token is a later page word: the reader is further on, the cursor behind
//   one-letter        one consonant added, dropped or changed
//   short-word        a one- or two-letter function word heard as something else
//   misheard          anything else
// Also by age band, by set (pace), and for 6-7 pages whether the word is shown with hyphens
// (syllableDisplay: 3+ syllables or 7+ letters).
//
// Usage: node --import tsx speech/evaluation/stuck-words.mjs DUMPS.log [more.log ...]
//   STUCK_TUNE='{"ruSounds":0}'  rules to replay with   STUCK_LIST=1  print every stuck word
import { readFileSync } from "node:fs";
import { VerifiedReadingCursor, UNKNOWN_WORD } from "../../src/lib/verifiedReading.ts";
import { ReadingFocus } from "../../src/lib/readingFocus.ts";

const files = process.argv.slice(2);
const tune = JSON.parse(process.env.STUCK_TUNE || "{}");
for (const [key, value] of Object.entries(tune)) {
  // Keys of the other tunings (focus, engine timing) do not change credit and are ignored here.
  if (key in VerifiedReadingCursor.rules) VerifiedReadingCursor.rules[key] = value;
}
const label = process.env.STUCK_LABEL ?? (Object.keys(tune).length ? JSON.stringify(tune) : "rules of this checkout");
const STALL_S = 1.5;
const dumps = files.flatMap(file => readFileSync(file, "utf8").split("\n"))
  .map(line => line.indexOf("DUMP {") >= 0 ? line.slice(line.indexOf("DUMP {") + 5) : "")
  .filter(line => line.startsWith("{")).map(line => JSON.parse(line));
const pageWords = text => text.split(/\s+/).filter(w => /[\p{L}\p{N}]/u.test(w));
const letters = word => word.normalize("NFKC").toLowerCase().replace(/ё/gu, "е").replace(/[^\p{L}\p{N}]/gu, "");
const vowels = word => (word.match(/[аеёиоуыэюя]/gu) ?? []).length;
const shownWithHyphens = word => vowels(letters(word)) >= 3 || [...letters(word)].length >= 7;
const distance = (a, b) => {
  a = [...a]; b = [...b];
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) { const next = [i]; for (let j = 1; j <= b.length; j++) next.push(Math.min(prev[j] + 1, next[j - 1] + 1, prev[j - 1] + (a[i - 1] !== b[j - 1]))); prev = next; }
  return prev[b.length];
};
// How a Russian word sounds, roughly: unstressed о→а, е/я→и, ться/тся→ца, -ого/-его→-ова/-ева,
// что→што, final voiced consonant devoiced, ь/ъ dropped, doubled letters single. Used only to
// CLASSIFY a stuck word here; the cursor's own rule is VerifiedReadingCursor (ruSounds).
const sounds = word => {
  let w = letters(word).replace(/[ьъ]/gu, "");
  w = w.replace(/^что/u, "што").replace(/ть?ся$/u, "ца").replace(/([оеe])го$/u, "$1ва");
  w = w.replace(/[бвгджз]$/u, ch => "пфктшс"["бвгджз".indexOf(ch)]);
  w = w.replace(/о/gu, "а").replace(/[ея]/gu, "и").replace(/(.)\1/gu, "$1");
  return w;
};

function classify(page, w, heard) {
  const word = page[w], target = letters(word);
  const tokens = heard.filter(token => token && token !== UNKNOWN_WORD);
  if (/\p{N}/u.test(word)) return "number";
  if (/[-‐‑]/u.test(word.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, ""))) return "hyphen";
  if (!tokens.length) return heard.includes(UNKNOWN_WORD) ? "unk" : [...target].length <= 2 ? "short-word" : "not-heard";
  const next = letters(page[w + 1] ?? ""), before = letters(page[w - 1] ?? "");
  const said = tokens.map(letters);
  if (said.some(token => token === target)) return "matched-late";
  if (said.some(token => sounds(token) === sounds(target))) return "ending";
  if (said.some(token => token.length >= 2 && target.startsWith(token) && target.length >= 6 && 2 * token.length >= target.length)) return "prefix";
  if (said.some(token => token === target + next || (token.length < target.length && target.startsWith(token)))) return "split";
  if (said.some(token => token === before)) return "repeat";
  // The reader is already further on: the heard word is a later page word (the cursor fell behind).
  if (said.some(token => page.slice(w + 1, w + 12).some(later => letters(later) === token && token.length >= 2))) return "behind";
  if ([...target].length <= 2) return "short-word";
  if (said.some(token => distance(token, target) <= 1)) return "one-letter";
  return "misheard";
}

function replay(dump) {
  const page = pageWords(dump.reference);
  const cursor = new VerifiedReadingCursor();
  cursor.setPage(page);
  // The purple focus (what the child sees): moved by the words heard after the verified ones ("t"
  // events, without the predictive layer), settled on the cursor. The page's last word is shown done
  // only when credited.
  const focus = new ReadingFocus(cursor);
  focus.setPage(page, dump.language ?? "ru");
  const movedAt = [], credited = [], heardAt = page.map(() => []), seenAt = [];
  const see = (index, time) => { for (let w = 0; w < Math.min(index, page.length - 1); w++) if (seenAt[w] === undefined) seenAt[w] = time; };
  for (const [kind, time, text, final] of dump.events) {
    if (kind === "t") { see(focus.heard(text, !!final), time); continue; }
    if (kind !== "d") continue;
    const at = cursor.cursor;
    // The token heard at the cursor word (what the cursor compares with it), before confirming.
    const probe = cursor.compare(text, cursor.phrase?.start ?? at, false);
    if (at < page.length && probe.next === at && probe.offset < probe.heard.length) heardAt[at].push(probe.heard[probe.offset]);
    else if (at < page.length && probe.next === at && final) heardAt[at].push("");
    const result = cursor.confirm(text, final);
    for (let w = at; w < cursor.cursor; w++) { movedAt[w] = time; credited[w] = !result.skipped.includes(w); }
    for (let w = 0; w < cursor.cursor; w++) if (seenAt[w] === undefined) seenAt[w] = time;
  }
  const visibleAt = page.map((_, w) => Math.min(seenAt[w] ?? Infinity, movedAt[w] ?? Infinity));
  return { page, movedAt, credited, heardAt, visibleAt: visibleAt.map(t => t === Infinity ? undefined : t), end: (dump.seconds ?? 0) + 2.5 };
}

const groups = new Map();
const add = (key, field, value = 1) => { const g = groups.get(key) ?? {}; g[field] = (g[field] ?? 0) + value; groups.set(key, g); };
const causes = {}, causesBySet = {}, list = [];
let falseCredit = 0, mistakes = 0;
for (const dump of dumps) {
  const run = replay(dump);
  const set = dump.set, band = dump.band ?? "scorecard";
  if (set === "substitute" || set === "skip") {
    mistakes++;
    if (dump.target !== undefined && run.credited[dump.target]) falseCredit++;
    add("mistake " + set, "pages"); if (run.credited[dump.target]) add("mistake " + set, "falseCredit");
    continue;
  }
  if (set === "silence") { add("mistake silence", "pages"); if (run.credited.some(Boolean)) add("mistake silence", "falseCredit"); continue; }
  if (!dump.truth) continue;
  const key = set;
  add(key, "pages"); add("band " + band, "pages");
  // Credit over every page word (as engine-sim.mjs wordCredit); stalls up to the first word never passed.
  for (let w = 0; w < run.page.length; w++) {
    add(key, "words"); add("band " + band, "words");
    if (run.credited[w]) { add(key, "credited"); add("band " + band, "credited"); }
  }
  let arrived = 0, stuckHere = 0;
  for (let w = 0; w < run.page.length; w++) {
    const end = dump.truth[w];
    if (end === undefined || end === null) continue;
    const since = Math.max(end, arrived), moved = run.movedAt[w];
    const wait = (moved ?? run.end) - since;
    if (wait > STALL_S) {
      stuckHere++;
      const cause = classify(run.page, w, run.heardAt[w]);
      causes[cause] = (causes[cause] ?? 0) + 1;
      (causesBySet[set] ??= {})[cause] = (causesBySet[set][cause] ?? 0) + 1;
      add(key, "stuck"); add("band " + band, "stuck");
      if (band === "6-7" && shownWithHyphens(run.page[w])) add("band 6-7", "stuckHyphenShown");
      list.push({ set, band, word: run.page[w], cause, wait: +wait.toFixed(2), outcome: moved === undefined ? "never" : run.credited[w] ? "credited" : "passed", heard: run.heardAt[w].slice(0, 6) });
    }
    if (moved === undefined) break;
    arrived = moved;
  }
  if (stuckHere) add(key, "pagesWithStuck");
  // Stuck-over-1.5 s rate: every word the reader finished whose cursor move came more than 1.5 s
  // after its end (or after the cursor reached it), or never; a page that stops counts every word left.
  let reached = 0;
  for (let w = 0; w < run.page.length; w++) {
    const end = dump.truth[w];
    if (end === undefined || end === null) continue;
    add(key, "timed"); add("band " + band, "timed");
    const moved = run.movedAt[w];
    if (moved === undefined || moved - Math.max(end, reached) > STALL_S) { add(key, "over"); add("band " + band, "over"); }
    if (moved !== undefined) reached = moved;
  }
  // The same for the purple focus: how long the child sees the cursor stand on a word already read.
  let shownSince = 0;
  for (let w = 0; w < run.page.length; w++) {
    const end = dump.truth[w];
    if (end === undefined || end === null) continue;
    const seen = run.visibleAt[w], since = Math.max(end, shownSince);
    if (((seen ?? run.end) - since) > STALL_S) add(key, "visibleStuck");
    if (seen === undefined) break;
    shownSince = seen;
  }
}

const pct = (a, b) => b ? +(100 * (a ?? 0) / b).toFixed(1) : null;
const total = Object.values(causes).reduce((a, b) => a + b, 0);
console.log(`STUCK-CONFIG ${JSON.stringify({ label, rules: VerifiedReadingCursor.rules, recordings: dumps.length })}`);
for (const [key, g] of [...groups].sort()) {
  if (key.startsWith("mistake")) { console.log("STUCK " + JSON.stringify({ label, group: key, pages: g.pages, falseCredit: pct(g.falseCredit, g.pages) })); continue; }
  console.log("STUCK " + JSON.stringify({ label, group: key, pages: g.pages, words: g.words, credit: pct(g.credited, g.words),
    stuckPerPage: +((g.stuck ?? 0) / g.pages).toFixed(2), stuckOver15: pct(g.over, g.timed), pagesWithStuck: pct(g.pagesWithStuck, g.pages),
    visibleStuckPerPage: +((g.visibleStuck ?? 0) / g.pages).toFixed(2),
    ...(g.stuckHyphenShown !== undefined ? { stuckShownWithHyphens: g.stuckHyphenShown } : {}) }));
}
console.log("STUCK-CAUSES " + JSON.stringify({ label, total, share: Object.fromEntries(Object.entries(causes).sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, `${v} (${pct(v, total)}%)`])) }));
for (const [set, c] of Object.entries(causesBySet)) console.log("STUCK-CAUSES-SET " + JSON.stringify({ label, set, ...c }));
console.log("STUCK-FA " + JSON.stringify({ label, mistakes, falseCredit }));
if (process.env.STUCK_LIST === "1") for (const row of list) console.log("STUCK-WORD " + JSON.stringify(row));
