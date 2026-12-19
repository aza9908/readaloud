// The cursor must never get stuck on a word (owner, 2026-12-11): a word recognised on any attempt
// moves the cursor on, a word missed twice is passed over (one at a time), and the purple focus
// moves only by the same exact matching as credit.
import { readFileSync } from "node:fs";
import { ReadingMotion } from "../src/lib/readingMotion.ts";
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
  // readOn acts on Russian pages only: the Kazakh page keeps its rule even with it on.
  VerifiedReadingCursor.rules.readOn = 2;
  const kk = page("Ертеде қиындығын да көріпті.");
  kk.confirm("ертеде"); kk.confirm("кыйын"); kk.confirm("кылын");
  assert.equal(kk.confirm("қиындығын көріпті").mismatch, "қиындығын");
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
    // Timestamp the new attempt after the previous attempt prepended to this window.
    const start = look.utterance.reading.contextUntil + 0.1;
    audio.accept(look, answer(...heard.map((word, i) => [word, start + 0.3 * i])), 0.3, deliver);
  };
  phrase(["бабка"]);
  phrase(["бабочка"]);
  assert.equal(cursor.wordAt(cursor.cursor), "испекла", "passed over after the second miss");
  phrase(["бабушка", "испекла"]);
  assert.equal(cursor.wordAt(cursor.cursor), "вкусные");
  assert.deepEqual(credited, [], "lateCredit is off");
});

// ── Russian stuck-cursor patterns (owner, 2026-12-12: «русский опять курсор застревает») ──
// Each case below comes from speech/evaluation/stuck-words.mjs on the scorecard's Russian pages
// read word by word (Piper, GigaAM answers as the cursor received them).
const off = { passOn: 0, wordRun: 0, enReadOn: 0, emptyTiny: 0, readOn: 0, ruReadOn: 0, functionWords: 0, ruSounds: 0, tinyMiss: 0, misreadOn: 0, phraseRetry: 0, partialMiss: 0 };

test("a word the server misheard, then the next word: the cursor follows instead of falling a word behind", () => {
  // «Перед ним был брод»: «ним» came back as «нет»; the reader went on to «был», then «брод».
  Object.assign(VerifiedReadingCursor.rules, off);
  const old = page("Перед ним был брод.");
  old.confirm("перед"); old.confirm("нет");
  const spent = old.confirm("был");
  assert.deepEqual(spent.skipped, [1], "release: «был» was spent as the second miss on «ним»…");
  assert.equal(spent.matched, 0, "…so it was never credited");
  assert.equal(old.confirm("брод").advanced, 0, "and the cursor stood on «был» while «брод» was read");
  Object.assign(VerifiedReadingCursor.rules, rules);
  const c = page("Перед ним был брод.");
  c.confirm("перед"); c.confirm("нет");
  const on = c.confirm("был");
  assert.deepEqual(on.skipped, [1], "«ним» passed over, never credited");
  assert.equal(on.matched, 1, "«был» credited where it was read");
  assert.equal(c.confirm("брод").matched, 1);
  assert.ok(c.isPageComplete);
});

test("a word the server did not write at all: the next word read moves the cursor past it", () => {
  // «лиса» said alone came back as [unk] (not a miss: it never passes a word by itself), or only as
  // the word before it (the audio context the app prepends); «наварила» followed.
  Object.assign(VerifiedReadingCursor.rules, off);
  const old = page("Жила лиса наварила каши.");
  old.confirm("жила"); old.confirm(UNKNOWN_WORD);
  assert.equal(old.confirm("наварила").advanced, 0, "release: one miss, the cursor waits on «лиса»");
  Object.assign(VerifiedReadingCursor.rules, rules);
  const c = page("Жила лиса наварила каши.");
  c.confirm("жила"); c.confirm(UNKNOWN_WORD);
  const on = c.confirm("наварила");
  assert.deepEqual(on.skipped, [1]);
  assert.equal(on.matched, 1);
  assert.equal(c.wordAt(c.cursor), "каши.");
  const echo = page("Жила лиса наварила каши.");
  echo.confirm("жила"); echo.confirm("жила");
  assert.deepEqual(echo.confirm("наварила").skipped, [1], "an echo-only final counts as said, not written");
  // [unk] alone, twice, still never passes the word.
  const unk = page("Жила лиса наварила каши.");
  unk.confirm("жила"); unk.confirm(UNKNOWN_WORD); unk.confirm(UNKNOWN_WORD);
  assert.equal(unk.wordAt(unk.cursor), "лиса");
});

