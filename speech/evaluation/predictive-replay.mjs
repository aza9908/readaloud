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
import { VisibleMarker, smoothness, summarize } from "./smoothness.mjs";
import { ReadingMotion } from "../../src/lib/readingMotion.ts";

const [dumpFile, variantFile] = process.argv.slice(2);
const dumps = readFileSync(dumpFile, "utf8").split("\n").map(line => line.slice(line.indexOf("DUMP {") + 5))
  .filter(line => line.startsWith("{")).map(line => JSON.parse(line));
const variants = variantFile ? JSON.parse(readFileSync(variantFile, "utf8")) : { current: {} };
const EARLY = 0.2;
const defaults = { tracker: { ...SyllableTracker.tuning }, predict: { ...PredictiveFocus.tuning }, focus: { ...ReadingFocus.tuning }, motion: { ...ReadingMotion.tuning } };
const pageWords = text => text.split(/\s+/).filter(w => /[\p{L}\p{N}]/u.test(w));
const quantile = (values, q) => values.length ? [...values].sort((a, b) => a - b)[Math.min(values.length - 1, Math.floor(values.length * q))] : NaN;
const ms = value => Number.isFinite(value) ? Math.round(value * 1000) : null;
const whyCount = {};

function replay(dump) {
  const { language, reference, truth, chunk, rate, seconds } = dump;
  const page = pageWords(reference);
  const cursor = new VerifiedReadingCursor();
  cursor.setPage(page, 0, language);
  const focus = new ReadingFocus(cursor);
  focus.setPage(page, language);
  const tracker = new SyllableTracker(rate);
  // The app's word clock (useSpeechReader: "steady", or "fast" with the beta switch; RU and EN only).
  const timing = process.env.REPLAY_TIMING ?? "steady";
  if (timing !== "off") { focus.predict.setTiming(timing); focus.reset(); }
  const marker = new VisibleMarker(page, focus, cursor);
  const bytes = Buffer.from(dump.hops, "base64");
  const hopSize = Math.round(rate * 0.01), hops = bytes.length / 4;
  const passedAt = [], cursorAt = [], heardPass = [], creditedWord = [];
  let visible = 0, shownBefore = 0, now = 0, wrongTime = 0, wrongSince = -1, snaps = 0, predicted = 0;
  const givenBack = new Set(), aheadOfVoice = new Set(), wrongEpisodes = [], shownLog = [[0, 0]];
  const pass = (to, heard) => { for (let w = 0; w < to; w++) if (passedAt[w] === undefined) { passedAt[w] = now; heardPass[w] = heard; } };
  let cause = "";
  const causes = {};
  const noteShown = index => {
    for (let w = index; w < shownBefore; w++) {
      givenBack.add(w);
      const read = truth[w] !== undefined && truth[w] !== null && truth[w] <= now;
      if (!read) aheadOfVoice.add(w);
      const key = cause + (read ? ":read" : ":unread");
      causes[key] = (causes[key] ?? 0) + 1;
    }
    if (index < shownBefore) snaps++;
    if (index !== shownBefore) shownLog.push([now, index]);
    shownBefore = index;
  };
  const show = (index, predictive) => {
    marker.aim(now);
    const shown = Math.min(index, page.length - 1);
    if (shown > visible) { if (predictive) for (let w = 0; w < shown; w++) if (passedAt[w] === undefined) predicted++; pass(shown, true); }
    visible = Math.max(cursor.cursor, shown);
    noteShown(index);
  };
  tracker.onNucleus = nucleus => { cause = "nucleus"; show(focus.nucleus(nucleus), true); };
  let hop = 0, event = 0;
  const why = [];
  const total = Math.ceil((seconds + 2.5) * rate / chunk) * chunk;
  for (let end = chunk; end <= total; end += chunk) {
    now = end / rate;
    for (; hop < hops && (hop + 1) * hopSize <= end; hop++) {
      const db = bytes.readInt16LE(4 * hop) / 8, zcr = bytes.readUInt8(4 * hop + 2) / 250, share = bytes.readUInt8(4 * hop + 3) / 255, at = (hop + 1) * hopSize / rate;
      tracker.hop(db, zcr, share, at);
      if (timing !== "off") focus.frame(db, zcr, share, at);
    }
    marker.frame(now);
    cause = "tick"; show(focus.tick(now), true);
    for (; event < dump.events.length && dump.events[event][1] <= now + 1e-9; event++) {
      const [kind, , a, b, c] = dump.events[event];
      if (kind === "d") {
        const before = cursor.cursor;
        const result = cursor.confirm(a, b);
        for (let w = before; w < cursor.cursor; w++) { cursorAt[w] = now; if (!result.skipped?.includes(w)) creditedWord[w] = true; }
        if (cursor.cursor > before) { pass(cursor.cursor, false); visible = Math.max(visible, cursor.cursor); }
        marker.aim(now);
      } else { cause = b ? "settle" : c?.refused ? "refused" : c ? "anchor" : "untimed"; show(focus.heard(a, b, c ?? undefined), false); }
    }
    if (process.env.REPLAY_WHY) {
      // Why is a word not passed 0.3 s after its end: the state of the prediction then.
      for (let w = 0; w < page.length - 1; w++) {
        const end = truth[w];
        if (end == null || passedAt[w] !== undefined || why[w] || now < end + 0.3) continue;
        const p = focus.predict, t = PredictiveFocus.tuning;
        const since = p.nuclei.filter(n => n.peak > p.anchor.time + t.guard && n.peak <= p.anchor.time + t.maxLead).length;
        why[w] = p.blocked >= 0 && p.blocked <= w ? "blocked" : p.anchor.index + t.maxAhead <= w ? "capped" :
          now - p.anchor.time > t.maxLead ? "stale-anchor" : p.anchor.index > w ? "anchor-past?" : "few-nuclei";
        whyCount[why[w]] = (whyCount[why[w]] ?? 0) + 1;
      }
    }
    const shownIndex = Math.min(focus.focus, page.length);
    let done = 0;
    for (let w = 0; w < page.length; w++) if (truth[w] !== undefined && truth[w] !== null && truth[w] <= now + EARLY) done = w + 1;
    const step = chunk / rate;
    if (shownIndex > done && shownIndex > cursor.cursor) { wrongTime += step; if (wrongSince < 0) wrongSince = now - step; }
    else if (wrongSince >= 0) { wrongEpisodes.push(now - step - wrongSince); wrongSince = -1; }
  }
  if (wrongSince >= 0) wrongEpisodes.push(total / rate - wrongSince);
  marker.frame(total / rate);
  const smooth = smoothness(marker.log, page, truth, seconds);
  return { page, passedAt, heardPass, cursorAt, creditedWord, givenBack, aheadOfVoice, wrongEpisodes, wrongTime, snaps, predicted, shownLog, seconds, causes, smooth };
}

