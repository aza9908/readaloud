// Scores variants of the predictive focus offline, from the DUMP lines of cursor-latency.mjs
// (LAT_DUMP=1): per recording the tracker's 10 ms features and the server answers as the app received
// them. The focus is display only (it never changes a request), so replaying the answers against
// other tracker / mapping numbers is exact, and needs neither the audio nor the model.
//
// Usage: node --import tsx speech/evaluation/predictive-replay.mjs DUMPS.log [VARIANTS.json]
//   VARIANTS.json: {"label": {tuning keys of SyllableTracker / PredictiveFocus / ReadingFocus}, ...}
//   (default: the current numbers only). Prints one LATENCY-like line per variant and set.
import { readFileSync } from "node:fs";
import { VerifiedReadingCursor } from "../../src/lib/verifiedReading.ts";
import { ReadingFocus } from "../../src/lib/readingFocus.ts";
import { PredictiveFocus } from "../../src/lib/predictiveFocus.ts";
import { SyllableTracker } from "../../src/lib/syllableTracker.ts";

const [dumpFile, variantFile] = process.argv.slice(2);
const dumps = readFileSync(dumpFile, "utf8").split("\n").map(line => line.slice(line.indexOf("DUMP {") + 5))
  .filter(line => line.startsWith("{")).map(line => JSON.parse(line));
const variants = variantFile ? JSON.parse(readFileSync(variantFile, "utf8")) : { current: {} };
const EARLY = 0.2;
const defaults = { tracker: { ...SyllableTracker.tuning }, predict: { ...PredictiveFocus.tuning }, focus: { ...ReadingFocus.tuning } };
const pageWords = text => text.split(/\s+/).filter(w => /[\p{L}\p{N}]/u.test(w));
const quantile = (values, q) => values.length ? [...values].sort((a, b) => a - b)[Math.min(values.length - 1, Math.floor(values.length * q))] : NaN;
const ms = value => Number.isFinite(value) ? Math.round(value * 1000) : null;

function replay(dump) {
  const { language, reference, truth, chunk, rate, seconds } = dump;
  const page = pageWords(reference);
  const cursor = new VerifiedReadingCursor();
  cursor.setPage(page);
  const focus = new ReadingFocus(cursor);
  focus.setPage(page, language);
  const tracker = new SyllableTracker(rate);
  const bytes = Buffer.from(dump.hops, "base64");
  const hopSize = Math.round(rate * 0.01), hops = bytes.length / 4;
  const passedAt = [], cursorAt = [], heardPass = [];
  let visible = 0, shownBefore = 0, now = 0, wrongTime = 0, wrongSince = -1, snaps = 0, predicted = 0;
  const givenBack = new Set(), wrongEpisodes = [], shownLog = [[0, 0]];
  const pass = (to, heard) => { for (let w = 0; w < to; w++) if (passedAt[w] === undefined) { passedAt[w] = now; heardPass[w] = heard; } };
  const noteShown = index => {
    for (let w = index; w < shownBefore; w++) givenBack.add(w);
    if (index < shownBefore) snaps++;
    if (index !== shownBefore) shownLog.push([now, index]);
    shownBefore = index;
  };
  const show = (index, predictive) => {
    const shown = Math.min(index, page.length - 1);
    if (shown > visible) { if (predictive) for (let w = 0; w < shown; w++) if (passedAt[w] === undefined) predicted++; pass(shown, true); }
    visible = Math.max(cursor.cursor, shown);
    noteShown(index);
  };
  tracker.onNucleus = nucleus => show(focus.nucleus(nucleus), true);
  let hop = 0, event = 0;
  const total = Math.ceil((seconds + 2.5) * rate / chunk) * chunk;
  for (let end = chunk; end <= total; end += chunk) {
    now = end / rate;
    for (; hop < hops && (hop + 1) * hopSize <= end; hop++) {
      tracker.hop(bytes.readInt16LE(4 * hop) / 8, bytes.readUInt8(4 * hop + 2) / 250, bytes.readUInt8(4 * hop + 3) / 255, (hop + 1) * hopSize / rate);
    }
    for (; event < dump.events.length && dump.events[event][1] <= now + 1e-9; event++) {
      const [kind, , a, b, c] = dump.events[event];
      if (kind === "d") {
        const before = cursor.cursor;
        cursor.confirm(a, b);
        for (let w = before; w < cursor.cursor; w++) cursorAt[w] = now;
        if (cursor.cursor > before) { pass(cursor.cursor, false); visible = Math.max(visible, cursor.cursor); }
      } else show(focus.heard(a, b, c ?? undefined), false);
    }
    const shownIndex = Math.min(focus.focus, page.length);
    let done = 0;
    for (let w = 0; w < page.length; w++) if (truth[w] !== undefined && truth[w] !== null && truth[w] <= now + EARLY) done = w + 1;
    const step = chunk / rate;
    if (shownIndex > done && shownIndex > cursor.cursor) { wrongTime += step; if (wrongSince < 0) wrongSince = now - step; }
    else if (wrongSince >= 0) { wrongEpisodes.push(now - step - wrongSince); wrongSince = -1; }
  }
  if (wrongSince >= 0) wrongEpisodes.push(total / rate - wrongSince);
  return { page, passedAt, heardPass, cursorAt, givenBack, wrongEpisodes, wrongTime, snaps, predicted, shownLog, seconds };
}