test("read on: one word at a time, only on the next word heard exactly, never over a short stray", () => {
  const c = page("Жила лиса наварила каши.");
  c.confirm("жила");
  assert.equal(c.confirm("каши").advanced, 0, "two words ahead: not followed on a first attempt");
  const d = page("Жила лиса и кот.");
  d.confirm("жила");
  assert.equal(d.confirm("и").advanced, 0, "a one-letter next word is no evidence on its own");
  assert.equal(page("Дом дом стоит.").confirm("дом").matched, 1, "the cursor word itself is simply credited");
  // A wrong word followed by the next page word: the first attempt holds the page once (an omission
  // or a misreading: the child may correct it), the next one is followed; never credited.
  const h = page("Перед ним был брод.");
  h.confirm("перед");
  assert.equal(h.confirm("нет был").advanced, 0);
  const r = h.confirm("нем был");
  assert.deepEqual(r.skipped, [1]);
  assert.equal(r.matched, 1);
  // ruReadOn / misreadOn (off, measured, for the owner to decide): a Russian page follows at once.
  Object.assign(VerifiedReadingCursor.rules, { ruReadOn: 1 });
  const e = page("Перед ним был брод.");
  e.confirm("перед");
  const now = e.confirm("нет был");
  assert.deepEqual(now.skipped, [1]);
  assert.equal(now.matched, 1);
  const kk = page("Ол бүгін мектепке барды.");
  kk.confirm("ол");
  assert.equal(kk.confirm("мектепке").advanced, 0, "a Kazakh page keeps its rule");
  const en = page("We saw red flowers.");
  assert.equal(en.confirm("saw red").advanced, 0, "an English page keeps its rule");
});

test("a short word the server dropped: the next word read moves the cursor on at once", () => {
  // «но», «и», «с» said alone often come back empty; the release needed a 5+ letter word after them.
  Object.assign(VerifiedReadingCursor.rules, off);
  const old = page("Но брод был мелкий.");
  assert.equal(old.confirm("брод").advanced, 0, "release: «брод» is too short to follow on");
  Object.assign(VerifiedReadingCursor.rules, rules);
  const c = page("Но брод был мелкий.");
  const on = c.confirm("брод");
  assert.deepEqual(on.skipped, [0]);
  assert.equal(on.matched, 1);
  // «а» is not «на»: never credited (tinyMiss passes it after that one short miss).
  const na = page("на столе").confirm("а столе");
  assert.equal(na.matched, 0);
  // An omitted word of three letters or more still holds the page on the first attempt.
  assert.equal(page("в лесу под елью").confirm("в лесу елью").advanced, 2);
});

test("functionWords (off): short function words said alone may be passed on the first attempt", () => {
  // «как она пришла»: GigaAM wrote nothing for «как» and «она» said alone.
  Object.assign(VerifiedReadingCursor.rules, off);
  const old = page("Я видел, как она пришла домой.");
  old.confirm("я видел");
  assert.equal(old.confirm("пришла").advanced, 0, "release: only one- and two-letter words could be passed");
  Object.assign(VerifiedReadingCursor.rules, rules, { functionWords: 1 });
  const c = page("Я видел, как она пришла домой.");
  c.confirm("я видел");
  const on = c.confirm("пришла");
  assert.deepEqual(on.skipped, [2, 3]);
  assert.equal(on.matched, 1);
  // A content word of three letters is not a function word: «кот» needs a real attempt first.
  const k = page("Там кот спит на печи.");
  k.confirm("там");
  assert.equal(k.confirm("на печи").advanced, 0);
});

