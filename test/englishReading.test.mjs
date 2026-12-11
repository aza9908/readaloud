// English live reading on the speech server: the language gate, the page words sent as hotwords,
// and the spelling variants the cursor accepts as the same word.
import { test } from "node:test";
import assert from "node:assert/strict";
import { VerifiedReadingCursor } from "../src/lib/verifiedReading.ts";
import { expectedWords } from "../src/lib/expectedWords.ts";
import { prefersServerReading, fallsBackFromServer, serverDownKey } from "../src/lib/readingEngine.ts";
import { contractionExpansions, foldEnglish, isPluralSlip, spellEnglishNumber } from "../src/lib/englishWords.ts";

const page = text => { const cursor = new VerifiedReadingCursor(); cursor.setPage(text.split(" ")); return cursor; };

test("English starts on the speech server like Kazakh; Russian only on the Bookser server build", () => {
  for (const localData of [false, true]) {
    assert.equal(prefersServerReading("kk", { localData }), true);
    assert.equal(prefersServerReading("en", { localData }), true);
    assert.equal(prefersServerReading("ru", { localData }), localData);
    // The server failed earlier in this tab: English goes on with the device engine.
    assert.equal(prefersServerReading("en", { localData, serverDown: true }), false);
    assert.equal(prefersServerReading("kk", { localData, serverDown: true }), true);
  }
  assert.equal(fallsBackFromServer("en"), true);
  assert.equal(fallsBackFromServer("ru"), false);
  assert.equal(fallsBackFromServer("kk"), false);
  assert.equal(serverDownKey("en"), "bookser.reading-server-down.en");
});

test("expected words for English: lowercase, apostrophes kept, hyphens split, numbers as they are said", () => {
  assert.deepEqual(expectedWords(["Don’t", "STOP!", "It's", "jack-in-the-box", "2", "21", "“Hello,”"], "en"),
    ["don't", "stop", "it's", "jack", "in", "the", "box", "two", "twenty", "one", "hello"]);
  // Digits stay digits outside English (the Russian and Kazakh path is unchanged).
  assert.deepEqual(expectedWords(["3", "поросёнка"], "ru"), ["3", "поросёнка"]);
  assert.deepEqual(expectedWords(["жили-были"]), ["жили", "были"]);
  assert.equal(expectedWords(Array.from({ length: 20 }, (_, i) => "a-b" + i), "en").length, 12);
});

test("numbers, contractions and British spellings", () => {
  assert.deepEqual(spellEnglishNumber("2"), [["two"]]);
  assert.deepEqual(spellEnglishNumber("21"), [["twenty", "one"]]);
  assert.deepEqual(spellEnglishNumber("105"), [["one", "hundred", "five"], ["one", "hundred", "and", "five"]]);
  assert.ok(spellEnglishNumber("1999").some(form => form.join(" ") === "nineteen ninety nine"));
  assert.equal(spellEnglishNumber("12345"), undefined);
  assert.deepEqual(contractionExpansions("don't"), [["do", "not"]]);
  assert.deepEqual(contractionExpansions("can't"), [["can", "not"], ["cannot"]]);
  assert.deepEqual(contractionExpansions("we're"), [["we", "are"]]);
  assert.deepEqual(contractionExpansions("Bruno's"), [], "a possessive is not a contraction");
  assert.equal(foldEnglish("Colour"), "color");
  assert.equal(foldEnglish("neighbours"), "neighbors");
  assert.equal(foldEnglish("theatre"), "theater");
  assert.equal(foldEnglish("travelled"), "traveled");
  assert.equal(foldEnglish("four"), "four");
  assert.equal(foldEnglish("hour"), "hour");
  assert.equal(isPluralSlip("rockets", "rocket"), true);
  assert.equal(isPluralSlip("story", "stories"), true);
  assert.equal(isPluralSlip("cats", "cat"), false, "short words stay strict");
  assert.equal(isPluralSlip("rocket", "pocket"), false);
});

test("the cursor credits the recogniser's spelling of the same English word", () => {
  const contraction = page("I don't know.");
  assert.equal(contraction.confirm("i dont know").matched, 3, "apostrophe dropped by the model");
  const expanded = page("I don't know.");
  assert.equal(expanded.confirm("i do not know").matched, 3, "contraction written out");
  const split = page("It's late.");
  assert.equal(split.confirm("it s late").matched, 2, "apostrophe as a gap");
  const reverse = page("We do not stop.");
  const heard = reverse.confirm("we don't stop");
  assert.equal(heard.advanced, 4, "one heard contraction for two page words");
  assert.equal(heard.matched, 4);
  assert.equal(reverse.isPageComplete, true);
  const numbers = page("I saw 2 cats and 21 dogs.");
  assert.equal(numbers.confirm("i saw two cats and twenty one dogs").matched, 7);
  const digits = page("Two cats.");
  assert.equal(digits.confirm("2 cats").matched, 2);
  const british = page("A bright colour.");
  assert.equal(british.confirm("a bright color").matched, 3);
  const american = page("The color red.");
  assert.equal(american.confirm("the colour red").matched, 3);
});

test("short English words stay strict, and a different word is still a miss", () => {
  const short = page("The cat sat.");
  const first = short.confirm("the cut");
  assert.equal(first.matched, 1);
  assert.equal(first.mismatch, "cut");
  const wrong = page("I can't go.");
  assert.equal(wrong.confirm("i can go").matched, 1, "can is not can't");
  const plural = page("The cats sat.");
  plural.confirm("the cat");
  assert.equal(plural.confirm("cat").matched, 0, "a plural slip on a short word is never forgiven");
});

test("a plural slip on a long word is a near miss: refused first, credited on the second attempt", () => {
  const cursor = page("Rockets fly high.");
  const first = cursor.confirm("rocket");
  assert.equal(first.matched, 0);
  assert.equal(first.mismatch, "rocket");
  const second = cursor.confirm("rocket fly high");
  assert.equal(second.matched, 3);
  assert.deepEqual(second.skipped, []);
  assert.equal(cursor.isPageComplete, true);
});
