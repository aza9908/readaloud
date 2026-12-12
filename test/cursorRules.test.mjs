// The cursor must never get stuck on a word (owner, 2026-12-11): a word recognised on any attempt
// moves the cursor on, a word missed twice is passed over (one at a time), and the purple focus
// moves only by the same exact matching as credit.
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { VerifiedReadingCursor, UNKNOWN_WORD } from "../src/lib/verifiedReading.ts";
import { ReadingFocus } from "../src/lib/readingFocus.ts";
import { ReadingAudio } from "../src/lib/readingAudio.ts";

const rules = { ...VerifiedReadingCursor.rules };
const focusTuning = { ...ReadingFocus.tuning };
afterEach(() => { Object.assign(VerifiedReadingCursor.rules, rules); Object.assign(ReadingFocus.tuning, focusTuning); });
const page = text => { const c = new VerifiedReadingCursor(); c.setPage(text.split(" ")); return c; };

test("recognised on the third try: the cursor moves straight on", () => {
  const c = page("Бабушка испекла вкусные пирожки.");
  assert.equal(c.confirm("бабка").advanced, 0, "first miss: try again");
  const pass = c.confirm("бабочка");
  assert.deepEqual(pass.skipped, [0], "second miss: passed over");
  assert.equal(c.wordAt(c.cursor), "испекла");
  // Third attempt: the child says the word right, then reads on.
  const third = c.confirm("бабушка испекла");
  assert.equal(third.mismatch, "", "no «Слышу «бабушка»» on the next word");
  assert.equal(third.matched, 1);
  assert.deepEqual(third.recovered, [], "the passed word stays uncredited (lateCredit is off)");
  assert.equal(c.wordAt(c.cursor), "вкусные", "the cursor moved straight past «испекла»");
});

test("lateCredit (off by default): the third attempt, heard exactly, credits the passed word", () => {
  VerifiedReadingCursor.rules.lateCredit = 1;
  const c = page("Бабушка испекла вкусные пирожки.");
  c.confirm("бабка"); c.confirm("бабочка");
  const third = c.confirm("бабушка испекла");
  assert.deepEqual(third.recovered, [0]);
  assert.equal(c.wordAt(c.cursor), "вкусные");
});

test("the release rules kept the cursor on the next word after a third attempt (the reported bug)", () => {
  Object.assign(VerifiedReadingCursor.rules, { passContext: 0, lateCredit: 0, falseStart: 0 });
  const c = page("Бабушка испекла вкусные пирожки.");
  c.confirm("бабка"); c.confirm("бабочка");
  const third = c.confirm("бабушка испекла");
  assert.equal(third.advanced, 0);
  assert.equal(third.mismatch, "бабушка");
  assert.equal(c.wordAt(c.cursor), "испекла", "stuck, and a miss charged to a word that was read");
});

test("the passed word said alone, or before a wrong word, is still an attempt on the next word", () => {
  // Word-by-word reading prepends the last attempt as audio context; taking that echo as a repeat
  // withheld the miss that lets the reader follow a child who reads on (scorecard, Kazakh trace).
  const c = page("Бабушка испекла вкусные пирожки.");
  c.confirm("бабка"); c.confirm("бабочка");
  const alone = c.confirm("бабушка");
  assert.equal(alone.mismatch, "бабушка");
  assert.equal(alone.advanced, 0);
  VerifiedReadingCursor.rules.readOn = 0;
  const on = page("Ертеде қиындығын да көріпті.");
  on.confirm("ертеде"); on.confirm("кыйын"); on.confirm("кылын");
  assert.equal(on.wordAt(on.cursor), "да");
  assert.equal(on.confirm("қиындығын көріпті").mismatch, "қиындығын");
  // readOn: «көріпті» right after the echo is the reader gone on past «да» (not written): followed.
  VerifiedReadingCursor.rules.readOn = 2;
  const kk = page("Ертеде қиындығын да көріпті.");
  kk.confirm("ертеде"); kk.confirm("кыйын"); kk.confirm("кылын");
  const followed = kk.confirm("қиындығын көріпті");
  assert.deepEqual(followed.skipped, [2], "«да» passed over, never credited");
  assert.equal(followed.matched, 1);
  assert.ok(kk.isPageComplete);
  // With the next word right after it, the repeat is taken and «испекла» is credited.
  VerifiedReadingCursor.rules.lateCredit = 1;
  const read = c.confirm("бабушка испекла вкусные");
  assert.equal(read.matched, 2);
  assert.deepEqual(read.recovered, [0]);
});