test("Russian homophone spellings are the page word; a different ending is not", () => {
  const c = page("Мальчик учится читать без всякого труда, что хорошо.");
  assert.equal(c.confirm("мальчик учиться читать без всякова труда што хорошо").matched, 8);
  Object.assign(VerifiedReadingCursor.rules, off);
  assert.equal(page("Мальчик учится читать.").confirm("мальчик учиться").matched, 1, "release: «учиться» refused");
  Object.assign(VerifiedReadingCursor.rules, rules);
  // Endings that change the sound stay different words (the word benchmark's near pairs).
  for (const [word, said] of [["лиса", "лисы"], ["мел", "мель"], ["слово", "слова"], ["книга", "книги"], ["старик", "старика"], ["брат", "брать"]]) {
    assert.equal(page(word).confirm(said).matched, 0, `${said} ≠ ${word}`);
  }
  // Kazakh words are never folded by the Russian rule.
  assert.equal(page("Бұл кітап.").confirm("бұл кітап").matched, 2);
});

test("phraseRetry: a word passed on a partial result does not drop the words heard after it", () => {
  // Scorecard trace: «малину» moved the cursor past «ёлкой» on a partial result; the final
  // «малину свернула» was replayed from the phrase start, could not pass «ёлкой» again and was dropped.
  const run = () => {
    const c = page("Увидела за ёлкой малину, свернула с тропинки.");
    c.confirm("увидела", false); c.confirm("увидела за");
    c.confirm("йогой");
    assert.deepEqual(c.confirm("малину", false).skipped, [2]);
    return { c, last: c.confirm("малину свернула") };
  };
  Object.assign(VerifiedReadingCursor.rules, { phraseRetry: 0 });
  const old = run();
  assert.equal(old.last.advanced, 0, "release: «свернула» was heard and dropped");
  Object.assign(VerifiedReadingCursor.rules, rules);
  const { c, last } = run();
  assert.equal(last.matched, 1);
  assert.equal(c.wordAt(c.cursor), "с");
});

test("short Russian words also wait for a second attempt", () => {
  const c = page("А лиса ушла.");
  assert.equal(c.confirm("да").advanced, 0);
  assert.ok(c.awaitingRetry);
  const r = c.confirm("да");
  assert.deepEqual(r.skipped, [0]);
  assert.equal(r.matched, 0);
  assert.equal(c.wordAt(c.cursor), "лиса");
  assert.equal(c.awaitingRetry, false);
  const fixed = page("На поляне.");
  fixed.confirm("да");
  assert.equal(fixed.confirm("на").matched, 1);
  assert.equal(fixed.cursor, 1);
  assert.equal(page("А лиса ушла.").confirm("наверное").advanced, 0);
});

test("misreadOn (off): a misheard word followed by the next page word is a reading, not an omission", () => {
  // Fast reading: «старая» heard «старый», «бабка» right after it. Off: the first misread holds the
  // page (readerChanges.test.mjs), measured as an option for the owner.
  Object.assign(VerifiedReadingCursor.rules, { misreadOn: 1 });
  const c = page("Жила старая бабка у моря.");
  const r = c.confirm("жила старый бабка у моря");
  assert.deepEqual(r.skipped, [1], "«старая» passed, never credited");
  assert.equal(r.matched, 4);
  // A false start of the word is not a misreading of it.
  const f = page("Жила старая бабка у моря.");
  assert.equal(f.confirm("жила ста бабка").matched, 1);
});

test("partialMiss: a long phrase charges a word heard wrong once the reader has read two more words", () => {
  // Joined fast reading: one phrase per sentence, so a word heard wrong held the cursor for the whole
  // sentence and the cursor fell many words behind.
  const c = page("Жила старая бабка у самого синего моря.");
  c.confirm("жила старый бапка", false);
  assert.equal(c.cursor, 1);
  c.confirm("жила старый бапка у", false);
  const r = c.confirm("жила старый бапка у самого синего", true);
  assert.equal(r.skipped[0], 1, "partial miss + final miss: «старая» passed, never credited");
  assert.equal(c.wordAt(c.cursor), "моря.", "«у самого синего» heard in a row: the cursor is with the reader (catchUp)");
  Object.assign(VerifiedReadingCursor.rules, { partialMiss: 0 });
  const old = page("Жила старая бабка у самого синего моря.");
  old.confirm("жила старый бапка у", false);
  assert.equal(old.confirm("жила старый бапка у самого синего", true).advanced, 0, "release: one miss for the whole sentence");
  assert.equal(old.cursor, 1);
});