for (const [label, tune] of Object.entries(variants)) {
  Object.assign(SyllableTracker.tuning, defaults.tracker); Object.assign(PredictiveFocus.tuning, defaults.predict); Object.assign(ReadingFocus.tuning, defaults.focus); Object.assign(ReadingMotion.tuning, defaults.motion);
  for (const [key, value] of Object.entries(tune)) {
    if (key in SyllableTracker.tuning) SyllableTracker.tuning[key] = value;
    else if (key in PredictiveFocus.tuning) PredictiveFocus.tuning[key] = value;
    else if (key in ReadingFocus.tuning) ReadingFocus.tuning[key] = value;
    else if (key in ReadingMotion.tuning) ReadingMotion.tuning[key] = value;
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
    const lags = [], inner = [], innerCredited = [], wrongEpisodes = [], snapBacks = [], allLags = [];
    let words = 0, passed = 0, early = 0, givenBack = 0, aheadOfVoice = 0, wrongTime = 0, seconds = 0, predicted = 0, past = 0;
    const causes = {};
    const smooths = [], visible = [];
    let markerPast = 0;
    for (const dump of list) {
      const run = replay(dump);
      seconds += run.seconds;
      if (set === "substitute" || set === "skip") {
        // The painted marker past the wrong word before the cursor passed it (it is never taken back).
        const at = run.smooth.passAt[dump.target];
        if (at !== undefined && !(run.cursorAt[dump.target] <= at)) markerPast++;
        const log = run.shownLog, first = log.findIndex(([, index]) => index > dump.target);
        if (first >= 0) {
          past++;
          const back = log.findIndex(([, index], i) => i > first && index <= dump.target);
          snapBacks.push(Math.max(0, Math.min(back >= 0 ? log[back][0] : Infinity, run.cursorAt[dump.target] ?? Infinity, run.seconds + 2.5) - log[first][0]));
        }
        continue;
      }
      for (const [k, v] of Object.entries(run.causes)) causes[k] = (causes[k] ?? 0) + v;
      smooths.push(run.smooth);
      run.page.forEach((_, w) => { const end = dump.truth[w]; if (end != null && w < run.page.length - 1) visible.push((run.smooth.passAt[w] ?? run.seconds + 2.5) - end); });
      givenBack += run.givenBack.size; aheadOfVoice += run.aheadOfVoice.size; wrongTime += run.wrongTime; wrongEpisodes.push(...run.wrongEpisodes); predicted += run.predicted;
      run.page.forEach((_, w) => {
        const end = dump.truth[w];
        if (end === undefined || end === null) return;
        words++;
        allLags.push((run.passedAt[w] ?? run.seconds + 2.5) - end);
        if (run.passedAt[w] === undefined) return;
        passed++;
        const lag = run.passedAt[w] - end;
        lags.push(lag);
        if (w < run.page.length - 1) inner.push(lag);
        if (w < run.page.length - 1 && run.creditedWord[w]) innerCredited.push(lag);
        if (lag < -EARLY) early++;
      });
    }
    const pct = (a, b) => (100 * a / Math.max(1, b)).toFixed(1) + "%";
    const report = { label, language, set, recordings: list.length };
    if (set === "substitute" || set === "skip") Object.assign(report, { markerPastWrong: pct(markerPast, list.length), pastWrongWord: pct(past, list.length), snapBackP50ms: ms(quantile(snapBacks, .5)), snapBackP95ms: ms(quantile(snapBacks, .95)) });
    else Object.assign(report, { lagP50ms: ms(quantile(lags, .5)), lagP95ms: ms(quantile(lags, .95)),
      allP50ms: ms(quantile(allLags, .5)), allP95ms: ms(quantile(allLags, .95)), innerP50ms: ms(quantile(inner, .5)), innerP95ms: ms(quantile(inner, .95)),
      creditedP50ms: ms(quantile(innerCredited, .5)), creditedP95ms: ms(quantile(innerCredited, .95)),
      neverPassed: pct(words - passed, words), predictedShare: pct(predicted, passed), wrongAhead: pct(givenBack, words), aheadOfVoice: pct(aheadOfVoice, words), early: pct(early, words),
      wrongShownP50ms: ms(quantile(wrongEpisodes, .5)), wrongShownP95ms: ms(quantile(wrongEpisodes, .95)), wrongShare: pct(wrongTime, seconds),
      ...(process.env.REPLAY_CAUSES ? { causes } : {}),
      markerP50ms: ms(quantile(visible, .5)), markerP95ms: ms(quantile(visible, .95)), ...summarize(smooths) });
    if (process.env.REPLAY_WHY) { report.why = { ...whyCount }; for (const k in whyCount) delete whyCount[k]; }
    console.log("REPLAY " + JSON.stringify(report));
  }
}
