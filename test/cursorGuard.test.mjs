// The cursor regression guard (speech/evaluation/cursor-guard.mjs): the rules that keep the release's
// cursor numbers from being lost silently.
import { test } from "node:test";
import assert from "node:assert/strict";
import { compare, metrics, drift, scorecardCheck } from "../speech/evaluation/cursor-guard.mjs";

const row = extra => ({ label: "x", language: "ru", set: "fluent-fast", wordCredit: "91.0%", neverPassed: "3.4%", wrongAhead: "5.9%",
  aheadOfVoice: "0.6%", wrongFocus: "7.6%", lagP50ms: 323, lagP95ms: 3075, allP50ms: 349, allP95ms: 3238, requestsPerSecond: 2.09, decodeCpuPerSecond: 0.844, ...extra });
const failed = (a, b) => compare(metrics(row(a)), metrics(row(b))).filter(r => !r.ok).map(r => r.name);

test("the same numbers pass; better numbers pass", () => {
  assert.deepEqual(failed({}, {}), []);
  assert.deepEqual(failed({}, { lagP95ms: 1700, allP50ms: 330, wrongAhead: "3.1%", neverPassed: "1.2%" }), []);
});

test("credit may not drop, given-back words at most +1 point, p50 +30 ms, p95 +10 %, load +10 %", () => {
  assert.deepEqual(failed({}, { wordCredit: "90.9%" }), ["wordCredit"]);
  assert.deepEqual(failed({}, { wrongAhead: "7.0%" }), ["wrongAhead"]);
  assert.deepEqual(failed({}, { wrongAhead: "6.9%" }), []);
  assert.deepEqual(failed({}, { allP50ms: 380 }), ["allP50ms"]);
  assert.deepEqual(failed({}, { lagP95ms: 3400 }), ["lagP95ms"]);
  assert.deepEqual(failed({}, { decodeCpuPerSecond: 0.95 }), ["decodeCpuPerSecond"]);
});

test("p50 over all words when both sides have it: passing more words late is not a regression", () => {
  assert.deepEqual(failed({}, { lagP50ms: 520, allP50ms: 349 }), []);
  assert.deepEqual(failed({ allP50ms: undefined }, { lagP50ms: 520, allP50ms: undefined }), ["lagP50ms"]);
});

test("false credit on the mistake pages may not rise", () => {
  const mistake = fc => metrics({ set: "skip", falseCredit: fc, requestsPerSecond: 1.7, decodeCpuPerSecond: 0.8 });
  assert.equal(compare(mistake("0.0%"), mistake("4.2%")).find(r => r.name === "falseCredit").ok, false);
  assert.equal(compare(mistake("4.2%"), mistake("4.2%")).find(r => r.name === "falseCredit").ok, true);
});

test("drift of the release from the stored numbers is reported, within runner noise it is not", () => {
  assert.deepEqual(drift({ wordCredit: 91, lagP95ms: 3075 }, { wordCredit: 88, lagP95ms: 3200 }), []);
  assert.deepEqual(drift({ wordCredit: 91 }, { wordCredit: 85 }).map(d => d.name), ["wordCredit"]);
});

test("scorecard: FA at most +0.5 point, credit and accept not lower, load at most +10 %", () => {
  const stored = { "load.p95": 2.65, en: { "accept.alone": 63.1, "fa.all": 2.7, "stalls.word": 2.04 } };
  const card = (accept, fa, load) => ({ languages: { en: { metrics: { "accept.alone": accept, "fa.all": fa, "stalls.word": 2.0 } } }, shared: { metrics: { "load.p95": load } } });
  assert.ok(scorecardCheck(stored, card(63.1, 3.2, 2.9)).every(r => r.ok));
  assert.deepEqual(scorecardCheck(stored, card(63.0, 3.3, 3.0)).filter(r => !r.ok).map(r => r.name), ["accept.alone", "fa.all", "load.p95"]);
});

test("the painted marker: lag +5 %, never more often early or past a wrong word, no more bursts or unevenness", () => {
  const smooth = extra => metrics(row({ markerP50ms: 420, markerP95ms: 1800, markerEarly: "3.3%", teleports: "0.0%", burstsPerPage: 1, unevenP90: 1.75, ...extra }));
  const bad = (a, b) => compare(smooth(a), smooth(b)).filter(r => !r.ok).map(r => r.name);
  assert.deepEqual(bad({}, { markerP50ms: 430, burstsPerPage: 0, unevenP90: 1.69 }), []);
  assert.deepEqual(bad({}, { markerP50ms: 450 }), ["markerP50ms"]);
  assert.deepEqual(bad({}, { markerEarly: "4.5%" }), ["markerEarly"]);
  assert.deepEqual(bad({}, { burstsPerPage: 1.2, unevenP90: 1.85 }), ["burstsPerPage", "unevenP90"]);
  const mistake = past => metrics({ set: "substitute", falseCredit: "0%", markerPastWrong: past, requestsPerSecond: 1, decodeCpuPerSecond: 1 });
  assert.equal(compare(mistake("50%"), mistake("54%")).find(r => r.name === "markerPastWrong").ok, false);
});