test("catchUp: a cursor far behind a fast reader finds the reader again on three words in a row", () => {
  // Fast joined reading: a stretch the server did not write left the cursor on «просит» while the
  // reader was already at «только заяц его»; one word per two misses never caught up.
  const text = "Захотелось старику колобка, вот он и просит: «Испеки мне, старая, колобок». И от тебя, заяц, уйду!» Только заяц его и видел.";
  const run = () => {
    const c = page(text);
    c.confirm("захотелось старику колобка вот он и");
    assert.equal(c.wordAt(c.cursor), "просит:");
    c.confirm("бок тебя заяц");
    return { c, r: c.confirm("бок тебя заяц придумал только заяц его видел") };
  };
  Object.assign(VerifiedReadingCursor.rules, { catchUp: 0 });
  assert.equal(run().c.wordAt(run().c.cursor), "«Испеки", "release: one word passed, the rest refused");
  Object.assign(VerifiedReadingCursor.rules, rules);
  const { c, r } = run();
  assert.equal(r.matched, 4, "«только заяц его» and «видел» credited");
  assert.ok(r.skipped.includes(6) && !r.skipped.includes(16), "the words between passed over, never credited");
  assert.ok(c.isPageComplete, "«и» (not written) passed by the short-word rule");
  // Only after a failed attempt, and never on a run that occurs twice.
  const fresh = page(text);
  fresh.confirm("захотелось старику колобка вот он и");
  assert.equal(fresh.confirm("только заяц его").advanced, 0);
  const twice = page("один два три четыре пять шесть семь восемь лиса пила чай девять лиса пила чай");
  twice.confirm("ноль");
  assert.equal(twice.confirm("ноль лиса пила чай").matched, 0, "found twice: not followed");
});

test("an omitted «на» before «заводе» still holds the page once (on-device partial results)", () => {
  // deviceReading.browser.mjs: the on-device recogniser wrote «вот и были обнаружены» for
  // «заводе были обнаружены»; the short-word pass must not take «вот» (part of «заводе») as «На» said.
  const c = page("На заводе были обнаружены следы.");
  c.confirm("вот", false);
  assert.equal(c.confirm("вот и были", false).mismatch, "вот", "«Слышу «вот». Повтори «На»»");
  c.confirm("вот и были обнаружены", false);
  c.confirm("вот и были обнаружены работы", true);
  assert.equal(c.cursor, 0, "held on «На»");
  c.confirm("на заводе были", true);
  assert.equal(c.wordAt(c.cursor), "обнаружены");
});

test("a lone word that comes again a few words on passes nothing («Ну скорей же, скорей!»)", () => {
  // Cursor latency run, skip page: «Ну [скорей left out] же, скорей!» heard as «скорей» credited the
  // first «скорей», which the reader had left out.
  const c = page("Мне думалось: «Ну скорей же, скорей! Нахохлились оба».");
  c.confirm("мне думалось");
  assert.equal(c.confirm("мне думалось скорей").advanced, 0, "which «скорей»? not followed");
  const d = page("Мне думалось: «Ну скорей же, скорей! Нахохлились оба».");
  d.confirm("мне думалось");
  assert.equal(d.confirm("мне думалось скорей же").matched, 2, "with the word after it, it is clear");
});