test("late credit is never given for a word the child did not say, nor after the cursor moved on", () => {
  VerifiedReadingCursor.rules.lateCredit = 1;
  const c = page("Бабушка испекла вкусные пирожки.");
  c.confirm("бабка"); c.confirm("бабочка");
  assert.deepEqual(c.confirm("испекла").recovered, [], "the next word read: nothing to recover");
  assert.deepEqual(c.confirm("бабушка").recovered, [], "too late: the cursor has moved on");
  const s = page("Бабушка испекла вкусные пирожки.");
  s.confirm("бабка"); s.confirm("бабочка");
  s.seek(0);
  assert.deepEqual(s.confirm("бабушка").recovered, [], "a seek forgets the passed word");
  assert.equal(s.cursor, 1, "…and the word is simply read");
});

test("after a pass-over only the passed word may be repeated, not the words before it", () => {
  const c = page("Мама мыла раму утром.");
  c.confirm("мама");
  c.confirm("мола"); c.confirm("мило");
  assert.equal(c.wordAt(c.cursor), "раму");
  assert.equal(c.confirm("мыла раму").matched, 1, "the passed «мыла» is a repeat");
  const d = page("Мама мыла раму утром.");
  d.confirm("мама"); d.confirm("мола"); d.confirm("мило");
  const r = d.confirm("мама мыла раму");
  assert.equal(r.matched, 0, "a repeat reaching back over the pass-over is not taken");
  assert.equal(r.mismatch, "мама");
});

test("a false start right before the whole word is not a miss", () => {
  const c = page("Бабушка испекла пирожки.");
  const read = c.confirm("баб бабушка испекла");
  assert.equal(read.matched, 2);
  assert.equal(read.mismatch, "");
  const en = page("The squirrel gathered acorns.");
  assert.equal(en.confirm("the squ squirrel gathered").matched, 3);
  // An unwritable sound right before the word (the on-device recogniser's «[unk] на заводе»).
  const unk = page("На заводе были обнаружены следы.");
  assert.equal(unk.confirm(UNKNOWN_WORD + " на заводе были").matched, 3);
  VerifiedReadingCursor.rules.readOn = 0;
  assert.equal(page("под елью").confirm(UNKNOWN_WORD + " елью").matched, 0, "only before the word itself");
  // readOn: the reader said «под» (not written) and went on: followed, «под» never credited.
  VerifiedReadingCursor.rules.readOn = 2;
  const on = page("под елью").confirm(UNKNOWN_WORD + " елью");
  assert.equal(on.matched, 1);
  assert.deepEqual(on.skipped, [0]);
  // A different word before it is still a miss, and a false start alone is never credited.
  const other = page("Бабушка испекла пирожки.");
  assert.equal(other.confirm("дедушка бабушка").matched, 0);
  assert.equal(other.cursor, 0);
  assert.equal(page("Бабушка испекла пирожки.").confirm("бабу").matched, 0);
});

test("never more than one word passed at a time: each word needs its own two misses", () => {
  const c = page("Жили были дед да баба.");
  c.confirm("жила");
  const first = c.confirm("шили");
  assert.deepEqual(first.skipped, [0]);
  const next = c.confirm("пили");
  assert.equal(next.advanced, 0, "one miss on «были» does not pass it");
  assert.deepEqual(c.confirm("вили").skipped, [1]);
  assert.equal(c.wordAt(c.cursor), "дед");
  // Unrecognisable sound is still not an attempt.
  c.confirm(UNKNOWN_WORD); c.confirm(UNKNOWN_WORD);
  assert.equal(c.wordAt(c.cursor), "дед");
});

test("the focus moves only over words credit would accept, never skips, and folds nothing", () => {
  const kk = page("Қол жуды.");
  const focus = new ReadingFocus(kk);
  assert.equal(focus.heard(["кол"]), 0, "«кол» is not «қол»: the focus stays");
  assert.equal(focus.heard(["қол"]), 1);
  // The release rule folded Kazakh letters: the focus ran ahead, then had to come back.
  ReadingFocus.tuning.focusStrict = 0;
  const old = new ReadingFocus(page("Қол жуды."));
  assert.equal(old.heard(["кол"]), 1);
  assert.equal(old.heard([], true), 0);
  assert.equal(old.rolledBack, 1);
  ReadingFocus.tuning.focusStrict = 1;
  // Numbers, ё and English spellings move it the same as credit does.
  assert.equal(new ReadingFocus(page("Три поросёнка пошли гулять.")).heard(["3", "поросенка"]), 2);
  assert.equal(new ReadingFocus(page("I don't know.")).heard(["i", "dont"]), 2);
  // A word not heard is never passed by the focus, even where credit would follow the reader.
  const gap = page("Братья присели на корточки и посмотрели.");
  assert.equal(new ReadingFocus(gap).heard(["братья", "присели", "корточки"]), 2);
});

