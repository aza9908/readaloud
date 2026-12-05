import { test } from "node:test";
import assert from "node:assert/strict";
import { checkAnswer, gradeRetelling, keyPoints, localQuestions, normalizeWord, sameWord, storyCharacters } from "../server/retellGrade.mjs";

const tales = {
  ru: "Жил-был в степи маленький огонёк по имени Шырақ. Каждое утро он просыпался раньше всех и освещал дорогу путникам. "
    + "Однажды к нему пришёл мальчик Алдар и попросил показать тропинку к далёкому роднику. Огонёк обрадовался новому другу и весело запрыгал по камням. "
    + "Они шли долго, пели песни и считали облака над головой. К вечеру впереди заблестела вода, и мальчик радостно засмеялся. "
    + "Домой они вернулись вместе. С тех пор мальчик и огонёк стали лучшими друзьями.",
  kk: "Ерте заманда бір орманда Түлкі өмір сүріпті. Бір күні Түлкі қарны ашып, тамақ іздеп шықты. Ол ағаштың басында отырған Қарғаны көрді. "
    + "Қарғаның аузында ірімшік бар еді. Түлкі Қарғаны мақтап, ән салуын сұрады. Қарға ән саламын деп аузын ашты, ірімшік жерге түсті. "
    + "Түлкі ірімшікті алып, қашып кетті.",
  en: "Once upon a time there was a little fox named Rosie. One day Rosie lost her red ball in the forest. She asked the old owl for help. "
    + "The owl flew over the trees and saw the ball near the river. Rosie ran to the river and found her ball. She thanked the owl and they became good friends.",
};

const good = {
  // Own words and synonyms: «ручей» for «родник», «помогал» for «освещал дорогу», «подружились».
  ru: "Огонёк Шырақ помогал людям. Мальчик Алдар попросил отвести его к ручью. Они долго шли и нашли воду. Потом пошли домой и подружились.",
  // Recogniser spelling without Kazakh letters, other word forms.
  kk: "Тулки каргани корди, каргада иримшик болды. Тулки оны мактады, карга ан айтты да иримшигин тусирип алды. Тулки иримшикти алып кетти.",
  en: "Rosie the fox could not find her ball in the woods. An owl helped her and spotted it by the river. Rosie got the ball back and the owl became her friend.",
};
const offTopic = {
  ru: "Я люблю играть в футбол с папой во дворе, а потом мы едим мороженое.",
  kk: "Мен кеше мектепке бардым және досыммен футбол ойнадым.",
  en: "I like pizza and video games with my brother after school.",
};

for (const language of ["ru", "kk", "en"]) {
  test(`${language}: a retelling in the child's own words scores high, an off-topic one low`, () => {
    const right = gradeRetelling({ text: tales[language], retelling: good[language], language });
    const wrong = gradeRetelling({ text: tales[language], retelling: offTopic[language], language });
    assert.ok(right.score >= 70, `good retelling ${right.score}`);
    assert.ok(wrong.score <= 15, `off-topic retelling ${wrong.score}`);
    assert.ok(right.covered.length >= 3);
    assert.ok(wrong.missed.length >= 3);
    assert.equal(right.offline, true);
    // The feedback praises first and, when something is missing, hints at exactly that point.
    assert.ok(wrong.feedback.includes(wrong.missed[0]));
  });

  test(`${language}: three questions — who, what, how — taken from the text`, () => {
    const questions = localQuestions({ text: tales[language], language });
    assert.deepEqual(questions.map(q => q.kind), ["who", "what", "how"]);
    for (const q of questions) assert.ok(q.question.endsWith("?") && q.answer.length > 1);
    const [who, what, how] = questions;
    assert.equal(checkAnswer({ answer: who.answer.toLowerCase(), expected: who.answer, accepted: who.accepted, language, kind: "who" }).verdict, "right");
    assert.equal(checkAnswer({ answer: offTopic[language], expected: what.answer, accepted: what.accepted, language }).verdict, "wrong");
    assert.equal(checkAnswer({ answer: how.answer, expected: how.answer, language }).verdict, "right");
  });
}

test("a part of the story is enough to cover a point, a lone word is only a start", () => {
  const partial = gradeRetelling({ text: tales.ru, retelling: "Мальчик Алдар попросил огонька показать дорогу к роднику.", language: "ru" });
  assert.ok(partial.score > 20 && partial.score < 80, String(partial.score));
  assert.ok(partial.missed.length >= 1);
  const word = gradeRetelling({ text: tales.ru, retelling: "огонёк", language: "ru" });
  assert.ok(word.score < partial.score);
  const silent = gradeRetelling({ text: tales.ru, retelling: "  ", language: "ru" });
  assert.equal(silent.score, 0);
  assert.match(silent.feedback, /Попробуй рассказать/u);
});

test("main character is the most frequent capitalised name; Kazakh letters fold like the reading aligner", () => {
  assert.equal(storyCharacters(tales.en, "en")[0], "rosie");
  assert.equal(storyCharacters(tales.kk, "kk")[0], "тулки");
  assert.equal(normalizeWord("Түлкі!"), "тулки");
  assert.equal(normalizeWord("Ёжик"), "ежик");
  assert.ok(sameWord("лиса", "лису") && sameWord("бала", "балалар") && sameWord("fox", "foxes") && sameWord("медведь", "медведя"));
  assert.ok(!sameWord("кот", "кит") && !sameWord("большой", "больница"));
  const points = keyPoints(tales.ru, "ru");
  assert.ok(points.length >= 3 && points.length <= 6);
  assert.match(points[0].point, /Шырақ/u);
  assert.match(points.at(-1).point, /друзьями/u);
});

test("the what-question starts where the story moves («Однажды…», «Бір күні…», «One day…»)", () => {
  assert.match(localQuestions({ text: tales.ru, language: "ru" })[1].answer, /^Однажды/u);
  assert.match(localQuestions({ text: tales.kk, language: "kk" })[1].answer, /^Бір күні/u);
  assert.match(localQuestions({ text: tales.en, language: "en" })[1].answer, /^One day/u);
});

test("answers: right, almost, wrong — each with its own gentle reply", () => {
  const [, , how] = localQuestions({ text: tales.ru, language: "ru" });
  const right = checkAnswer({ answer: "мальчик и огонёк стали друзьями", expected: how.answer, accepted: how.accepted, language: "ru" });
  const almost = checkAnswer({ answer: "они пошли домой", expected: how.answer, accepted: how.accepted, language: "ru" });
  const wrong = checkAnswer({ answer: "кошка спала", expected: how.answer, accepted: how.accepted, language: "ru" });
  assert.equal(right.verdict, "right");
  assert.equal(almost.verdict, "partly");
  assert.match(almost.feedback, /^Почти!/u);
  assert.equal(wrong.verdict, "wrong");
  assert.ok(wrong.feedback.includes("лучшими друзьями"));
  assert.equal(checkAnswer({ answer: "", expected: "Шырақ", language: "ru", kind: "who" }).verdict, "wrong");
});

test("a text too short for questions gives none, never invented ones", () => {
  assert.deepEqual(localQuestions({ text: "Мама.", language: "ru" }), []);
  assert.deepEqual(gradeRetelling({ text: "", retelling: "что-то", language: "ru" }).covered, []);
});