test("catchUp: a line read again from the cursor word in the same phrase credits that word", () => {
  // deviceReading.browser.mjs (WebKit): one stream held the omission and the retry,
  // «вот и были обнаружены [unk] на заводе были обнаружены»; «На» must be credited, not passed.
  const c = page("На заводе были обнаружены следы.");
  c.confirm("вот и были", false);
  c.confirm("вот и были обнаружены", false);
  const r = c.confirm("вот и были обнаружены [unk] на заводе были обнаружены", false);
  assert.deepEqual(r.skipped, []);
  assert.equal(r.matched, 4);
  assert.equal(c.wordAt(c.cursor), "следы.");
});

test("legacy tinyMiss: read on past an omission after a short word passed on its one miss", () => {
  VerifiedReadingCursor.rules.tinyMiss = 1;
  // Scorecard skip page «Да что до [этого] печали»: «до» heard «да» was passed, then «печали» held
  // the cursor on the left-out «этого»; the release followed on «печали» (gate: pages after a skip).
  const c = page("Да что до этого печали.");
  c.confirm("да"); c.confirm("что");
  assert.deepEqual(c.confirm("да").skipped, [2]);
  const r = c.confirm("печали");
  assert.deepEqual(r.skipped, [3], "«этого» passed over, never credited");
  assert.ok(c.isPageComplete);
});

test("a second look cannot turn the later «скорей» into credit for the first", () => {
  const c = page("Мне думалось Ну скорей же скорей Нахохлились оба");
  c.confirm("мне думалось", false);
  c.confirm("мне думалось скорей нахохлились оба", false);
  const r = c.confirm("мне думалось скорей нахохлились оба", true);
  assert.deepEqual(r.skipped, [2, 3, 4]);
  assert.equal(r.matched, 3);
  assert.equal(c.cursor, 8);
});

test("a late insertion does not credit an article omitted in two growing windows", () => {
  const c = page("up the tiny chair was just right");
  c.confirm("up", false);
  c.confirm("up tiny chair", false);
  c.confirm("up tiny chair was just", false);
  const result = c.confirm("up the tiny chair was just right", true);
  assert.deepEqual(result.skipped, [1]);
  assert.equal(result.matched, 5);
  assert.equal(c.cursor, 7);
  c.seek(1);
  assert.equal(c.confirm("the").matched, 1, "fresh speech is eligible");
});

test("a single unstable omission does not penalize a corrected article", () => {
  const c = page("the tiny chair was just right");
  c.confirm("tiny chair", false);
  c.confirm("tiny chair", false);
  const result = c.confirm("the tiny chair was just right", true);
  assert.deepEqual(result.skipped, []);
  assert.equal(result.matched, 6);
});

const recording = readFileSync(new URL("./fixtures/device-speech/kniga.s16", import.meta.url));
const kniga = Float32Array.from(new Int16Array(recording.buffer, recording.byteOffset, recording.length / 2), x => x / 32768);

function completeUtterance(audio, cursor, result = answer()) {
  const snapshot = audio.snapshot();
  assert.ok(snapshot?.final);
  let verdict;
  const deliver = (...args) => {
    assert.equal(verdict, undefined, "an old response cannot be another try");
    verdict = cursor.confirm(...args);
    return verdict.accepted;
  };
  audio.accept(snapshot, result, 0.12, deliver);
  audio.accept(snapshot, result, 0.12, deliver);
  return verdict;
}

test("retry keeps the failed attempt, seeking or changing page clears it", () => {
  const c = page("Бабушка испекла пирог.");
  c.confirm("бабка");
  c.beginRecognition();
  assert.ok(c.awaitingRetry);
  for (let i = 0; i < 4; i++) assert.equal(c.confirm("дедушка", false, true).advanced, 0);
  assert.deepEqual(c.confirm("дедушка").skipped, [0]);
  assert.equal(c.cursor, 1);
  c.confirm("что");
  c.seek(1);
  assert.equal(c.confirm("что").advanced, 0);
  c.setPage(["Книга", "здесь"], 0, "ru");
  assert.equal(c.confirm("кошка").advanced, 0);
  const correct = c.confirm("книга");
  assert.equal(correct.matched, 1);
  assert.deepEqual(correct.skipped, []);
});

