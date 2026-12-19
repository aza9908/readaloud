// Why the slowest words are slow: replays the DUMP lines of cursor-latency.mjs (LAT_DUMP=1) through the
// focus and cursor of this checkout (as predictive-replay.mjs does, exactly) and classifies every word
// of the slowest tenth of each set (visible lag = word end → purple focus past it).
//
// A slow word is first traced to the word that held it: the earliest word the focus had not passed
// 0.3 s after this word's end ("behind" when that is an earlier word). That holding word is then
// classified by what the server wrote and which rule held the focus:
//   held-refused   the server wrote it exactly, but in the tail of a phrase the cursor refused
//                  (an earlier word heard wrong): the focus waited for the final result
//   held-disputed  written exactly, but a revised answer had disputed the word (ReadingFocus.disputed)
//   held-timing    written exactly as the last token, without the timing support (supportedTokens)
//   held-other     written exactly, held by another rule
//   misheard       the server wrote another word at the cursor until it was passed
//   written-late   nothing at the word until the look that passed it (the model writes a word late)
//   pass-over      passed by the miss rules (two misses), not heard
//   last-word      the page's last word (shown done only when credited)
// Also, per class: count, share of the slowest tenth, median lag, and how it was finally passed.
//
// Usage: node --import tsx speech/evaluation/tail-causes.mjs DUMPS.log [more.log ...]
//   TAIL_TUNE='{"key":value}'  tuning (ReadingFocus / PredictiveFocus / SyllableTracker / cursor rules)
//   TAIL_LIST=1                print every slow word with what the server wrote
// Only page text and server text are printed; there is no audio in a DUMP line.
import { readFileSync } from "node:fs";
import { VerifiedReadingCursor, UNKNOWN_WORD } from "../../src/lib/verifiedReading.ts";
import { ReadingFocus } from "../../src/lib/readingFocus.ts";
import { PredictiveFocus } from "../../src/lib/predictiveFocus.ts";
import { SyllableTracker } from "../../src/lib/syllableTracker.ts";

const tune = JSON.parse(process.env.TAIL_TUNE || "{}");
for (const [key, value] of Object.entries(tune)) {
  if (key in SyllableTracker.tuning) SyllableTracker.tuning[key] = value;
  else if (key in PredictiveFocus.tuning) PredictiveFocus.tuning[key] = value;
  else if (key in ReadingFocus.tuning) ReadingFocus.tuning[key] = value;
  else if (key in VerifiedReadingCursor.rules) VerifiedReadingCursor.rules[key] = value;
  else throw new Error("unknown tuning key " + key);
}
const dumps = (process.env.TAIL_NO_MAIN ? [] : process.argv.slice(2)).flatMap(file => readFileSync(file, "utf8").split("\n"))
  .map(line => line.indexOf("DUMP {") >= 0 ? line.slice(line.indexOf("DUMP {") + 5) : "")
  .filter(line => line.startsWith("{")).map(line => JSON.parse(line));
const pageWords = text => text.split(/\s+/).filter(w => /[\p{L}\p{N}]/u.test(w));
const quantile = (values, q) => values.length ? [...values].sort((a, b) => a - b)[Math.min(values.length - 1, Math.floor(values.length * q))] : NaN;
const ms = value => Number.isFinite(value) ? Math.round(value * 1000) : null;
const HOLD = 0.3;

/** One recording: per word the visible pass, the first exact partial, the focus state then, and credit. */
export function trace(dump) {
  const { reference, truth, chunk, rate, seconds, language } = dump;
  const page = pageWords(reference);
  const cursor = new VerifiedReadingCursor();
  cursor.setPage(page, 0, language);
  const focus = new ReadingFocus(cursor);
  focus.setPage(page, language);
  const tracker = new SyllableTracker(rate);
  const bytes = Buffer.from(dump.hops, "base64");
  const hopSize = Math.round(rate * 0.01), hops = bytes.length / 4;
  const passedAt = [], passedBy = [], cursorAt = [], skipped = new Set(), exact = [], heardAs = page.map(() => []), lastFinal = [];
  // Evidence the reader is past a word, in any partial (refused tails too): the word inside a run of
  // 3 exact page words in order, or the next 3 page words exact right after another token in its slot.
  const key = word => word.normalize("NFC").toLowerCase().replace(/ё/gu, "е").replace(/[^\p{L}\p{N}]/gu, "");
  const keys = page.map(key);
  const evidence = [], offsetTail = [];
  let visible = 0, now = 0, finalMove = false;
  const pass = (to, by) => { for (let w = 0; w < to; w++) if (passedAt[w] === undefined) { passedAt[w] = now; passedBy[w] = by; } };
  const show = (index, by) => {
    const shown = Math.min(index, page.length - 1);
    if (shown > visible) pass(shown, by);
    visible = Math.max(cursor.cursor, shown);
  };
  tracker.onNucleus = nucleus => show(focus.nucleus(nucleus), "predict");
  let hop = 0, event = 0;
  const total = Math.ceil((seconds + 2.5) * rate / chunk) * chunk;
  for (let end = chunk; end <= total; end += chunk) {
    now = end / rate;
    for (; hop < hops && (hop + 1) * hopSize <= end; hop++) {
      tracker.hop(bytes.readInt16LE(4 * hop) / 8, bytes.readUInt8(4 * hop + 2) / 250, bytes.readUInt8(4 * hop + 3) / 255, (hop + 1) * hopSize / rate);
    }
    show(focus.tick(now), "predict");
    for (; event < dump.events.length && dump.events[event][1] <= now + 1e-9; event++) {
      const [kind, , a, b, c] = dump.events[event];
      if (kind === "d") {
        const before = cursor.cursor;
        const result = cursor.confirm(a, b);
        for (let w = before; w < cursor.cursor; w++) { cursorAt[w] = now; if (result.skipped?.includes(w)) skipped.add(w); lastFinal[w] = b; }
        if (cursor.cursor > before) { pass(cursor.cursor, b ? "final" : "credit"); visible = Math.max(visible, cursor.cursor); }
      } else {
        // What the server wrote from the cursor on: exact page words, then the first other token.
        if (!b && a.length >= 3) {
          const said = a.map(key);
          for (let j = 0; j + 3 <= said.length; j++) for (let i = Math.max(0, cursor.cursor - 12); i + 3 <= page.length; i++) {
            if (said[j] !== keys[i] || said[j + 1] !== keys[i + 1] || said[j + 2] !== keys[i + 2] || keys[i].length + keys[i + 1].length + keys[i + 2].length < 6) continue;
            for (let w = Math.max(0, i - 1); w < i + 2; w++) if (evidence[w] === undefined && (w >= i || j > 0)) evidence[w] = now;
            if (i < cursor.cursor && j === 0 && !offsetTail[cursor.cursor]) offsetTail[cursor.cursor] = now;
          }
        }
        if (!b && a.length) {
          const from = cursor.cursor, reach = cursor.ahead(a);
          for (let w = from; w < reach; w++) if (!exact[w]) exact[w] = { at: now, refused: !!c?.refused,
            disputed: focus.disputed >= 0 && focus.disputed <= w, untimed: !c?.ends, last: w === reach - 1 && reach - from === a.length };
          const other = a[reach - from];
          if (reach < page.length && other !== undefined && passedAt[reach] === undefined) heardAs[reach].push(other);
        }
        show(focus.heard(a, b, c ?? undefined), b ? "settle" : "heard");
      }
    }
  }
  return { page, truth, passedAt, passedBy, cursorAt, skipped, exact, heardAs, lastFinal, evidence, offsetTail };
}

