// The tail of the cursor lag (speech/evaluation/tail-causes.mjs, 16 Dec 2026): a word the server did
// not write (heard wrong, not heard, or written in an answer whose phrase the cursor refused) held the
// purple focus until the cursor passed it by the miss rules, seconds later, while the reader went on.
// ReadingFocus.runCatchUp moves the FOCUS (display only) to the end of a run of page words heard
// exactly after it; credit, misses and passes stay with VerifiedReadingCursor. And a window whose last
// verified word was not found again (a lost boundary) still shows the words heard after it.
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { ReadingFocus } from "../src/lib/readingFocus.ts";
import { ReadingAudio } from "../src/lib/readingAudio.ts";
import { PredictiveFocus } from "../src/lib/predictiveFocus.ts";
import { VerifiedReadingCursor, UNKNOWN_WORD } from "../src/lib/verifiedReading.ts";
import { CtcReading, ReadingPace } from "../src/lib/kazakhReadingPace.js";

const saved = { focus: { ...ReadingFocus.tuning }, predict: { ...PredictiveFocus.tuning }, audio: { ...ReadingAudio.tuning } };
// The syllable layer off: these tests are about the text rules only.
beforeEach(() => { PredictiveFocus.tuning.enabled = 0; });
afterEach(() => {
  Object.assign(ReadingFocus.tuning, saved.focus);
  Object.assign(PredictiveFocus.tuning, saved.predict);
  Object.assign(ReadingAudio.tuning, saved.audio);
});

function reader(text, language = "ru") {
  const cursor = new VerifiedReadingCursor();
  const words = text.split(" ");
  cursor.setPage(words);
  const focus = new ReadingFocus(cursor);
  focus.setPage(words, language);
  return { cursor, focus, words };
}
/** Timing of a server answer: each token 0.3 s, from `at`. */
const timed = (count, at = 0.2) => ({ starts: Array.from({ length: count }, (_, i) => at + 0.3 * i),
  ends: Array.from({ length: count }, (_, i) => at + 0.3 * i + 0.25), stableTail: 0 });

test("a word heard wrong, then three page words exactly: the focus follows the reader, credit does not", () => {
  const { cursor, focus } = reader("Опять моя старуха бунтует уж не хочет быть она дворянкой");
  // «Опять» written as «обять»: the release focus waited at word 0 until the cursor gave up on it.
  assert.equal(focus.heard(["обять", "моя", "старуха", "бунтует", "уж"], false, timed(5)), 4);
  assert.equal(cursor.cursor, 0, "display only: nothing credited");
  ReadingFocus.tuning.runCatchUp = 0;
  const { focus: release } = reader("Опять моя старуха бунтует уж не хочет быть она дворянкой");
  assert.equal(release.heard(["обять", "моя", "старуха", "бунтует", "уж"], false, timed(5)), 0, "the release rule held it");
});

test("the run's last token may be unfinished: the focus stops on it", () => {
  const { focus } = reader("Опять моя старуха бунтует уж не хочет");
  assert.equal(focus.heard(["обять", "моя", "старуха", "бунтует"], false, timed(4)), 3, "on «бунтует», not past it");
});

test("a refused tail (an earlier word heard wrong) still shows where the reader is", () => {
  const { cursor, focus } = reader("хочу быть вольною царицей опять моя старуха бунтует уж");
  cursor.confirm("хочу быть вольною", false);
  assert.equal(cursor.cursor, 3);
  // The phrase «… царицею» was refused; its tail carries the words after it, without times.
  assert.equal(focus.heard(["опять", "моя", "старуха", "бунтует"], false, { refused: true }), 7);
  assert.equal(cursor.cursor, 3);
});

test("a tail that starts with words already credited finds the run after the cursor", () => {
  const { cursor, focus } = reader("не хочу быть столбовою дворянкой а хочу быть вольною царицей опять моя старуха бунтует");
  cursor.confirm("не хочу быть столбовою дворянкой а хочу быть вольною", false);
  assert.equal(cursor.cursor, 9);
  const spoken = "не хочу быть столбовою дворянкой а хочу быть вольною царицею опять моя старуха бунтует".split(" ");
  assert.equal(focus.heard(spoken, false, timed(spoken.length)), 13);
});