test("two fresh spoken attempts with empty ASR results pass one word without awarding it", () => {
  const c = page("Лиса сидела тихо.");
  const audio = new ReadingAudio(RATE, () => c.awaitingRetry);
  for (let i = 0; i < 2; i++) {
    audio.push(kniga);
    feed(audio, 0.72, false);
    const verdict = completeUtterance(audio, c);
    assert.equal(verdict.matched, 0);
    assert.equal(verdict.advanced, i);
    assert.equal(c.awaitingRetry, i === 0);
    assert.deepEqual(verdict.skipped, i ? [0] : []);
  }
  assert.equal(c.confirm("сидела").matched, 1);
  assert.equal(c.cursor, 2);
});

test("silence, hum, clicks and an unqualified unknown never consume a Russian retry", () => {
  const c = page("Книга открыта.");
  c.confirm("кошка");
  const audio = new ReadingAudio(RATE, () => c.awaitingRetry);
  feed(audio, 1, false);
  feed(audio, 0.04);
  feed(audio, 0.7, false);
  assert.equal(audio.snapshot(), undefined);
  feed(audio, 0.48);
  feed(audio, 0.7, false);
  assert.equal(completeUtterance(audio, c).advanced, 0);
  assert.equal(c.confirm(UNKNOWN_WORD).advanced, 0);
  assert.equal(c.confirm("").advanced, 0);
  assert.equal(c.cursor, 0);
  assert.equal(c.confirm("книга").matched, 1);
});

test("the microphone and word times must agree on two distinct attempts in one Russian utterance", () => {
  const run = (second, gap = 0.24, start = 0.68) => {
    const c = page("Бабушка испекла пирог.");
    const audio = new ReadingAudio(RATE, () => c.awaitingRetry);
    feed(audio, 0.4);
    feed(audio, gap, false);
    feed(audio, 0.4);
    feed(audio, 0.8, false);
    return completeUtterance(audio, c, answer(["бабка", 0.08], [second, start]));
  };
  const missed = run("бабка");
  assert.equal(missed.advanced, 1);
  assert.equal(missed.matched, 0);
  assert.deepEqual(missed.skipped, [0]);
  assert.deepEqual(missed.struggled, [0]);
  const corrected = run("бабушка");
  assert.equal(corrected.matched, 1);
  assert.deepEqual(corrected.skipped, []);
  assert.equal(run("бабка", 0.06).advanced, 0, "no pause");
  assert.equal(run("бабка", 0.24, 0.18).advanced, 0, "duplicate token before pause");
  assert.equal(run("испекла").advanced, 0, "reading on is not repeating");
  assert.equal(run("баб").advanced, 0, "word fragment");
});

test("a retry can close after 340 ms of quiet even if the first answer was late", () => {
  const c = page("Лиса сидела тихо.");
  const audio = new ReadingAudio(RATE, () => c.awaitingRetry);
  feed(audio, 0.32);
  c.confirm("лисы");
  feed(audio, 0.24, false);
  assert.equal(audio.snapshot(), undefined, "avoid an extra pause probe");
  feed(audio, 0.10, false);
  const r = completeUtterance(audio, c, answer(["лисы", 0.06]));
  assert.deepEqual(r.skipped, [0]);
  assert.equal(r.matched, 0);
});

test("one attempt with multiple revised partials cannot become two by itself", () => {
  const c = page("Бабушка варит суп.");
  for (let i = 0; i < 3; i++) c.confirm("бабка бабка бабка", false, true, { restarts: [1] });
  assert.equal(c.confirm("бабка бабка бабка").advanced, 0);
  assert.ok(c.awaitingRetry);
  assert.deepEqual(c.confirm("бабка").skipped, [0]);
  assert.equal(c.cursor, 1);
});

