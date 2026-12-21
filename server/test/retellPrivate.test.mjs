import { test } from "node:test";
import assert from "node:assert/strict";
import { gradeRetelling, checkAnswer } from "../retellGrade.mjs";

// Fictional, independent of the earlier 51 calibration examples.
const passages = {
  ru: {
    original: ["Лина открыла окно", "Лина поставила цветок на стол", "Лина полила цветок"],
    changed: ["Лина закрыла окно", "Лина убрала цветок со стола", "Лина вылила воду"],
    paraphrase: "Лина распахнула окно. Потом она разместила цветок на столе и полила его.",
    roles: ["Мира помогла Кате", "Катя помогла Мире", "Кате помогла Мира"],
    swapped: ["Саша открыл дверь. Саша закрыл окно.", "Саша открыл окно. Саша закрыл дверь."],
    differentVerb: ["Девочка сложила игрушки", "Девочка бросила игрушки"],
  },
  kk: {
    original: ["Лина терезені ашты", "Лина гүлді үстелге қойды", "Лина гүлді суарды"],
    changed: ["Лина терезені жапты", "Лина гүлді үстелден алды", "Лина суды төкті"],
    paraphrase: "Лина терезені ашып, гүлді үстелге орналастырды. Содан кейін гүлді суарды.",
    roles: ["Мира Айшаға көмектесті", "Айша Мираға көмектесті", "Айшаға Мира көмектесті"],
    swapped: ["Бала есікті ашты. Бала терезені жапты.", "Бала терезені ашты. Бала есікті жапты."],
    differentVerb: ["Аружан допты лақтырды", "Аружан допты ұстады"],
  },
  en: {
    original: ["Lina opened the window", "Lina put a flower on the table", "Lina watered the flower"],
    changed: ["Lina closed the window", "Lina removed the flower from the table", "Lina poured the water away"],
    paraphrase: "Lina opened up the window. She placed the flower on the table and watered it.",
    roles: ["Mira helped Kate", "Kate helped Mira", "Kate was helped by Mira"],
    swapped: ["Sam opened the door. Sam closed the window.", "Sam opened the window. Sam closed the door."],
    differentVerb: ["Mira painted the box", "Mira lifted the box"],
  },
};

for (const [language, { original, changed, paraphrase, roles, swapped, differentVerb }] of Object.entries(passages)) {
  const story = original.join(". ");
  const grade = (retelling, text = story) => gradeRetelling({ language, text, retelling });
  const check = (expected, answer) => checkAnswer({ language, expected, answer, kind: "what" }).verdict;
  test(language + " — actor and object overlap alone does not establish a retelling", () => {
    const result = grade(changed.join(". "));
    assert.equal(result.offline, true);
    assert.ok(result.score < 35);
    assert.equal(result.covered.length, 0);
    assert.equal(grade(story).score, 100);
    const partial = grade(original[0]);
    assert.ok(partial.score > 20 && partial.score < 55);
    assert.deepEqual(partial.covered, [original[0]]);
    assert.ok(grade(paraphrase).score >= 70);
  });
  test(language + " — short answers with opposite or substituted actions are not correct", () => {
    for (const [i, statement] of original.entries()) {
      assert.notEqual(check(statement, changed[i]), "right");
      assert.equal(check(statement, statement), "right");
    }
    assert.notEqual(check(...differentVerb), "right");
    assert.ok(grade(differentVerb[1], differentVerb[0]).score < 40);
  });
  test(language + " — distinguish reversal of participants from a change of word order", () => {
    const [source, reversed, reordered] = roles;
    assert.equal(check(source, reversed), "wrong");
    assert.equal(check(source, reordered), "right");
    assert.ok(grade(reversed, source).score < 40);
    assert.ok(grade(reordered, source).score >= 80);
    assert.ok(grade(swapped[1], swapped[0]).score < 40);
  });
}
