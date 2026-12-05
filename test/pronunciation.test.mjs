import { test } from "node:test";
import assert from "node:assert/strict";
import { ACUTE, spokenWord, stressOf, syllablePlan, teachingSyllables } from "../src/lib/pronunciation.ts";

test("teaching syllables: one vowel each, й ь ъ stay with the syllable before, hyphens split", () => {
  assert.deepEqual(teachingSyllables("корзинка", "ru"), ["кор", "зин", "ка"]);
  assert.deepEqual(teachingSyllables("Внучка", "ru"), ["Вну", "чка"]);
  assert.deepEqual(teachingSyllables("большая", "ru"), ["боль", "ша", "я"]);
  assert.deepEqual(teachingSyllables("майка", "ru"), ["май", "ка"]);
  assert.deepEqual(teachingSyllables("подъезд", "ru"), ["по", "дъезд"], "ъ stays with the letter before it");
  assert.deepEqual(teachingSyllables("жили-были", "ru"), ["жи", "ли", "бы", "ли"]);
  assert.deepEqual(teachingSyllables("«Репка»,", "ru"), ["Ре", "пка"], "punctuation dropped, open syllables");
  assert.deepEqual(teachingSyllables("бүркітші", "kk"), ["бүр", "кіт", "ші"]);
  assert.deepEqual(teachingSyllables("Балапан", "kk"), ["Ба", "ла", "пан"], "the capital letter is kept");
  assert.deepEqual(teachingSyllables("оқу", "kk"), ["о", "қу"]);
  assert.deepEqual(teachingSyllables("garden", "en"), ["gar", "den"]);
  for (const [word, language] of [["пребольшая", "ru"], ["бүркітшісі", "kk"], ["Тимофей", "ru"]]) {
    assert.equal(teachingSyllables(word, language).join(""), word, "syllables join back into " + word);
  }
});

test("Russian stress: ё, then the dictionary, then safe suffix rules, otherwise unknown", () => {
  assert.deepEqual(stressOf("клёна", "ru"), { letters: [2], source: "yo" });
  assert.deepEqual(stressOf("корзинка", "ru"), { letters: [4], source: "dictionary" });
  assert.deepEqual(stressOf("Пребольшая", "ru"), { letters: [8], source: "dictionary" }, "case does not matter");
  assert.deepEqual(stressOf("жили-были", "ru"), { letters: [1, 6], source: "dictionary" });
  assert.deepEqual(stressOf("внимание", "ru"), { letters: [4], source: "rule" });
  assert.deepEqual(stressOf("учитель", "ru"), { letters: [2], source: "rule" });
  assert.deepEqual(stressOf("мальчик", "ru"), { letters: [1], source: "rule" });
  assert.deepEqual(stressOf("медвежонок", "ru"), { letters: [6], source: "rule" });
  assert.deepEqual(stressOf("кот", "ru"), { letters: [1], source: "single" });
  assert.deepEqual(stressOf("двигатель", "ru").letters, [], "a known exception to a rule stays unknown");
  assert.deepEqual(stressOf("вдохновлялась", "ru").letters, [], "no guess when nothing is sure");
});

test("Kazakh stress falls on the last syllable; English is left to the voice", () => {
  assert.deepEqual(stressOf("балапан", "kk").letters, [5]);
  assert.deepEqual(stressOf("бүркітші", "kk").letters, [7]);
  assert.deepEqual(stressOf("оқу", "kk").letters, [2], "у after a consonant is the vowel");
  assert.deepEqual(stressOf("тау", "kk").letters, [1], "у after a vowel is not");
  assert.deepEqual(stressOf("garden", "en").letters, []);
});

test("the voice gets an acute after the Russian stressed vowel, nothing for one syllable, ё or other languages", () => {
  assert.equal(spokenWord("корзинка", "ru"), "корзи" + ACUTE + "нка");
  assert.equal(spokenWord("Жили-были", "ru"), "Жи" + ACUTE + "ли-бы" + ACUTE + "ли");
  assert.equal(spokenWord("пошёл", "ru"), "пошёл");
  assert.equal(spokenWord("кот", "ru"), "кот");
  assert.equal(spokenWord("вдохновлялась", "ru"), "вдохновлялась");
  assert.equal(spokenWord("балапан", "kk"), "балапан");
});

test("the syllable plan marks the stressed syllable and carries its acute", () => {
  assert.deepEqual(syllablePlan("корзинка", "ru"), [
    { text: "кор", stressed: false, spoken: "кор" },
    { text: "зин", stressed: true, spoken: "зи" + ACUTE + "н" },
    { text: "ка", stressed: false, spoken: "ка" },
  ]);
  assert.deepEqual(syllablePlan("балапан", "kk").map(part => part.stressed), [false, false, true]);
  assert.deepEqual(syllablePlan("жили-были", "ru").map(part => part.stressed), [true, false, true, false]);
  assert.deepEqual(syllablePlan("кот", "ru"), [{ text: "кот", stressed: false, spoken: "кот" }]);
});