test("timed retries end the book safely and only apply to supported languages", () => {
  const c = page("Бабушка.");
  const r = c.confirm("бабка бабка", true, false, { restarts: [1] });
  assert.ok(c.isPageComplete);
  assert.equal(r.matched, 0);
  assert.deepEqual(r.skipped, [0]);
  c.setPage(["Ата", "далада"], 0, "kk");
  const kk = c.confirm("ана ана", true, false, { restarts: [1] });
  assert.deepEqual(kk.skipped, [0]);
  assert.equal(kk.matched, 0);
  assert.equal(c.awaitingRetry, false);
  c.setPage(["Dad", "left"], 0, "en");
  assert.equal(c.confirm("mom mom", true, false, { restarts: [1] }).advanced, 0);
  assert.equal(c.awaitingRetry, false);
  assert.equal(c.confirm(UNKNOWN_WORD, true, false, { voicedUnknown: true }).advanced, 0);
});

test("real syllables of one wrong word cannot push the marker past it, then it takes just one step", () => {
  for (const mode of ["steady", "fast"]) {
    const words = ["Лиса", "сидела", "тихо"];
    const c = page(words.join(" "));
    const f = new ReadingFocus(c), motion = new ReadingMotion();
    f.setPage(words, "ru");
    f.predict.setTiming(mode);
    const audio = new ReadingAudio(RATE, () => c.awaitingRetry);
    audio.tracker.onHop = (...args) => f.frame(...args);
    audio.tracker.onNucleus = n => f.nucleus(n);
    for (let i = 0; i < 2; i++) {
      for (let offset = 0; offset < kniga.length; offset += 160) {
        audio.push(kniga.subarray(offset, offset + 160));
        const t = i * 1.3 + (offset + 160) / RATE;
        f.tick(t);
        if (offset === 12800) f.streamHint("книга", false, t);
        motion.aim(f.motionTarget, c.cursor, words.length);
        const marker = motion.step(t * 1000, f.stepInterval(motion.index));
        if (!i || offset < RATE * 0.96) assert.equal(marker, 0, "never move during either pronunciation");
        if (i && offset >= RATE * 1.18) assert.equal(marker, 1, "a fresh repeated token plus the second pause suffices");
        assert.equal(c.cursor, 0, "the marker cannot award credit");
      }
      const end = (i + 1) * 1.3;
      f.streamHint("книга", true, end);
      c.confirm("книга");
      f.heard([], true, { base: end });
      motion.aim(f.motionTarget, c.cursor, words.length);
      assert.equal(motion.step(end * 1000, f.stepInterval(motion.index)), i);
    }
    f.tick(4);
    assert.equal(f.motionTarget, 1);
    assert.equal(c.cursor, 1);
  }
});

test("a repeated isolated mistake cannot be spent on a later word with that spelling", () => {
  const c = page("Лиса сидела там рядом лежала книга.");
  assert.equal(c.confirm("книга").advanced, 0);
  const r = c.confirm("книга");
  assert.deepEqual(r.skipped, [0]);
  assert.equal(r.matched, 0);
  assert.equal(c.cursor, 1);
  assert.equal(c.confirm("сидела").matched, 1);
});

test("a quick repeat over low background noise is a single step, using captured Russian CTC timings", () => {
  const c = page("Лиса сидела тихо.");
  const audio = new ReadingAudio(RATE, () => c.awaitingRetry);
  feed(audio, 0.8, false);
  audio.push(kniga.subarray(0, RATE));
  audio.push(kniga.subarray(0, RATE));
  feed(audio, 0.7, false);
  const r = completeUtterance(audio, c, {
    text: "книга книга", tokens: ["кн", "и", "га", " ", "кн", "и", "га"],
    timestamps: [0.72, 0.88, 1.12, 1.52, 1.8, 1.96, 2.16],
  });
  assert.deepEqual(r.skipped, [0]);
  assert.equal(r.matched, 0);
  assert.equal(c.cursor, 1);
});