test("the focus moves forward only within a phrase and settles on the verified cursor", () => {
  const c = page("Жили были дед да баба.");
  const focus = new ReadingFocus(c);
  assert.equal(focus.heard(["жили", "были"]), 2);
  assert.equal(focus.heard(["жили"]), 2, "a revised partial does not pull it back");
  c.confirm("жили были", false);
  assert.equal(focus.heard(["дед"]), 3);
  c.confirm("жили были дед");
  assert.equal(focus.heard([], true), 3);
  assert.equal(focus.rolledBack, 0);
  assert.equal(focus.moved, 3);
});

test("an unfinished last word moves the focus, only for a real prefix of 4+ letters and half the word", () => {
  const c = page("Бабушка испекла пирожки.");
  assert.equal(new ReadingFocus(c).heard(["бабу"]), 1);
  assert.equal(new ReadingFocus(c).heard(["баб"]), 0, "too short");
  ReadingFocus.tuning.focusPrefix = 0;
  assert.equal(new ReadingFocus(c).heard(["бабу"]), 0, "switched off");
  ReadingFocus.tuning.focusPrefix = 3;
  assert.equal(new ReadingFocus(c).heard(["баб"]), 0, "less than half of «бабушка»");
  assert.equal(new ReadingFocus(c).heard(["ба"]), 0, "too short");
  assert.equal(new ReadingFocus(c).heard(["бабка"]), 0, "not a prefix");
  assert.equal(new ReadingFocus(c).heard(["бабу", "испекла"]), 0, "only the last word may be unfinished");
  assert.equal(c.confirm("бабу").matched, 0, "credit never takes a prefix");
});

test("speech from before a page turn moves neither the cursor nor the focus", () => {
  const c = page("один два");
  c.preview("один");
  c.setPage(["один", "три"]);
  assert.equal(c.ahead(["один"]), 0);
  assert.equal(c.confirm("один").matched, 0);
  assert.equal(c.confirm("один").matched, 1);
});

// The same «third try» on the server engine: phrases split by pauses, as ReadingAudio closes them.
const RATE = 16000;
function feed(audio, seconds, loud = true) {
  for (let t = 0; t < Math.round(seconds / 0.02); t++) {
    const block = new Float32Array(RATE * 0.02);
    if (loud) for (let i = 0; i < block.length; i++) block[i] = 0.2 * Math.sin(2 * Math.PI * 180 * i / RATE);
    audio.push(block);
  }
}
const answer = (...words) => ({
  text: words.map(([word]) => word).join(" "),
  tokens: words.flatMap(([word], i) => i ? [" ", word] : [word]),
  timestamps: words.flatMap(([, at], i) => i ? [at, at] : [at]),
});

test("server engine: a word read right on the third phrase moves the cursor on", () => {
  const audio = new ReadingAudio(RATE);
  const cursor = page("Бабушка испекла вкусные пирожки.");
  const credited = [];
  const deliver = (text, final) => {
    const result = cursor.confirm(text, final);
    credited.push(...result.recovered);
    return result.accepted;
  };
  /** One phrase: speech, then a pause long enough to close it; its closing look gets `heard`. */
  const phrase = heard => {
    feed(audio, 0.7);
    feed(audio, 1.2, false);
    let look;
    for (let i = 0; i < 400 && !look?.final; i++) {
      look = audio.snapshot();
      if (look && !look.final) { audio.accept(look, answer(), 0.1, deliver); look = undefined; }
    }
    assert.ok(look?.final, "the phrase closed");
    audio.accept(look, answer(...heard.map((word, i) => [word, 0.1 + 0.3 * i])), 0.3, deliver);
  };
  phrase(["бабка"]);
  phrase(["бабочка"]);
  assert.equal(cursor.wordAt(cursor.cursor), "испекла", "passed over after the second miss");
  phrase(["бабушка", "испекла"]);
  assert.equal(cursor.wordAt(cursor.cursor), "вкусные");
  assert.deepEqual(credited, [], "lateCredit is off");
});
