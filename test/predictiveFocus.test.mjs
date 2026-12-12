// The predictive focus (src/lib/predictiveFocus.ts): syllable nuclei heard on the device are mapped
// to the expected syllables of the page words after the server's anchor. It moves the purple focus
// only: never credit, never past its bounds, never past a word the server heard wrong.
import { test, afterEach, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { PredictiveFocus, expectedSyllables } from "../src/lib/predictiveFocus.ts";
import { SyllableTracker } from "../src/lib/syllableTracker.ts";
import { ReadingFocus } from "../src/lib/readingFocus.ts";
import { VerifiedReadingCursor } from "../src/lib/verifiedReading.ts";

const tuning = { ...PredictiveFocus.tuning };
// The mapping rules under test, independent of the shipped defaults (the layer ships switched off).
beforeEach(() => Object.assign(PredictiveFocus.tuning, { enabled: 1, maxAhead: 2, maxLead: 1.6, guard: 0.06, snapOnAnchor: 1, block: 1, passDelay: 0, settleKeeps: 1 }));
afterEach(() => Object.assign(PredictiveFocus.tuning, tuning));
const nucleus = peak => ({ peak, at: peak + 0.04, strength: 20 });

test("expected syllables per language", () => {
  assert.equal(expectedSyllables("молоко", "ru"), 3);
  assert.equal(expectedSyllables("Колобок,", "ru"), 3);
  assert.equal(expectedSyllables("жили-были", "ru"), 4);
  assert.equal(expectedSyllables("в", "ru"), 0, "said with the next word");
  assert.equal(expectedSyllables("—", "ru"), 0, "punctuation is never said");
  assert.equal(expectedSyllables("бүркітші", "kk"), 3);
  assert.equal(expectedSyllables("тау", "kk"), 1);
  assert.equal(expectedSyllables("make", "en"), 1, "silent e");
  assert.equal(expectedSyllables("little", "en"), 2);
  assert.equal(expectedSyllables("jumped", "en"), 1);
  assert.equal(expectedSyllables("wanted", "en"), 2);
  assert.equal(expectedSyllables("beautiful", "en"), 3);
});

test("each word is passed when its last syllable has been heard", () => {
  PredictiveFocus.tuning.maxAhead = 9;
  const focus = new PredictiveFocus();
  // молоко (3) и (1) хлеб (1) на (1) столе (2)
  focus.setPage(["Молоко", "и", "хлеб", "на", "столе."], "ru");
  focus.anchorAt(0, 0);
  assert.equal(focus.nucleus(nucleus(0.2)), 0);
  assert.equal(focus.nucleus(nucleus(0.35)), 0);
  assert.equal(focus.nucleus(nucleus(0.5)), 1, "мо-ло-ко said: on «и»");
  assert.equal(focus.nucleus(nucleus(0.65)), 2);
  assert.equal(focus.nucleus(nucleus(0.8)), 3);
  assert.equal(focus.nucleus(nucleus(0.95)), 4);
  assert.equal(focus.nucleus(nucleus(1.1)), 4, "first syllable of «столе»");
  assert.equal(focus.nucleus(nucleus(1.25)), 5);
});

test("a preposition without a vowel is passed with the word before it", () => {
  PredictiveFocus.tuning.maxAhead = 9;
  const focus = new PredictiveFocus();
  focus.setPage(["Пошёл", "в", "лес."], "ru");
  focus.anchorAt(0, 0);
  focus.nucleus(nucleus(0.2));
  assert.equal(focus.nucleus(nucleus(0.4)), 2, "по-шёл said: the focus stands on «лес»");
});

test("bounded: at most maxAhead words past the server's focus, and only within maxLead of the anchor", () => {
  PredictiveFocus.tuning.maxAhead = 2;
  PredictiveFocus.tuning.maxLead = 1;
  const focus = new PredictiveFocus();
  focus.setPage(["да", "да", "да", "да", "да", "да"], "ru");
  focus.anchorAt(1, 0);
  for (const t of [0.1, 0.2, 0.3, 0.4]) focus.nucleus(nucleus(t));
  assert.equal(focus.index, 3, "two words past the anchor, not four");
  focus.anchorAt(3, 0.25);
  assert.equal(focus.index, 4, "a later anchor: only the nucleus after its time and the guard counts (0.4 s)");
  focus.nucleus(nucleus(1.5));
  assert.equal(focus.index, 4, "a nucleus more than maxLead after the anchor is not counted");
});

test("nuclei before the anchor time (plus the guard) are the words already heard", () => {
  PredictiveFocus.tuning.maxAhead = 9;
  const focus = new PredictiveFocus();
  focus.setPage(["раз", "два", "три", "четыре"], "ru");
  for (const t of [0.1, 0.3, 0.5]) focus.nucleus(nucleus(t));
  focus.anchorAt(2, 0.52);
  assert.equal(focus.index, 2, "three nuclei, all before the anchor: nothing to add");
  focus.nucleus(nucleus(0.75));
  assert.equal(focus.index, 3);
});

test("a word heard wrong blocks the prediction there, and the focus snaps back", () => {
  PredictiveFocus.tuning.maxAhead = 9;
  const focus = new PredictiveFocus();
  focus.setPage(["кот", "спит", "на", "печи"], "ru");
  focus.anchorAt(0, 0);
  for (const t of [0.1, 0.3, 0.5]) focus.nucleus(nucleus(t));
  assert.equal(focus.index, 3);
  assert.equal(focus.block(1), 1, "the server heard another word for «спит»: back to it");
  focus.nucleus(nucleus(0.7));
  assert.equal(focus.index, 1, "no further move while blocked");
  focus.anchorAt(2, 0.6);
  assert.equal(focus.index, 3, "the server passed the word: unblocked, one nucleus after 0.6 s");
});

test("settle puts the focus on the verified cursor", () => {
  const focus = new PredictiveFocus();
  focus.setPage(["кот", "спит"], "ru");
  focus.anchorAt(0, 0);
  focus.nucleus(nucleus(0.2));
  assert.equal(focus.index, 1);
  assert.equal(focus.settle(0, 0.5), 0);
});

test("disabled: never moves", () => {
  PredictiveFocus.tuning.enabled = 0;
  const focus = new PredictiveFocus();
  focus.setPage(["кот", "спит"], "ru");
  focus.anchorAt(0, 0);
  focus.nucleus(nucleus(0.2));
  assert.equal(focus.index, 0);
});

test("ReadingFocus: anchors on the server's heard words and shows the further of the two focuses", () => {
  PredictiveFocus.tuning.maxAhead = 3;
  const cursor = new VerifiedReadingCursor();
  const words = ["Жил", "был", "старик", "со", "старухой."];
  cursor.setPage(words);
  const focus = new ReadingFocus(cursor);
  focus.setPage(words, "ru");
  // The server heard «жил был» ending at 0.6 s.
  assert.equal(focus.heard(["жил", "был"], false, { starts: [0.1, 0.4], ends: [0.35, 0.6] }), 2);
  // ста-рик: two nuclei after 0.6 s.
  focus.nucleus(nucleus(0.75));
  assert.equal(focus.nucleus(nucleus(0.95)), 3, "the predictive focus is on «со»");
  assert.equal(cursor.cursor, 0, "nothing credited");
  assert.equal(focus.moved, 3);
  // The final result verifies two words only: the focus settles on the cursor.
  cursor.confirm("жил был", true);
  assert.equal(focus.heard([], true, { base: 1.2 }), 2);
  assert.equal(focus.rolledBack, 1, "the predicted word was given back");
});

test("ReadingFocus: a substituted word followed by another blocks the prediction", () => {
  PredictiveFocus.tuning.maxAhead = 9;
  const cursor = new VerifiedReadingCursor();
  const words = ["кот", "спит", "на", "печи"];
  cursor.setPage(words);
  const focus = new ReadingFocus(cursor);
  focus.setPage(words, "ru");
  focus.heard(["кот"], false, { starts: [0], ends: [0.2] });
  for (const t of [0.35, 0.55, 0.75]) focus.nucleus(nucleus(t));
  assert.equal(focus.focus, 3, "predicted to «печи» (спит, на said)");
  // The server: «кот лежит на» — «лежит» is not «спит».
  assert.equal(focus.heard(["кот", "лежит", "на"], false, { starts: [0, 0.25, 0.5], ends: [0.2, 0.45, 0.6] }), 1);
  assert.equal(focus.snaps, 1);
});

test("ReadingFocus: a word moved on while unfinished anchors at its start", () => {
  PredictiveFocus.tuning.maxAhead = 9;
  const cursor = new VerifiedReadingCursor();
  const words = ["бабушка", "испекла", "пирожки"];
  cursor.setPage(words);
  const focus = new ReadingFocus(cursor);
  focus.setPage(words, "ru");
  // «бабу» (unfinished, focusPrefix): the server's focus passes «бабушка»…
  assert.equal(focus.heard(["бабу"], false, { starts: [0.1], ends: [0.4] }), 1);
  // …but the prediction counts its syllables from its start: ба-бу-шка heard at 0.2/0.35/0.5.
  focus.nucleus(nucleus(0.2)); focus.nucleus(nucleus(0.35)); focus.nucleus(nucleus(0.5));
  assert.equal(focus.focus, 1, "no extra word: the three nuclei were «бабушка» itself");
  focus.nucleus(nucleus(0.65)); focus.nucleus(nucleus(0.8));
  assert.equal(focus.nucleus(nucleus(0.95)), 2, "ис-пе-кла said");
});

test("the tracker hears one nucleus per synthetic syllable", () => {
  const rate = 16000;
  const tracker = new SyllableTracker(rate);
  const peaks = [];
  tracker.onNucleus = n => peaks.push(n.peak);
  const syllable = (vowelSeconds) => {
    const consonant = Array.from({ length: Math.round(0.04 * rate) }, (_, i) => 0.05 * Math.sin(i * 2.7) * Math.sin(i * 1.3));
    const vowel = Array.from({ length: Math.round(vowelSeconds * rate) }, (_, i) =>
      0.3 * Math.sin(Math.PI * i / (vowelSeconds * rate)) * (Math.sin(2 * Math.PI * 220 * i / rate) + 0.5 * Math.sin(2 * Math.PI * 660 * i / rate) + 0.3 * Math.sin(2 * Math.PI * 1100 * i / rate)));
    return [...consonant, ...vowel];
  };
  const audio = Float32Array.from([...new Array(0.3 * rate).fill(0), ...syllable(0.1), ...syllable(0.12), ...syllable(0.09), ...new Array(0.3 * rate).fill(0)]);
  let seed = 3;
  for (let i = 0; i < audio.length; i++) { seed = (seed * 1103515245 + 12345) & 0x7fffffff; audio[i] += (seed / 0x7fffffff - 0.5) * 0.002; }
  for (let i = 0; i < audio.length; i += 341) tracker.push(audio.subarray(i, i + 341));
  assert.equal(peaks.length, 3);
  assert.ok(peaks.every((p, i) => i === 0 || p - peaks[i - 1] > 0.1));
});

test("passDelay: a word is passed only once its last vowel has faded for that long", () => {
  PredictiveFocus.tuning.passDelay = 0.1;
  const focus = new PredictiveFocus();
  focus.setPage(["кот", "спит"], "ru");
  focus.anchorAt(0, 0);
  assert.equal(focus.nucleus(nucleus(0.2)), 0, "confirmed at 0.24 s: not yet");
  assert.equal(focus.tick(0.3), 0);
  assert.equal(focus.tick(0.35), 1, "0.1 s after the confirmation");
});

test("settle keeps the syllables read after the phrase", () => {
  PredictiveFocus.tuning.maxAhead = 9;
  const focus = new PredictiveFocus();
  focus.setPage(["раз", "два", "три", "четыре"], "ru");
  focus.anchorAt(0, 0);
  for (const t of [0.1, 0.3, 0.9]) focus.nucleus(nucleus(t));
  assert.equal(focus.index, 3);
  assert.equal(focus.settle(2, 0.6), 3, "«три» was read after the phrase ended at 0.6 s");
  PredictiveFocus.tuning.settleKeeps = 0;
  assert.equal(focus.settle(2, 0.6), 2);
});

test("shipped switched on (owner decision 2026-12-12): the predictive layer moves the focus", () => {
  assert.equal(tuning.enabled, 1);
});