test("a quick repeated streaming word needs a new voice segment and independent matching speech", () => {
  const run = (second, primary) => {
    const words = ["Лиса", "сидела", "тихо."];
    const c = page(words.join(" "));
    const f = new ReadingFocus(c);
    f.setPage(words, "ru");
    f.predict.setTiming("steady");
    const audio = new ReadingAudio(RATE, () => c.awaitingRetry);
    audio.tracker.onHop = (...a) => f.frame(...a);
    audio.tracker.onNucleus = n => f.nucleus(n);
    for (let t = 0; t < 222; t++) {
      const start = (t % 100) * 160, now = (t + 1) / 100;
      audio.push(t < 100 || (second && t < 200) ? kniga.subarray(start, start + 160) : new Float32Array(160));
      f.tick(now);
      if (t === 88) f.heard([primary], false, { starts: [0.32], ends: [0.8], opening: true });
      if (t === 190) f.streamHint("книга книга", false, now);
      if (t < 196) assert.equal(f.motionTarget, 0);
    }
    assert.equal(c.cursor, 0);
    return f.motionTarget;
  };
  assert.equal(run(true, "книга"), 1);
  assert.equal(run(false, "книга"), 0, "duplicate hint over silence");
  assert.equal(run(true, "кошка"), 0, "the two recognizers disagree");
});

test("an uncertain Russian name can only rejoin on three literal words with agreeing word times", () => {
  // The repeat rule on its own (the run catch-up, test/runCatchUp.test.mjs, would already move on the first look).
  const saved = ReadingFocus.tuning.runCatchUp;
  ReadingFocus.tuning.runCatchUp = 0;
  const run = (suffix, shift) => {
    const words = "Жиренше показал на речку хочу переправиться".split(" ");
    const c = page(words.join(" ")), f = new ReadingFocus(c);
    f.setPage(words, "ru");
    f.predict.setTiming("steady");
    f.frame(-75, 0, 0, 0);
    f.frame(-25, 0.14, 0.6, 2);
    f.frame(-20, 0.06, 0.4, 2.01);
    f.tick(2.01);
    f.heard(["жеренщик", "показал", "на", "речку"], false,
      { starts: [0.1, 0.6, 1, 1.4], ends: [0.48, 0.88, 1.2, 1.8] });
    assert.equal(f.motionTarget, 0);
    f.heard(["жрейш", "показал", "на", suffix, "хочу"], false,
      { starts: [0.1, 0.6, 1, 1.4, 1.9], ends: [0.5, 0.9, 1.22, 1.8 + shift, 2] });
    assert.equal(c.cursor, 0, "display only");
    return f.motionTarget;
  };
  assert.equal(run("речку", 0), 4);
  assert.equal(run("речка", 0), 0);
  assert.equal(run("речку", -0.25), 0);
  ReadingFocus.tuning.runCatchUp = saved;
});

test("the streaming retry can confirm an extra clipped token but never a different suffix or book word", () => {
  const c = page("Лиса сидела тихо.");
  c.confirm("мышка вы");
  assert.ok(c.sameRetry("мышка", ""));
  assert.ok(c.sameRetry("мышка вы", ""));
  assert.ok(!c.sameRetry("мышка вышла", ""));
  assert.ok(!c.sameRetry("мышка сидела", ""));
  assert.ok(!c.sameRetry("мышка вы здесь", ""));
  assert.equal(c.cursor, 0);
  assert.deepEqual(c.confirm("мышка вы").skipped, [0]);
  assert.equal(c.cursor, 1);
  assert.ok(!c.sameRetry("мышка вы", ""));
  const echo = page("Книга лежала на столе.");
  echo.confirm("столе вы");
  assert.ok(!echo.sameRetry("столе", ""));
});

test("a split Russian retry needs both parts, with no guessed or appended book words", () => {
  const c = page("Лиса сидела тихо.");
  c.confirm("жили были два");
  assert.ok(!c.sameRetry("жили", ""));
  assert.ok(c.sameRetry("жили были", ""));
  assert.ok(c.sameRetry("жили были два", ""));
  assert.ok(!c.sameRetry("жили были три", ""));
  assert.ok(!c.sameRetry("жили были два друга", ""));
  assert.equal(c.cursor, 0);
  assert.deepEqual(c.confirm(UNKNOWN_WORD, true, false, { voicedUnknown: true }).skipped, [0]);
  assert.equal(c.cursor, 1);
});
