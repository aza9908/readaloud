// The predictive focus (src/lib/predictiveFocus.ts): syllable nuclei heard on the device are mapped
// to the expected syllables of the page words after the server's anchor. It moves the purple focus
// only: never credit, never past its bounds, never past a word the server heard wrong.
import { test, afterEach, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { PredictiveFocus, expectedSyllables } from "../src/lib/predictiveFocus.ts";
import { SyllableTracker } from "../src/lib/syllableTracker.ts";
import { ReadingMotion } from "../src/lib/readingMotion.ts";
import { WordBoundary } from "../src/lib/wordBoundary.ts";
import { ReadingFocus } from "../src/lib/readingFocus.ts";
import { VerifiedReadingCursor } from "../src/lib/verifiedReading.ts";

const tuning = { ...PredictiveFocus.tuning };
// Exercise the mapping rules independently of the shipped defaults.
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

// Production settings: cover the whole stack of hypotheses, not just the nucleus counter.
function reader(text, language = "ru") {
  Object.assign(PredictiveFocus.tuning, tuning);
  const cursor = new VerifiedReadingCursor();
  const words = text.split(" ");
  cursor.setPage(words);
  const focus = new ReadingFocus(cursor);
  focus.setPage(words, language);
  return { cursor, focus };
}

test("an unvoiced preposition cannot advance on silence, even after a reset", () => {
  const { focus } = reader("в лесу жили звери");
  assert.equal(focus.tick(0.5), 0);
  focus.nucleus(nucleus(0.6));
  focus.reset();
  assert.equal(focus.tick(1), 0);
  assert.equal(focus.heard([], true, { base: 1 }), 0);
});

test("a sustained vowel can finish sooner, only after its dip, with no credit or extra step", () => {
  for (const [language, text] of [["ru", "кот шёл домой"], ["en", "cat ran home"], ["kk", "ақ құс ұшты"]]) {
    const { focus, cursor } = reader(text, language);
    assert.equal(focus.tick(0.39), 0);
    assert.equal(focus.nucleus({ peak: 0.2, at: 0.4, strength: 20 }), 0);
    assert.equal(focus.tick(0.41), 0, "keep the minimum time after confirmation");
    assert.equal(focus.tick(0.417), 1);
    focus.nucleus({ peak: 0.6, at: 0.8, strength: 20 });
    assert.equal(focus.tick(0.9), 1, "one speculative word at most");
    assert.equal(cursor.cursor, 0);
  }
});

test("a dense interim and a burst of vowels spend a single speculative step in all languages", () => {
  for (const [language, text] of [["ru","дед да баба жили"], ["kk","бір шал мен кемпір"], ["en","on the red hill"]]) {
    const { cursor, focus } = reader(text, language);
    const tail = text.split(" ").slice(0, 3);
    const timing = { starts: [0.1, 0.14, 0.18], ends: [0.14, 0.18, 0.22], stableTail: 0 };
    assert.equal(focus.heard(tail, false, timing), 1);
    for (const time of [0.45, 0.65, 0.85]) focus.nucleus(nucleus(time));
    assert.equal(focus.tick(1.1), 1);
    assert.equal(focus.heard(tail, false, { ...timing, stableTail: 2 }), 3);
    assert.equal(cursor.cursor, 0, "server stability never credits a word");
    assert.equal(focus.heard(tail, false, { refused: true }), 0, "even a plausible tail is invalid after refusal");
    assert.equal(focus.tick(2), 0, "stale speculative anchor stays blocked");
    assert.equal(focus.heard(tail, false, timing), 0, "a single guess cannot reopen a refused word");
    assert.equal(focus.heard([], true, { base: 2 }), 0);
    assert.equal(focus.heard(tail, false, timing), 1, "a new phrase can try again");
  }
});

test("one revised interim holds the focus, two contradictions correct it once", () => {
  const { focus, cursor } = reader("the cat sat down", "en");
  const timing = { starts: [0.1, 0.4], ends: [0.3, 0.6], stableTail: 0 };
  assert.equal(focus.heard(["the"], false, { starts: [0.1], ends: [0.3] }), 1);
  assert.equal(focus.heard(["dog", "sat"], false, timing), 1);
  assert.equal(focus.heard(["dog", "sat"], false, timing), 0);
  assert.equal(focus.heard(["the", "cat"], false, timing), 0);
  assert.equal(focus.heard(["the", "cat"], false, { ...timing, stableTail: 1 }), 2);
  assert.equal(focus.snaps, 1);
  assert.equal(cursor.cursor, 0);
});

test("Web Speech cannot jump a full line from a single revised result", () => {
  const { focus, cursor } = reader("we saw a fox in the woods", "en");
  const opening = ["we", "saw"];
  assert.equal(focus.heard(opening), 2);
  assert.equal(focus.heard([...opening, "a", "fox", "in", "the"]), 3);
  assert.equal(focus.heard(opening), 3);
  cursor.confirm("we saw", true);
  assert.equal(focus.heard([], true), 2);
  cursor.seek(0);
  focus.reset();
  assert.equal(focus.heard(["we", "saw", "a", "fox"]), 2);
});

test("a short conflicting partial cannot grant a syllable on a different Kazakh letter", () => {
  const { focus } = reader("қол жуды", "kk");
  focus.heard(["кол"], false, { starts: [0.1], ends: [0.3] });
  focus.nucleus(nucleus(0.5));
  assert.equal(focus.tick(0.8), 0);
});
test("a timed correction can restore one disputed content word, never the entire tail", () => {
  const timing = { starts: [0.1, 0.5, 0.8], ends: [0.4, 0.7, 1.1], stableTail: 0 };
  for (const [language, text] of [["ru", "дочка шла домой одна"], ["kk", "мысық сүт ішіп отыр"], ["en", "little cat slept soundly"]]) {
    const { focus, cursor } = reader(text, language);
    const spoken = text.split(" ").slice(0, 3);
    assert.equal(focus.heard(spoken, false, { refused: true }), 0);
    assert.equal(focus.heard(spoken, false, timing), 1);
    focus.nucleus(nucleus(1.3));
    assert.equal(focus.tick(1.8), 1);
    assert.equal(cursor.cursor, 0);
    assert.equal(focus.heard([], true, {base: 2}), 0);
  }
});
test("a corrected partial does not pass a missing short word or an inconsistent pair", () => {
  const timing = { starts: [0.1, 0.5, 0.8], ends: [0.4, 0.7, 1.1], stableTail: 0 };
  for (const [text, speech] of [["the tiny chair was", "the tiny chair"], ["little cat slept soundly", "little dog slept"]]) {
    const { focus } = reader(text, "en");
    const spoken = speech.split(" ");
    focus.heard([], false, { refused: true });
    assert.equal(focus.heard(spoken, false, timing), 0);
  }
});

test("a short opening look is bounded, ignores a mismatch and never credits or blocks", () => {
  for (const [lang, text] of [["ru","дед да баба жили"],["kk","бір шал мен кемпір"],["en","on the red hill"]]) {
    const { focus, cursor } = reader(text, lang);
    const tail = text.split(" ").slice(0, 3);
    const timing = { opening: true, starts: [0, 0.12, 0.24], ends: [0.08, 0.2, 0.4] };
    assert.equal(focus.heard(["other", ...tail.slice(1)], false, timing), 0);
    assert.equal(focus.heard(tail, false, { ...timing, ends: [0.4, 0.2, 0] }), 0);
    assert.equal(focus.heard(tail, false, timing), 2);
    assert.equal(focus.tick(1.2), 2);
    assert.equal(cursor.cursor, 0);
    assert.equal(focus.heard([], false, { refused: true }), 0);
    assert.equal(focus.heard(tail, false, timing), 0);
  }
});

test("two one-frame words never spend two opening steps", () => {
  const { focus, cursor } = reader("well done keep reading", "en");
  focus.nucleus(nucleus(0.32));
  focus.tick(0.62);
  const hint = { opening: true, starts: [0.16, 0.32], ends: [0.2, 0.36] };
  assert.equal(focus.heard(["well", "done"], false, hint), 1);
  assert.equal(cursor.cursor, 0);
});

test("visible marker walks a delayed phrase, drops corrections, and never catches up in one frame", () => {
  // The release spacing (60 ms a word); the eased pacing is test/readingMotion.test.mjs.
  const glide = ReadingMotion.tuning.glide;
  ReadingMotion.tuning.glide = 0;
  try {
  const marker = new ReadingMotion();
  marker.aim(5, 1, 8);
  assert.equal(marker.step(10), 1);
  assert.equal(marker.step(10), 1);
  assert.equal(marker.step(69), 1);
  assert.equal(marker.step(70), 2);
  marker.aim(0, 0, 8);
  assert.equal(marker.pending, false);
  assert.equal(marker.step(500), 2);
  marker.aim(8, 5, 8);
  assert.equal(marker.step(10000), 3, "tab resumed");
  assert.equal(marker.step(10000), 3);
  for (let i = 4; i <= 7; i++) assert.equal(marker.step(10000 + 60 * (i - 3)), i);
  assert.equal(marker.step(12000), 7, "last word needs verification");
  marker.aim(8, 8, 8);
  assert.equal(marker.step(12001), 8);
  marker.reset(1);
  assert.equal(marker.index, 1, "manual seek");
  assert.equal(marker.pending, false);
  } finally { ReadingMotion.tuning.glide = glide; }
});

test("a timed tail cannot queue a second unverified step, even across a correction", () => {
  const page = "кот пошёл в лес за грибами".split(" ");
  const cursor = new VerifiedReadingCursor();
  cursor.setPage(page);
  const focus = new ReadingFocus(cursor);
  focus.setPage(page, "ru");
  focus.predict.setTiming("fast");
  const marker = new ReadingMotion();
  focus.heard(page.slice(0, 4), false, { starts: [0, .3, .7, .8], ends: [.2, .6, .74, 1.1], stableTail: 4 });
  marker.aim(focus.motionTarget, cursor.cursor, page.length);
  assert.equal(marker.step(0), 1);
  assert.equal(marker.pending, false, "the second word must wait for verification");
  assert.equal(marker.step(250), 1);
  focus.heard([], false, { refused: true });
  assert.equal(focus.motionTarget, 0);
  marker.aim(focus.motionTarget, cursor.cursor, page.length);
  assert.equal(marker.step(500), 1);
  assert.equal(marker.pending, false);
  assert.equal(cursor.cursor, 0);
});

test("no model score can turn silence, one sustained sound or one peak into a phrase", () => {
  const clock = new WordBoundary(["у", "нас", "кот", "жил"], "ru", [1, 1, 1, 1], true, [99, []]);
  for (let i = 1; i <= 50; i++) {
    clock.frame(-95, 0, 0, i / 100);
    clock.advance(i / 100, 0, 0);
  }
  assert.equal(clock.index, 0);
  for (let i = 51; i <= 90; i++) {
    clock.frame(-21, .026, .6, i / 100);
    if (i === 70) clock.nucleus(nucleus(.64));
    clock.advance(i / 100, 0, 0);
  }
  assert.equal(clock.index, 0, "a steady tone has no consonant evidence");
  clock.frame(-24, .16, .35, .91);
  clock.advance(.91, 0, 0);
  assert.equal(clock.index, 1);
  for (let i = 92; i <= 140; i++) {
    clock.frame(-23, .19, .5, i / 100);
    clock.advance(i / 100, 1, 0);
  }
  assert.equal(clock.index, 1, "the same peak is never spent twice");
  clock.cancel();
  assert.equal(clock.index, 0);
  clock.reset(2, 0);
  clock.advance(.5, 2, 2);
  assert.equal(clock.index, 0, "a seek forgets the old speech");
});

test("short pauses disable acoustic guesses even for a high scoring estimate", () => {
  const clock = new WordBoundary(["we", "can", "go"], "en", [1, 1, 1], true, [99, []]);
  for (let i = 1; i <= 100; i++) {
    const on = i % 20 >= 10 || i >= 90;
    clock.frame(on ? -20 : -95, on ? .14 : 0, on ? .55 : 0, i / 100);
  }
  clock.nucleus(nucleus(.92));
  clock.advance(1, 0, 0);
  assert.equal(clock.index, 0);
});

test("both RU and EN use the shipped trees before any answer without granting credit", () => {
  PredictiveFocus.tuning.maxAhead = 0; // Isolate the trees from the baseline syllable rule.
  for (const [lang, page] of [["ru", ["кот", "в", "доме"]], ["en", ["we", "can", "go"]]]) {
    const cursor = new VerifiedReadingCursor();
    cursor.setPage(page);
    const focus = new ReadingFocus(cursor);
    focus.setPage(page, lang);
    focus.predict.setTiming("fast");
    focus.restart();
    for (let i = 1; i <= 62; i++) {
      focus.frame(i < 10 ? -99 : -22, i % 6 ? .06 : .19, .52, i / 100);
      if (i === 25) focus.nucleus(nucleus(.21));
      focus.tick(i / 100);
    }
    assert.equal(focus.predict.timing.index, 1);
    assert.equal(cursor.cursor, 0);
    focus.heard([], true);
    assert.equal(focus.predict.timing.index, 0, "guide interruption");
    focus.setPage(["бір", "екі"], "kk");
    assert.equal(focus.predict.timing, undefined);
    focus.setPage(page, lang);
    focus.predict.setTiming("off");
    assert.equal(focus.predict.timing, undefined);
  }
});

test("two exact following words do not license a disputed difficult word", () => {
  for (const [language, text, heard] of [
    ["en", "Goldilocks woke up smiling", "goldiloks"],
    ["ru", "Курочка была дома одна", "курачка"],
  ]) {
    const page = text.split(" ");
    const cursor = new VerifiedReadingCursor();
    cursor.setPage(page);
    const focus = new ReadingFocus(cursor);
    focus.setPage(page, language);
    focus.predict.setTiming("fast");
    const timing = { starts: [0, .66, 1.03], ends: [.63, 1, 1.23], stableTail: 0 };
    const words = [heard, page[1], page[2]];
    for (const [input, times] of [
      [words, { ...timing, starts: [0, .5, .6] }],
      [words, { ...timing, ends: [.63, 1, NaN] }],
      [words, { ...timing, starts: [0, .05, .1], ends: [.04, .09, .26] }],
      [["[unk]", ...words.slice(1)], timing],
      [["other", ...words.slice(1)], timing],
      [[heard, page[2], page[1]], timing],
      [words, { ...timing, opening: true }],
      [words, { ...timing, refused: true }],
    ]) {
      focus.reset();
      focus.heard(input, false, times);
      assert.equal(focus.motionTarget, 0);
    }
    focus.reset();
    focus.heard(words, false, timing);
    assert.equal(focus.motionTarget, 0, "a near match cannot move the marker");
    assert.equal(focus.predict.paused, true, "no acoustic prediction from a disputed word");
    assert.equal(cursor.cursor, 0, "no credit");
    focus.heard([], false, { refused: true });
    assert.equal(focus.motionTarget, 0, "discard pending steps immediately");
    focus.heard(words, false, timing);
    focus.heard([], true);
    assert.equal(focus.motionTarget, 0, "nothing carries over into the next phrase");
  }
});

test("a pause freezes a pending syllable until fresh evidence, without blocking a timed answer", () => {
  for (const lang of ["ru", "en"]) {
    const page = lang === "ru" ? ["кот", "жил", "дома"] : ["cat", "sat", "down"];
    const cursor = new VerifiedReadingCursor();
    cursor.setPage(page);
    const focus = new ReadingFocus(cursor);
    focus.setPage(page, lang);
    focus.predict.setTiming("fast", [-99, []]);
    for (let i = 1; i <= 40; i++) focus.frame(i < 6 ? -94 : -22, .12, .54, i / 100);
    focus.nucleus(nucleus(.32));
    assert.equal(focus.motionTarget, 0, "sound alone cannot identify the word");
    for (let i = 41; i <= 130; i++) {
      focus.frame(-94, 0, 0, i / 100);
      focus.tick(i / 100);
      if (i >= 49) assert.equal(focus.motionTarget, 0);
    }
    focus.frame(-18, .2, .2, 1.31);
    focus.tick(1.31);
    assert.equal(focus.motionTarget, 0, "a click must not revive an unpainted step");
    focus.heard([page[0]], false, { starts: [.05], ends: [.41], stableTail: 1 });
    assert.equal(focus.motionTarget, 1);
    assert.equal(cursor.cursor, 0);
  }
});

test("even a maximum model score cannot pass a long word on one stretched syllable", () => {
  for (const [language, word] of [["ru", "путешественники"], ["en", "extraordinary"]]) {
    const clock = new WordBoundary([word, "…"], language, [5, 0], true, [99, []]);
    for (let i = 1; i <= 75; i++) {
      clock.frame(i < 6 ? -94 : -22, .12, .54, i / 100);
      if (i === 22) clock.nucleus(nucleus(.17));
      clock.advance(i / 100, 0, 0);
    }
    assert.equal(clock.index, 0);
  }
});

test("an invented browser suffix cannot reappear after a shorter revision", () => {
  const { focus, cursor } = reader("we saw a fox in the woods", "en");
  const opening = ["we", "saw"];
  focus.heard(opening);
  assert.equal(focus.motionTarget, 0, "an untimed guess must repeat");
  focus.heard([...opening, "a", "fox", "in", "the"]);
  assert.equal(focus.motionTarget, 2);
  focus.heard(opening);
  assert.equal(focus.motionTarget, 2);
  focus.heard([...opening, "a"]);
  assert.equal(focus.motionTarget, 2, "do not follow an isolated addition");
  focus.heard([...opening, "a"]);
  assert.equal(focus.motionTarget, 3, "the addition is now confirmed twice");
  assert.equal(cursor.cursor, 0);
});

test("no sound-only steps, unfinished words or double leads after a strong forecast", () => {
  for (const [lang, text] of [["ru", "бабушка пошла по тропе"], ["en", "goldilocks walked into town"]]) {
    for (const mode of ["steady", "fast"]) {
      const { cursor, focus } = reader(text, lang);
      const words = text.split(" ");
      focus.predict.setTiming(mode, [99, []]);
      for (let i = 1; i <= 160; i++) {
        focus.frame(i < 5 ? -99 : -21, .13, .45, i / 100);
        if (!(i % 20)) focus.nucleus(nucleus(i / 100 - .05));
        focus.tick(i / 100);
        assert.equal(focus.motionTarget, 0);
      }
      focus.heard([words[0].slice(0, -1)], false, { starts: [.1], ends: [.65], stableTail: 0 });
      assert.equal(focus.motionTarget, 0, "even a long prefix is unfinished");
      const times = { starts: [.1, .7, 1.12], ends: [.65, 1.1, 1.4], stableTail: 3 };
      focus.heard(words.slice(0, 3), false, times);
      assert.equal(focus.motionTarget, 1);
      for (let t = 2; t < 5; t += .05) {
        focus.tick(t);
        assert.equal(focus.motionTarget, 1, "no queued step from the same input");
      }
      assert.equal(cursor.cursor, 0);
      cursor.confirm(words[0], true);
      focus.heard([], true, { base: 1.5 });
      assert.equal(focus.motionTarget, 1, "late verification must not spend the word twice");
    }
  }
});

test("repeated short breaks survive phrase boundaries but a fresh capture forgets them", () => {
  for (const language of ["ru", "en"]) {
    const clock = new WordBoundary(["a", "b", "c"], language, [1, 1, 1], true, [99, []]);
    for (let i = 0; i < 8; i++) {
      clock.reset(0, i * .3, true);
      for (let j = 1; j <= 30; j++) {
        const off = j <= 2 || (j > 10 && j < 21);
        clock.frame(off ? -94 : -18, j % 2 ? .1 : .22, .46, i * .3 + j * .01);
      }
    }
    clock.nucleus(nucleus(2.32));
    assert.equal(clock.proposal(2, 0, 0, 2.4), 0);
    assert.equal(clock.proposal(2, 1, 1, 2.4), 1, "exact speech still moves the marker");
    clock.reset(0, 0);
    for (let i = 1; i <= 40; i++) clock.frame(i < 6 ? -94 : -18, i % 2 ? .1 : .22, .46, i / 100);
    clock.nucleus(nucleus(.31));
    assert.equal(clock.proposal(3, 0, 0, .4), 1, "one peak can propose only one step");
    for (let i = 41; i <= 77; i++) clock.frame(-18, i % 2 ? .1 : .22, .46, i / 100);
    assert.equal(clock.proposal(3, 0, 0, .77), 1, "waiting cannot spend the peak again");
    clock.nucleus(nucleus(.71));
    assert.equal(clock.proposal(3, 0, 0, .77), 2);
  }
});

test("two peaks from one long word need a confident earlier boundary", () => {
  // High score on word two, low on word one. Feature 1 counts words since the anchor.
  const model = [0, [[[1, 1.5, 1, 2], [-6], [6]]]];
  const clock = new WordBoundary(["one", "two", "three"], "en", [1, 1, 1], true, model);
  for (let i = 1; i <= 58; i++) clock.frame(i < 5 ? -95 : -24, i % 2 ? .1 : .23, .47, i / 100);
  clock.nucleus(nucleus(.18));
  clock.shown(0, 1, .42);
  clock.nucleus(nucleus(.51));
  clock.advance(.58, 1, 0);
  assert.equal(clock.index, 0);
});

test("a difficult spelling needs a growing, aligned repeat of three following words for visual recovery", () => {
  // The repeat rule on its own; with the run catch-up (test/runCatchUp.test.mjs) the three exact words
  // after any first word move the focus on the first look.
  const saved = ReadingFocus.tuning.runCatchUp;
  ReadingFocus.tuning.runCatchUp = 0;
  for (const first of ["goldiloks", "rabbit", "[unk]"]) {
    const { cursor, focus } = reader("goldilocks walked past home again today", "en");
    focus.predict.setTiming("fast", [-99, []]);
    for (let i = 1; i <= 215; i++) focus.frame(i < 6 ? -95 : -21, i % 2 ? .08 : .17, .5, i / 100);
    focus.nucleus(nucleus(2.06));
    focus.tick(2.15);
    const words = [first, "walked", "past", "home"];
    const times = { starts: [.1, .55, .9, 1.2], ends: [.5, .87, 1.14, 1.5], stableTail: 0 };
    focus.heard(words, false, times);
    assert.equal(focus.motionTarget, 0);
    focus.heard(words, false, times);
    assert.equal(focus.motionTarget, 0, "duplicate reply");
    focus.heard([...words, "again"], false, { starts: [...times.starts, 1.6], ends: [...times.ends, 1.98], stableTail: 0 });
    assert.equal(focus.motionTarget, first === "goldiloks" ? 4 : 0);
    assert.equal(cursor.cursor, 0, "the transcript has not been verified");
    focus.heard([], false, { refused: true });
    assert.equal(focus.motionTarget, 0);
  }
  ReadingFocus.tuning.runCatchUp = saved;
});

test("English and Kazakh: a single word with two peaks and a pause cannot spend the next word", () => {
  for (const [language, first, next] of [["en", "cat", "sat"], ["kk", "ақ", "құс"]]) {
    for (const mode of ["off", "steady", "fast"]) {
      const { cursor, focus } = reader([first, next, first].join(" "), language);
      focus.predict.setTiming(mode, [99, []]); // Even a very confident acoustic prediction is not text.
      const marker = new ReadingMotion();
      const steps = [];
      for (let i = 1; i <= 160; i++) {
        const t = i / 100;
        const active = i > 6 && i <= 72;
        // A changing consonant/vowel spectrum exercises the live timing path,
        // unlike a synthetic tone, which is suppressed before the model runs.
        focus.frame(active ? -22 : -94, i % 2 ? .06 : .2, .52, t);
        if (i === 22 || i === 57) focus.nucleus(nucleus(t - .04));
        if (i === 43) focus.heard([first], false, { opening: true, starts: [.1], ends: [.34] });
        if (i === 88) focus.heard([first], false, { starts: [.1], ends: [.45], stableTail: 1 });
        if (i === 115) {
          assert.equal(cursor.cursor, 0, "a tentative word never earns a coin");
          assert.equal(cursor.confirm(first, true).matched, 1);
          focus.heard([], true, { base: 1 });
        }
        focus.tick(t);
        marker.aim(focus.motionTarget, cursor.cursor, cursor.length);
        const previous = marker.index;
        if (marker.step(i * 10) !== previous) steps.push([i, marker.index]);
      }
      assert.deepEqual(steps, [[43, 1]], language + " / " + mode);
      assert.equal(cursor.cursor, 1);
      assert.equal(marker.pending, false);
      // Resuming on the real next word works without a backward correction.
      assert.equal(cursor.confirm(next, true).matched, 1);
      focus.heard([], true, { base: 2 });
      marker.aim(focus.motionTarget, cursor.cursor, cursor.length);
      assert.equal(marker.step(2000), 2);
    }
  }
});

test("an unfinished word or a transient split without its own vowel cannot move the live marker", () => {
  for (const [language, first, next] of [["en", "little", "cat"], ["kk", "мысық", "сүт"]]) {
    const { cursor, focus } = reader([first, next, first].join(" "), language);
    focus.predict.setTiming("steady", [99, []]);
    for (let i = 1; i <= 90; i++) {
      focus.frame(i < 6 ? -94 : -22, i % 2 ? .08 : .16, .45, i / 100);
      if (i === 28 || i === 40) focus.nucleus(nucleus(i / 100 - .04));
      focus.tick(i / 100);
    }
    focus.heard([first.slice(0, -1)], false, { starts: [.1], ends: [.4], stableTail: 0 });
    assert.equal(focus.motionTarget, 0);
    focus.heard([first, next], false, { starts: [.1, .49], ends: [.45, .75], stableTail: 1 });
    assert.equal(focus.motionTarget, 1, "no peak in the extra suffix");
    focus.heard([first], false, { starts: [.1], ends: [.45], stableTail: 1 });
    assert.equal(focus.motionTarget, 1);
    assert.equal(cursor.cursor, 0);
    focus.heard([first, next], false, { starts: [.1, .5], ends: [.45, .81], stableTail: 2 });
    assert.equal(focus.motionTarget, 2, "a confirmed exact continuation can catch up");
    focus.reset();
    cursor.confirm(first, false);
    focus.heard([next], false, { base: .45, starts: [.49], ends: [.75], stableTail: 0 });
    assert.equal(focus.motionTarget, 1, "committing the first word does not make its suffix independent");
    focus.heard([next], false, { base: .45, starts: [.49], ends: [.75], stableTail: 1 });
    assert.equal(focus.motionTarget, 2);
  }
});

test("a clipped opener can display its separately spoken first word, without passing the fragment", () => {
  for (const [lang, text] of [["en", "little children play"], ["kk", "кішкентай балалар ойнайды"]]) {
    const { cursor, focus } = reader(text, lang);
    const [first, second] = text.split(" ");
    focus.predict.setTiming("steady");
    for (let i = 1; i <= 55; i++) {
      focus.frame(i < 5 ? -94 : -20, i % 2 ? .08 : .17, .5, i / 100);
      if (i === 19) focus.nucleus(nucleus(.14));
      focus.tick(i / 100);
    }
    const times = { opening: true, starts: [.04, .32], ends: [.28, .36] };
    focus.heard(["other", second.slice(0, 2)], false, times);
    assert.equal(focus.motionTarget, 0);
    focus.heard([first, second.slice(0, 2)], false, times);
    assert.equal(focus.motionTarget, 1);
    assert.equal(cursor.cursor, 0);
  }
});

test("a vowel just before a delayed CTC onset must be distinct from the previous word", () => {
  for (const [lang, page] of [["en", "green dragon"], ["kk", "жасыл айдаһар"]]) {
    for (const peak of [.39, .405, .475]) {
      const { cursor, focus } = reader(page, lang);
      focus.predict.setTiming("steady");
      for (let i = 1; i <= 78; i++) {
        focus.frame(i < 5 ? -94 : -20, i % 2 ? .08 : .17, .45, i / 100);
        if (i === 54) focus.nucleus(nucleus(peak));
        focus.tick(i / 100);
      }
      focus.heard([page.split(" ")[0]], false, { base: .4, starts: [.52], ends: [.6], stableTail: 0 });
      assert.equal(focus.motionTarget, peak === .475 ? 1 : 0, lang + " " + peak);
      assert.equal(cursor.cursor, 0);
    }
  }
});

test("late Russian hints cannot spend two acoustic steps across a particle and a clause ending", () => {
  for (const [small, next] of [["ко", "старухе,"], ["ни", "гугу."]]) {
    for (const mode of ["steady", "fast"]) {
      const { cursor, focus } = reader("Старик " + small + " " + next + " После обеда.");
      focus.predict.setTiming(mode, [99, []]);
      const marker = new ReadingMotion();
      for (let i = 1; i <= 142; i++) {
        focus.frame(i < 4 ? -92 : -20, i % 2 ? 0.1 : 0.22, 0.52, i / 100);
        if ([12, 29, 54, 82, 108, 133].includes(i)) focus.nucleus(nucleus(i / 100 - 0.04));
        if (i === 41) {
          cursor.confirm("старик", false);
          focus.heard([], false, { base: 0.34, starts: [], ends: [] });
        }
        focus.tick(i / 100);
        marker.aim(focus.motionTarget, cursor.cursor, cursor.length);
        assert.ok(marker.step(i * 10) <= 2, "no estimate beyond the comma or full stop");
      }
      assert.equal(marker.index, 2);
      assert.equal(cursor.cursor, 1);
      focus.streamHint("старик " + small + " " + next, true, 1.42);
      marker.aim(focus.motionTarget, cursor.cursor, cursor.length);
      assert.equal(marker.step(1520), 3, "a fresh literal match can release the next step");
      assert.equal(cursor.cursor, 1, "the streaming hint cannot verify anything");
    }
  }
});

test("a long Russian word opening a sentence cannot use a vowel from before the pause", () => {
  const clock = new WordBoundary(["медведю.", "Переночуй", "у", "меня"], "ru", [3, 4, 1, 2], false, [99, []]);
  clock.anchor(1, .01);
  for (let i = 1; i <= 115; i++) {
    clock.frame(i <= 4 || (i >= 18 && i < 47) ? -95 : -25, i % 2 ? .1 : .2, .5, i / 100);
    if ([15, 55, 72, 89, 107].includes(i)) clock.nucleus({ peak:(i - 4) / 100, at:i / 100 });
    if (i === 96) {
      clock.advance(.96, 1, 1);
      assert.ok(clock.index < 2);
    }
  }
  clock.advance(1.15, 1, 1);
  assert.equal(clock.index, 2);
});