function classify(run, w) {
  const { page, passedAt, exact, skipped, heardAs } = run;
  if (w === page.length - 1) return "last-word";
  if (skipped.has(w)) return "pass-over";
  const e = exact[w];
  if (e && e.at < passedAt[w] - 0.25) {
    if (e.refused) return "held-refused";
    if (e.disputed) return "held-disputed";
    if (e.last) return "held-timing";
    return "held-other";
  }
  const said = heardAs[w].filter(token => token !== UNKNOWN_WORD);
  return said.length ? "misheard" : "written-late";
}

const sets = new Map();
for (const dump of process.env.TAIL_NO_MAIN ? [] : dumps) {
  if (dump.set === "substitute" || dump.set === "skip") continue;
  const key = dump.language + " " + dump.set;
  if (!sets.has(key)) sets.set(key, []);
  sets.get(key).push(dump);
}
for (const [key, list] of sets) {
  const words = [];
  for (const dump of list) {
    const run = trace(dump);
    run.page.forEach((word, w) => {
      const end = run.truth[w];
      if (end === undefined || end === null || run.passedAt[w] === undefined) return;
      words.push({ run, w, lag: run.passedAt[w] - end, path: dump.path });
    });
  }
  const cut = quantile(words.map(x => x.lag), 0.9);
  const slow = words.filter(x => x.lag >= cut);
  const classes = {};
  for (const x of slow) {
    const { run, w } = x;
    // The word that held this one: the earliest not yet passed HOLD s after this word's end.
    let root = w;
    const at = run.truth[w] + HOLD;
    for (let v = 0; v < w; v++) if (run.passedAt[v] === undefined || run.passedAt[v] > at) { root = v; break; }
    const cause = classify(run, root);
    const name = root === w ? cause : "behind:" + cause;
    const entry = classes[name] ??= { words: 0, lags: [], by: {} };
    entry.words++; entry.lags.push(x.lag);
    const by = run.passedBy[w]; entry.by[by] = (entry.by[by] ?? 0) + 1;
    // Earliest run evidence for this word: the lag the focus could have had.
    const ev = run.evidence[w];
    entry.could = entry.could ?? [];
    entry.could.push(ev !== undefined && ev < run.passedAt[w] ? Math.max(0, ev - run.truth[w]) : x.lag);
    if (run.offsetTail.some((t, c) => t !== undefined && c <= w)) entry.offset = (entry.offset ?? 0) + 1;
    if (process.env.TAIL_LIST) console.log(`  ${key} ${x.path} «${run.page[w]}» lag ${ms(x.lag)} ${name} root «${run.page[root]}» heard ${JSON.stringify(run.heardAs[root].slice(0, 4))} exact ${run.exact[root] ? ms(run.exact[root].at - run.truth[root]) : "-"} passed by ${by}`);
  }
  const table = Object.fromEntries(Object.entries(classes).sort((a, b) => b[1].words - a[1].words).map(([name, entry]) =>
    [name, { share: (100 * entry.words / slow.length).toFixed(1) + "%", words: entry.words, lagP50ms: ms(quantile(entry.lags, .5)), withRunP50ms: ms(quantile(entry.could, .5)), offsetTail: entry.offset ?? 0, by: entry.by }]));
  console.log("TAIL " + JSON.stringify({ set: key, words: words.length, p90ms: ms(cut), p95ms: ms(quantile(words.map(x => x.lag), .95)), slow: slow.length, causes: table }));
}
