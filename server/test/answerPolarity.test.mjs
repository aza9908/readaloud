import { test } from "node:test";
import assert from "node:assert/strict";
import { checkAnswer } from "../retellGrade.mjs";

const examples = {
  ru: [
    ["Тимур", "Не Тимур"],
    ["Тимур перенёс корзину на крыльцо", "Тимур не перенёс корзину на крыльцо"],
    ["Тимур взял книги", "Тимур никогда не брал книги"],
  ],
  kk: [
    ["Темір", "Темір емес"],
    ["Темір себетті апарды", "Темір себетті апармады"],
    ["Темір кітапты көрді", "Темір кітапты көрмеді"],
    ["Темір сурет салады", "Темір сурет салмайды"],
    ["Темір кітапты алған", "Темір кітапты алмаған"],
    ["Темір кітапты алды", "Темір кітапты алған жоқ"],
  ],
  en: [
    ["Timur", "Not Timur"],
    ["Timur moved the basket to the porch", "Timur never moved the basket to the porch"],
    ["Timur drew arrows", "Timur didn't draw arrows"],
    ["Timur took the books", "Timur wouldn’t take the books"],
  ],
};

for (const [language, pairs] of Object.entries(examples)) {
  test(language + " — reversing an answer can't earn local credit in either direction", () => {
    for (const [positive, negative] of pairs) {
      for (const [expected, answer] of [[positive, negative], [negative, positive]]) {
        assert.equal(checkAnswer({ language, expected, answer }).verdict, "wrong", answer);
        assert.equal(checkAnswer({ language, expected, answer: expected.toLowerCase() + "!" }).verdict, "right");
      }
    }
  });
}

test("genuine variants, contractions, and additive expressions still count", () => {
  for (const [language, expected, answer, accepted] of [
    ["en", "He did not take the books", "He didn't take the books"],
    ["ru", "Тимур не брал книги", "Он не брал книги"],
    ["kk", "Темір сурет салмады", "Ол сурет салмады"],
    ["ru", "Дед", "Дедушка", ["Дедушка"]],
    ["ru", "Книги остались сухими", "Не промокли", ["Не промокли"]],
    ["en", "Timur", "Not only Timur but also Aisha"],
    ["ru", "Тимур", "Не только Тимур, но и Айша"],
    ["kk", "Темір", "Темір ғана емес, Айша да"],
    ["ru", "Нет", "нет."],
    ["kk", "Жоқ", "жоқ!"],
    ["en", "No", "no!"],
  ]) assert.equal(checkAnswer({ language, expected, answer, accepted }).verdict, "right", answer);
});

test("two negatives attached to different names do not cancel out", () => {
  const result = checkAnswer({ language: "en", expected: "Not Timur but Aisha", answer: "Not Aisha but Timur" });
  assert.equal(result.verdict, "wrong");
});

test("a short accepted name cannot make a contradictory statement correct", () => {
  const result = checkAnswer({ language: "en", expected: "Timur did not take the books", accepted: ["Timur"], answer: "Timur took the books" });
  assert.equal(result.verdict, "wrong");
});