test("fewer than three words, short words only, or a phrase that repeats near the cursor: no catch-up", () => {
  assert.equal(reader("Опять моя старуха бунтует").focus.heard(["обять", "моя", "старуха"], false, timed(3)), 0, "two words, the last unfinished");
  assert.equal(reader("Дед да и он не ушёл").focus.heard(["бед", "да", "и", "он", "но"], false, timed(5)), 0, "three short words are no evidence");
  const twice = reader("кот сел на окно и кот сел на окно снова");
  assert.equal(twice.focus.heard(["кит", "сел", "на", "окно", "и"], false, timed(5)), 0, "the same run occurs twice near the cursor");
});

test("two long words followed by another token are enough (runPair)", () => {
  const { focus } = reader("Жиренше показал переправиться через реку");
  assert.equal(focus.heard(["жиренщи", "показал", "переправиться", "чере"], false, timed(4)), 3);
  ReadingFocus.tuning.runPair = 0;
  assert.equal(reader("Жиренше показал переправиться через реку").focus.heard(["жиренщи", "показал", "переправиться", "чере"], false, timed(4)), 0);
});

test("a short page word the decoder dropped may be left out of the run, never a long one", () => {
  const { focus } = reader("Все разом потянули и наконец вытянули репку");
  assert.equal(focus.heard(["все", "разум", "потянули", "наконец", "вытянули", "ре"], false, timed(6)), 6);
  ReadingFocus.tuning.runPair = 0;
  assert.equal(reader("Все разом потянули дружно наконец вытянули репку").focus
    .heard(["все", "разум", "потянули", "наконец", "вытянули", "ре"], false, timed(6)), 1, "«дружно» is not dropped: only «все» heard at the cursor counts");
});

test("the place is kept through a final result until the cursor gets there; seek and page reset it", () => {
  const { cursor, focus } = reader("Опять моя старуха бунтует уж не хочет быть");
  assert.equal(focus.heard(["обять", "моя", "старуха", "бунтует", "уж"], false, timed(5)), 4);
  assert.equal(focus.heard([], true, { base: 1.6 }), 4, "a final result does not take it back");
  cursor.confirm("обять моя старуха бунтует уж не", true);
  assert.ok(focus.focus >= 4);
  focus.reset();
  assert.equal(focus.focus, cursor.cursor);
  const fresh = reader("Опять моя старуха бунтует уж не хочет быть");
  fresh.focus.heard(["обять", "моя", "старуха", "бунтует", "уж"], false, timed(5));
  fresh.focus.setPage(fresh.words, "ru");
  assert.equal(fresh.focus.focus, 0, "a new page starts on the cursor");
});

test("browser interims (no timing) and the opening look never catch up", () => {
  assert.equal(reader("Опять моя старуха бунтует уж").focus.heard(["обять", "моя", "старуха", "бунтует", "уж"]), 0);
  assert.equal(reader("Опять моя старуха бунтует уж").focus.heard(["обять", "моя", "старуха", "бунтует", "уж"], false,
    { ...timed(5), opening: true }), 0);
});

test("inside the exact match from the cursor a run needs one word more (one unverified step at a time)", () => {
  const motion = (spoken, runCatchUp) => {
    ReadingFocus.tuning.runCatchUp = runCatchUp;
    const { focus } = reader("кот пошёл в лес за грибами");
    focus.predict.setTiming("fast");
    focus.heard(spoken, false, timed(spoken.length));
    return focus.motionTarget;
  };
  const four = ["кот", "пошёл", "в", "лес"];
  assert.equal(motion(four, 3), motion(four, 0), "three words after an exact cursor word: the regular rules decide");
  const six = ["кот", "пошёл", "в", "лес", "за", "гр"];
  assert.ok(motion(six, 3) >= 4, "four exact words after it: the focus follows");
  assert.equal(cursorOf(six), 0);
});

const cursorOf = spoken => { const { cursor, focus } = reader("кот пошёл в лес за грибами"); focus.heard(spoken, false, timed(spoken.length)); return cursor.cursor; };

test("[unk] or nothing at the cursor word, then a run: the focus moves; the cursor still needs its misses", () => {
  const { cursor, focus } = reader("Ей наказывал себя беречь и ждать его назад");
  assert.equal(focus.heard([UNKNOWN_WORD, "наказывал", "себя", "беречь", "и"], false, timed(5)), 4);
  assert.equal(cursor.cursor, 0);
});