for (const [label, tune] of Object.entries(variants)) {
  Object.assign(SyllableTracker.tuning, defaults.tracker); Object.assign(PredictiveFocus.tuning, defaults.predict); Object.assign(ReadingFocus.tuning, defaults.focus);
  for (const [key, value] of Object.entries(tune)) {
    if (key in SyllableTracker.tuning) SyllableTracker.tuning[key] = value;
    else if (key in PredictiveFocus.tuning) PredictiveFocus.tuning[key] = value;
    else if (key in ReadingFocus.tuning) ReadingFocus.tuning[key] = value;
    else throw new Error("unknown tuning key " + key);
  }
  const sets = new Map();
  for (const dump of dumps) {
    const key = dump.language + " " + dump.set;
    if (!sets.has(key)) sets.set(key, []);
    sets.get(key).push(dump);
  }
  for (const [key, list] of sets) {
    const [language, set] = key.split(" ");
    const lags = [], inner = [], wrongEpisodes = [], snapBacks = [];
    let words = 0, passed = 0, early = 0, givenBack = 0, wrongTime = 0, seconds = 0, predicted = 0, past = 0;
    for (const dump of list) {
      const run = replay(dump);
      seconds += run.seconds;
      if (set === "substitute" || set === "skip") {
        const log = run.shownLog, first = log.findIndex(([, index]) => index > dump.target);
        if (first >= 0) {
          past++;
          const back = log.findIndex(([, index], i) => i > first && index <= dump.target);
          snapBacks.push(Math.max(0, Math.min(back >= 0 ? log[back][0] : Infinity, run.cursorAt[dump.target] ?? Infinity, run.seconds + 2.5) - log[first][0]));
        }
        continue;
      }
      givenBack += run.givenBack.size; wrongTime += run.wrongTime; wrongEpisodes.push(...run.wrongEpisodes); predicted += run.predicted;
      run.page.forEach((_, w) => {
        const end = dump.truth[w];
        if (end === undefined || end === null) return;
        words++;
        if (run.passedAt[w] === undefined) return;
        passed++;
        const lag = run.passedAt[w] - end;
        lags.push(lag);
        if (w < run.page.length - 1) inner.push(lag);
        if (lag < -EARLY) early++;
      });
    }
    const pct = (a, b) => (100 * a / Math.max(1, b)).toFixed(1) + "%";
    const report = { label, language, set, recordings: list.length };
    if (set === "substitute" || set === "skip") Object.assign(report, { pastWrongWord: pct(past, list.length), snapBackP50ms: ms(quantile(snapBacks, .5)), snapBackP95ms: ms(quantile(snapBacks, .95)) });
    else Object.assign(report, { lagP50ms: ms(quantile(lags, .5)), lagP95ms: ms(quantile(lags, .95)), innerP50ms: ms(quantile(inner, .5)), innerP95ms: ms(quantile(inner, .95)),
      neverPassed: pct(words - passed, words), predictedShare: pct(predicted, passed), wrongAhead: pct(givenBack, words), early: pct(early, words),
      wrongShownP50ms: ms(quantile(wrongEpisodes, .5)), wrongShownP95ms: ms(quantile(wrongEpisodes, .95)), wrongShare: pct(wrongTime, seconds) });
    console.log("REPLAY " + JSON.stringify(report));
  }
}