test("motionTarget (the app's marker) includes the catch-up, also while the cursor awaits a retry", () => {
  const { cursor, focus } = reader("Опять моя старуха бунтует уж не хочет быть");
  focus.heard(["обять", "моя", "старуха", "бунтует", "уж"], false, timed(5));
  assert.equal(focus.motionTarget, 4);
  cursor.confirm("обять", true);
  assert.ok(focus.motionTarget >= 4);
});

test("a lost boundary still shows the words heard after the last verified word (display only)", () => {
  const reading = new CtcReading(new ReadingPace());
  reading.closed = [{ text: "пенек", start: 1.68, end: 1.84 }, { text: "и", start: 2.2, end: 2.24 }];
  // The window no longer has «и» at its time: nothing can be verified.
  const result = { text: "пенеки съесть пирожок", tokens: ["пенеки", " ", "съесть", " ", "пирожок"], timestamps: [1.7, 2.1, 2.32, 2.5, 2.6] };
  const update = reading.read(result, 0, 3.2, 0, false);
  assert.equal(update.lostBoundary, true);
  assert.equal(update.verified, undefined);
  assert.equal(update.text, undefined);
  assert.deepEqual(update.tail, ["съесть", "пирожок"]);
  assert.equal(update.tailTimes.length, 2);
  // A final result is unchanged.
  assert.deepEqual(reading.read(result, 0.5, 3.2, 0, true), { lostBoundary: true });
});

test("ReadingAudio passes the lost-boundary tail to the focus with its times, and lostTail 0 restores the release rule", () => {
  for (const lostTail of [1, 0]) {
    ReadingAudio.tuning.lostTail = lostTail;
    const audio = new ReadingAudio(16000);
    const seen = [];
    audio.onTentative = (words, settle, timing) => seen.push({ words, timing });
    const item = { reading: new CtcReading(new ReadingPace()), start: 0, offset: 0, length: 16000 * 3, quiet: 0, voiced: 16000 * 3, frames: [], closed: false };
    item.reading.closed = [{ text: "и", start: 2.2, end: 2.24 }];
    audio.pending = [item];
    const samples = new Float32Array(16000 * 3);
    const snapshot = { utterance: item, samples, end: 3, voiceEnd: 3, voiced: 16000 * 3, final: false, offset: 0 };
    audio.accept(snapshot, { text: "съесть пирожок", tokens: ["съесть", " ", "пирожок"], timestamps: [2.32, 2.5, 2.6] }, 0.3, () => true);
    const last = seen.at(-1);
    if (lostTail) { assert.deepEqual(last.words, ["съесть", "пирожок"]); assert.equal(last.timing.starts.length, 2); }
    else assert.deepEqual(last.words, []);
  }
});

test("Kazakh: the previous word is prepended as context also after a longer phrase; Russian and English keep the 1.1 s limit", () => {
  const RATE = 16000;
  const speak = (audio, seconds) => { const n = Math.round(seconds * RATE), chunk = new Float32Array(320);
    for (let i = 0; i < n; i += 320) { for (let j = 0; j < 320; j++) chunk[j] = 0.2 * Math.sin((i + j) / 6); audio.push(chunk); } };
  const quiet = (audio, seconds) => { const chunk = new Float32Array(320); for (let i = 0; i < seconds * RATE; i += 320) audio.push(chunk); };
  const contextOf = language => {
    const audio = new ReadingAudio(RATE, undefined, false, language);
    quiet(audio, 0.5);
    speak(audio, 1.6);     // a phrase of 1.6 s, longer than the 1.1 s limit
    quiet(audio, 1.2);     // the phrase closes
    while (audio.snapshot()) audio.accept(audio.snapshot() ?? { utterance: undefined }, { text: "", tokens: [], timestamps: [] }, 0.2, () => true);
    audio.pending = [];
    speak(audio, 0.5);     // the next word
    return audio.pending.at(-1)?.reading.contextUntil ?? 0;
  };
  assert.ok(contextOf("kk") > 0.5, "Kazakh: the end of the phrase goes before the next word");
  assert.equal(contextOf("ru"), 0);
  assert.equal(contextOf("en"), 0);
});
